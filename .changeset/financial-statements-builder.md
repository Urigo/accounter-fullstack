---
'@accounter/server': minor
'@accounter/client': patch
---

**The annual financial statements are computed from the books.** `financialStatements(year, ownerId)`
returns the document of a year as it prints, built on every read from the year's settings, the two
dynamic report templates and the ledger. It is null for a year with no settings. See
`docs/financial-statements/spec.md`.

- The balance sheet (מאזן), the profit and loss, the retained earnings movement and the notes, each
  row with the year's figure and the prior year's beside it: the exact amount, the rounded one, and
  the text as printed (brackets for a figure on the other side of its row, a dash for none).
- The amounts are the sums the dynamic report shows for the same periods. Each account goes to the
  row linked nearest above it in the template; an account on the other side of its row moves to the
  row the settings name for that, in each year on its own (a supplier that was paid ahead is an
  advance that year).
- What has nothing to show is left out: a row with no amount in either year, a heading with nothing
  under it, a note that only breaks down such rows. The notes are numbered over those that print.
- The texts of the notes and of the auditor's report have their variables filled in: the company,
  the years, and the dates written out in Hebrew.
- Eight checks come with every draft and say what is wrong in plain sentences, naming the account,
  row or note: broken links, accounts under no row, a balance sheet that does not balance, a
  retained earnings movement that does not meet the balance sheet, a result that differs from the
  ledger, breakdowns that do not add up, texts that are not ready, and where rounding makes a
  printed column differ from its total.

The prior year is computed from the books for now; finalizing a year, and comparatives taken from
the finalized copy, come next. AI agents can read the statements (`annualFinancialStatements` in the
catalog). The new messages have their Hebrew.
