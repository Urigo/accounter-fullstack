---
'@accounter/server': patch
'@accounter/client': patch
---

Annual audit, step 4 (year-end financial charges): a charge is not generated while data it is
computed from is missing.

- `annualFinancialCharges.slots.inputs` lists what each charge is computed from, each present or
  missing, with what exactly is missing: the 31/12 price of a security, the December vacation
  balance of an employee, the exchange rate of a currency and so on. The step shows what is missing
  on the charge, with a link to where it is entered.
- Generating or regenerating a charge without a required input is refused with a message that names
  it (`YEAR_END_INPUTS_MISSING`), before anything is created. That includes a period that has not
  ended, whose exchange rates do not exist yet. `generateFinancialCharges` skips such a charge, and
  then the tax expenses too. With every input there, nothing changes.
- Not required, only pointed out: the units and cost of a security, a recovery day value that is
  not published yet, the asset register, and the other charges the tax expenses are computed after.
- An error caught while generating the ledger of an asset disposal is shown only when it was written
  for the user.
