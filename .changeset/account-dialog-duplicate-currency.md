---
'@accounter/client': patch
---

The account dialog refuses the same currency twice, and "Add Currency" starts the new row on a
currency the account doesn't list yet. Since creating an account saves its currencies, a repeated
one failed the whole create with only "Failed to create financial account".
