---
'@accounter/server': minor
---

Add the form 973 domain core (`report-973/domain`), the pure code behind the annual notice for a
technological or preferred enterprise. It has the versioned form layout with stable cell IDs and
Hebrew labels, the parts that apply to each regime family, Part A (identity and status, with field 7
fixed to "לא" from tax year 2022), Part E (two-year average, change amount and change rate, with a
zero baseline handled), and Part F (the allowed-cells matrix, the default split of a preferred
enterprise, the split of a distributed enterprise by Area A share, column totals and the check
against the books' taxable income). `buildForm973` composes the whole stage 1 form from one input.
Every validation rule has a stable ID, a pass and a fail test case, and a row in
`docs/form-973/knowledge.md`. An ESLint rule keeps providers, `graphql-modules` and `pg` out of the
folder. Nothing is exposed through GraphQL yet.
