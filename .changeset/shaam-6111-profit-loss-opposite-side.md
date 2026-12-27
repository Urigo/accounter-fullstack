---
'@accounter/server': patch
'@accounter/client': patch
---

The 6111 profit and loss section reports a line whose accounts net to the other side on its opposite
line, for the four pairs the form names as a gain and a loss of the same thing: exchange rate
differences (5030 and 5130), revaluation of financial assets and liabilities (5050 and 5150), capital
gains and losses on fixed assets (5210 and 5310) and other capital gains and losses (5220 and 5320).
A net exchange rate gain on the financing expense line 5030 is now reported as income on 5130, and a
net loss on the other capital gains line 5220 as a loss on 5320. Before, such a line carried a
negative amount, which the form does not accept, so the file was refused. Profit before tax (6666)
is the same to the shekel, and a year where no such line is on the other side is reported as before.
The report notes each such line among its validation issues, as information, and the rounding
tolerances of profit before tax and of the balance sheet count the lines as they were rounded,
before the move.
