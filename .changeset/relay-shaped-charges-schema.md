---
'@accounter/server': patch
---

The GraphQL schema gains what a Relay client needs to read charges: a `Node` interface with
`Query.node` and `Query.nodes`, and `Query.charges`, the charges list as a cursor connection
(`first` / `after`). Charges implement `Node`, so `Charge.id` is now an `ID!` instead of a `UUID!`;
the value is the same UUID string. `@defer` and `@stream` now accept the standard `if` and `label`
arguments. `allCharges` and every other field are unchanged.
