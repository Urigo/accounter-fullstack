# What the authorities hold, next to the books

Accounter keeps its own record of what each government authority holds about a business, and puts it
next to what the books say on the same date. The screen is **Reports → Authorities**
(`/reports/authorities`); the server module is `packages/server/src/modules/authority-records`.

A business owner usually cannot see this data directly. The accountant who represents the business
can, in the Tax Authority's representatives' systems. So the first source is an export the
representative makes and a person (or an agent) loads into Accounter. The Companies Registrar
publishes open data, and Accounter fetches that record by itself.

Every figure in this page and in the tests is made up.

## The model

- **A file** (`authority_accounts`) is one account of the business at an authority. There are five
  kinds: `VAT`, `INCOME_TAX`, `WITHHOLDING` (all at the Tax Authority), `NATIONAL_INSURANCE`, and
  `COMPANY_RECORD` (the Companies Registrar).
- **A view** is one screen or report of an authority's system that Accounter knows how to hold: the
  VAT balance summary, query 137 of the income tax collection system, an assessment notice. The
  catalogue is code (`helpers/views.helper.ts`), not data. Each view says where it is found, what
  kind of rows it holds, and how old its newest snapshot may get before a new export is due.
- **A snapshot** (`authority_snapshots`) is what one view showed on one date. Snapshots are never
  overwritten. A new one starts as a `DRAFT`; confirming it makes it `CONFIRMED`, and an older
  snapshot it takes the place of becomes `REPLACED` and is kept.
- **Rows** go to one of five tables by what they are: balance lines, movements (events), reports
  (filings), letters (notices) and details on record (facts).
- **The source file** of a snapshot, when there is one, is kept with it
  (`authority_snapshot_files`).

A view is either a **state** (the newest confirmed snapshot is the whole truth, as with a balance
summary) or **cumulative** (each snapshot adds rows, as with the movements of an account, which are
exported from the last export on).

Amounts are signed from the business's side: a positive amount is what the business owes the
authority.

## Loading an export

1. `authorityExportRequests` lists what is due: views that were never loaded and views whose newest
   snapshot is too old. The screen shows the same list with a button that copies it as text, to send
   to the representative.
2. A person picks the file and the page, then either types the rows or uploads the exported PDF or
   picture and lets Accounter read it (`readAuthorityDocument`). An agent sends the rows with
   `loadAuthoritySnapshot`.
3. The draft is checked against itself: the lines add up to the total printed on the page, the
   movements reach the balance printed at their end, output tax less input tax is the amount due, no
   period repeats. A draft that fails says which row and why.
4. A person confirms the draft (`confirmAuthoritySnapshot`). Only a confirmed snapshot is compared.

An agent can read everything, load and correct drafts, and discard a draft (with a confirmation).
Confirming a snapshot, deciding about a difference and reading an uploaded document stay with a
person.

## What is compared

| Tab              | The authority's side                    | The books' side                                                    |
| ---------------- | --------------------------------------- | ------------------------------------------------------------------ |
| Balance          | The total of the newest balance summary | The ledger balance of the authority's account on that date         |
| Periodic reports | Each filed report of a period           | The VAT report of the month, or the form 102 of the payroll run    |
| Movements        | Each payment, refund and offset         | A bank movement to the authority within 10 days, same amount       |
| Annual reports   | The filed annual report and assessment  | The taxable income of the year's finalized tax adjustment document |
| Details          | The details on record                   | The same settings in Accounter, where it has them                  |

The form 102 totals come from the finalized payroll run of the month, and they are the books' side
for both withholding and National Insurance. One bank transfer may cover a few movements at the
authority, when they add up to it.

Two amounts agree when they are within ₪1. Every compared thing has one of these statuses:

- `MATCH`: the two sides agree.
- `OPEN`: they do not, and nobody decided about it.
- `EXPLAINED`, `BOOKED`, `RAISED_WITH_AUTHORITY`: a person decided, with a note (a timing
  difference; a charge that records it; a question sent to the authority).
- `NOT_COMPARED`: one side has no figure, and the row says why.

A decision holds for the difference it was written for. When a later snapshot changes the amount,
the difference opens again and shows the earlier decision.

## The Companies Registrar

The registrar's record is fetched by a daily job (01:20 UTC) and on demand from its card. It is
stored as a confirmed snapshot only when something changed, or when the standing one is older than
30 days. `COMPANY_REGISTRY_SYNC_ENABLED=0` turns the job off.

## Limits

- Nine views have `shapeConfirmed: false`: nobody has loaded a real export of them yet, so their
  fields are taken from the name of the query. The first real export has to confirm them.
- Balances are compared in total, not per topic or per year.
- Income tax advances have no books figure yet, so only the authority's side shows.
- Nothing here signs in to an authority's system. A representative's connection is personal, and
  Accounter does not automate it.
