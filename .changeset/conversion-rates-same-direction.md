---
'@accounter/server': patch
'@accounter/client': patch
---

A conversion charge's bank rate and official rate are now given the same way round, so "Difference
from Official" compares like with like. `ConversionCharge.eventRate` is expressed from the currency
sold to the currency bought, as `officialRate` already was: the bank's reported rate is inverted
when the bank quoted the pair the other way (buying a foreign currency with the local one). The
charge page shows both rates in the direction of the conversion ("1 ₪ = 0.25 €" when shekels were
sold for euros).
