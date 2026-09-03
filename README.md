# PatchWork Browser Auth

An optional Chrome extension for [PatchWork](https://patchwork-33m.pages.dev).
PatchWork generates perfectly well without it.

## What it does

**Two** things, both of which need a real browser:

1. **Verifies your generation requests.** Google asks PatchWork to prove a real
   browser is behind each Flow generation. This does that from a tab in the
   browser you actually use, rather than from a window the app opens on its own —
   which Google is more likely to accept, particularly for video.
2. **Connects a Google account in one click.** If you are already signed in to
   Google here, PatchWork can take that login instead of making you sign in a
   second time in a window it launched.

It does **not** run your generations. PatchWork makes those itself, and your
accounts keep working exactly as they did.

**No account or sign-in is needed for the first one.** Verification carries no
identity — one tab covers every account you have connected, signed in or not.
Only the second thing needs the browser signed in, and only when you press it.

## Installing it

There is no Chrome Web Store listing, and that is deliberate rather than pending.
This extension reads a login from your browser and hands it to a program on your
own machine — the kind of thing Store review rejects, and the kind of thing you
should want to read the source of before running. So it installs the manual way,
from source you can see.

1. Download the latest `patchwork-browser-auth-*.zip` from
   [Releases](../../releases) and unzip it. (Or clone this repo — same files.)
   If you have the PatchWork desktop app, it ships a copy too: **Settings →
   Accounts → Show me the folder**.
2. Open `chrome://extensions` and turn on **Developer mode**, top right.
3. Click **Load unpacked** and choose the folder — the one with `manifest.json`
   directly inside it.
4. In PatchWork: **Settings → Accounts → Copy pairing code**.
5. Click the extension's icon in Chrome's toolbar and paste the code in.

Three lights should go green.

| Light | If it is red |
|---|---|
| Paired | The code was not pasted, or was pasted wrong. Copy it again. |
| PatchWork is listening | The app is not running, or is running as a different user. |
| Flow tab | Not an error before your first generation — a Flow tab opens when one is needed. |

The verification runs in a **Flow** tab specifically (`labs.google/fx/tools/flow`),
because only the Flow pages load Google's verification script — the plain
`labs.google` home page does not. You do not have to open one: if none is present
when a generation needs it, the extension opens one in the background. If you keep
one open, keep it on the Flow tool page.

Chrome will warn about developer-mode extensions on startup. That is Chrome
describing how this was installed; nothing is wrong.

## Using it

Once the lights are green there is nothing to do — generations verify through
this browser automatically.

To connect a Google account, press **Connect the account in my browser** in
PatchWork's Accounts settings. It takes whichever Google account this browser is
signed in to.

To add a **second** account: press **Sign the browser out**, sign in to the other
Google account at [labs.google](https://labs.google), then connect again.
Accounts you already connected keep working — PatchWork holds its own copy of
their login.

Connecting the same account twice refreshes it rather than adding a duplicate,
which also makes it the fix if an account ever shows as signed out.

## The pairing code

Generated locally by PatchWork and stored on your machine. It never leaves it,
and there is no account behind it.

**Treat it as a password.** Anything holding it can ask PatchWork for the logins
of your connected accounts. If you think it has leaked, delete `ext-bridge-token`
from PatchWork's data folder and restart the app — a new one is generated and you
pair once more.

## Permissions

| Permission | Why |
|---|---|
| `cookies` | Read the Google login you ask it to hand over. |
| `tabs`, `scripting` | Find or open a `labs.google` tab to verify a request in. |
| `alarms` | Keep the extension awake; Chrome stops idle ones quickly. |
| `storage` | Remember the pairing code and this install's id. |
| `127.0.0.1`, `localhost` | Talk to PatchWork on your own machine. |

No host permissions beyond `labs.google` and `*.google.com`. No analytics, and no
traffic anywhere except Google and your own machine.

## Updating

Download the new zip, unzip over the old folder, and press **Reload** on the
extension's card in `chrome://extensions`. A manually loaded extension does not
auto-update — that is the trade for not being in the Store.

## Licence

MIT. See [LICENSE](LICENSE).
