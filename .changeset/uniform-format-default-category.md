---
'@accounter/server': patch
'@accounter/client': patch
---

Uniform format export: when charges with no tax category are in the books, the message now says to
choose a tax category for them, how many there are and where they are listed. It used to say that the
default tax category has no sort code and to choose one for it.
