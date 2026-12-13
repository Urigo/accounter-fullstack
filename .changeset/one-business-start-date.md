---
'@accounter/server': minor
'@accounter/client': patch
'@accounter/mcp-server': patch
---

A business has one start date. `AdminBusiness.registrationDate` and `AdminContext.dateEstablished`
now read and write the same value, `businesses_admin.registration_date`, so the annual audit sees
the registration date shown and edited on the business's Admin tab. A migration merges the three
places the date was kept. It keeps the first of these that is set:
`business_registration_start_date` (where registration date edits went, unseen, until #5206), then
`user_context.date_established`, then `registration_date`. A business whose dates disagreed gets a
`BUSINESS_START_DATE_MERGED` audit log entry with all three values. The migration also drops
`businesses_admin` columns that nothing read, some of which may hold plaintext credentials
(`password`, `username_vat_website`, `wizcloud_token`, …).

`BootstrapClientInput.dateEstablished` is deprecated: it is accepted only when it equals
`registrationDate`, and the create-tenant screen no longer asks for it.
