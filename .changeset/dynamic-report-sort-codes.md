---
'@accounter/client': minor
---

- **Dynamic report: sort codes layer.** A "Sort codes" switch in the toolbar (off by default, kept
  in the URL as `?sortcodes=1`) adds a column with each entity's sort code to both trees, next to
  the IRS codes column. A branch shows the sort code its entities share, or how many different ones
  it holds and how many entities have none.
- The sort code of a business or a tax category can be changed right from the report, with a
  searchable picker of the owner's sort codes. It saves to the entity straight away and then
  fetches the report's figures again, so the entity moves to its new sort code's branch in the
  bank. The entity's IRS code is left as it is. Personal entities are shown read-only.
