---
---

Tests only: the browser tests' `settle` now counts its half second of quiet from the moment it is
called. A test that then checks that nothing was sent also sees a request that leaves a moment later.
