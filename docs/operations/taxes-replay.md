# Tax reports replay

Shows which figures of the tax reports a change would move, for which business and period, before it
is merged: every report is produced by the base and by the head over the same data, and the two
outputs are compared line by line.

```sh
REPLAY_POSTGRES_PORT=5432 yarn taxes:replay --source accounter_prod_20261209_0900 \
  --base origin/main --head my-branch
```

It prints a summary per business, report and period, and writes `report.html`, `report.txt` and
`diff.json` to the output folder. It is the counterpart of [ledger replay](ledger-replay.md), which
does the same for ledger generation, and it runs on the same machinery.

> **A replay of a production copy holds real data.** Its output folder is outside the repo, and
> nothing in it or in what the command prints (ids, amounts, names) goes into code, tests, PRs,
> issues or chat. See [Handling the data](prod-db-local-copy.md#handling-the-data).

## What it does

For each of the two refs (`--base`, default `origin/main`, and `--head`, default the checkout you
run it from):

1. Clones the source into `<source>_replay_base` (or `_head`) on the same Postgres server. The
   source itself is never written to.
2. Checks the ref out in a worktree under `~/accounter-backups/replay/checkouts/<commit>`, then
   installs, generates and builds the server there. This is cached by commit and shared with
   `yarn ledger:replay`: the first run of a commit takes a few minutes, later ones skip it.
3. Runs that ref's migrations on its clone.
4. Makes a replay user (dev auth) an owner of every business, and starts that build of the server on
   port 4000, connected as `accounter_replay_readonly`: a role that can only `SELECT`, through
   row-level security, and whose transactions in the clone are read-only.
5. Asks the server for every report below, for every business and period, through the GraphQL API,
   with the queries the app's own screens are built on.
6. Stops the server and drops the clone (`--keep-clones` keeps them).

Then the two sets of answers are compared.

### The same data on both sides

**Ledgers are left as stored.** Nothing is regenerated and no lock is lifted, so the two sides read
the same ledger records, documents and settings, and a difference comes from the report code. To see
what a change does to the ledgers themselves, run `yarn ledger:replay`: a change to ledger
generation shows nothing here until the ledgers are regenerated.

The one way the data can differ is a migration that only the head has: each side runs its own
migrations on its clone, so a head migration that rewrites data shows in the reports. That is part
of what the change does.

### Nothing is written

Only queries are sent, and the server's database role cannot write: no report snapshot is saved,
nothing is finalized or locked. Where a report's read path also stores something (the PCN874 query
keeps the first file of a month), the write is refused by Postgres and the report is returned
without it.

## Reports

Periods come from the data: each business is replayed from its first to its last month with a ledger
record or a document, within `--from-year` and `--to-year`.

| `--reports`            | Report                                  | Per   | What is compared                                                                                                          |
| ---------------------- | --------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------- |
| `vat`                  | VAT report (`vatReport`)                | month | Income and expense rows, the summary totals, incomplete documents with their reasons, and the charge lists (by charge id) |
| `pcn874`               | PCN874 file (`pcnFile`)                 | month | The file's lines                                                                                                          |
| `tax-report`           | Tax adjustment report (`taxReport`)     | year  | Every amount and rate, the warnings, and each commentary down to sort code and account                                    |
| `tax-document`         | Tax adjustment document                 | year  | The draft document's table rows, company and checks                                                                       |
| `profit-and-loss`      | Profit and loss (`profitAndLossReport`) | year  | Every section, down to sort code and account                                                                              |
| `form-6111`            | Form 6111 (`shaam6111`)                 | year  | The header, every line of the three parts by code, overrides, validation issues, and the file's lines                     |
| `form-1214`            | Form 1214 (`report1214`)                | year  | Every amount by code with its source, shareholders, validation errors and warnings, and the file's lines                  |
| `forms-1322`           | Forms 1322 and 1325 (`report1322`)      | year  | Each form's fields and the lines of its form 1325, the year's totals and the checks                                       |
| `form-1323`            | Form 1323 (`report1323`)                | year  | Every amount by field and country, the comparison with the foreign tax credit, and the checks                             |
| `form-1344`            | Form 1344 (`report1344`)                | year  | Every row of each column with what the books compute, what last year offers for row 1, and the issues                     |
| `depreciation`         | Depreciation report and form 1342       | year  | Categories, asset rows, summaries, and the form's header and rows                                                         |
| `financial-statements` | Financial statements, draft             | year  | Balance sheet, profit and loss and retained earnings rows, notes, footnotes and check results                             |
| `trial-balance`        | Trial balance                           | year  | Each account's opening balance, debit, credit, total and closing balance, with foreign currency sums                      |
| `uniform-format`       | Uniform format export (`uniformFormat`) | year  | The lines of `INI.TXT` and `BKMVDATA.TXT`, and the warnings                                                               |

Left out, on purpose:

- **Stored outputs**: final (signed) versions of the financial statements, of the tax adjustment
  document and of forms 1322, 1325 and 1323, saved report views and the stored first PCN874 file.
  They are data, the same on both sides, not something the code computes again.
- **Settings a person typed**: the form 1214 profile, the statements' and the document's texts and
  signatories.
- **Excel exports**: they render the reports above.
- **Forms 973 and 901א, the corporate tax ruling compliance report, the annual revenue report and
  the balance report**: not part of the VAT and annual filing set this was built for. A report is
  one entry in `scripts/taxes-replay/reports.ts`.

