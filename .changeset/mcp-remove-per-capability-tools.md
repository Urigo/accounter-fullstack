---
'@accounter/mcp-server': minor
---

The 42 per-capability tools (`accounter_search_charges`, `accounter_update_charge` and the rest) are
removed, and with them `MCP_LEGACY_TOOLS`. The server offers `accounter_search`, `accounter_query`,
`accounter_mutate` and `accounter_feedback` only; a call to a removed tool's name answers
`Unknown tool`. Everything those tools did is reached through the four, most of it as a ready-made
operation of the server's catalog (`searchCharges`, `updateCharge`, `vatReport`, …).

`bench:agent` now measures the four tools only. The comparison with the removed tools is recorded in
`bench/agent/README.md` and `docs/agent-api/README.md`.
