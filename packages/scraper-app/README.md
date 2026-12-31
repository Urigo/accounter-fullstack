# Scraper App

A local web app that scrapes Israeli bank accounts, credit cards and Payoneer, and uploads the
transactions to your Accounter server.

## Prerequisites

- **Node.js** v26 (the version in the repo's `.node-version`)
- A running [Accounter](../../README.md) server, and a scraper API key for each business you upload
  to (see [Businesses](#businesses))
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
- **Create a new vault**: choose a master password, then enter the address of your Accounter server
  and the API key of the business to upload to. The app checks the key before it creates the vault;
  both can also be left for later. Then save the new vault file somewhere safe. You can skip that
  step, but the vault exists only in memory until you save it.

### Saving changes

Adding sources or businesses, choosing where accounts go, changing settings, and running a scrape
that discovers new accounts all change the vault in memory. When the session has changes that your
file does not, a banner at the top of every screen counts them. **Review changes** lists them, and
each one is tagged **New, not saved** or **Edited, not saved** where it is shown.

- **Save to <file>** overwrites the file you opened. This needs a Chromium-based browser (File
  System Access API). In other browsers the button reads **Download updated vault**: save the
  download over your old file, then click **I've replaced it** in the banner. The app can't tell
  whether a download was kept, so the changes count as unsaved until you confirm.
- **Download a copy** saves a copy and leaves your original file untouched.

The browser warns you if you try to leave the page with unsaved changes. Stopping the server
discards any unsaved changes.

One vault is open at a time, shared by every browser tab. Opening another vault means closing the
current one first (**Close vault** in the header menu), and the vault can't be closed while a scrape
is running. Tabs keep each other up to date, so a change or save made in one shows in the others.

> Upgrading from an earlier version? Your existing `.vault` file (in the directory you ran the app
> from) still works. Open it from the welcome screen. `VAULT_PATH` is no longer used.
>
> A vault from a version with a single API key opens as before: the key becomes the vault's first
> business, and every accepted account goes to it. After you save the vault with this version, don't
> go back to an older one with it: the older version finds no API key in it, and drops the
> businesses and where each account goes when it saves.

## The screens

| Screen         | What it is for                                                                       |
| -------------- | ------------------------------------------------------------------------------------ |
| **Run**        | Choose what to read, start a run, follow it, and see what it brought                 |
| **Sources**    | Your bank, card and Payoneer logins, and the business each of their accounts goes to |
| **Businesses** | The businesses in Accounter to upload to, and the address of the Accounter server    |
| **History**    | Earlier runs                                                                         |
| **Settings**   | How runs work, links into Accounter, and whether the history is kept in a file       |

The vault, with what it takes to save, copy or close it, is in the menu at the top right.

## Adding sources

A source is one login to a bank, a card company or Payoneer.

1. Go to **Sources** and click **Add a source**.
2. Choose the bank, card company or payment service.
3. Fill in its login, and a nickname if you have more than one login there.
4. Click **Add source**. Its accounts are listed under it once it has run.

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
- The first run finds the Payoneer account (by its account holder ID) and asks where it goes, like
  the banks' accounts (see [Where each account goes](#where-each-account-goes)). In Accounter, set
  the account up as a `BANK_ACCOUNT` financial account whose number is that ID, and set the Payoneer
  business in the admin context (`payoneerBusinessId`).
- Only completed activity is uploaded; an item still in progress is left for a later run. Re-running
  a range skips the items already uploaded.

## Businesses

One vault can upload to several Accounter businesses, for example a company's and its owner's. Add
each one in **Businesses** with its own API key. A key belongs to a single business, so create it
while working in that business: in Accounter, under **Access Management → API Keys**, with the
`scraper` role. The app checks the key and takes the business's name from Accounter. All the
businesses are on one Accounter server, whose address is on the same screen.

When a key expires or is revoked, replace it there: the business's accounts stay as they are.
Removing a business from the vault changes nothing in Accounter; the accounts that went to it ask
where they go on the next run.

### Where each account goes

A login often reads several accounts. In **Sources**, choose for each one the business it is
uploaded to, or **Don’t scrape it**. One run then uploads each account to its own business, with one
login and one OTP. The account also has to be set up in that business in Accounter.

A run never guesses. When it finds an account you haven't decided about, it pauses that source with
**Needs accounts** before anything of that account is uploaded. Choose right there where it goes,
then click **Check again** and the run carries on. A choice you change while a source is being
uploaded counts from the next run, so one source's data is never split between two businesses.

An account is known by its number: a card by its company and last four digits. Two cards of one
company that end in the same digits share one entry, and so one business.

## Running a scrape

1. On the **Run** screen, untick the sources you want to leave out (all are ticked at first).
2. Set what to read: the last months, starting from the number in **Settings**, or the days between
   two dates. There is no cap here: a source whose bank serves less history reads as far back as it
   can, and says from which date it read (`src/shared/source-history.ts` lists those limits).
   Poalim's shekel statement is read a few months at a time, because the bank cuts a long answer
   without saying so. Days that could not be read, or not in full, are named in a warning.
3. Click **Run**. Each source shows what it is doing. You can look at the other screens meanwhile:
   the run goes on, and the title of the browser tab says when it needs you.
4. When Poalim sends a one-time code, a dialog asks for it, on whichever screen you are. **Not now**
   puts it off; the source then has a button to enter it. A Payoneer source opens a browser window
   for its verification code instead (see [Payoneer](#payoneer)).
5. If the bank restated data Accounter already has, the source pauses with **Needs review**. This
   covers Otsar HaHayal card deals with a new date, name or notes, and Poalim securities whose price
   history the bank rewrote, as it does after a split. Untick what should stay as it is, then click
   **Update**. An entry left out, or left unanswered for 15 minutes, is offered again on the next
   scrape.
6. When the run ends, a summary says how many new transactions each business got, and each source
   lists what it brought:
   - **New transactions**, the latest first, each with a link to its charge. The links need the
     address of the Accounter web app in **Settings**.
   - **Changed by the bank**: rows Accounter already had that the bank now sends with other values.
     A value date that changed after its ledger was made comes first; the rest are grouped by what
     changed.
   - **Warnings**. One about something left out says it was NOT uploaded.
   - **Steps**: how each account and kind of data went.

The counts are of transactions. Two kinds of rows are stored without being one, and are listed
apart: the lines a card company adds to sum up a day or a bill (`TOTAL FOR DATE`), and securities
that are new on an account's list.

A source that failed can be run again on its own. What it uploaded before it failed is in Accounter
and is counted in the summary.

### Isracard and Amex

These sites answer one month at a time, with every card of the login in it:

- When a card has something in a month that the app doesn't recognise, that card's transactions of
  the month are left out and a warning names what it was. The login's other cards still upload.
- After about a hundred months in a row, the site refuses more requests for a while (HTTP 429). The
  source then stops, keeps what it read, and says which months are left. Wait about ten minutes and
  run those months again.

### Poalim securities

Turn on **Read securities** for a Poalim source to also read its securities. Each account then gets
these extra steps:

- **Securities**: the bank's reference data;
- **Holdings**: the bank's own list of holdings;
- **Trades**: executions.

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
Everything else (bank credentials, the Accounter server URL and the API keys) is configured in the
app and kept in the encrypted vault, not in the environment.

`dev:ui` runs Vite, which does load `.env` files from this package on its own and exposes any
`VITE_`-prefixed variable to the browser bundle. The UI reads none, and `vite.config.ts` takes
`PORT` from the shell, not from those files. Never put a secret in a `VITE_` variable.

| Variable | Default | Read by                       | Description                                                                                                                                                                                |
| -------- | ------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PORT`   | `4001`  | server, `vite.config.ts`      | HTTP port the Fastify server listens on. `dev:ui` proxies `/api` and `/ws` to the same port, so set it for both when you change it.                                                        |
| `DEBUG`  | unset   | playwright (via the scrapers) | Library debug output: `DEBUG=pw:api` logs every Playwright call, `DEBUG=pw:protocol` every browser protocol message. Local troubleshooting only: it can include page data and credentials. |

Test-only: `src/server/__tests__/graphql-client.integration.test.ts` reads `ACCOUNTER_SERVER_URL`
(default `http://localhost:4000/graphql`) and `SCRAPER_API_KEY` from the shell, or from a `.env` it
loads relative to the directory vitest runs in (the repo root's `.env` for a normal run).

## Run history

The **History** screen lists the runs of the current session. To keep them between sessions, turn on
**Keep the history in a file** in **Settings**. Runs are then appended to the file named there
(`./history.json` unless you change it), along with the runs already made this session. The setting
is off by default, and nothing is written while it is off.

## Vault backup

Your vault file is the only copy of your credentials. Keep a backup (**Download a copy** in the
vault menu at the top right). If it is lost, you will need to re-enter every credential.

## Working on the UI

The UI is built from the web client's own components, so the two apps look and behave the same. They
are compiled from the client's source, not copied:

- `src/ui/components/accounter.ts` is the one file that imports them; everything else imports them
  from there. An edit to one of them in `packages/client` changes this app too.
- `src/ui/styles.css` imports the client's `src/styles/shared.css`: the Honeycomb tokens, their
  Tailwind names and the base styles. How to use them is in the
  [Honeycomb README](../client/src/styles/honeycomb/README.md).
- `src/ui/components/honeycomb.tsx` has the parts of Hive's design system that the client has no
  component for, such as the status dot, the banner and the steps of a run.

Tests that render a screen use the stand-ins in `src/ui/__tests__/helpers`: a vault behind a fake
API, and a socket that sends what the test tells it to.
