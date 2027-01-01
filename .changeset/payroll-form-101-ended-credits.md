---
'@accounter/israeli-payroll-forms': minor
'@accounter/server': patch
---

The Form 101 draft asks only for credit that still runs in the form's year:

- A degree, a discharge from the army or immigration that gives no credit points in the year is left
  out also when the tax profile is of that year. A new year's profile starts from the facts of the
  year before, so it can hold one that has ended.
- The request of a single parent needs a child under 19 at home.
- A child who turns 18 no longer ticks request 8, which has no box for that age.

A sole parent's children at home are in both request 7 and request 8, as the official form asks.

There is no request for a returning resident any more, because the current official form has none. In
`Form101Data`, `exemptions.newImmigrant` has no `kind`.
