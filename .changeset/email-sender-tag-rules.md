---
'@accounter/server': minor
'@accounter/client': minor
---

Tag charges created from incoming email by who sent it. A business sets rules "mail from this
address gets this tag" in the Email sender tags card of its Admin config tab (or with the
`createEmailIngestionSenderTagRule`, `setEmailIngestionSenderTagRuleActive` and
`deleteEmailIngestionSenderTagRule` mutations, listed by `emailIngestionSenderTagRules`). A rule
matches the email's From address, the person who sent or forwarded it to the ingest address,
ignoring case and any `+suffix`. The control step resolves the matching tags and binds them to the
ingest grant (`email_ingestion_grants.tag_ids`), and the ingest step adds them to the new charge in
the same transaction that creates it. Rules apply to newly received mail only. New table
`email_ingestion_sender_tag_rules`.
