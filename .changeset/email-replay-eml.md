---
'@accounter/email-ingestion-gateway': minor
---

Add `replay:eml`, an operator script that signs and re-drives a captured `.eml` through the
gateway webhook (same HMAC/metadata headers as the Worker) with `--recipient`, `--received-at` and
`--dry-run` options, and document it in `TROUBLESHOOTING.md` as the recovery step for lost emails.
