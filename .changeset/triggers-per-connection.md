---
---

Test only: the tests that store raw bank rows no longer switch the insert triggers off for every
connection, and no longer empty tables that other test files use at the same time. Both made
integration tests fail at random.
