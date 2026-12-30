# Building a report

## 1. Settle these before coding

Look first in `docs/`, in the changesets and in the code of related forms: some are already
answered. Send the rest to the owner in one message, for the bookkeeper or the accountant (CPA). Do
not answer them yourself from memory: tax rules change by year.

**The form**

- Who files it, when is it required, and when is it not? A year that does not need it gets the
  `NotRequiredBanner`, not an empty form.
- Is it filed alone, attached to form 1214, or both? Which boxes of 1214 or 6111 repeat its figures?
- The official blank PDF for each tax year in scope: where was it published, and what changed
  between the years?
- Is it transmitted? If so, the official file specification per year, and an official test
  environment or a sample file.
- Who signs: the company, which officer, the accountant? Is a stamp needed? Signed on paper or
  digitally?

**The figures**

- For each box: its source in the books, or why a person must type it.
- Rounding: is a total the sum of rounded lines or the rounded sum? What does the authority check?
- Signs: is a loss positive or negative? What does a refund look like?
- The opening balance of the first year in Accounter.
- What must agree with another form, and by how much may it differ?

**The process**

- What marks the form as filed: transmission, signing, or a person saying so?
- The annual audit locks the ledger (step 8) before most forms are prepared. May the form's own
  typed values still change after that, until its final version is stored? On form 1214's profile
  they may; on forms 1322 and 1325 the server refuses. Ask, then enforce the answer on the server.
- May blank official PDFs be committed to this public repo? See requirement 7.

Record the answers in `docs/form-NNNN/knowledge.md`, as `docs/form-973/knowledge.md` does: the
sources, then the form box by box. An open question gets a line there, and a warning on the form
that a person sees before they file. Not a `TODO` in the code: nobody who files reads it.

## 2. The order of work, one PR each

Small PRs, each on its own branch and each leaving `main` working. A PR is opened when the owner
says so. Stack them when one needs the other.

| PR  | What                                                                                                                                                                                                             | Done when                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 1   | **Library package**, when there is a file: the model, `generate`, `parse`, `validate`, a layout per year, golden files. No Accounter imports                                                                     | Generate → parse gives the same model for every year; every rule of the specification has a test                    |
| 2   | **Server module** (`/new-module`): a pure `domain/` that computes the form from plain data, a loader that reads the books, the query, the overrides with their mutation, the migration, the `taxes:replay` entry | The integration test covers access, tenants, locked year, overrides, an empty year and a loss year                  |
| 3   | **Screen**: `form-layout.ts` in the order of the official PDF, sheets from the print kit, editing on the cell, both marks, checks, the Hebrew texts, the route, the side menu, `e2e/screens.e2e.ts`              | It was compared with the official PDF box by box, in both interface languages                                       |
| 4   | **Official PDF**: the boxes and the blank of each year in the generator package, drawn with `packages/tax-form-pdf`, and the export button                                                                       | The values read back from the file equal those drawn; the pages of every year were looked at                        |
| 5   | **Draft and final version**: on the shared mechanism. Snapshot, comparison, one final version per year                                                                                                           | After finalizing, saving an override, finalizing again and changing the books all leave the final version unchanged |
| 6   | **Annual audit**: the link, the date of the last draft, the link to the locked version                                                                                                                           | `audit-links.test.ts` passes and the step was opened in a running stack                                             |

With no digital file, PR 1 holds only the PDF mapping and moves next to PR 4. Design the model of PR
2 with PRs 4 and 5 in mind: every cell needs a stable id, a computed value and a shown value from
the first day.

Give cells ids by the form's box codes, not by position: the ids are stored in drafts and final
versions and must still mean the same thing years later.

## 3. The server module

- `domain/` is pure: plain data in, form out, no injector and no SQL. Add it to the import rules of
  `.oxlintrc.json`, as forms 973 and 1344 did.
- The result carries, for every cell: id, shown value, computed value, source and issues. The
  screen, the PDF, the draft and the replay all read this one shape.
- Issues are data with a severity. An error blocks the file and needs a reason to finalize; a
  warning does neither. Say in the message what to do about it and where.
- Load what other reports already load (`loadAnnualTaxData`), so that two forms of one year cannot
  disagree.

## 4. Before each PR

- The checks of [review.md](review.md), "What to run".
- `yarn generate`, `yarn lint`, `yarn prettier:check`.
- `yarn taxes:replay` when a shared helper changed. Every difference in an existing report is
  explained in the PR in words, without figures from a real business.
- The latest migration on `main` and in the open PRs, again.
- Review mode on your own branch. Put its table in the PR description, with "planned in PR n" for
  what comes later.
