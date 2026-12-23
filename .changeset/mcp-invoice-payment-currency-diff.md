---
'@accounter/server': minor
'@accounter/mcp-server': minor
---

Make the "Invoice-Payment currency difference" switch reachable from the MCP server. The server
gains a `withInvoicePaymentCurrencyDiff` `ChargeFilter` field that keeps only the charges with the
switch on. `accounter_search_charges` and `accounter_get_charges` accept it, and
`accounter_get_charges` reports each charge's `isInvoicePaymentDifferentCurrency` (false when
unset).
