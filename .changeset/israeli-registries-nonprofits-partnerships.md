---
'@accounter/server': patch
'@accounter/client': patch
---

Support non-profit and partnership lookups in the Israeli registry check (#4909):

- `IsraeliCorporationsRegistryClient` routes 58… numbers to the Ministry of Justice non-profits
  open-data dataset, 55…/53… to the partnerships dataset, and other 9-digit numbers to the existing
  Corporations Authority search. Open-data queries use the CKAN datastore API with the number as
  an integer filter, restore `~` to `"` in text values, parse `dd/MM/yyyy` and ISO dates, and treat
  a failed CKAN request/missing resource as an upstream error rather than "not found".
  Results keep the one-hour hit/miss cache, timeout and error handling.
- The `IsraeliCorporation` GraphQL type gains `kind: IsraeliCorporationKind!`
  (`COMPANY`/`NON_PROFIT`/`PARTNERSHIP`).
- The business form's lookup card shows the registry/kind and updated "not found" notice for all
  three registry types.
