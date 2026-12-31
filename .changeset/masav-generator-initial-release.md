---
'@accounter/masav-generator': minor
---

New package: generate MASAV (מס"ב) credit-transfer files, such as a monthly salary run, from the
institution's MASAV codes, a payment date and a list of payments. `generateMasavCreditFile` checks
the whole input (reporting every problem with its path), sorts and balances the records as the
MASAV specification requires, and returns the CP862 bytes with the total and warnings.
