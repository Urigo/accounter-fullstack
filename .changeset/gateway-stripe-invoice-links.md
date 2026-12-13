---
'@accounter/email-ingestion-gateway': minor
---

Fetch the invoice and the receipt behind a Stripe hosted-invoice link in an ingested email, including
links wrapped in a Mandrill click-tracker, so a forwarded Stripe receipt email brings both documents
even when it attaches only one of them, or neither.
