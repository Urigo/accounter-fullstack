---
'@accounter/server': patch
'@accounter/client': patch
---

Annual audit, step 4 (year-end financial charges): a charge counts as done by its ledger, not by
existing.

- `annualFinancialCharges.slots` gives each slot's status from its charge's stored ledger against a
  fresh generation: `DONE`, `STALE`, `FAILED` (with the reasons), `MISSING` or `NOT_CHECKED`, and
  whether the ledger lock covers it. `FinancialCharge.yearEndSlot` gives the same for one charge.
- The step shows the status of every charge and completes only when every required charge, and
  every optional one that exists, is up to date. An out-of-date charge can be regenerated from the
  step.
- A locked year whose stored ledger differs is shown as "Differs from the locked ledger", with no
  regeneration offered: a regeneration there would post corrections after the lock date. Approving
  the step records the difference in the approval note.
- A locked ledger that differs by rounding only (every account's net difference below 1 in local
  currency) counts as done, with `differsByRoundingOnly` set and a note in the step. An open charge
  that differs by as little is still out of date.
- Generating a charge whose ledger fails no longer reports success: the result's
  `yearEndSlot.status` is `FAILED`, and the app warns with the reason.
- A slot that is `FAILED` says whether a ledger was generated with errors (`generatedWithErrors`,
  stored but incomplete) or not generated at all; the step and the generate warning word the two
  apart.
- The recovery reserve charge books no record when there is no reserve to book, instead of a record
  of zero that could not be stored. The exchange revaluation charge of a business with nothing to
  revalue has an empty ledger instead of an error, so its year can be completed.
- An error caught while revaluing a bank deposit is shown only when it was written for the user; a
  missing exchange rate is shown as a failure reason.
