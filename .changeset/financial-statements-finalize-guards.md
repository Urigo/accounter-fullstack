---
'@accounter/server': minor
'@accounter/client': patch
---

**Financial statements: saving and finalizing are guarded.** See
`docs/financial-statements/spec.md`.

- **A save can refuse to overwrite someone else's change.** `saveFinancialStatementsSettings` takes
  an optional `expectedUpdatedAt`, the `updatedAt` the settings were read with. When the stored
  settings were changed since, the save is refused and says to read them again. Two saves that start
  from the same settings cannot both pass. Without the argument a save replaces what is stored, as
  before.
- **An AI agent cannot change three things in the settings**: whether a note is reviewed, the
  approval (its date and the signatories) and the auditor's report. It sends them back as they are
  stored, and a save that changes one is refused with a sentence that names it. A note an agent
  adds is not reviewed, and a note whose text an agent changes is stored as not reviewed. The rest
  of the settings stays open to agents, and a person's save is not affected.
- **A replaced final copy is kept.** Finalizing a year again used to discard the copy it replaced.
  It is now moved to a new table, `financial_statements_replaced_finals`, with who had finalized it,
  when and why, and who replaced it.
- **A year that has not ended is not finalized without a reason**, as a year with a failing check
  is not.

The new messages have their Hebrew.
