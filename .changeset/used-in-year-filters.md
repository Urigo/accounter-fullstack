---
'@accounter/server': patch
'@accounter/client': patch
'@accounter/mcp-server': patch
---

The tax categories and businesses screens can be narrowed to what one year's ledger uses: a debit or
credit entity of a ledger record whose invoice date falls in that year, as the yearly reports count
it. The server takes it as `taxCategories(usedInYear:)` and `BusinessFilter.usedInYear`, and
`accounter_list_businesses` as `usedInYear`. The tax categories screen has a "Used in" year select,
the businesses filter dialog a "Used in year" field, both kept in the URL, and the annual audit's
step 5a links to both, filtered to the audited year.
