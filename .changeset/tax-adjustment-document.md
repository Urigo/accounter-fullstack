---
'@accounter/server': minor
'@accounter/client': minor
---

The tax adjustment report (דוח התאמה למס) can now be printed as the document that is signed and
filed, at `/reports/tax/document?year=YYYY`: the accountant's covering letter on the first page,
and on the second the adjustment table alone (profit, amounts added, amounts deducted, taxable
income and its split by tax rate, in whole shekels, without rows that are zero) with the line the
company signs on. The letter's text, the captions and the signatories are kept per business and
year, start from the previous year, and must be marked as reviewed by a person each year. Checks
say what is not ready, among them a year or a date typed into the text that is not the report's.
Finalizing stores the document as the year's final copy and completes the tax report step of the
annual audit.
