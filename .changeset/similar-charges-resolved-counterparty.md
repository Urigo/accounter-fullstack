---
'@accounter/server': patch
---

`similarCharges` now matches the counterparty `getChargeBusinesses` resolves, instead of only a
single filtered business or the exact SQL business array:

- The candidate query also pre-selects charges whose filtered business array contains the main
  business, and charges whose directly booked execution (stock distribution) resolves to one of
  the source's businesses by Poalim key or ISIN.
- The `similarCharges` and `similarChargesByBusiness` resolvers resolve each candidate's
  counterparty with `getChargeBusinesses` and keep only those with the same resolved main business
  or the same counterparty set. Offsetting-security pairs and stock distributions now find similar
  charges with the same security.
