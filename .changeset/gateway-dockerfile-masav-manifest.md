---
'@accounter/email-ingestion-gateway': patch
---

Fixes the gateway Docker build: the Dockerfile now copies the `masav-generator` workspace manifest
before `yarn install --immutable`, which otherwise failed because Yarn tried to drop that workspace
from `yarn.lock`.
