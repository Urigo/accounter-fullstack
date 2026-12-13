---
'@accounter/client': patch
---

A production build now loads each GraphQL document with the screen that uses it instead of with the
entry chunk. The JavaScript every page loads first shrinks from about 2.4 MB to 1.5 MB before
compression (482 KB to 440 KB gzipped), and a cold load of All Charges from 2.9 MB to 2.3 MB. The
dev server is unchanged.
