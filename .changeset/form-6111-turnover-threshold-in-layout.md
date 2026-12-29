---
'@accounter/opcn1214-generator': minor
'@accounter/server': patch
'@accounter/client': patch
---

Form 1214: the turnover above which form 6111 is due is a property of the tax year's form layout.

- `@accounter/opcn1214-generator`: `YearLayout.form6111TurnoverThreshold`, the amount the year's
  form prints at declaration 834 (256,410 in 2024 and in 2025). The layout generator reads it from
  the name of the 834 row, so a new year cannot be added without it.
- Server: the 834 answer from the turnover uses the layout's threshold instead of a table of its
  own, and `Report1214.form6111TurnoverThreshold` returns it.
- Client: the declarations of form 1214 show the threshold of the report's year from the server
  instead of a copy of the 2025 amount; the 2024 report now shows it as well.
