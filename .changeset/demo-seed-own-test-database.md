---
---

The demo seed test gets a database of its own, `accounter_demo_seed_test`, which its setup creates on
a local server and migrates. It used to share `accounter_test` with every other DB-backed test, and
the demo company it leaves there failed the suites that ran after it. Test tooling only; no release.
