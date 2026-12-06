---
'@accounter/server': minor
---

Added the `report901a(ownerId, year)` query: the data of form 901א, the annual notice of an
industrial preferred enterprise (s.18A of the Law for the Encouragement of Capital Investments). It
is read-only and computed from the books: the header (company, file number, address, activity
domain, assessing office, form 908 date, development area), the markets table (Israel, each market
above 5% of the sales, the other markets and the total, in whole shekels and shares that add up to
exactly 100%), the market population threshold of the year and the competitiveness test of s.18A(c)(1) (no market over 75% of the sales, or 25% to one large market). The
total equals the Profit and Loss revenue; revenue with no customer or country is returned
separately as an error issue. Issues also flag missing header data, likely foreign customers
recorded as Israeli, and a mismatch with form 6111 (active business only). The report is returned
with `required: false` when the owner's tax incentive regimes do not require the form for the year.
