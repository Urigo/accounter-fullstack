---
---

The prod-copy lockdown test waits for its pool's connections to close before dropping its scratch
database, so the drop no longer fails the run with an unhandled `57P01` error. No runtime change.
