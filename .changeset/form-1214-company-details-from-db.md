---
'@accounter/server': minor
---

Form 1214 company details now come from the DB where the year's profile saves no override. The
withholding file number is the admin business's withholding tax annual ID for the report year,
falling back to the number the 6111 report picks; a malformed annual ID is skipped with a warning.
`businesses_admin` gains `fax`, `occupation_description`, `mailing_address` and `books_address`
(exposed on `AdminBusiness` and `updateAdminBusiness`; omit to keep, null or empty to clear), which
feed the report's fax, line of business, mailing address (else the business address) and books
address. A stored fax that does not parse is skipped with a warning. The new
`Report1214.companyDbValues` field returns these DB values for the year next to the saved profile,
and the form 901א header falls back to the admin business's line of business for its activity
domain.
