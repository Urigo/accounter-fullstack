---
'@accounter/server': minor
---

`syncNetSuiteExpenseReports` brings approved NetSuite expense reports into business trips. Each
travel line an employee paid becomes an employee-paid trip expense: a business trip charge with an
invoice from the employee to the business. Lines with a Travel Record go to a trip for that record,
other travel lines to a trip for their expense report, and a NetSuite employee seen for the first
time gets a business. What was synced is kept in `netsuite_links`, so a second run adds only what
is new. The NetSuite client also keeps within NetSuite's per-account concurrency limit and retries
requests NetSuite refuses with 429.
