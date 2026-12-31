---
'@accounter/server': minor
'@accounter/client': minor
---

Charge matches suggest fewer and better candidates, and say why. A suggestion now names what it has
in common with the charge (the amount, the business, a document number in the payment details, the
dates), shown as badges next to the score. Candidates with too little in common, and documents of
the other direction (a supplier's invoice for money received), are no longer suggested. A card
payment in one currency is matched to an invoice in another at the day's exchange rate, and a
proforma number quoted by the payer counts even when the charge already holds the invoice. The
awaiting-match queue leaves out charges that never need a document (card company debits, bank
deposits, securities trades, transfers between own accounts) and charges that already hold an
invoice. Finding matches loads only the charges that can be a match.
