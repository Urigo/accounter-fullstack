---
'@accounter/server': patch
'@accounter/client': patch
---

- **All Charges batch action: accountant status.** With charges selected, a new "Accountant status"
  action sets Approved, Pending or Unapproved on all of them at once, after a confirmation. It is
  in the selection bar and in the batch menu of the charges tables.
- New `batchUpdateChargesAccountantApproval(chargeIds, approvalStatus)` mutation: one statement
  for up to 500 charges, refused as a whole if any charge is not found. Setting the status
  explicitly does not degrade it.
