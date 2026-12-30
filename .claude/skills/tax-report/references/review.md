# Reviewing a report

## 1. Collect

For code on `main`, review the whole form. For a branch or PR, review the form as it will be after
the merge, and say which findings the change adds and which were there before.

```bash
F=1344 # the form number
git fetch origin main
git grep -il "$F" origin/main -- packages scripts docs .changeset .oxlintrc.json ':!*/he/*.json' ':!*/server-he/*.json'
git grep -n -i "$F" origin/main -- scripts/taxes-replay packages/client/e2e packages/client/src/router packages/client/src/components/screens/operations/annual-audit packages/server/CLAUDE.md
```

No hit in the second command for a place is itself evidence for R7, R11 and requirement 10. Forms
1322, 901א and 973 show that names vary: search for `901a`, for the Hebrew name and for the package
name too.

Read, in this order: typeDefs, resolver, provider with its SQL, migration, domain, helpers, screen,
hook, tests. Then read what other forms do with the same figures: an attached form repeats figures
of form 1214 or 6111, and the disagreement between the two is the finding nobody sees in one module.

Write down **every cell** of the form in a scratch list: box, source, can it be overridden, is it
marked, is it rounded, where else does it appear. Requirements 1, 3, 4 and R6 are answered from this
list, not from an impression.

## 2. Trace three values

From the database to the paper, noting `file:line` at each step:

1. a **computed** amount, with a half shekel and then with a negative value;
2. an **overridden** amount, whose books then change;
3. a **shared detail**, such as the file number.

## 3. Try to break it

Each of these is an input. Follow it through the code, or run it when a stack is up:

- a first year, a year with no activity, a loss year, a year before the form's first supported year,
  a year whose official version is missing;
- an override of `0`, an override equal to the computed value (it must stay when the books then
  change), clearing an override that does not exist;
- two people saving different cells, and the same cell, at once;
- a typed value in a year whose ledger is locked (it must be saved), and after the final version
  exists (it must be refused);
- another tenant's business id, a role that may only read, a request with `X-Agent-Client`;
- an amount above the limit of the file's field; amounts whose rounded lines do not add up;
- a company with an English name, a missing file number, a very long address;
- inputs that contradict each other: more used than there is, a total typed over its lines.

## 4. What to run

The two `check` commands share generated files with each other and with a running stack: run them
one after the other, before `yarn stack up` or after `yarn stack down`. They test only what changed
against `origin/main`. **For code that is already on `main` they pass without running one of its
tests**, so run the form's own tests by path (`$F` is the form number; look up the folder names,
they vary).

```bash
yarn install --immutable && yarn build:tools
yarn check:server
yarn check:client
yarn vitest run --project unit "packages/server/src/modules/report-$F"
yarn vitest run --project client "packages/client/src/components/screens/reports/form-$F-report" packages/client/src/i18n
yarn vitest run --project integration "packages/server/src/__tests__/report-$F.integration.test.ts"
yarn workspace "@accounter/$PACKAGE" test # when the form has a library package
yarn stack up                             # a database, a server and a client with an invented tenant; "yarn stack down" after
```

- A new checkout has no SQL types; `check:server` says so. They need a migrated local database:
  `yarn stack up` makes one and generates them, and `yarn generate` does it alone.
- The integration tests need the local Postgres. With no Docker, start any PostgreSQL 18 on
  `localhost:5432` with the user and password of `docker/docker-compose.dev.yml`, and pass the
  `POSTGRES_*` variables on the command line.
- A new stack has no books, no tax rate and no file number, so every annual form is empty in it. Put
  invented ones in with [scripts/invented-books.sql](../scripts/invented-books.sql), then add what
  this form reads. Call the API with the header `X-Dev-Auth: <the user id "yarn stack up" prints>`,
  and send the inputs of step 3 through it, the lock date included (`businesses_admin.ledger_lock`).
  The command also prints an API key: keep it out of the report.
- **Compare with the sister forms on the same books**: ask for this form, 6111 and 1214 of the same
  year and put the repeated figures side by side.
- **Look at the form.** With the stack up, open the screen of a year with invented books with
  Playwright and the pre-installed Chromium, take a screenshot in both languages, print it with
  `page.pdf({ preferCSSPageSize: true, printBackground: true })`, turn the pages into images
  (`pdftoppm -r 90 -png`) and read them. Check the four edges of the page, and that a draft or a
  form with an error says so on paper. Do the same with the official PDF export when there is one,
  and compare the page count and the boxes with the official blank.
- `yarn taxes:replay` when the change touches a shared helper. It needs a local database with books;
  never quote its output from a copy of production.
- `yarn prettier:check` may name `packages/server/pgconfig.local.json`: `yarn stack up` leaves it,
  git ignores it, and it is not a finding.
- Whatever could not run goes in the last section of the report with the reason. A test you did not
  run did not pass.

## 5. Verdicts

- **pass**: the requirement is met for every cell or path, and you saw the code that does it.
- **partial**: met for some. Say exactly which cells or paths are missing.
- **fail**: searched for and not there, or there and wrong.
- **not checked**: it needs something you could not get, such as the official blank PDF. Say what is
  missing. Never use it for something you did not look for.
- **n/a**: cannot apply, with the reason ("attached to 1214, no file of its own"). "Not built yet"
  is a fail, also when it is planned; name the plan in the evidence.

A requirement that came after the form was built still counts. Say so in the evidence, so that the
owner can tell a gap from a mistake.

## 6. The report

Write in the language of the request; code, paths and identifiers stay in English. Exactly these
parts:

1. **Two sentences**: is it safe to file from this form today, and what is the most important thing
   to fix.
2. **The table**: ten rows for the requirements, then R1 to R12.

   | #   | Requirement           | Verdict | Evidence                                                                            |
   | --- | --------------------- | ------- | ----------------------------------------------------------------------------------- |
   | 1   | Filled from the books | partial | rows 2, 3 computed (`x.ts:40`); row 1 typed (`y.ts:12`)                             |
   | R2  | Ledger lock           | fail    | typing is refused with `LOCKED_PERIOD` once the ledger is locked (`provider.ts:90`) |

3. **Findings**, most severe first. Each has a title, `file:line`, **a concrete input and the wrong
   result it gives**, and a suggested fix. A missing requirement is a finding once, not again for
   each file. Severity:
   - **blocker**: a wrong figure can be filed, a filed version can change, or another tenant's data
     can be read or written;
   - **major**: a requirement is missing, or a person can lose work or is misled;
   - **minor**: everything else.
4. **What was run**, with results as they were, and **what was not checked**, with reasons. Tax
   rules you could not verify against an official source belong here as questions for the
   accountant, not as findings.

Open every `file:line` once more before sending: a line that does not show what the row says makes
the whole table worthless.
