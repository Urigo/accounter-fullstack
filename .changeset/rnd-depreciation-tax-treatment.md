---
'@accounter/server': patch
'@accounter/client': patch
---

A sixth sort code tax treatment, `RND_DEPRECIATION` ("פחת מו"פ"), for depreciation of R&D assets
that the books carry inside R&D expenses. A sort code with it stays in the R&D line of the P&L, but
is left out of R&D for tax: it is not added back with R&D (form 6111 line 190) and is not part of
the section 20A three-year spread (line 200), so it is deducted in its year as depreciation (lines
120 and 130).

No sort code has the treatment by default and the migration sets it on none, so every report
computes as before until a business sets it. Set it from the tax year the filing changes
(`classificationFromYear`): the years before keep their depreciation inside R&D for tax, their
thirds in the two following years included.
