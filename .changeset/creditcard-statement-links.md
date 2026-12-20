---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/mcp-server': minor
---

Link bank credit card debits to the card statements they settle, for any bank and card issuer: a
stored statement link, a card's settlement bank account, a shared matcher with a
`LINK_CREDITCARD_STATEMENTS` automation step, and a charge panel that groups card transactions by
statement with confirm, link and unlink actions. The MCP
`accounter_create_financial_account` tool accepts a card's `settlementAccountId`.
