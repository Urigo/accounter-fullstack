---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/email-ingestion-gateway': minor
---

A business owner can see what happened to each email sent to the business's ingest address: an
Emails card on the business's Admin Config tab lists the sender, subject and outcome of every email
of the last 180 days, says in plain words why an email did not become a charge (for example, that no
link in the email matched a configured document link), and links to the charge it created. The
gateway now reports what its treatment step did with each email, and the server keeps the log in a
new tenant-scoped table, `email_ingestion_log`, served by the `emailIngestionLog` query.
