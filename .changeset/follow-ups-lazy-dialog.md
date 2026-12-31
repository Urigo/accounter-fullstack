---
'@accounter/client': patch
---

The first bundle every screen loads is down from 1.92 MB to 0.93 MB. Code that is only needed after
a click now loads when it is first needed: the follow-ups review dialog, the Sync Documents, Balance
Charge and Uniform Format files dialogs, the business picker's search list, and the All Charges
filter schema (with `zod`). The unused MUI theme wrapper and `deep-equal` are gone from the root of
the app.
