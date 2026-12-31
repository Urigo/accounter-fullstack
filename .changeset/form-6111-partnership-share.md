---
"@accounter/shaam6111-generator": minor
"@accounter/server": patch
"@accounter/client": patch
---

Form 6111's file carries the share in a partnership's profit as its layout asks: in percent, with
two decimals. A share of 50% was written as 0.50%. The report's
settings accept decimals such as 33.33, and a partner's share of 0 is written as 0, not as "not
applicable".

For users of `@accounter/shaam6111-generator`: `partnershipProfitShare` is now in percent on both
sides. Code that passed 5000 for 50% has to pass 50, and `parseReport` returns 50, or `undefined` for
999999 ("not applicable"). A share over 100, or with more than two decimals, is refused.
