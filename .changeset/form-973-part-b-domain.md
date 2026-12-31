---
'@accounter/server': minor
---

Form 973 Part B and the eligibility tests of a technological enterprise, in the pure domain
(`report-973/domain`): rows 10 to 17 with their open and crossed cells, one-decimal headcounts and
rates computed from the unrounded figures, "מעל 75" and "מעל 200", growth against a fixed base (Y-4,
or the first year of activity when later), and a blank cell with a `973.partB.missingYear` warning,
never a 0, for a year the books do not cover. The eligibility tests (R&D rate with one of four
alternatives, or an Innovation Authority approval) return which hold, with `973.partB.eligibleBy` and
`973.partB.notEligible`. `buildForm973` takes the figures as an optional `partB` input; the report
loader does not supply them yet, so the form is unchanged for now. A Part B rate cell accepts an
override that is a number or its text. The profit and loss lines of a list of years now come from one
pure function, `profitLossByYears`, used by the P&L report and by `loadAnnualTaxData` (no change in
what they return).
An enterprise established within the three years before the tax year is judged over its active years
(section 51כד(1)); a pending Innovation Authority request (field 3) gives an undetermined verdict,
with the new `973.partB.eligibilityUndetermined` warning, rather than "not eligible"; and a Part B
override with no Part B to apply it to is reported by `973.partB.overrideNotApplied`.
