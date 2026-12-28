---
'@accounter/server': minor
'@accounter/client': patch
---

**A year's financial statements can be finalized, and next year prints them as its prior year.**
`finalizeFinancialStatements(year, ownerId, reason)` stores the document as computed at that moment,
with who finalized it and when. See `docs/financial-statements/spec.md`.

- `financialStatements(year, ownerId, version)` reads the draft (computed now, the default) or the
  `FINAL` copy as it was stored. A draft of a finalized year says when it was finalized, why, and
  whether it now prints differently from the final copy (`differsFromFinal`).
- Finalizing with a failing check is refused, in one sentence that names the checks, unless a
  reason is typed. Finalizing again replaces the copy and is recorded in the audit log. Finalizing
  marks step 12 of the year's annual audit as completed.
- The prior-year figure of each row is now the override in the settings (printed with its remark as
  a numbered footnote), else the figure the prior year's finalized statements printed for the same
  row, else computed from the books. `priorSource` is `FINALIZED` once the prior year is finalized,
  and its column prints even when that year's books are empty.
- A new check, `prior-year`: it fails while the prior year has figures and is not finalized, when
  the year does not open at the closing retained earnings that were printed, and for a row whose
  prior figure had to come from the books. It lists, as information, the rows where the books of
  the finalized year have changed since, and the overrides.
- The stored copy is read through a schema, so it stays readable when the document grows.

AI agents can finalize through `finalizeAnnualFinancialStatements` in the catalog; it is a
destructive mutation, so the first call returns a preview and a confirmation token. The new messages
have their Hebrew.
