---
'@accounter/server': patch
'@accounter/client': patch
---

Manual automations merge a Bank Hapoalim transfer fee that came with a reference of its own into the
charge of the same-day transfer it was charged for. The transfer is picked by its kind (to another
account, to another bank): the step learns what each kind costs from the fees already matched, and
merges a day only when its fees and transfers pair up one to one. Voucher payments are left out:
the bank charges them no transfer fee.
