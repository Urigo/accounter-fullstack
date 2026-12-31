---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/shaam6111-generator': patch
'@accounter/mcp-server': patch
---

SHAAM 6111: the header is read from where each fact already lives, and unset facts are flagged.
The industry code, business type and reporting, accounting and bookkeeping methods are new admin
business fields (business page, admin tab); the currency follows the admin context's local
currency; IFRS and partnership come from the year's form 1214 declarations (882, 876); the
software registration number is Accounter's. Only what is the 6111's own (the audit opinion, which
is required, amounts in thousands, the IFRS option and partnership shares) is stored per business
and year, and edited on the 6111 header tab. The business description comes from the year's form
1214 profile, and the file numbers from the company identity.

Tax-adjustment lines 120/130 (depreciation), 182 (financing expenses on tax debts) and 183
(donations, from a new `donationsTaxCategoryId` admin-context category) are computed alongside the
gross 190/200 lines. Donations are added back on 183 only: the tax computation leaves them out of
taxable income until the section 46 credit is computed. Any non-total line takes a manual,
audit-logged amount through the new `updateShaam6111Settings` mutation, with a warning when that
moves taxable income (400, 500) away from the tax computation; the never-implemented
`updateShaam6111` and `shaam6111ByYear` are kept, deprecated. The tax computation uses the reported
business's admin context and sort codes. Annual audit step 16 can only be marked done once the year's 6111
validates, and is not ready when the report cannot be computed. The generator right-aligns the
business description, per the spec. The MCP `accounter_update_admin_context` tool sets the
donations category too.
