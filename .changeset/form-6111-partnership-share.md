---
"@accounter/shaam6111-generator": minor
"@accounter/server": patch
"@accounter/client": patch
---

Form 6111's file carries the share in a partnership's profit as its layout asks: in percent, with
two decimals. A share of 50% was written as 0.50%. The generator takes and returns the share in
percent, up to 100, and the report's settings accept decimals such as 33.33.
