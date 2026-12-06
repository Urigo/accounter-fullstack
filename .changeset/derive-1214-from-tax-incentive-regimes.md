---
'@accounter/server': minor
'@accounter/client': patch
---

Form 1214 and the 6111 report now read the business's tax incentive regimes. In form 1214 a
declaration (849 claims Capital Investment Law benefits, 850 preferred enterprise, 851-852 benefited
enterprise notice date) or amount code (018 company type, 102 benefit type) that the profile leaves
unset takes the value the regimes imply for the year; a value stored in the profile is kept as an
override, and a warning is raised when it differs from the regimes. Stored profiles are not
rewritten. The 6111 report warns when the regimes and `corporate_tax_variables` disagree: a regime
with a statutory rate while the tax rate is the regular one, or a reduced tax rate with no regime
recorded for the year. The tax computation itself is unchanged. The tax report descriptions no longer
call sort code 991 income "preferred-rate": it is taxed at the regular rate, while the rest of the
income is taxed at the year's (possibly preferred) tax rate.

Review follow-ups: the derived 851-852 notice date, 018 values 5 and 6 (an approved or benefited
enterprise in its last benefit year, or the year before) and the stored-849-is-"no" case follow the
generator's rules, so a derived default never makes a valid profile fail validation. Form 1214
amounts gain a `REGIME` source, and a new `INFO` severity (form 1214 and 6111 issues) lists each
declaration filled in from the regimes. The 6111 rate check only calls a rate "reduced" when it is
below the regular rate, flags a rate above it as a data problem, and runs only for the active
business (otherwise it says so in an info note).
