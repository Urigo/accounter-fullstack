---
'@accounter/server': patch
---

Continue #4868 for `BusinessTripAttendeesProvider` and
`BusinessTripEmployeePaymentsProvider`: clear their DataLoader caches **after** the writes
resolve.

- `BusinessTripAttendeesProvider`: `addBusinessTripAttendees`,
  `updateBusinessTripAttendee` and `removeBusinessTripAttendees` clear the trip's attendees loader
  after the write succeeds (including after the admin-context await in `addBusinessTripAttendees`).
- `BusinessTripEmployeePaymentsProvider`: `updateBusinessTripEmployeePayment` and
  `deleteBusinessTripEmployeePayment` read the existing payment before the write only to learn its
  old charge id, then clear the loaders for the old and new charge ids plus any returned
  `charge_id` after the write resolves; `replaceBusinessTripsEmployeePaymentsChargeId` and
  `insertBusinessTripEmployeePayment` clear their affected charge loaders after the write resolves.
