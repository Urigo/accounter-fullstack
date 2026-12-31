# Scraper App

A local web app that scrapes Israeli bank accounts, credit cards and Payoneer, and uploads the
transactions to your Accounter server.

## Prerequisites

- **Node.js** v26 (the version in the repo's `.node-version`)
- A running [Accounter](../../README.md) server with a scraper API key configured
- Yarn Berry (v4) — the repo uses Yarn workspaces
- **Playwright's Chromium**, which every scraper runs on. Install it once per machine and after
  every Playwright upgrade:

  ```bash
  yarn workspace @accounter/modern-poalim-scraper playwright install chromium
  ```

  On Linux and in Docker use `--with-deps chromium` instead, which also installs the system
  libraries the browser needs. The command runs through the scraper package because `scraper-app`
  does not depend on `playwright` directly. Do not use `--only-shell`: the scrapers launch the full
  Chromium build (`channel: 'chromium'`), not the headless shell.

## How to start

### Development mode

Run the Fastify server (serves the UI and handles scraping):

```bash
yarn scraper:dev
```

Then open [http://localhost:4001](http://localhost:4001) in your browser.

`scraper:dev` builds the UI first and rebuilds it whenever its code changes, so the page always
shows the UI of the code you have checked out: reload it to see a change. For hot reload while
working on the UI, also run Vite's dev server, which forwards `/api` and `/ws` to the server on port
4001:

```bash
yarn workspace @accounter/scraper-app dev:ui
```

> The default port is `4001`. Override it with the `PORT` environment variable (see below).

### Build for production

```bash
yarn workspace @accounter/scraper-app build
```

This produces:

- `dist/server/` — compiled Fastify server (run with `node dist/server/index.js`)
- `dist/ui/` — compiled React SPA (served statically by the server)

To run the production build:

```bash
node packages/scraper-app/dist/server/index.js
```

## Your vault file

All credentials and settings live in one encrypted **vault file** that you keep. The app never
writes it to disk: when you open it, the server decrypts it in memory for the session only.

When you open the app you choose one of two paths:

- **Open my vault**: pick (or drag in) your vault file, then unlock it with its master password.
- **Create a new vault**: choose a master password and enter your Accounter server URL and scraper
  API key. Then save the new vault file somewhere safe. You can skip that step, but the vault exists
  only in memory until you save it.

### Saving changes

Adding credentials, classifying accounts, changing settings, and running a scrape that discovers new
accounts all change the vault in memory. When the session has changes that your file does not, a
banner at the top of every screen counts them. Expand it to see what changed, and rows that changed
get a `New` / `Edited` tag in Config.

- **Save to <file>** overwrites the file you opened. This needs a Chromium-based browser (File
  System Access API). In other browsers the button reads **Download updated vault**: save the
  download over your old file, then click **I've replaced it** in the banner. The app can't tell
  whether a download was kept, so the changes count as unsaved until you confirm.
- **Download copy** saves a copy and leaves your original file untouched.

The browser warns you if you try to leave the page with unsaved changes. Stopping the server
discards any unsaved changes.

One vault is open at a time, shared by every browser tab. Opening another vault means closing the
current one first (**Close vault** in the header menu), and the vault can't be closed while a scrape
is running. Tabs keep each other up to date, so a change or save made in one shows in the others.

> Upgrading from an earlier version? Your existing `.vault` file (in the directory you ran the app
> from) still works. Open it from the welcome screen. `VAULT_PATH` is no longer used.

## Adding bank sources

1. Go to **Config → Credentials**.
2. Select a source type from the dropdown and click **Add source**.
3. Fill in the credentials form for your bank (username/password, OTP seed, etc.).
4. Click **Save**. The source appears in the list.

Sources: Bank Hapoalim, Discount, Isracard, Amex, Cal, Max, Otsar HaHayal, Bank Leumi and Payoneer.
Credit cards of Otsar HaHayal and Leumi are found through the bank source, not added on their own.

### Payoneer

Add a **Payoneer** source with the account's sign-in email and password. Payoneer has no API for
account holders, so a run signs in to the Payoneer web app and reads its activity the way the app
does:

- A Payoneer run always opens a browser window, even with **Show browser** off. The email and
  password are filled in; complete the checks Payoneer asks for in that window (a code by WhatsApp
  or SMS, a picture check, an email confirmation). The run waits up to 15 minutes for the sign-in.
- **Browser profile folder** (optional): a folder where the run keeps its browser profile between
  runs, so Payoneer can recognise the computer and skip most of those checks next time. It holds the
  Payoneer session and, unlike the vault, is not encrypted, so pick a private folder. Empty means a
  blank browser, and every check, on every run.
  - Give a full path: one starting with `/`, or with `~/` for your home folder (for example
    `~/.accounter/payoneer-profile`). A path without its leading `/` would be created inside the
    folder the app runs from, so it is refused, and so is any folder inside the app's own code
    checkout. The folder is saved as the full path, with `~` expanded.
  - A vault saved before this check can still hold such a folder: the run then stops before opening
    the browser and says so. Edit the source to fix it. Emptying the field removes the folder
    setting.
- The first run discovers the Payoneer account (by its account holder ID) for you to accept or
  ignore in **Config → Accounts**, like the banks' accounts. In Accounter, set the account up as a
  `BANK_ACCOUNT` financial account whose number is that ID, and set the Payoneer business in the
  admin context (`payoneerBusinessId`).
- Only completed activity is uploaded; an item still in progress is left for a later run. Re-running
  a range skips the items already uploaded.

## Running a scrape

1. Go to the **Run** tab.
2. Select the sources you want to scrape (all are selected by default).
3. Set the date range — either "Last N months" (it starts from the default in **Settings**) or a
   custom from/to range. There is no cap here: a source whose bank serves less history reads as far
   back as it can, and its task says from which date it read (`src/shared/source-history.ts` lists
   those limits).
4. Click **Run**. The scraper runs in the background; task rows show live status.
5. If a Poalim account requires an OTP, a dialog will appear — enter the code and submit. A Payoneer
   source opens a browser window for its verification code instead (see [Payoneer](#payoneer)).
6. If the bank restated data Accounter already has, the task pauses with **Needs review**. This
   covers Otsar HaHayal card deals with a new date, name or notes, and Poalim securities whose price
   history the bank rewrote, as it does after a split. Choose **Update** or **Skip** for each entry,
   then **Apply**. A skipped entry, or one left unanswered for 15 minutes, is offered again on the
   next scrape.
7. When the run completes, a summary shows total new / skipped transactions. Warnings stay listed
   under each task; one about something left out says it was NOT uploaded.

### Poalim securities

Turn on **Fetch securities portfolio** for a Poalim source to also read its securities. Each account
then gets these extra cells:

- **Securities**: the bank's reference data;
- **Sec. txns**: executions;
- **Holdings**: the bank's own list of holdings.

After the accounts, a **security prices** step asks Accounter which securities to price. It fetches
their daily closes from the bank's trading app, or the last known price for securities with no
market history (bonds, non-traded funds), and uploads them. The browser stays open until this step
ends.

A change in the bank's responses is reported as a warning, and whatever is still readable uploads. A
step with nothing usable is skipped with a warning, and the rest of the scrape goes on. One
exception: if a holding lacks a field Accounter stores, or has one of another type, that account's
holdings are not uploaded at all until the app is updated, so that a stored value is never
overwritten with nothing.

## Environment variables

The app has no `.env` file: the server loads none, so set variables in the shell that starts it.
Everything else (bank credentials, the Accounter server URL and its API key) is configured in the
app and kept in the encrypted vault, not in the environment.

`dev:ui` runs Vite, which does load `.env` files from this package on its own and exposes any
`VITE_`-prefixed variable to the browser bundle. The UI reads none, and `vite.config.ts` takes
`PORT` from the shell, not from those files. Never put a secret in a `VITE_` variable.

| Variable        | Default     | Read by                       | Description                                                                                                                                                                                                     |
| --------------- | ----------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`          | `4001`      | server, `vite.config.ts`      | HTTP port the Fastify server listens on. `dev:ui` proxies `/api` and `/ws` to the same port, so set it for both when you change it.                                                                             |
| `HOST`          | `127.0.0.1` | server                        | Network interface to listen on. Keep the default unless you deliberately need another machine to reach the app (see [Network exposure](#network-exposure)).                                                     |
| `ALLOWED_HOSTS` | unset       | server                        | Comma-separated hostnames (no scheme; ports are ignored) accepted in `Host`/`Origin` in addition to loopback and a specific non-wildcard `HOST`. Needed when `HOST=0.0.0.0` or `::` exposes the app on the LAN. |
| `DEBUG`         | unset       | playwright (via the scrapers) | Library debug output: `DEBUG=pw:api` logs every Playwright call, `DEBUG=pw:protocol` every browser protocol message. Local troubleshooting only: it can include page data and credentials.                      |

## Network exposure

The app holds decrypted bank credentials in memory while a vault is open, so it is locked down by
default:

- The server listens only on loopback (`127.0.0.1`). Reach it at
  [http://localhost:4001](http://localhost:4001); another device on your network cannot connect.
- Requests whose `Host` is not loopback (or explicitly listed in `ALLOWED_HOSTS`) are refused with
  `403`, which stops DNS rebinding from a page on another site. Requests with an `Origin` from a
  foreign site are refused too, including WebSocket upgrades.
- Every `/api/*` route except `GET /api/token` requires the per-process token in the
  `X-Scraper-Token` header, and `/ws` requires it as the first message on the socket. The UI reads
  the token same-origin from `GET /api/token`; no CORS headers are sent, so other web pages cannot
  read it. This blocks cross-site request forgery and cross-site WebSocket hijacking, including from
  another local dev server on a different port. `/healthz` stays open for probes.

To listen on another interface, opt in explicitly:

```bash
HOST=0.0.0.0 ALLOWED_HOSTS=scraper.lan,192.168.1.20 node packages/scraper-app/dist/server/index.js
```

> **Do not expose this app to untrusted networks.** The token protects against browser-based
> attacks; it is not user authentication. Anyone who can connect to the port and send an allowed
> `Host` header can call `GET /api/token` and read the decrypted vault while it is open. Put a
> TLS-terminating reverse proxy with authentication in front of it, or keep it on loopback and use a
> tunnel/VPN, if it must be reached remotely. On a wildcard bind (`0.0.0.0` or `::`) the LAN address
> you browse to has to be named in `ALLOWED_HOSTS`; loopback names keep working.

Test-only: `src/server/__tests__/graphql-client.integration.test.ts` reads `ACCOUNTER_SERVER_URL`
(default `http://localhost:4000/graphql`) and `SCRAPER_API_KEY` from the shell, or from a `.env` it
loads relative to the directory vitest runs in (the repo root's `.env` for a normal run).

## Run history

The **History** tab lists the runs from the current session. To keep history between sessions, turn
on **Save run history to a file** in **Config → Settings**. Runs are then appended to the history
file path set there (default `./history.json`), along with the runs already made this session. The
setting is off by default, and nothing is written while it is off.

## Vault backup

Your vault file is the only copy of your credentials. Keep a backup (**Download copy** in the vault
menu at the top right). If it is lost, you will need to re-enter every credential.
