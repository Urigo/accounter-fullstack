---
'@accounter/email-ingestion-gateway': patch
---

Build the Docker image on the Playwright version the package uses (1.66.1). The older image did not
have the browser build that newer Playwright versions launch, so email bodies got no PDF.
