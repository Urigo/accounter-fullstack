---
'@accounter/server': minor
'@accounter/client': minor
---

Show the full SWIFT message of a foreign transfer. A transaction that came from one has a "SWIFT"
button next to its amount, which opens the sender as the bank received it, the references, the
ordered and settled amounts, the banks on the way, the payment details and the charges. The same
fields are on `Transaction.swiftTransfer` in the API. The bank scrape already stored them, so
transfers scraped before this are covered too.
