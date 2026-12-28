---
'@accounter/server': patch
'@accounter/client': patch
---

A draft of the opening reclassification entry of accumulated depreciation. For a tax year in which
depreciation categories get their own accumulated depreciation account,
`depreciationOpeningReclassificationDraft` shows the lines that move the accumulated depreciation of
earlier years from the old account to each new one at 1 January, from the asset records, less what
ledger records from that date on already moved. It also shows where the ledger balance of the old
account differs from the asset records. Nothing is posted: the business admin tab shows the draft
with a button that copies the lines for a manual entry.
