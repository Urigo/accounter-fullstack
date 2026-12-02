---
'@accounter/server': minor
'@accounter/client': patch
---

Fix what stopped a newly created business from being set up in the app:

- A business is created with its government ID and registration date. `bootstrapNewClient` takes
  both as required `governmentId` and `registrationDate` inputs and stores them, the create-tenant
  screen asks for them, and `yarn local:tenant` sets them (`--government-id`,
  `--registration-date`). `AdminBusiness.governmentId` and `registrationDate` stay non-null, so the
  admin record, and with it the Accounts and Admin tabs, loads from the first day.
- The admin business registration date was saved to one column and read from another, so it could
  never be changed. `updateAdminBusiness` now writes the column that is read.
- `socialSecurityDeductionsId` is null while there is no company tax ID to derive it from, instead
  of `null00`.
- A bank account could be created without a bank number and branch number. It was stored, but could
  not be listed afterwards, and hid every other account of the business with it. The server now
  refuses it and the form asks for both numbers.
