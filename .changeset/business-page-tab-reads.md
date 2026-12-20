---
"@accounter/server": patch
"@accounter/client": patch
---

The business page's Transactions and Documents tabs read less. Transactions no longer reads each
transaction a second time to resolve its fields. Documents lists 50 documents with a "Show more"
button instead of up to 1,000, and fetches the Green Invoice originals of a business's issued
documents with a few client searches instead of one request per document.
