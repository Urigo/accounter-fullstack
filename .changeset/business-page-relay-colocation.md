---
"@accounter/client": patch
"@accounter/server": patch
---

The business and tax category pages declare their data in Relay fragments and queries beside the
components that read it, instead of Relay copies of urql queries. Businesses and tax categories
implement `Node`, so `node(id:)` fetches them, and the charges filter narrows to the given
businesses before it builds a charge's summary. Pointing at a tab of either page fetches its data,
so it opens without waiting.
