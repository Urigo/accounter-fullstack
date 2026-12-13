---
'@accounter/mcp-server': minor
---

Add three write tools for setting up a new bank or payment platform:
`accounter_create_tax_category`, `accounter_create_financial_account` and
`accounter_update_admin_context`. Like the other write tools, they are only exposed with
`MCP_ENABLE_WRITE_TOOLS=1`.
