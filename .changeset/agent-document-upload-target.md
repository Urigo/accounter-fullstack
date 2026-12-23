---
'@accounter/server': minor
'@accounter/mcp-server': minor
'@accounter/client': patch
---

AI assistants with a shell can now attach a PDF or image from their own disk without sending the
file through the conversation. The new `createDocumentUploadTarget` mutation returns a short-lived,
signed upload for one file and a ready `curl` command; once the file is uploaded, its address is
passed to `batchUploadDocumentsFromUrls`, which attaches the stored file to the charge (with OCR, as
before) instead of storing it a second time. An uploaded file can only be attached by the business
it was uploaded for. The assistant instructions now point to this for any file larger than a few KB.
