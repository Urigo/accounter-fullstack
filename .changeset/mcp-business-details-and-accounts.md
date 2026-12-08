---
'@accounter/mcp-server': minor
---

Two read-only tools for what a business's Contact and Accounts tabs show.
`accounter_get_business_details` returns the details stored on businesses by id (name, Hebrew name,
tax / company number, country, address, contact emails, phone and website), for your own businesses
and for any directory business visible to you. `accounter_list_financial_accounts` lists the
financial accounts of the businesses in scope with their currencies, tax categories and bank details;
account numbers and IBANs are masked to their last four digits unless the call passes
`includeBankDetails: true`.
