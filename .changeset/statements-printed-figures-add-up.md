---
'@accounter/server': patch
'@accounter/client': patch
---

Financial statements: the printed figures now add up. The whole shekels of a column are rounded
together, from each total down to its rows, so a printed total always equals the sum of the printed
figures it adds up, and a figure prints the same wherever it appears. The `shown-sums` check fails
where a column still cannot add up.
A year that was finalized before this change is not reported as changed because its figures were
rounded one by one.
