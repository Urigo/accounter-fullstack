---
'@accounter/server': patch
'@accounter/client': patch
---

Form 1214 answers two declarations from the books while the profile saves no answer: a dividend was
distributed in the year (field 862), and form 1344 for losses carried forward (field 848). The form
screen asks them as yes, no or "follow the books", and shows what the books say. An answer given by
hand is used either way, and one that disagrees with the books raises a warning that does not block
the file.

A box that was left unticked was never saved as an answer, so existing profiles now follow the books:
producing the file again for a year already filed or locked can mark these two boxes.
