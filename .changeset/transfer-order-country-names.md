---
'@accounter/server': patch
---

The manual automations step that fills business details from bank transfer orders now reads the
bank's country names the way banks write them ("UNITED STATES", "U.S.A.", "UNITED KINGDOM",
"KOREA, REPUBLIC OF"), so the placeholder country (GAB) is replaced for them too; before, only names
matching the ISO list exactly resolved. An address line an earlier run wrote with the bank's
zero-padded building number is cleaned without asking, and zero padding alone no longer shows a
business for review.
