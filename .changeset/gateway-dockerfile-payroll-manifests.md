---
'@accounter/email-ingestion-gateway': patch
---

Keeps the gateway Docker build working with the new `israeli-payroll` and `israeli-payroll-forms`
workspaces: the Dockerfile copies their manifests before `yarn install --immutable`, which otherwise
fails because Yarn tries to drop them from `yarn.lock`.
