---
'@accounter/opcn1214-generator': patch
---

Emit keyed amount interfaces from the layout generator (`MainFormAmounts`,
`MainFormInputAmounts`, `ForeignAppendixAmounts`, `CountryBreakdownAmounts`, and
`CapitalGains<S>Amounts` / `CapitalGains<S>InputAmounts` for each transaction symbol), with each
code's Hebrew note from `codes.csv` as property JSDoc. The existing code unions are now
`keyof` those interfaces, so the public types stay compatible, derived input codes remain
excluded, and editors show the note when hovering or completing an `amounts` key. The input model
(`Report1214Input` and the appendices) now types its `amounts` maps with these interfaces; the
normalize helpers accept them as object maps. No layout data, behaviour or golden file changes.
