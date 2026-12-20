---
'@accounter/mcp-server': patch
---

Log the shape of tool-call arguments on every `tool call` usage line as `argumentShape`: sorted
object keys, value types and array lengths (with nested item shapes, bounded depth), and never
values or string contents. This makes client-side schema/validation failures diagnosable without
recording caller payloads.
