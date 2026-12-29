# Ledger replay

Shows what a change to ledger generation or charge validation would do to every charge in a
database: you see it on all the history before the change ships, not only on the cases its tests
cover.

```sh
REPLAY_POSTGRES_PORT=5432 yarn ledger:replay --source accounter_prod_20261209_0900 \
  --base origin/main --head my-branch
```

It runs each version of the code over every charge of the source and compares what they make of
them. The report opens in a browser: `report.html` in the output folder.

For what a change does to the tax reports built on those ledgers, see
[tax reports replay](taxes-replay.md).

> **A replay of a production copy holds real data.** Its output folder is outside the repo, and
> nothing in it (ids, amounts, names) goes into code, tests, PRs, issues or chat. See
> [Handling the data](prod-db-local-copy.md#handling-the-data). The one exception is `shapes.json`,
> which holds no ids, amounts or names. Read it before you take a test case from it.

## What it does

For each of the two refs (`--base`, default `origin/main`, and `--head`, default the checkout you
run it from):

1. Clones the source into `<source>_replay_base` (or `_head`) on the same Postgres server. The
   source itself is never written to.
2. Checks the ref out in a worktree under `~/accounter-backups/replay/checkouts/<commit>`, then
   installs, generates and builds the server there. This is cached by commit, so the first run of a
   commit takes a few minutes and later ones skip it.
3. Runs that ref's migrations on its clone.
4. Lifts the ledger lock on the clone, and makes a replay user (dev auth) an owner of every
   business.
5. Starts that build of the server on port 4000. The server connects as `accounter_replay`, a role
   the replay creates without `BYPASSRLS`, so row-level security applies as in production. It then
   regenerates every charge's ledger through `regenerateLedgerRecords`, the mutation behind the
   app's regenerate button, scoped to each owner in turn.
6. Reads every charge back as the app does:
   - the ledger's errors and balance;
   - the stored records;
   - what `validateCharge` reports missing (`validationData`);
   - which reasons the All Charges missing-info filter lists the charge under (`allCharges`).
7. Stops the server and drops the clone (`--keep-clones` keeps them, for a look in `psql`).

Only the GraphQL API and the database are used, never the server's code, so any commit whose API has
these fields can be replayed. Where a version's API has no missing-info filter, the comparison of
the two missing-info rules is skipped for it.

A charge that brings the server down is retried alone, and is reported as `crash` if it does so
again. The server is restarted each time, so the run goes on.

## The report

- **Summary**: how many charges show each kind of change: the ledger generates now or no longer
  does, it balances now or no longer does, records changed, missing info added or cleared, or only
  descriptions changed.
- **Drift**: how many charges have a stored ledger that differs from what the base generates today.
  Those differences come from earlier changes, not this one: such a charge changes on its next
  regeneration whichever version runs.
- **Effect on the books**: the net movement of each account in each year, where the two versions
  differ.
- **Changes in locked periods**: changed charges in a period that was locked in the source. They are
  in reports that were already filed.
- **Charges**: each kind of change with sample charges (`--samples`, default 40). Each sample shows
  both outcomes, the missing-info reasons that changed, and the records each version adds or
  removes. Charge ids link to the app (`--app-url`).
- **Charge page vs. list filter**: in each version, the charges whose `validateCharge` result and
  All Charges missing-info filter disagree. The rule is written twice, in TypeScript and in SQL, and
  this checks the two copies against each other on every charge.
- **Shapes, for test cases**: the changed charges grouped by what they are made of. A shape has the
  charge type, document types and currencies, transaction count and currencies, misc-expense count,
  date span and whether it was locked, with no ids, amounts or names. Each shape is a candidate unit
  test.

The output folder also holds:

- `summary.json` (counts only), `changes.json`, `parity.json` and `shapes.json`;
- the raw outcomes: `base.ndjson`, `head.ndjson`, `stored.ndjson` and `facts.ndjson`;
- each side's build and server log: `base.log` and `head.log`.

`yarn ledger:replay compare <output folder>` renders the report again from those files, without
running anything.

## Options

| Option              | Default                                     | What                                                                                    |
| ------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------- |
| `--source`          | (required)                                  | The local database to replay                                                            |
| `--base`            | `origin/main`                               | The version to compare against                                                          |
| `--head`            | `HEAD`                                      | The version under test                                                                  |
| `--owners`          | every owner in the source                   | Comma-separated owner (tenant) ids, to replay only those                                |
| `--out`             | `~/accounter-backups/replay/<time>`         | Where the report goes. Refused inside the repo                                          |
| `--app-url`         | `https://www.accounter.tax`                 | Where charge links in the report point                                                  |
| `--samples`         | `40`                                        | Sample charges shown per kind of change                                                 |
| `--keep-clones`     | off                                         | Keep the two clones after the run                                                       |
| `REPLAY_POSTGRES_*` | `localhost`, `5432`, `postgres`, `postgres` | The local server holding the source (`HOST`, `PORT`, `USER`, `PASSWORD`). Must be local |

The user must be able to create databases and roles: the replay creates the clones and the
`accounter_replay` role.

## Requirements

- A local copy of the data to replay: see [prod-db-local-copy.md](prod-db-local-copy.md). The host
  must be local. Nothing overrides that.
- Port 4000 free: the replay starts its own server there, so stop a dev server or the e2e suite
  first.
- Room for two clones of the source on the Postgres server, and for one worktree with `node_modules`
  per commit replayed.
- No other connections to the source while a clone is made: `CREATE DATABASE … TEMPLATE` needs it
  idle.

## Limits

- It replays the data as it is now under two versions of the code. It does not rebuild the data as
  it stood at an earlier date: Accounter keeps no history of edits to documents and transactions.
- Ledger lock is lifted on both sides, so locked charges are replayed too and reported in their own
  section. In the app they would keep their stored ledger.
- The replay's own code is that of the checkout you run it from, not of either ref, and it reads
  each clone as that clone's migrations left it. It knows where the admin context and the ledger
  lock are kept before and after they moved from `user_context` to `businesses_admin`, and lifts the
  lock in both tables while both exist. A checkout from before that move does not: run the replay
  from the newer of the two refs.
- Generation that calls outside services (exchange rates, for instance) sees what those services
  return today. The rate syncs are switched off, and rates already in the source are used as they
  are.

## Cleaning up

- Clones are dropped at the end of each side. One left behind by an interrupted run is named
  `<source>_replay_base` or `<source>_replay_head`, and the next run replaces it.
- Each checkout under `~/accounter-backups/replay/checkouts/` is a git worktree of the repo. Remove
  one with `git worktree remove ~/accounter-backups/replay/checkouts/<commit>`, or all of them with
  `rm -rf ~/accounter-backups/replay/checkouts && git worktree prune`.
- Delete a run's folder once you are done with it: it holds the source's data.
