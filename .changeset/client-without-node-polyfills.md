---
'@accounter/client': patch
---

The client no longer ships Node.js polyfills. They were there only for `iconv-lite`, which encoded
the two uniform format files as ISO-8859-8; a small encoder built on the browser's own code page
does that now. This also removes `elliptic`, which has an open security advisory and no fix, from the
dependency tree.
