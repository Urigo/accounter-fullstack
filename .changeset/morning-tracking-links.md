---
'@accounter/email-ingestion-gateway': patch
---

Documents behind Morning (Green Invoice) emails are fetched again. Morning now links to the
document through a click-tracking URL on `api.morning.co/communication/t/` that redirects to
`www.greeninvoice.co.il/api/...`, so no link in the body matched a business's configured
`internalEmailLinks` and the email was dropped with no documents. When no link matches directly, the
gateway now reads the redirect target of a link on a fixed list of invoice-platform trackers (only
Morning's for now) and fetches it if it matches the configured link, with the usual SSRF guards.
