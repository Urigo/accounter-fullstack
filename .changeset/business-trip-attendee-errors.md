---
'@accounter/server': patch
---

Return clear GraphQL errors from the business-trip attendee mutations instead of throwing a
`TypeError` when the database returns no row (attendee already on the trip or not found).
