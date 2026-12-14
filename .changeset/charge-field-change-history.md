---
'@accounter/server': minor
---

Change history of a charge's own fields. A new table, `charge_field_changes`, is written by
triggers on `charges`: one row per changed field (type, description, tax category, accountant
status, the VAT, documents, property and currency-difference flags) and one when a charge is
deleted, with the old and new values, the time, the user, the agent client and the request id. It
is read through `Charge.changeHistory` and, for a deleted or merged charge, `chargeChangeHistory`.
The session of every request now also sets `app.agent_client` and `app.request_id` for the
triggers, and the `graphql-operation` log line of a charge mutation lists the charge ids it touched
(`chargeIds`, ids only).
