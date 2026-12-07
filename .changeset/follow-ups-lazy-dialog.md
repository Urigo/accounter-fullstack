---
'@accounter/client': patch
---

The follow-ups review dialog and its similar-charges query load when they are first needed, instead
of with the app's first bundle. Putting them at the root of the app had added about 450 KB to every
first load and slowed the All Charges screen down.
