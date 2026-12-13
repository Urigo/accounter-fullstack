---
'@accounter/server': minor
'@accounter/mcp-server': minor
---

Business suggestion data gains `transactionRules`: a rule suggests its business for a transaction
when every condition it sets holds: all of its `phrases` in the description, an exact signed
`amount`, a `sourceOrigin`, and a `direction` (`INCOME` or `EXPENSE`). They are matched together
with the phrases: the higher priority wins, then the rule with more conditions. They are exposed as
`Suggestions.transactionRules`, set through `SuggestionsInput.transactionRules` (and the
`accounter_update_business` / `accounter_create_business` MCP tools), and replace the per-tenant
business ids that were hard-coded in the transaction suggestions resolver. Saving a business's
suggestions no longer drops its `emailIngestion` settings.
