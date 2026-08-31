/**
 * Three lights and a text box.
 *
 * The three states are kept apart deliberately — "not paired", "paired but
 * PatchWork is not answering" and "no Flow tab" have completely different fixes,
 * and collapsing them into one red dot produces the least useful message an app
 * can show, which is "not connected".
 */

const $ = (id) => document.getElementById(id);

/** Never innerHTML: the code, the port and any error text are all outside data. */
function setLight(name, cls, text) {
    $(`dot-${name}`).className = `dot ${cls}`;
    $(`txt-${name}`).textContent = text;
}

function render(s) {
    if (!s) {
        setLight('pair', 'bad', 'Extension not responding');
        return;
    }
    if (s.paired) setLight('pair', 'ok', `Paired on port ${s.port}`);
    else setLight('pair', 'bad', 'Not paired');

    if (!s.paired) setLight('app', '', 'Waiting to be paired');
    else if (s.app) setLight('app', 'ok', 'PatchWork is listening');
    else setLight('app', 'bad', s.lastError || 'PatchWork is not reachable');

    if (s.tab === 'open') setLight('tab', 'ok', 'Flow tab ready');
    else setLight('tab', 'warn', 'No Flow tab yet — one opens when needed');

    if (s.lastError && s.paired && s.app) {
        $('err').hidden = false;
        $('err').textContent = s.lastError;
    } else {
        $('err').hidden = true;
    }
}

const refresh = () => chrome.runtime.sendMessage({ type: 'status' }).then(render).catch(() => render(null));

/**
 * The code is `port:token`. One field rather than two because it is pasted, not
 * typed, and a person copying two values in the right order is a step that goes
 * wrong for no benefit.
 */
$('save').addEventListener('click', async () => {
    const raw = $('code').value.trim();
    const at = raw.indexOf(':');
    const port = Number(raw.slice(0, at));
    const token = raw.slice(at + 1).trim();

    if (!port || !token) {
        $('err').hidden = false;
        $('err').textContent = 'That does not look like a pairing code. Copy it from PatchWork → Settings → Accounts.';
        return;
    }
    $('save').disabled = true;
    await chrome.runtime.sendMessage({ type: 'pair', port, token });
    $('code').value = '';
    setTimeout(() => { $('save').disabled = false; refresh(); }, 600);
});

refresh();
setInterval(refresh, 2000);
