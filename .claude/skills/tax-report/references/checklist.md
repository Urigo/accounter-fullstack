# The checklist

Each requirement has the rule, what to copy, what not to copy, and what to look for in a review.
Paths are short: `server/` is `packages/server/src/modules/`, `reports-ui/` is
`packages/client/src/components/screens/reports/`. Items marked **branch** were not on `main` when
this was written; see [existing-reports.md](existing-reports.md).

## The ten requirements

### 1. Filled from the books

- Every cell has a declared source: the ledger, another report, a setting, last year's version of
  the same form, or a person. A typed cell needs a reason why it cannot be computed.
- Reuse the figure another report already computes; never compute it a second way. Tax figures come
  from `loadAnnualTaxData`, the 6111 lines from `server/reports/helpers/shaam6111*.ts`, the 1214
  amounts from `server/report-1214/helpers/`.
- When a value cannot be known, say so: show it as unknown and raise an issue. A zero nobody
  computed is the wrong answer. Copy the `?` of an unknown cell from `typed-form/cell-editor.tsx`
  (**branch**).
- An opening figure is last year's closing figure. Offer it from last year's final version of the
  form, then its draft, then a related form.
- _Review_: list the cells a person must type for a company with complete books. For each, search
  for a source. Check a year with no activity, a loss year, and the company's first year.

### 2. Shared company details in a shared place

- Copy: `loadCompanyIdentity` in `server/reports/helpers/company-identity.helper.ts`. It reads
  `businesses` and `businesses_admin`, and the year's 1214 profile over them.
- A new detail that a second form could need goes on `businesses_admin` with a field in the admin
  business settings screen (`packages/client/src/components/business/admin/`), and in the setup step
  of the annual audit (`server/annual-audit/helpers/setup-facts.helper.ts`), which reports what is
  missing.
- Do not copy: the 6111 header, which maps the file number itself in `shaam6111.helper.ts`.
- _Review_: for each column of the form's own table ask "would another form print this?".

### 3. Every value can be overridden

- An override stores **the typed value and the computed value it replaced**. Without the second,
  nobody can tell later that the books moved under it. Copy `TypedCell` and `TypedCells` in
  `server/reports/helpers/typed-cells.helper.ts` (**branch**).
- Clearing an override returns the cell to the computed value. An override equal to the computed
  value is still an override: typing a value pins it, and it stays when the books move (the owner's
  decision). Never decide "overridden" by comparing the two values. And an override of 0 or of an
  empty text is not "no override".
- Totals: either they are computed from the values shown, overrides included, or they can be typed
  too and a check says when they no longer add up. Decide which, and say so on the form.
- Save per cell, inside a transaction that locks the row, so two people editing different cells both
  keep their work.
- _Review_: list the cells that cannot be overridden, headers, totals and texts included. "Every
  value" means every one; a total that is derived on purpose is a stated exception, not a silent
  one.

### 4. Overridden values are visible

- An amber mark on the cell itself, not printed, with the computed value one click away. Copy
  `cell-editor.tsx` of `typed-form/` (**branch**) or `reports-ui/form-973-report/cell-marker.tsx`.
- The mark needs a text for a screen reader, not only a colour or a `title`.
- _Review_: find the mark in the code of each kind of cell: amounts, texts, dates, tick boxes.

### 5. A draft can be saved

- A saved draft is a **snapshot**: every value as computed at that moment, the overrides, who saved
  it and when. Saving each override as it is typed is not a draft: it keeps no computed values, so
  requirement 6 has nothing to compare with.
- Until the year is final, everything that prints or exports carries a draft mark, and a form with
  an open error says so on the paper too. Copy `FormHeading` in `typed-form/form-parts.tsx`
  (**branch**).
- Planned as one mechanism for all forms (task T153, see
  [existing-reports.md](existing-reports.md)). Until it exists, ask its owner before building one;
  do not start a second one inside a form's module.
- _Review_: find the stored snapshot. Only typed values stored: **fail**, and say what is stored.

### 6. Changed since the last draft

- Compare each cell's computed value now with its computed value in the last saved draft. Show the
  old and the new value.
- Two different marks, and a cell can carry both:

  |            | unchanged since the draft | changed since the draft           |
  | ---------- | ------------------------- | --------------------------------- |
  | computed   | no mark                   | "changed" mark, old → new         |
  | typed over | "overridden" mark         | both marks: check the typed value |

