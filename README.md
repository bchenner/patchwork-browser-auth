# PatchWork Browser Auth

An optional Chrome extension. PatchWork generates perfectly well without it.

## What it does, and what it does not

It does **two** things:

1. **Mints the verification token** Google asks for on every Flow generation.
   That token is bound to the site key and the origin and carries no identity, so
   one tab covers every account you have connected — signed in or not.
2. **Hands over the login of a Google profile you are already signed into.**
   Flow's session cookie is `httpOnly`, so no page script can read it. Only an
   extension can, which is the entire reason to install this: connecting an
   account becomes a click instead of a second sign-in.

It does **not** run your generations. PatchWork makes those itself, per account,
as ordinary HTTP requests with no browser involved. That is deliberate and it is
the better design — `Cookie` is a forbidden header name in a page, so an
extension running the requests would have to inject identity through
`declarativeNetRequest`, whose rules cannot match on a request header and must
therefore be scoped to a tab. One account per tab at a time. Doing it from the
app instead has no such ceiling.

## Installing it

There is no Chrome Web Store listing, and that is deliberate rather than
pending: this extension reads a session cookie and hands it to a program on your
own machine. That is exactly the shape of thing Store review rejects, and it is
also exactly the thing you should want to read the source of before running. So
it installs the manual way, from source you can see.

1. Download the latest `patchwork-browser-auth-*.zip` from
   [Releases](../../releases), and unzip it. (Or clone this repo — same files.)
2. Open `chrome://extensions` and turn on **Developer mode**, top right.
3. Click **Load unpacked** and choose the unzipped folder — the one with
   `manifest.json` directly inside it.
4. In PatchWork: **Settings → Accounts → Copy pairing code**.
5. Click the extension's icon in Chrome's toolbar and paste the code in.

Three lights should go green.

| Light | Red means |
|---|---|
| Paired | The code was not pasted, or was pasted wrong. Copy it again. |
| PatchWork is listening | The app is not running, or is running as a different user. |
| Flow tab | Not an error before the first generation — a tab is opened when one is needed. |

Chrome will show "Developer mode extensions" warnings on startup. That is Chrome
telling the truth about how this was installed; it does not mean anything is
wrong.

### Updating

Download the new zip, unzip over the old folder, and press **Reload** on the
extension's card in `chrome://extensions`. A manually loaded extension does not
auto-update — that is the trade for not being in the Store.

## Where this is used

[PatchWork](https://patchwork-33m.pages.dev) is a node-based canvas for AI image
and video generation. The desktop app ships a copy of this extension too, so if
you already have the app you can install it from there instead — Settings →
Accounts has a button that reveals the folder.

## The pairing code

It is `port:token`, generated locally on first run and stored in PatchWork's data
folder. It never leaves your machine and there is no account behind it.

**Treat it as a credential.** Anything holding it can ask PatchWork for the saved
logins of your connected Google accounts. The bridge listens on `127.0.0.1` only
and refuses every request that does not carry the token — but any web page in any
browser can *reach* `127.0.0.1`, and CORS does not help, because it only stops a
page reading the reply and the request itself is the dangerous part. The token is
what actually stands between a hostile page and your cookies.

If you think it has leaked: delete `ext-bridge-token` from PatchWork's data
folder and restart the app. A new one is generated and you re-pair once.

## Permissions, and why each is here

| Permission | Why |
|---|---|
| `cookies` | Read the `labs.google` session cookie. It is `httpOnly`; nothing else can. |
| `tabs`, `scripting` | Find or open a `labs.google` tab and mint the token in it. |
| `alarms` | Wake the service worker. Chrome stops an idle MV3 worker within seconds, which would end the poll. |
| `storage` | Remember the pairing code and this install's id. |
| `127.0.0.1`, `localhost` | Talk to PatchWork. The extension is the client; the app never dials out. |

No remote host permissions beyond `labs.google` and `*.google.com`, no analytics,
and no network traffic to anywhere except Google and your own machine.
