---
'@accounter/server': minor
'@accounter/mcp-server': patch
---

Discussion counts and the open issues filter:

- `discussionSummary` on every charge, document and transaction: how many discussions it has, and
  how many are open issues. A charge counts its own and those on the documents and transactions it
  holds. A page of charges reads its summaries in one query.
- `discussionCounts`: the open issues of the businesses the request reads, and how many of them
  mention the caller. Notes, resolved issues and removed messages are not counted.
- `ChargeFilter.withOpenIssues`: charges with an open issue on themselves or on any document or
  transaction they hold. It combines with every other filter, the dates included. The charges tools
  of the MCP server accept it too.
