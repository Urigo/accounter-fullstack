---
'@accounter/modern-poalim-scraper': patch
---

Bank deposits: `getDepositsTaxEventDetail` fetches the detail of one Poalim deposits tax event (the
product it belongs to, the bank's reference, the principal and currency, the interest in the
deposit currency, and the tax rate, exemption and amounts collected), addressed by the list row's
executing date and daily serial, with a strict zod schema.
