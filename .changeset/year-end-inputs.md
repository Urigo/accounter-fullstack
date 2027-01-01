---
'@accounter/server': patch
'@accounter/client': patch
---

Annual audit, step 4 (year-end financial charges): a new charge is not created while data
it is computed from is missing.

- `annualFinancialCharges.slots.inputs` lists what each charge is computed from, each present or
  missing, with what exactly is missing: the 31/12 price of a security, the December vacation
  balance of an employee, the exchange rate of a currency and so on. The step shows what is missing
  on the charge, with a link to where it is entered.
- Creating a charge without a required input is refused with a message that names
  it (`YEAR_END_INPUTS_MISSING`), before anything is created. `generateFinancialCharges` skips such a
  charge, and then the tax expenses too. A charge that exists can still be regenerated from what there
  is, as before; the step shows what it lacks and stays open.
- Until the period has ended, what is only known at its end (a 31/12 price or rate, the December
  salary record) is not missing: the latest known value is used, and the charge is an estimate. The
  step and the charge say so and give the date of each value used, and the ledger records start with
  "(estimate)". An estimate does not complete the step, and the day after the period ends it is out
  of date until it is regenerated from the real figures.
- Locking the ledger needs a written reason while a year-end charge in the period is an estimate, or
  still lacks a required input after the period ended (`LedgerLockBlockerReason.ESTIMATE`).
- Not required, only pointed out: the units and cost of a security, a recovery day value that is
  not published yet, the asset register, and the other charges the tax expenses are computed after.
- An error caught while generating the ledger of an asset disposal is shown only when it was written
  for the user.
