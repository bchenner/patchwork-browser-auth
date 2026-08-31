/**
 * PatchWork Browser Auth — the browser half.
 *
 * WHAT IT IS FOR, precisely, because the obvious guess is wrong. It does NOT run
 * generation requests. PatchWork makes those itself, from Node, per account, with
 * no browser involved — which is what lets several Google accounts generate at
 * once. This extension supplies the two things Node cannot manufacture:
 *
 *   1. A reCAPTCHA Enterprise token. Flow's generate endpoints demand one and
 *      only a real page can mint it. Measured 2026-08-31: the token is bound to
 *      the site key and the ORIGIN and carries no identity, so ONE tab — signed
 *      in or not — mints for every account.
 *   2. The cookies of a Google account you are already signed into here, so
 *      connecting an account is a click rather than a second sign-in.
 *
 * THE APP IS THE SERVER AND THIS IS THE CLIENT. An extension has no address; a
 * desktop app cannot dial one. So this long-polls PatchWork on loopback, which is
 * always reachable outbound from a browser — no port forwarding, no firewall
 * prompt. Every request carries the pairing token the user copied from the app,
 * because any web page can also reach 127.0.0.1 and this hands out cookies.
 *
 * MV3 SERVICE WORKERS DIE. Chrome stops an idle one within seconds, which would
 * end the poll. The alarms below exist solely to wake it back up; the cadence is
 * copied from a shipped extension that spent six months learning it.
 */

const POLL_PATH = '/sync/poll';
const RESULT_PATH = '/sync/result';
const STATUS_PATH = '/sync/status';

const FLOW_URL = 'https://labs.google/fx/tools/flow';
const COOKIE_DOMAIN = 'labs.google';

/** Longest a single job may run in the page before we call the tab dead. */
const JOB_TIMEOUT_MS = 60000;

/** How long to wait for a freshly opened tab to finish loading. */
const TAB_LOAD_MS = 20000;

/**
 * Settle time after load, before trusting grecaptcha.
 *
 * The script initialises after the load event, so minting immediately answers
 * "not ready". The `ready()` promise does the real waiting; this stops the very
 * first attempt from being a guaranteed miss.
 */
const SETTLE_MS = 3000;

/** Don't open a tab more than once a minute, however many jobs arrive. */
const OPEN_COOLDOWN_MS = 60000;

let polling = false;
let lastOpenAt = 0;
let status = { paired: false, connected: false, lastError: '', lastJobAt: 0, tab: 'closed' };

// ─── pairing ────────────────────────────────────────────────

async function config() {
    const { port, token } = await chrome.storage.local.get(['port', 'token']);
    return { port: Number(port) || 0, token: String(token || '') };
}

/** A stable id for this install, so the app can tell two browsers apart. */
async function instanceId() {
    const got = await chrome.storage.local.get(['instanceId']);
    if (got.instanceId) return got.instanceId;
    const fresh = crypto.randomUUID();
    await chrome.storage.local.set({ instanceId: fresh });
    return fresh;
}

async function call(path, { method = 'GET', body = null, timeoutMs = 35000 } = {}) {
    const { port, token } = await config();
    if (!port || !token) throw new Error('not paired');
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: {
            'x-pw-token': token,
            'x-ext-id': await instanceId(),
            ...(body ? { 'content-type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 401) throw new Error('the pairing code is wrong');
    if (!res.ok) throw new Error(`PatchWork answered HTTP ${res.status}`);
    return res.json();
}

// ─── the working tab ────────────────────────────────────────

/**
 * A labs.google tab to run in — any one will do.
 *
 * It does NOT need to be signed in. The token carries no identity, so a tab
 * belonging to nobody is not a degraded case, it is the safe one: it cannot
 * contribute the wrong account's session by accident.
 */
async function findFlowTab() {
    const tabs = await chrome.tabs.query({ url: 'https://labs.google/*' });
    if (tabs.length) {
        // Most recently touched, so a tab the user is actually using wins over
        // one that has been parked for a week.
        tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
        return tabs[0].id;
    }
    if (Date.now() - lastOpenAt < OPEN_COOLDOWN_MS) return null;
    lastOpenAt = Date.now();

    const tab = await chrome.tabs.create({ url: FLOW_URL, active: false });
    await new Promise((resolve) => {
        const done = () => { chrome.tabs.onUpdated.removeListener(listener); resolve(); };
        const listener = (id, info) => { if (id === tab.id && info.status === 'complete') done(); };
        chrome.tabs.onUpdated.addListener(listener);
        setTimeout(done, TAB_LOAD_MS);
    });
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    return tab.id;
}

/**
 * Run a function in the page, racing a timeout.
 *
 * `chrome.scripting.executeScript` against a DISCARDED tab never returns — not an
 * error, no result, it simply hangs. Chrome discards backgrounded tabs under
 * memory pressure, so this is ordinary rather than exotic, and a hung job would
 * hold a slot in PatchWork until its own timeout. Hence the race, and hence
 * `autoDiscardable: false` on the tab we are about to use.
 */
async function runInPage(tabId, func, args) {
    try { await chrome.tabs.update(tabId, { autoDiscardable: false }); } catch (_) { }
    const work = chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args });
    const timeout = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('the Flow tab did not answer (it may be suspended)')), JOB_TIMEOUT_MS);
    });
    const [result] = await Promise.race([work, timeout]);
    return result?.result;
}

// ─── the jobs ───────────────────────────────────────────────

