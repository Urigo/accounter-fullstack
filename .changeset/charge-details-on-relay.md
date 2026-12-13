---
'@accounter/client': patch
---

On the All Charges screen, the details under an expanded row are read through Relay. Details that
were opened before show at once when the row is opened again, and are brought up to date in the
background. After an action in the details they update in place, without the sections collapsing.
With every row expanded, one request brings the details of each 30 rows as they load.
