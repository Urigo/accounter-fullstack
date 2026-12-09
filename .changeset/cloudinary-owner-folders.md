---
'@accounter/server': patch
---

Upload every new document file to Cloudinary under a folder named after the document's owner ID, so
each owner's files are grouped together in the Cloudinary Media Library. This covers every upload
path: documents uploaded in the app, email ingestion (legacy and v2 gateway), Green Invoice and Deel.
Files uploaded before this change stay where they are, and stored URLs are unaffected.
