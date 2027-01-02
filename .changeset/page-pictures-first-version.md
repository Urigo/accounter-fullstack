---
'@accounter/page-pictures': minor
'@accounter/email-ingestion-gateway': patch
---

New package `page-pictures`: a small HTTP service that gets a file (PDF, TIFF, HEIC, JPEG, PNG, GIF,
WebP or AVIF) and answers with a JPEG picture of one of its pages. Every file is opened in a process
of its own, without secrets, files or a network. The Dockerfile of the email gateway copies its
manifest, which `yarn install --immutable` needs.