What is left out of each report: the formatted copy of each amount, and what differs between any two
runs (the day a PCN874 file was made, a uniform format file's random id and start time, the
"generated at" footer of form 1342).

## How reports are compared

As data, never as rendered text:

- Rows of a list are matched by what identifies them: a form line by its code, a VAT row by its
  document, an account by its id. An added row is one line of the report, and the rows after it are
  not reported as changed.
- Rows with no identity (validation issues, warnings) are compared as a set.
- A generated file is compared line by line when both versions have as many lines, and as a set of
  lines otherwise.
- Amounts closer than 0.000001 are the same amount.

Each report of each business and period ends in one of these:

| Status                          | Meaning                                                             | Counts as a difference |
| ------------------------------- | ------------------------------------------------------------------- | ---------------------- |
| `unchanged`                     | Both versions produced it, with the same content                    | no                     |
| `changed`                       | Both produced it; the lines that differ are listed with both values | yes                    |
| `fails on head`                 | The base produced it and the head returns an error                  | yes                    |
| `fails on base only`            | The base returns an error and the head produces it                  | yes                    |
| `fails on both, differently`    | Both return an error, and not the same one                          | yes                    |
| `fails on both, the same way`   | Both return the same error (a year with no tax rate, for instance)  | no                     |
| `only on head` / `only on base` | Only one version's API has the report                               | yes                    |
| `on neither`                    | Neither version's API has the report                                | no                     |

The two versions need not have the same API. Each query is cut down to what that version's schema
has before it is sent, so a report that exists on one side only is reported as such, and a field
only one side has is named once under the report (`fields only on head (not compared)`) instead of
failing the query.

## Output

The command prints the summary: per business and report, how many periods are unchanged, and for
each period that differs, its lines with the base value, the head value and the difference
(`--max-lines` per period, default 20). The output folder holds:

- `report.html`: the same, with every line;
- `report.txt`: what was printed;
- `diff.json`: every comparison with its status and differences, for a script to read, and
  `summary.json`, the counts alone;
- `base.json` and `head.json`: what each side returned;
- `base.log` and `head.log`: each side's build and server log.

`yarn taxes:replay compare <output folder>` renders the report again from those files, without
running anything.

With `--fail-on-diff` the command exits with 1 when anything differs (see the table above). It exits
with 2 when the replay itself could not run.

## Options

| Option              | Default                                     | What                                                                                    |
| ------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------- |
| `--source`          | (required)                                  | The local database to replay                                                            |
| `--base`            | `origin/main`                               | The version to compare against                                                          |
| `--head`            | `HEAD`                                      | The version under test                                                                  |
| `--owners`          | every owner in the source                   | Comma-separated owner (tenant) ids, to replay only those businesses                     |
| `--from-year`       | the first year with data                    | First year to replay                                                                    |
| `--to-year`         | the last year with data                     | Last year to replay                                                                     |
| `--reports`         | all of them                                 | Comma-separated report names, from the table above                                      |
| `--max-lines`       | `20`                                        | Lines printed per report and period (the files hold all of them)                        |
| `--fail-on-diff`    | off                                         | Exit with 1 when anything differs                                                       |
| `--out`             | `~/accounter-backups/replay/taxes/<time>`   | Where the output goes. Refused inside the repo                                          |
| `--keep-clones`     | off                                         | Keep the two clones after the run                                                       |
| `REPLAY_POSTGRES_*` | `localhost`, `5432`, `postgres`, `postgres` | The local server holding the source (`HOST`, `PORT`, `USER`, `PASSWORD`). Must be local |

The user must be able to create databases and roles: the replay creates the clones and the
`accounter_replay_readonly` role.

## Requirements

The same as [ledger replay](ledger-replay.md#requirements): a local copy of the data
([prod-db-local-copy.md](prod-db-local-copy.md)) on a local host, which nothing overrides; port 4000
free; room for two clones and one worktree per commit; and no other connection to the source while a
clone is made.

`origin/main` is whatever your last fetch left it at: run `git fetch origin main` first.

## Limits

- An error the server does not spell out reaches the replay as `Unexpected error.`. The cause is in
  that side's log (`base.log`, `head.log`). Two different causes behind that same message read as
  `fails on both, the same way`. The uniform format export spells its refusals out: each names the
  accounts, charges or settings to fix, so those lines hold real names and ids like the rest of the
  output.
- Reports that depend on the day they are made are made on the same day by both sides, minutes
  apart. A replay that runs across midnight can show a difference that is only the date.
- A year with nothing set up for it (no tax rate, no financial statements settings) fails or comes
  back empty on both sides, and says so. That is the data, not the change.
- The replay's own code is that of the checkout you run it from, not of either ref. It reads each
  clone as that clone's migrations left it; see the same limit in
  [ledger replay](ledger-replay.md#limits).
- A uniform format file numbers its records, so one added journal entry changes the lines after it.

## Cleaning up

As for [ledger replay](ledger-replay.md#cleaning-up): clones are dropped at the end of each side
(one left by an interrupted run is replaced by the next), checkouts are git worktrees under
`~/accounter-backups/replay/checkouts/`, and a run's folder holds the source's data, so delete it
when you are done.
