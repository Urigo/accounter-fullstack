---
'@accounter/server': patch
'@accounter/client': patch
---

**The checks of the financial statements catch more cases where the document is wrong.**

- `all-placed` fails for an account with a profit and loss sort code and a movement that no profit
  and loss row counts, also when the account is not in the profit and loss template.
- `prior-year` fails for a row the prior year's finalized statements printed with a figure and this
  year's document has no row for, and when the prior column does not agree with itself: a total that
  is not the sum of its rows by more than rounding, balance sheet sides that differ, or a retained
  earnings movement that differs from the two statements. `shown-sums` lists only differences that
  rounding can explain.
- Prior-year overrides accept the four rows of the retained earnings movement
  (`retainedEarningsMovement.opening`, `.profit`, `.dividend`, `.closing`); a row of the settings
  may not use that prefix, and an override amount is bounded.
- The finalized copy of a year has its own id (`<owner>:<year>:final`), so a client cache does not
  mix it with the draft. Finalizing is refused when another request finalized the year meanwhile.
