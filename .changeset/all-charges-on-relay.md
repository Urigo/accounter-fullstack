---
'@accounter/client': patch
---

The All Charges screen reads the server through Relay, and its list loads as it is scrolled: the
first 30 charges show, and the next 30 load when the end of the list comes into view. The pager and
the page number in the URL are gone; an old link that carries one opens the start of the list. A
filter shown a moment ago comes back as it was left, without a request. Every other screen still
uses urql.
