---
'@accounter/server': patch
---

The 6111 profit and loss section reports a line whose accounts net to the other side on its opposite
line, as the balance sheet already does. A net exchange rate gain on the financing expense line 5030
is reported as income on 5130, and a net loss on the other capital gains line 5220 as a loss on
5320; the same holds for banks (5010 and 5110), related parties (5020 and 5121, 5025 and 5122),
revaluation of financial assets and liabilities (5050 and 5150), capital gains and losses on fixed
assets (5210 and 5310), miscellaneous other income and expenses (5290 and 5390), and other financing
income (5190, to 5090). Before, such a line carried a negative amount, which the form does not
accept, so the file was refused. Profit before tax (6666) is the same to the shekel, and a year
where no such line is on the other side is reported as before.
