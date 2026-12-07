---
'@accounter/server': minor
---

Form 973: new `report_973_profiles` table (tenant RLS) and a `report-973` module with the
`report973Profile` query and the `updateReport973Profile` mutation. A profile holds what the books
cannot supply for one owner and tax year: group revenue, employees and salaries, Part E baseline
overrides, the competitive-enterprise and regulation 10 answers, the declaration signer, Part F
attribution inputs and cell overrides. Block semantics follow the form 1214 profile: an omitted
block is kept, a provided block replaces it, and `null` clears it. Reads and writes need the
`business_owner` or `accountant` role, and writes need the owner to be the active business.
