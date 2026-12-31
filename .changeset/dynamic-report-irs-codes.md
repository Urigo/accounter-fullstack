---
'@accounter/client': minor
---

- **Dynamic report: IRS codes layer.** A new "IRS codes" switch in the toolbar (off by default,
  kept in the URL as `?irs=1`) adds a column with each entity's IRS code to both trees. A branch
  shows the code its entities share, or how many different codes it holds and how many entities
  have none, so a misclassified branch stands out.
- The code of a business or a tax category can be changed right from the report: the column is a
  searchable picker that saves to the entity straight away. It is not part of the template, so it
  never makes the draft dirty. Personal entities are shown read-only.
