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
