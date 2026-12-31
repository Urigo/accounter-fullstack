---
---

The root `yarn build` builds `@accounter/modern-poalim-scraper` again (`build:tools`). It was left
out when the build scripts were rewritten for Yarn v4, so its `dist` could fall behind its source:
`scraper-app` loads that `dist` at runtime, and a stale one made a Leumi scrape fail with
`leumi is not a function`. Tooling only; no release.
