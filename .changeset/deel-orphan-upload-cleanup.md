---
'@accounter/server': patch
---

Delete the uploaded Cloudinary file when recording a newly uploaded Deel invoice fails and its
transaction rolls back, so a retried sync does not leave orphan uploads behind.
