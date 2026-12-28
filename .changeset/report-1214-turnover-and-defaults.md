---
'@accounter/server': minor
'@accounter/client': minor
---

Form 1214: fewer fields typed by hand. Code 094 (turnover) is computed from the year's revenue in
the books. Declaration 834 (form 6111 obligation), when it is not answered, follows the turnover
against the year's threshold (256,410 ₪ for 2024 and 2025); an answer that disagrees with the
turnover is kept and flagged. Codes 072 and 081 default to 0, and an override other than 0 is noted
for review; codes 263, 122 and 162 default to their not-applicable values until the accountant
confirms how they map to the company profile's declarations. An info note names the codes that took
their defaults, since the accountant has yet to confirm them (263 is required, so its default would
otherwise hide that it is missing). Each amount row shows its default, and an override that differs
from the computed, regime or default amount is marked.
