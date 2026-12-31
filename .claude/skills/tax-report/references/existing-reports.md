# The existing reports: what to copy

Written on 30 December 2026. Branches merge and files move, so check first:

```bash
git fetch origin main
git ls-tree -d --name-only origin/main packages/ packages/server/src/modules/ | grep -iE 'report|tax|form|generator|pdf'
git ls-remote --heads origin | grep -iE '1214|6111|132[0-9]|t15[23]|tax-form|draft'
gh api 'repos/{owner}/{repo}/pulls?state=open&per_page=100' --jq '.[] | "\(.number) \(.head.ref) \(.title)"'
```

To read a file of a branch without checking it out: `git show origin/<branch>:<path>`. When a branch
below is gone, look for the same file on `main`. When something here is out of date, fix this file
in the same PR.

## By form

| Form                    | Code                                                                                                   | Copy                                                                                                                                                                            | Do not copy                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 1214                    | `packages/opcn1214-generator`, `server/report-1214`, `reports-ui/form-1214-report`                     | The library package. One `once` build shared by amounts, validation and file. Each amount with its value, computed value and source. `form-layout.ts`                           | The screen shows no draft and no final version yet                                                                                            |
| 6111                    | `packages/shaam6111-generator`, `server/reports/helpers/shaam6111*.ts`, `reports-ui/shaam-6111-report` | The rounding rules. Validation messages that name the accounts to fix                                                                                                           | The header's own mapping of the company details                                                                                               |
| 901א                    | `server/tax-incentives`, `reports-ui/form-901a-report`                                                 | The reference screen for the print kit. The cross-check against form 6111                                                                                                       | Not in `taxes:replay`                                                                                                                         |
| 973                     | `server/report-973` (`domain/`), `reports-ui/form-973-report`, `docs/form-973`                         | The pure `domain/` folder with layout versions, cell kinds and rules. `cell-marker.tsx`: different marks for an override, a profile answer and an issue. The knowledge document | Not in `taxes:replay`                                                                                                                         |
| Tax adjustment document | `server/tax-adjustment-document`                                                                       | Finalizing under a lock with `finalizeConflict`, a stored model with a version, `expectedUpdatedAt` on save, completing the audit step in the same transaction                  | Finalizing again replaces the final version                                                                                                   |
| Financial statements    | `server/financial-statements`                                                                          | `statements-rounding.helper.ts`: rounding a column so that it adds up                                                                                                           | Finalizing again replaces the final version                                                                                                   |
| 1344                    | `server/report-1344`, `reports-ui/form-1344-report`                                                    | The small pure `domain/`, one statement that merges a cell into the stored amounts, the breadth of its integration test                                                         | Overrides stored without the value they replaced; no draft, final version or PDF; not in `taxes:replay`                                       |
| 1322, 1325 (PR #6159)   | `server/report-1322` on `claude/forms-1322-1325`                                                       | Changing settings in a transaction that locks the row, `final-model.helper.ts`, a reason for finalizing with failed checks                                                      | One final row per year is kept by code, under the lock of the year's row, and not by a unique constraint; the official PDFs are not filled in |
| 1323                    | `server/report-1323` on `claude/form-1323`, stacked on the 1322 branch                                 | The shared versions of the above: `server/reports/helpers/typed-cells.helper.ts` and `reports-ui/typed-form/`. Its entry in `taxes:replay`                                      | The same as 1322                                                                                                                              |

## The filled official PDF and the shared draft

**Official PDF of form 1214**: the code to follow for requirement 7:

- `packages/tax-form-pdf`, for any form: `fillForm` (`src/fill.ts`), `OfficialTemplate`,
  `loadTemplate` and `TemplateUnavailableError` (`src/templates.ts`), `findMismatches`
  (`src/read-back.ts`), and the Hebrew fonts and bidi order.
- `packages/opcn1214-generator/src/official-form/`: `boxes.ts` (where each value goes, 2024 and
  2025), `templates.ts` (URL and SHA-256 of each year's blank), `fill.ts` (`fillOfficial1214`, from
  the transmission file's bytes), `check.ts` (`findOfficial1214Mismatches`).
- `packages/opcn1214-generator/templates/`: the committed blanks and their `README.md`.
  `scripts/fetch-templates.ts` downloads a blank and verifies its hash.
- `server/report-1214/helpers/report-1214-official-form.helper.ts`: a year with no blank gives the
  error `TAX_FORM_NOT_AVAILABLE` and no form, while the file still downloads.
- `official-form-pages.tsx` in the print kit shows the PDF on screen. Its canvas needs `dir="ltr"`,
  or Hebrew letters overlap.
- Do not copy `claude/form-6111-signature-sheet`: it draws a look-alike of the official form in
  HTML, and is to be replaced.

**Shared draft and final version**: the server part is in, for form 1214. The screens, form 6111 and
the annual audit step follow.

- `server/tax-forms`: tables `tax_form_drafts` and `tax_form_finals`, and the mutations
  `saveTaxFormDraft` and `finalizeTaxForm`. A form joins with a `TaxFormAdapter` (`types.ts`), a
  value of the `TaxForm` enum and its number in the two CHECK constraints. Form 1214's is
  `server/report-1214/helpers/report-1214-tax-form.helper.ts`.
- `TaxFormsProvider.lockForChange` opens a form for a change and refuses a final one
  (`REPORT_FINALIZED`). Every write of a value that only the form uses calls it first, in the same
  transaction.
- `tax-form-cells.helper.ts`: `markCells` gives a cell its two marks. "Overridden" is that a person
  stored a value, equal to the computed one or not; "changed since the draft" compares computed
  values. Both can be true.
- The final copy: one per business, form and year, with the model, the bytes of the file and of the
  PDF, their hashes and the year of the blank. A trigger refuses an update or a delete. A test that
  finalizes removes it under `session_replication_role = 'replica'`
  (`tax-forms.integration.test.ts`).
- A file that states the day it was generated keeps the day of the draft while the form is
  unchanged, so the file that was transmitted can be made final on a later day
  (`report-1214-file.helper.ts`).

**The date of the last draft and the list of locked reports in the annual audit**: planned with
T153.

## Shared parts

| Need                     | Where                                                                                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Company details          | `server/reports/helpers/company-identity.helper.ts`                                                                                                      |
| Who may read and write   | `server/auth/helpers/report-owner.helper.ts`                                                                                                             |
| Ledger lock (books only) | `server/ledger/helpers/ledger-lock-date.helper.ts`, `AdminContextProvider.getLedgerLockForWrite`                                                         |
| Printable sheets         | `reports-ui/tax-form-print-kit/` (`PrintableReportPage`, `FormSheet`, `FormIssues`, `FormSignatureRow`, `formatFormAmount`)                              |
| Typed cells, on screen   | `reports-ui/typed-form/` (**branch** `claude/form-1323`): `cell-editor.tsx`, `typed-value-actions.tsx`, `finalize-form-dialog.tsx`, `version-switch.tsx` |
| Hebrew text in `pdf-lib` | `packages/tax-form-pdf` (**branch**), or `packages/israeli-payroll-forms/src/bidi.ts`, `src/fonts/`, `src/pdf/document.ts`                               |
| Replay                   | `scripts/taxes-replay/reports.ts`, `docs/operations/taxes-replay.md`                                                                                     |
| Annual audit             | `server/annual-audit`, `packages/client/src/components/screens/operations/annual-audit/`                                                                 |
| Integration tests        | `packages/server/src/__tests__/report-1344.integration.test.ts` and its neighbours                                                                       |
