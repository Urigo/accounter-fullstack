---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/opcn1214-generator': patch
---

Tax incentive regimes: a new `tax_incentive_regimes` table records which regime of the Law for the
Encouragement of Capital Investments a business holds (approved, benefited, preferred, special
preferred, preferred technology or special preferred technology enterprise), over which tax years,
with the development area, industrial flag, election year, form 908 date, notice date and tax ruling
reference. Rows of different regimes may overlap; rows of the same regime may not (enforced by an
exclusion constraint, which enables the `btree_gist` extension). The server gains the `tax-incentives`
module (`AdminBusiness.taxIncentiveRegimes`, insert / update / delete mutations and
`taxIncentivesForYear`, which derives the active regimes, whether form 901א is required, the form
1214 defaults and the statutory tax rate), and the admin business page gains a "Tax incentives"
section to view, add, edit and delete regimes. Nothing reads the regimes yet: reports keep their
current behaviour until they are wired to them.

`@accounter/opcn1214-generator` now exports `earliestNoticeDate`, so the notice date derived from a
regime stays inside the window its validation rule accepts.
