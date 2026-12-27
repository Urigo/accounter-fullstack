---
'@accounter/server': minor
'@accounter/client': minor
---

A dynamic report branch can now split its accounts by the side of their balance, as audited
statements present a group of counterparties: suppliers the company paid ahead (a debit balance) are
an asset, the suppliers it owes a liability. From a branch's menu in edit mode, "Accounts on the
other side…" picks the side and the branch those accounts are shown under, such as debit balances of
Suppliers under Advances to suppliers. Each account stays placed where it is. The report shows it,
and sums it, under the other branch while its balance is on that side, and marks it with the branch
it is placed under. Branch totals, the baseline comparison, approvals, comments, the CSV and the
Excel export all follow the split. The rule is saved with the template (`oppositeSide` on a branch's data).
