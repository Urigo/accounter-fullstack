---
'@accounter/green-invoice-graphql': minor
'@accounter/israeli-payroll': minor
'@accounter/israeli-payroll-forms': minor
'@accounter/masav-generator': minor
'@accounter/opcn1214-generator': minor
'@accounter/pcn874-generator': minor
'@accounter/shaam-uniform-format-generator': minor
'@accounter/shaam6111-generator': minor
---

The package is now ESM only and needs Node.js 22.12 or later (`green-invoice-graphql`: 22.15, as
before). The API is unchanged. CommonJS code can still `require()` it on those versions; the separate
CommonJS build is gone. Files under `dist` moved: `dist/esm`, `dist/cjs` and `dist/typings` are now
just `dist`, so import from the package name. The npm package holds only the build, no longer the
tests and sources.
