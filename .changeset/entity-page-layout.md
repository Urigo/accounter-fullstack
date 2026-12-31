---
'@accounter/client': patch
---

Extract the business page's header, tab strip and tab content into a shared `EntityPageLayout`, so
other entity pages can reuse it. The tab strip's column count now follows the number of visible
tabs.
