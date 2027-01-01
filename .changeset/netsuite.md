---
'@accounter/server': minor
'@accounter/client': minor
---

A business that keeps its books in Oracle NetSuite can work with both. After it connects an account
(OAuth 2.0 client credentials, on the page of the business) it has a NetSuite menu:

- Approved employee expenses go to NetSuite as expense reports or journal entries, one for each
  employee and trip, with a Travel Record for the trip. Expenses, trips and costs entered in NetSuite
  come into Accounter, and each side learns what the other paid back.
- The part of a trip above the tax ceilings is moved to its own account with a journal entry.
- A trip that another company of the group bears is charged to it, with a journal entry between the
  two companies.
- A travel report shows the costs of trips by the books, by trip, by event (such as a company
  retreat) or by employee, and downloads as Excel.
- Open bills and expenses are paid in batches: a MASAV file for the bank, tax withheld where a vendor
  needs it, and bill payments back in NetSuite.
- Lines of Israeli banks and credit cards reach NetSuite's Match Bank Data page, through the plug-ins
  in `packages/netsuite-bank-feed` or a CSV file.
