---
'@accounter/server': patch
---

Stored document files and receipts are opened and fetched only with encryption. Cloudinary serves a
file over `http` as well, and that was the address we recorded and gave to the web app and to
agents. New uploads record the `https` address. For files uploaded before, the API returns their
`https` address, and re-running OCR reads them back over it. The rows themselves stay as they are.
