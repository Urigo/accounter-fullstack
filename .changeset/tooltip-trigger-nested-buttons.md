---
'@accounter/client': patch
---

Fix nested `<button>` elements where a tooltip trigger wrapped a button: the merge-charges, CSV
download, close-document and issue-document buttons now merge the tooltip trigger onto the button
(`asChild`). The merge and CSV buttons show their tooltip through a wrapping span, so it still
appears while the button is disabled.
