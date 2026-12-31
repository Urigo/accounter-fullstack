---
'@accounter/client': patch
---

Internal cleanups with no change in behaviour: the business page reads only its route loader's data,
the membership-role lookup is shared, cell tests use a shared `renderWithRouter` helper, and
`FinancialEntityRef & { name: string }` has a `NamedFinancialEntityRef` alias.
