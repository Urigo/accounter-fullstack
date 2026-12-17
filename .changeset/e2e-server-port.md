---
---

`E2E_SERVER_PORT` moves the e2e suite's server off port 4000, so the browser tests can run beside a
dev server (`E2E_SERVER_PORT=4100 E2E_CLIENT_PORT=4283 yarn test:e2e`). The client build goes into
`dist-e2e-<port>` for any other port. Test tooling and docs only; no release.
