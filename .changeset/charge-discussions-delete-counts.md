---
'@accounter/client': minor
---

The delete-charge and delete-document confirmations, single and batch, say how many discussions the
delete takes (or, for a document on a charge, that they move to the charge) and send that number. When
someone wrote or removed a discussion meanwhile, the confirmation shows the new number and asks again.
