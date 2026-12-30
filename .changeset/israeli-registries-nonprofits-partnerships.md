---
'@accounter/server': patch
'@accounter/client': patch
---

Looking an Israeli business up by its number covers companies, non-profits and partnerships (#4909):

- All three come from the registries that the Ministry of Justice publishes on data.gov.il. Companies
  came from the registry's website before, which turns servers away. The open data is renewed every
  day, so a company that was registered today is found tomorrow.
- `IsraeliCorporation` has a new field, `kind` (`COMPANY`, `NON_PROFIT` or `PARTNERSHIP`), and the
  card in the business form names the registry the details came from.
- A number that is not a corporation's, such as the ID number of a sole proprietor, is no longer sent
  to a registry.

The form of a new business starts with the country of the user's own business instead of Gabon.