- Compare values, not formatted text, and compare after rounding to what the form prints.
- Do not take these for it: forms 1322/1325 compare an override with the value it replaced (one half
  of the last cell above) and list it on a Checks tab, not on the cell.
- _Review_: change one ledger amount under a computed cell and one under an overridden cell. What
  does the screen show for each?

### 7. The official PDF

- Browser print of our own sheet is not the official PDF, however alike they look. It is a separate,
  useful thing.
- The filled PDF is the authority's own file with values drawn on it. The design being built for
  form 1214 (**branch**) is the one to follow:
  - the official forms are flat PDFs with no form fields, so values are drawn at coordinates with
    `pdf-lib`;
  - a **map of the boxes** and a blank template **per tax year** live inside the form's generator
    package, and a shared package, `packages/tax-form-pdf`, does the drawing;
  - a year with no template is **refused** with a clear message. Never fall back to another year;
  - when there is a transmission file, the values drawn are read from **the file's bytes**, not from
    the model that produced them, and both are handed out together: a file generated again for a
    separate download can differ;
  - the filled PDF is read back and compared with the values, field by field. Copy
    `findOfficial1214Mismatches` (**branch**). The tests run it; running it when the version is
    locked is planned;
  - a value with no box, or too long for its box, goes to a continuation page that the form points
    to. A character that cannot be drawn is an error. Nothing is left out silently.
