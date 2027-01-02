# Client end-to-end tests

Playwright tests that drive a production build of the client against the real server and a real
Postgres, from the database all the way to the UI.

Each run:

1. drops and recreates the e2e database (`accounter_e2e` by default), migrates it to the latest
   migration and seeds it (`seed-database.ts`, data in `data.ts`);
2. starts the server (`packages/server/dist`) against it, with dev auth (`ALLOW_DEV_AUTH=1`) and
   signing in both on;
3. builds the client twice and serves both with `vite preview`: into `dist-e2e` (`dist-e2e-<port>`
   for a non-default `E2E_SERVER_PORT`) under dev auth, as the seeded user, and into the same name
   with `-sessions` without it, as a build that signs people in;
4. runs `*.e2e.ts` in Chromium.

Two of the files are there for changes that touch every screen, such as a shared hook or a
dependency upgrade: `screens.e2e.ts` opens each address of the app and each tab on it, and
`saves.e2e.ts` saves through the app's own forms. Add a new address to `SCREENS` in the first.

`sign-in.e2e.ts`, `backup.e2e.ts` and `files.e2e.ts` use the second build. They sign in as people
do: by a link from an email, which the server prints instead of sending (`EMAIL_PROVIDER=console`,
into `test-results/e2e-server.log`), and with a passkey held by a device that Chrome plays. All
other tests run under dev auth.

Nothing is issued or stored for real. The server loads `green-invoice/register.ts` first, which
keeps uploaded files in its memory and sends every call to Green Invoice to a stand-in.
`issue-documents.e2e.ts` runs the stand-in (`green-invoice/stand-in.ts`) and counts what each client
got. In the other files nobody answers, so a call to Green Invoice fails.

`vite preview` sends the security headers of the deployed site (`security-headers.ts`).
`screens.e2e.ts` and `sign-in.e2e.ts` fail when those block something a page needs.

Nothing reads the root `.env` (which may point at production): the database comes from `E2E_*`
variables or local defaults, it must be local (`assertLocalDatabaseOnly`: `ALLOW_REMOTE_DB` does not
apply), and its name must end in `_e2e`, since the seed drops it.

## Running locally

Prerequisites: a local Postgres (by default `localhost:5432`, user and password `postgres`), and the
Chromium Playwright uses (`yarn workspace @accounter/client playwright install chromium`).

Generate and build once, and again after changing the server (any migrated local database works for
codegen; never the root `.env` one):

```bash
POSTGRES_HOST=localhost POSTGRES_PORT=5432 POSTGRES_USER=postgres POSTGRES_PASSWORD=postgres POSTGRES_DB=accounter_test POSTGRES_SSL=0 yarn generate
```

```bash
yarn build:tools && yarn workspace @accounter/server build
```

Then run the suite:

```bash
yarn test:e2e
```

Ports 4000 (server), 4001 (the Green Invoice stand-in), 4183 and 4184 (the two clients) must be
free: nothing that already runs is reused, so a dev server pointed at another database can't be
picked up by mistake.

### Beside a dev server

When something already holds 4000 (your own `yarn server:dev`, say), move the suite to other ports:

```bash
E2E_SERVER_PORT=4100 E2E_CLIENT_PORT=4283 yarn test:e2e
```

`E2E_SERVER_PORT` is passed to the server as `SERVER_PORT` and into both client builds as their
GraphQL URL. The stand-in for Green Invoice takes the port above it, or `E2E_GREEN_INVOICE_PORT`.
The client that signs people in is served one port above `E2E_CLIENT_PORT`. The clients are built
into `dist-e2e-<port>` and `dist-e2e-<port>-sessions` for any port but 4000, because the API URL is
inlined into the bundle: `E2E_SKIP_CLIENT_BUILD=1` therefore never serves a build aimed at another
server. Pick ports outside the ones `yarn stack` hands out (servers on 4010–4090, clients on
3011–3091), the benchmark previews (4191, 4192) and the default ones; 4100 and 4283 (with 4284) are
clear of all of them. The suite does not take its ports from `yarn stack`: a stack's ports belong to
its running server and client, and the suite always starts its own on a database of its own.

Useful while iterating:

- `E2E_SKIP_CLIENT_BUILD=1` serves the last builds for the same server port instead of building
  again (rebuild after changing the client).
- `yarn test:e2e -g "back and forward"` runs matching tests; `--headed` or `--ui` shows the browser.
- `E2E_POSTGRES_HOST`, `E2E_POSTGRES_PORT`, `E2E_POSTGRES_USER`, `E2E_POSTGRES_PASSWORD`,
  `E2E_POSTGRES_DB` point at another local database; `E2E_SERVER_PORT` and `E2E_CLIENT_PORT` move
  the server and the client.

## Landing page screenshots

The pictures of the app on the landing page (`public/screenshots/`) are taken by a script that
reuses this setup: a database of its own (`accounter_screenshots_e2e`), the built server and a
production build of the client under dev auth, on ports of its own (4090 and 4193), so it runs
beside the tests or a dev server.

```sh
yarn workspace @accounter/client screenshots
```

It seeds the demo company (`packages/server/src/demo-fixtures/company`, a year of invented books),
has the server generate the ledger of every charge, and saves four screens in English and Hebrew,
light and dark, at the two widths the page uses. The run fails if a charge that is meant to be
complete has no balanced ledger, if a screen throws or shows an error, and it refuses any request
that leaves the machine. `--skip-build` reuses the last client build and `--only=he` takes one
language. The prerequisites are the ones above; `SCREENSHOTS_BROWSER` names another Chromium when
Playwright's own is not installed.

