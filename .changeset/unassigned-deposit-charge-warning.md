---
'@accounter/server': minor
'@accounter/client': minor
---

The charges tables, All Charges included, now flag a bank deposit charge that is not assigned to a
bank deposit yet: a "No deposit assigned" warning with a red dot under the Tax Category / Trip
column, whose tooltip says to expand the charge to assign it. A charge that is assigned shows its
deposit's name there instead. The server adds `BankDepositCharge.deposit`, the deposit the charge
is assigned to (null until it is).
