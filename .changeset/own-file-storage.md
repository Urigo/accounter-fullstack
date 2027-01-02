---
'@accounter/server': minor
'@accounter/client': patch
---

Accounter can keep the files of documents itself, in a container of Azure Blob Storage
(`FILE_STORAGE_CONTAINER`) or in a folder (`FILE_STORAGE_FOLDER`). It only ever adds files there, and
needs no right to replace or delete one. Pages are drawn by the service of `packages/page-pictures`
(`PAGE_PICTURES_URL`), and an AI assistant sends files to Accounter itself. Without these settings,
new files go to Cloudinary as before. A file whose name has a quotation mark keeps it.
