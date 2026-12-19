---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/shaam6111-generator': patch
'@accounter/mcp-server': patch
---

SHAAM 6111: the header comes from stored per-business, per-year settings (edited on the 6111 header
tab; the audit opinion is set every year) instead of hard-coded values, and unset fields are
flagged. The business description comes from the year's form 1214 profile. Tax-adjustment lines 120/130 (depreciation), 182 (financing expenses on tax debts) and 183
(donations, from a new `donationsTaxCategoryId` admin-context category) are computed alongside the
gross 190/200 lines, and any non-total line takes a manual, audit-logged amount through
`updateShaam6111` (the unimplemented `shaam6111ByYear` query is removed). The tax computation uses the reported business's admin context. Annual
audit step 16 can only be marked done once the year's 6111 validates. The generator right-aligns
the business description, per the spec. The MCP `accounter_update_admin_context` tool sets the
donations category too.