Take them again after a change to one of the four screens, to the app's header, or to the demo
company, and commit the files. `src/components/landing/landing-screens.ts` holds what the script and
the page agree on (the screens, the window and the file names), and the landing page test fails when
a file the page asks for is missing or heavier than its budget.

## Writing tests

- Name the rows a test expects through `data.ts` (`firstWindows(ACME, 2)`), and wait for them with
  `expectCharges`.
- The list loads a window of 30 charges at a time. `scrollToEnd` brings its end into view, which is
  what loads the next one.
- Count the list's requests with `trackChargesList`, and call `settle` before asserting a request
  was _not_ sent (it waits for GraphQL traffic to stay quiet for 500 ms, so it needs
  `trackChargesList`).
- The database is seeded once per run. A test that writes must only touch its own data (as the merge
  test does with the `MERGEABLE` group, and the row-edit tests with `EDITABLE`), and should not be
  retried (`test.describe.configure({ retries: 0 })`): a retry starts from the changed data.
- Count the operations an edit sends with `trackOperations` (every GraphQL operation, by name).
- A charge can be deleted only while nothing is linked to it. List the ones a test deletes under the
  group's `empty`: they are seeded without a transaction, so a date filter leaves them out.
- Each test that signs in by email has an address of its own (`MEMBERS` in `data.ts`): the server
  sends one address only a few links in a quarter of an hour.
- `startHoldingProxy` holds a deferred (`@defer`) response after its first part, for tests that
  depend on what the user does while it streams.

## Load benchmark

`e2e/bench/all-charges-bench.ts` measures how fast All Charges loads, and compares builds of the
client. It loads the screen in a fresh browser context once per build per round, alternating the
order, and reports the median of each metric:

- first rows: the first row of charges is on screen;
- settled: no GraphQL request has been in flight for a second (the deferred row fields and every
  lookup the screen makes are in), timed by the screen's last answer. The header's and sidebar's own
  reads (counts and badges), which the app sends only once the page has loaded, are counted as
  requests but do not move it;
- blocking time: main-thread time beyond 50 ms per task until then;
- next window on scroll: scrolling to the end of the list until more rows show;
- GraphQL requests, DOM nodes and JS heap. The timings are compared statistically (below); the
  request count fails a comparison only when every load of one build sent more requests than every
  load of the other, since the same build sends the same requests.

It reads the page only through what every version of the screen has (table rows and the "Showing N
of M charges" line), so an older build can run against a newer server.

`--path` loads another screen that shows a table, such as a tab of the business page. `{business}`
in the path stands for the id of the seeded business `--business` names, and `--name` titles the
table:

```bash
yarn workspace @accounter/client bench:all-charges --target base=http://localhost:4191 --target head=http://localhost:4192 --compare base,head --name 'Business page, Charges tab' --business 'Globex Media' --path '/businesses/{business}?tab=charges'
```

On every pull request that touches the client, `.github/workflows/client-bench.yml` builds the
client from the pull request and from its base (`e2e/bench/build-client.sh`), serves both against
one server and the e2e database, and runs 10 rounds with the CPU slowed 4×: All Charges, and the
business page landing on its Charges tab and on its Transactions tab. Each page runs in a job of its
own, on its own runner, so the three run at the same time without timing on one machine. Each page's
table lands in its job's summary. A gated metric (the first four) is slower when its median is
slower by more than 15% and 50 ms, and a one-sided Mann-Whitney test over every run says the
difference is unlikely to be noise (p < 0.05). What a pass finds slower is measured again, with 10
more rounds, and the job fails only when the second pass finds it slower too: its summary then has
both tables. A metric the second pass clears is marked ⚠️ and passes. A job also fails when the pull
request's build sent more GraphQL requests on every load.

One pass is not enough because blocking time is noisy: two identical builds' medians land 15% apart
often enough that one pass failed about 2.7% of pull requests with nothing to find, and two passes
that must agree fail about 0.05%. The measurements are next to `SIGNIFICANCE` in the script. A job
that fails has therefore measured the regression twice; re-running it is not the way to get it
green.

The All Charges job also compares the two builds' first download: what `index.html` loads before any
screen (its module script, the modules it preloads and its stylesheets), gzipped
(`e2e/bench/bundle-size.ts`). It fails when the pull request's is larger by more than 10 KB and 3%.
A static import in a layout or the router lands there, and every screen waits for it. The base build
is made once per commit on main, by the workflow's `base-client` job, and cached under that commit:
a pull request based on it restores it, and builds it only when it is not there yet. The base build
runs against the pull request's server, so a pull request that removes a field the base client still
queries fails the benchmark too; that is expected, and the job's other results still say whether the
screen got slower.

The benchmark does not use `E2E_SERVER_PORT`: it takes the URLs of the previews you pass as targets,
and the server port is whatever you inlined into each build with `GRAPHQL_URL`. To compare two
builds locally, build each with dev auth against the same server, serve each with `vite preview`
from its own checkout (Vite allows one preview per project folder), and pass them as targets:

```bash
ALLOW_DEV_AUTH=1 DEV_AUTH_USER_ID=00000000-0000-4000-8000-00000000e2e1 GRAPHQL_URL=http://localhost:4000/graphql yarn workspace @accounter/client vite build --outDir dist-bench
```

```bash
yarn workspace @accounter/client vite preview --outDir dist-bench --port 4192 --strictPort
```

```bash
yarn workspace @accounter/client bench:all-charges --target base=http://localhost:4191 --target head=http://localhost:4192 --compare base,head --cpu-throttle 4 --filter '{"fromAnyDate":"2025-01-01","toAnyDate":"2025-12-31"}'
```

Without `--filter` (or `--path`) the screen opens its filters dialog and shows no rows. On a busy
machine, use more rounds (`--rounds 20`): the medians move by a hundred milliseconds or more when
other work competes for the CPU.
