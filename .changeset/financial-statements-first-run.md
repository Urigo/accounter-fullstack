---
'@accounter/server': patch
'@accounter/client': patch
---

**Financial statements: what the first run on real books showed.** See
`docs/financial-statements/spec.md`.

- **The balance sheet check can pass on real books.** The ledger holds amounts with fractions of an
  agora (currency conversions). Each account's sum used to be rounded to whole agorot before the
  rows were added up, so the two sides of the balance sheet differed by a few agorot and the check,
  which compared exactly, failed. The sums now stay as they are through the adding up, each printed
  figure is rounded once, and the checks that compare sums (`balance-sheet-equal`,
  `retained-earnings`, `profit-equals-ledger`, `note-totals`) take two sums as equal when they
  differ by less than half an agora. When the ledger itself does not balance, the check says so and
  by how much.
- **A row can move by its net.** With `splitBy: 'net'` beside `splitBySignTo`, a row moves to the
  other side as a whole in a year when its accounts together are on the other side, and not at all
  otherwise. The default stays per account.
- **The template's own split is followed.** A template branch that shows the accounts with a
  balance on one side under another branch (`oppositeSide`, as the dynamic report and form 6111
  split them) places those accounts the same way in the statements, year by year. A row's
  `splitBySignTo` does not move such an account again, and both rules decide which side a balance
  is on through one function.
- **A renamed line of the standard layout still links by name** to a template heading that has its
  earlier caption.
- **The standard layout** no longer splits the suppliers by sign, prints the non-current assets as
  lines of their own that feed the total, and names its lines "רווח הפעלה", "הכנסות (הוצאות) מימון,
  נטו" and "רווח נקי השנה". A subtotal may have an empty label.
- **A prior-year figure as it was filed**: the remark of a prior-year override is optional, and an
  override without one prints no footnote.
- **A typed table with no rows** is left out of the document, and `notes-reviewed` fails for it.
- **`all-placed`** lists an account once for each year in which it has a figure.
- **The printed page**: the line under each statement that says the notes are part of the
  statements (`integralNotesLine`), captions the settings can replace (`titles`), a signature line
  for the auditor, a total row and a second header level in typed tables, zero as "0" or "-"
  (`zeroText`), and the dividend in brackets or as a plain figure
  (`retainedEarnings.dividendInBrackets`).

Settings and finalized copies saved before this still read: every new key is optional. The new
messages have their Hebrew.
