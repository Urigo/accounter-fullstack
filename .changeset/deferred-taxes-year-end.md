---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/mcp-server': minor
---

The year-end tax expenses charge books deferred taxes. In a tax loss year (a negative annual tax) it
debits deferred taxes receivable and credits deferred tax expenses with the negative tax. In a later
profitable year it uses the asset carried in from earlier years, up to the year's tax: it debits
deferred tax expenses, credits the asset and lowers the current tax by the same amount. The two tax
categories are new optional admin context settings, `deferredTaxAssetTaxCategory` (a balance sheet
category under the debtors sort code) and `deferredTaxExpensesTaxCategory` (on the sort code of the
tax expenses), stored in `businesses_admin` and set with `updateAdminContext` or the MCP
`accounter_update_admin_context` tool. A loss year with them unset gets a ledger error naming them,
where it booked nothing before; so does a deferred tax expenses category on another sort code than
the tax expenses. A profitable year reads the asset as the ledger stands, so the tax expenses charges
are generated in year order.

The ledger validation lists the settings to fix (`missingAdminContextTaxCategories`, an
`AdminContextTaxCategoryRole` per setting), and the charge's error section offers a button for each:
choose an existing tax category or create one (deferred tax expenses prefilled with the sort code of
the tax expenses), save it to the business settings and regenerate the charge's ledger.
