---
'@accounter/server': minor
'@accounter/client': minor
---

Form 1344 (הפסדים מועברים), the statement of losses carried forward that a company attaches to its
annual return, at `/reports/1344?year=YYYY`: the official form with the year's loss from the tax
report, printable on one A4 page. The business loss goes to the technology column when a technology
regime is in force, and the loss on securities to the capital column with the part offset against
the year's dividends and interest. Losses of earlier years are typed (last year's form 1214 is
offered when it carried any), every computed amount can be typed over and cleared, and the totals
are always computed. Checks say what is not ready: more losses offset than there are, an other loss
that is not specified, a loss no column is meant for, and carried losses in the books that are not on
the form. New: the `report1344` query, the `updateReport1344` mutation (closed to agents) and the
`report_1344_profiles` table.
