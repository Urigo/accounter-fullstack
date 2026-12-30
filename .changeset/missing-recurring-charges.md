---
'@accounter/server': minor
'@accounter/client': minor
---

Missing recurring charges: a vendor that bills on a regular cadence is now recognised from its past
expense charges, and the periods where its charge, or the document of its charge, has not arrived
are listed.

- A new query, `missingRecurringCharges(fromDate)`, returns each such period: the vendor, the
  cadence (monthly, every two months, quarterly or yearly), the expected date, the usual amount,
  what is missing (`NO_CHARGE` or `NO_DOCUMENT`) and the last matching charge. It only reads:
  nothing is stored about a vendor being recurring, and no charge or document is created.
- A vendor is recurring when its payments fit a schedule with enough history (at least 4 of the last
  6 expected dates for monthly and bi-monthly, 3 of 4 for quarterly, 2 of 3 for yearly) and few
  payments off it. A period is reported once its expected day has passed by more than the cadence's
  tolerance, counted up to the last import of the account that pays the vendor. A vendor that
  stopped charging drops out after 3 missed periods in a row (2 for quarterly and yearly).
- A charge is missing its document by the existing charge validation, so a vendor that requires no
  invoices or a charge marked as needing no documents is not reported.
- The client has a "Missing Recurring Charges" screen under Charges in the sidebar, listing the
  periods after the ledger lock, each linking to the vendor and to its last charge.
- AI assistants find it as the `recurringVendorGaps` catalog operation.
