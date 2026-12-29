---
'@accounter/server': patch
'@accounter/client': patch
---

Financial statements: the year's result and the profit before tax always print their exact amount
rounded to the nearest shekel. The shekel that rounding leaves over goes to the retained earnings
balance and to the income tax row, and every printed total still equals the sum of its printed
parts. A profit ending in exactly .50 rounds up, also below zero, so the statements and the tax
adjustment document print the same figure.
A year or a tax adjustment document that was finalized before this change is not reported as changed
because of the rounding.
Form 6111 rounds each amount the same way: where a sum lands exactly on half a shekel, its lines,
and code 072 of form 1214, can move by a shekel.