/** Runs in the page's own world. Closes over nothing. */
function mintInPage(siteKey, action) {
    return (async () => {
        const g = window.grecaptcha && window.grecaptcha.enterprise;
        if (!g || !g.execute) return { error: 'not ready: no verification script on this page' };
        try {
            if (g.ready) await new Promise((r) => g.ready(r));
            const token = await g.execute(siteKey, { action });
            return token ? { token, userAgent: navigator.userAgent } : { error: 'no token returned' };
        } catch (e) {
            return { error: String((e && e.message) || e) };
        }
    })();
}

async function mintCaptcha({ siteKey, action }) {
    const tabId = await findFlowTab();
    if (!tabId) throw new Error('no labs.google tab is open, and one was opened too recently to try again');
    status.tab = 'open';

    let out = await runInPage(tabId, mintInPage, [siteKey, action]);
    // "not ready" clears on its own in a second or two while the script boots.
    // Every other failure is reported as-is: retrying something we do not
    // understand only doubles the wait before the same answer.
    if (!out?.token && /not ready/i.test(String(out?.error || ''))) {
        await new Promise((r) => setTimeout(r, 2000));
        out = await runInPage(tabId, mintInPage, [siteKey, action]);
    }
    if (!out?.token) throw new Error(out?.error || 'could not verify the request');
    return { token: out.token, userAgent: out.userAgent };
}

/**
 * Hand over the cookies of the Google account signed in here.
 *
 * This is the reason to install the extension at all. Flow's session cookie is
 * httpOnly, so no page script can read it — only `chrome.cookies`, which is an
 * extension API. Without this, connecting an account means signing in again in a
 * browser profile the app made.
 *
 * SIGNED IN IS PROVED, NOT GUESSED. Merely visiting labs.google sets NextAuth's
 * pre-login cookies — `__Secure-next-auth.callback-url` and
 * `__Host-next-auth.csrf-token` — so "are there cookies?" answers yes for a
 * browser nobody has ever logged into. Measured 2026-08-31 against a fresh
 * profile: two cookies, no session. Handing those to PatchWork stores them as a
 * connected account that looks fine until the first generation fails, which is
 * the same false positive cookie-rules.js records for Kling's `kwssectoken`.
 *
 * So ask instead. `/fx/api/auth/session` answers `{}` when signed out and returns
 * an access token when signed in; that is positive evidence, and its absence is
 * only ever "no". The email comes back in the same call, which is what lets
 * PatchWork label the account without a second request.
 */
async function getCreds() {
    let session = null;
    try {
        const res = await fetch('https://labs.google/fx/api/auth/session', {
            credentials: 'include',
            signal: AbortSignal.timeout(15000),
        });
        if (res.ok) session = await res.json();
    } catch (err) {
        throw new Error(`could not reach labs.google from this browser (${err.message})`);
    }
    if (!session || !session.access_token) {
        throw new Error('this browser is not signed in to labs.google');
    }

    const cookies = await chrome.cookies.getAll({ domain: COOKIE_DOMAIN });
    if (!cookies.length) throw new Error('this browser handed over no cookies for labs.google');
    return {
        cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; '),
        userAgent: navigator.userAgent,
        email: (session.user && session.user.email) || '',
        name: (session.user && session.user.name) || '',
        count: cookies.length,
    };
}

/** Sign this browser out of Flow, so a different account can be connected. */
async function clearCookies() {
    const cookies = await chrome.cookies.getAll({ domain: COOKIE_DOMAIN });
    for (const c of cookies) {
        const url = `https://${c.domain.replace(/^\./, '')}${c.path}`;
        await chrome.cookies.remove({ url, name: c.name }).catch(() => { });
    }
    return { cleared: cookies.length };
}

async function runJob(job) {
    switch (job.kind) {
        case 'mint_captcha': return mintCaptcha(job);
        case 'get_creds': return getCreds();
        case 'clear_cookies': return clearCookies();
        default: throw new Error(`unknown job "${job.kind}"`);
    }
}

// ─── the poll loop ──────────────────────────────────────────

async function pump() {
    if (polling) return;
    polling = true;
    try {
        for (;;) {
            const { port, token } = await config();
            if (!port || !token) { status.paired = false; return; }
            status.paired = true;

            let answer;
            try {
                answer = await call(POLL_PATH);
                status.connected = true;
                status.lastError = '';
            } catch (err) {
                status.connected = false;
                status.lastError = err.message;
                // Back off rather than hammering a closed port; the alarm below
                // restarts this within half a minute anyway.
                return;
            }

            if (!answer?.job) continue;
            status.lastJobAt = Date.now();

            let payload;
            try {
                payload = { id: answer.job.id, result: await runJob(answer.job) };
            } catch (err) {
                payload = { id: answer.job.id, error: err.message };
                status.lastError = err.message;
            }
            await call(RESULT_PATH, { method: 'POST', body: payload, timeoutMs: 10000 }).catch(() => { });
        }
    } finally {
        polling = false;
    }
}

// Three timers, none of them doing work: they exist to wake a service worker
// Chrome keeps stopping. The 30s alarm is the floor Chrome enforces on
// `periodInMinutes`; the two shorter self-rescheduling timers cover the gaps.
chrome.alarms.create('poll', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => { pump(); });
chrome.runtime.onStartup.addListener(() => { pump(); });
chrome.runtime.onInstalled.addListener(() => { pump(); });

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.type === 'status') {
        config().then(async ({ port, token }) => {
            let app = null;
            try { app = await call(STATUS_PATH, { timeoutMs: 3000 }); } catch (_) { }
            reply({ ...status, port, paired: !!(port && token), app: !!app });
        });
        return true;
    }
    if (msg?.type === 'pair') {
        chrome.storage.local.set({ port: Number(msg.port) || 0, token: String(msg.token || '') })
            .then(() => { pump(); reply({ ok: true }); });
        return true;
    }
    return false;
});

pump();
