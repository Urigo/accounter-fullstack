---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/mcp-server': patch
---

Tax categories and businesses follow their sort code's default IRS code unless they set their own,
and the forms say which. Below the IRS code field, a note says "Derived from sort code …" when the
tax category or business has none of its own. The note appears in the tax category form, the
new-tax-category dialog, the business configuration and the new-business dialog. An IRS code equal
to the sort code's default is flagged as a redundant override, with a button that clears it. Any
other IRS code is shown as an override of the default it replaces. The tax category page header,
the tax categories table and the businesses table show a derived IRS code, muted, and mark a
redundant override. Picking a sort code that has a default clears the entity's own IRS code instead
of copying the default in. Picking one without a default keeps a deliberate override, but clears an
IRS code that is only a copy of the previous sort code's default.

`insertTaxCategory` and `insertNewBusiness` no longer copy the sort code's default into an entity
created without an IRS code; the reports already fall back to the sort code's default.
`updateTaxCategory`, `updateBusiness` and `batchUpdateBusinesses` clear the IRS code when `irsCode`
is an explicit `null`, so the entity follows its sort code again; an omitted `irsCode` still keeps
the stored one. Clearing a business's IRS code in its configuration form used to be ignored on save;
it now clears it. Existing tax categories and businesses are not changed.
