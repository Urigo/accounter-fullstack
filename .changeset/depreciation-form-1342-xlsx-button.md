---
'@accounter/client': minor
---

The depreciation report gains an "Export form 1342 (XLSX)" button ("ייצוא טופס 1342 (XLSX)" in
Hebrew) next to the print button. It generates the form 1342 workbook for the filters on screen,
fresh on every click, and downloads it as `1342_depreciation_<year>.xlsx`; a failure shows a toast.
The base64 decoding the SHAAM 6111 download used is now a shared `base64ToBytes` helper.