- **The blanks are committed** (the owner's decision), unchanged, one per form and year, in
  `packages/<x>-generator/templates/<form>-<year>.pdf`. Their source URL and SHA-256 are in the
  code, and the hash is checked on load, because the boxes were measured on those exact bytes. A
  `README.md` beside them gives the source and links to the terms of use of gov.il. They stay out of
  the npm package.
- Hebrew in `pdf-lib` needs an embedded font and bidi order. `packages/tax-form-pdf` has both; until
  it is on `main`, see `packages/israeli-payroll-forms` (`src/bidi.ts`, `src/fonts/`) for the
  technique. Its layouts are our own renderings, not official forms.
- _Review_: which years have a template, and what happens for one that has none? Fill it with the
  longest name, a negative amount, the largest amount and an empty form, and **look at the pages**.

### 8. The screen follows the paper

- Keep the form's order, box codes and Hebrew texts in one `form-layout.ts`, as in
  `reports-ui/form-1214-report/`, `reports-ui/shaam-6111-report/` and `server/report-973/domain/`.
  The layout is per version when the form changes between years (`Form973LayoutVersion`).
- Build the sheets from `reports-ui/tax-form-print-kit/`; form 901א is its reference screen.
- The form's own texts stay Hebrew in both interface languages. Everything around the form is
  translated.
- _Review_: put the official PDF beside the screen and go box by box: codes, order, texts, missing
  boxes. Without the official PDF this cannot be judged: ask for it, and give the verdict "not
  checked" until it comes. The code's own claim to follow the form is not evidence.

### 9. The digital file and its library

- One package per form, no Accounter imports: `packages/<x>-generator`. Copy
  `packages/opcn1214-generator`: `generate`, `parse` and `validate`, a layout per tax year, an error
  for an unsupported year, every rule in one table, golden files with invented data.
- The library validates and the server refuses to hand out a file with validation errors. The client
  repeats no rule.
- Encoding is part of the format (windows-1255, record length, line ends): the server returns bytes
  in base64, and `.gitattributes` keeps the golden files as they are.
- A new package is added to `build:tools` in the root `package.json` and to the package lists in
  `CLAUDE.md`.
- A form with no file of its own (973, 1344) is **not applicable** here, but its figures that also
  appear in another form's file must agree with that file. Check that.
- _Review_: generate, parse, compare. Then find any rule that lives in the server or client and not
  in the library.

### 10. One final version, locked

- **One final version per business, form and year**, enforced by a unique constraint in the
  database, not only by code. No replace, no "finalize again", no correction version. The final row
  has no update or delete path.
- This is the only lock on a form: a locked ledger does not stop typing or saving (R2).
- Once it exists the server refuses every write to the year's draft and overrides, and the screen
  shows the stored copy, never a recomputed one. If the books moved afterwards, say so beside it.
- Finalizing, copied from `finalizeReport1322` (**branch**): compute, open the transaction, lock the
  row, check that nothing moved, store the model with who and when, write the audit log. A failed
  check or a year that has not ended needs a typed reason.
- Store what was filed: the model with a `version` number and a parser that refuses a shape it does
  not know, and the bytes of the file, so the PDF and the file can be produced again years later.
- **Do not copy** the "finalize again" of the financial statements, the tax adjustment document and
  forms 1322/1325/1323 (`*_FINAL_REPLACED`): the owner decided otherwise after they were written.
- Annual audit: the report's step shows the date of the last draft and a link to the locked version.
  Links go through `AUDIT_LINK_HREFS` and `AVAILABLE_AUDIT_LINKS` in
  `packages/client/src/components/screens/operations/annual-audit/audit-links.ts`. The list of
  locked reports is planned with the draft mechanism. A finalize can complete its step in the same
  transaction: `AnnualAuditProvider.completeStep`.
- _Review_: finalize, then try to save an override, finalize again, and change the ledger. All three
  must leave the final version as it was.

## Repo rules that catch tax reports

- **R1.** **Access on the server.** `@requiresAuth @requiresAnyRole` in the typeDefs and
  `resolveReportOwner` (`server/auth/helpers/report-owner.helper.ts`) in the resolver, with the same
  roles. A write targets the active business only. The table has row-level security with separate
  UPDATE and DELETE policies. Tested: another tenant, a role that may read but not write, no
  business.
- **R2.** **The ledger lock does not lock a form.** The two are separate (the owner's decision): in
  a year whose ledger is locked, a person can still type values and save a form. Only the form's own
  final version stops it (requirement 10). A form that refuses typed values because the ledger is
  locked is a **finding**. The ledger lock still covers a write that changes the books themselves,
  or a setting that locked years are computed from: that one is refused with `LOCKED_PERIOD`, with
  the lock date read inside the write's transaction. Either way the server decides, not a hidden
  button.
- **R3.** **Agents.** A mutation is closed to AI agents until its field has `@agent`. Leave a new
  one closed and say so. Opening one is the owner's decision; finalizing would be
  `@agent(destructive: true)`. Every query and mutation has a description in English.
- **R4.** **Migrations.** Never edit an existing one. A new one has a timestamp later than the
  latest on `main` **and in every open PR**; look again right before merging. It must not break the
  version still running.
- **R5.** **Invented data only** in tests, fixtures, screenshots and PR text. An invented company id
  still needs a valid check digit.
- **R6.** **One figure everywhere.** The number on the screen, in print, in the PDF and in the
  transmitted file is the same number. Tested by reading the file back, not by comparing two outputs
  of one function.
- **R7.** **No silent change to an existing report.** The form is an entry in
  `scripts/taxes-replay/reports.ts` and in the table of `docs/operations/taxes-replay.md`. A PR that
  touches a shared helper shows the result of `yarn taxes:replay`.
- **R8.** **Whole shekels, as form 6111.** `Math.round(amount) + 0` or `Math.round(amount) || 0`, so
  never `-0`. Round each line, and let the form say whether a total is the sum of rounded lines or
  the rounded sum; the gap a total may have is `roundingTolerance` in
  `shaam6111-computation.helper.ts`. The same amount on 1214 and 6111 is the same integer.
  `Math.round(-0.5)` rounds up: test half shekels of both signs. A form that shows a loss as a
  positive amount rounds first and flips the sign after: a loss of 100,000.50 is `-100000` on form
  6111, and `Math.round(100000.5)` is 100001.
- **R9.** **Hebrew through the translation files.** Screen texts use `t()` with
  `packages/client/src/i18n/he/*.json`; server messages are English with their Hebrew in
  `packages/client/src/i18n/server-he/*.json`. `dictionary.test.ts` and `server-text.test.ts` fail
  when one is missing.
- **R10.** **Right to left.** The sheet is `dir="rtl"`. English, numbers with signs, file names and
  codes inside Hebrew are wrapped in `<bdi>` or `dir="ltr"`. Look at a company whose English name
  ends with a dot (`Ltd.`): without `<bdi>` the dot moves to the front. Look at a negative amount.
- **R11.** **Wired everywhere.** The module in the list of `packages/server/CLAUDE.md`, the route,
  the side menu, `e2e/screens.e2e.ts`, a changeset, an integration test through the real
  application.
- **R12.** **Audit log.** Finalizing always writes to `AuditLogsProvider`. Changing an override
  should: it is a person changing a figure that will be filed.
