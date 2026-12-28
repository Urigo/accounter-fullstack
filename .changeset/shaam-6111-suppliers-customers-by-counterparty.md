---
'@accounter/server': patch
'@accounter/client': patch
---

The 6111 balance sheet places suppliers and customers by who they are, not only by the line they
are mapped to. A supplier the company owes is reported under local suppliers (9210) or suppliers
abroad (9220) by its country, whichever of the two it is mapped to. A debit balance mapped to
advances from customers (9370) no longer stays there as a negative amount: a customer's goes to
local customers (7310) or customers abroad (7320), and anyone else's to advances to suppliers
(7410). A business with a client record is a customer; an account that is not a business goes to
7310, with a warning. The report also warns when the year's balance sheet template of the dynamic
report, which the financial statements are built from, shows an account on the other side of the
balance sheet than form 6111 does.
