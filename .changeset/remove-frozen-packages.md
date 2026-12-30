---
---

Delete the five frozen packages: `gmail-listener`, `scraper-local-app`, `old-accounter`,
`hashavshevet-mesh` and `payper-mesh`. Nothing in the monorepo imported them, they were neither built
nor deployed from it, and their outdated dependencies kept most of the open security alerts alive.
`email-ingestion-gateway` replaced `gmail-listener`, and `scraper-app` replaced `scraper-local-app`
(`yarn scrape`). The code stays in git history, and published npm versions stay available.
