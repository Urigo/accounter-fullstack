---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/mcp-server': patch
---

A tax category follows its sort code's default IRS code unless it sets its own, and the forms say
which. Below the IRS code field, the tax category form and the new-tax-category dialog show
"Derived from sort code …" when the category has none of its own. An IRS code equal to the sort
code's default is flagged as a redundant override, with a button that clears it. Any other IRS code
is shown as an override of the default it replaces. The tax category page header marks the IRS code
it shows as the sort code default, a redundant override or an override. Picking a sort code that has
a default clears the category's own IRS code instead of copying the default in.

`insertTaxCategory` no longer copies the sort code's default into a category created without an
IRS code; the reports already fall back to the sort code's default. `updateTaxCategory` clears the
category's IRS code when `irsCode` is an explicit `null`, so it follows its sort code again; an
omitted `irsCode` still keeps the stored one. Existing categories are not changed.
