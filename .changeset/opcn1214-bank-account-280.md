---
'@accounter/opcn1214-generator': patch
---

Accept a 1000 record with codes 277/278 and no 280 in `parse.derivedMismatch`, and add
`bankAccount.changed` (default `true`) to express "account details given, no change requested".
A file with 277/278 without 280 now parses and round-trips byte-for-byte; 280 other than 1 is still
reported, and 280 = 1 without 277/278 keeps reading as an all-zero account.
