---
'@accounter/server': patch
---

Email ingestion now looks at the documents of an email together, and at what the supplier sent
before:

- When an email carries the same invoice twice, such as attached and in the body, the supplier's own
  file is kept and the other copy is stored as `OTHER`, so the charge counts it once. Copies have
  the same kind, number, total and currency. An invoice and its receipt are both kept.
- A receipt that arrives alone and names its invoice is stored as `INVOICE_RECEIPT`, under the
  invoice number, when the supplier's recent documents show that it sends no separate invoice. A
  supplier without earlier documents, or with separate invoices, keeps its receipts as they are.
