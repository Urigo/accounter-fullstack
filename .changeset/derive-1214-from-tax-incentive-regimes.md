---
'@accounter/server': minor
'@accounter/client': patch
---

Form 1214 and the 6111 report now read the business's tax incentive regimes. In form 1214 a
declaration (849 claims Capital Investment Law benefits, 850 preferred enterprise, 851-852 benefited
enterprise notice date) or amount code (018 company type, 102 benefit type) that the profile leaves
unset takes the value the regimes imply for the year, within what the generator's rules accept (for
example the notice date only inside its window, 018 values 5 and 6 for an approved or benefited
enterprise in its last benefit year or the year before, and no 102, 850 or 851-852 default while 849
is stored as "no"). A value stored in the profile is kept as an override, and a warning is raised
when it differs from the regimes. Stored profiles are not rewritten. Amounts filled in from the
regimes have a new `REGIME` source, and a new `INFO` issue severity (form 1214 and 6111) lists each
declaration filled in this way. The 6111 report warns when the regimes and `corporate_tax_variables`
disagree: a regime with a statutory rate while the tax rate is the regular one, a tax rate below the
regular rate with no regime recorded for the year, or a tax rate above the regular rate (a data
problem). The check runs only for the active business; for another one the report says so in an
info note. The tax computation itself is unchanged. The tax report descriptions no longer call sort
code 991 income "preferred-rate": it is taxed at the regular rate, while the rest of the income is
taxed at the year's (possibly preferred) tax rate.
