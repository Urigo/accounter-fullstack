---
'@accounter/email-ingestion-gateway': patch
---

Email bodies are rendered to PDF without `inline-css`. Chromium applies the styles itself, so an
email with many CSS rules no longer blocks the gateway, and print styles in the email now take
effect. The browser context is also offline, which stops `<link rel="prefetch">` from reaching the
sender's server.
