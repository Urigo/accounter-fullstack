# israeli-payroll

An agent skill for paying an Israeli small business's monthly payroll. The month's numbers come from
one of two places: a payroll run in [Accounter](https://github.com/Urigo/accounter-fullstack)
(calculated there, approved by the payroll provider), or the payslips, pension report (תשלומי גמל)
and Form 102 an outside payroll accountant sends. Then the agent:

1. reconciles the amount to transfer per employee, each pension fund, Bituach Leumi and income tax,
   and gets your approval;
2. prepares the salary and pension batches at Bank Hapoalim Business by duplicating last month's, or
   the salaries as one MASAV file (from the Accounter run, or built with
   [`@accounter/masav-generator`](https://github.com/Urigo/accounter-fullstack/tree/main/packages/masav-generator));
3. pays Bituach Leumi through the payment-only form, and the bi-monthly income-tax withholding when
   due;
4. closes the month: checks the salary charge's reconciliation in Accounter, or drafts the pension
   payment confirmation back to the accountant.

You log in, type every one-time code and press every send, sign and pay button. The agent never
types a bank account number, and it cannot run, approve or finalize a payroll run in Accounter:
those stay with you and your payroll provider. The steps are in
[`skills/israeli-monthly-payroll/SKILL.md`](skills/israeli-monthly-payroll/SKILL.md).

With Accounter connected to your assistant, the agent reads the month's payroll and the business's
Bituach Leumi and withholding ids from it. Without it, the agent works from the accountant's files
and asks you for the ids.

## Install

In Claude Code:

```text
/plugin install israeli-payroll --marketplace Urigo/accounter-fullstack
```

On Claude Code older than 2.1.275, add the marketplace first:

```text
/plugin marketplace add Urigo/accounter-fullstack
/plugin install israeli-payroll@accounter
```

Other assistants that read `SKILL.md` skills (claude.ai and the Claude desktop app included): zip
the [`skills/israeli-monthly-payroll`](skills/israeli-monthly-payroll) folder and upload it, or copy
it into the assistant's skills folder.

## Keep your own details private

Put what is specific to your business (the accountant, the email thread, the business account, which
funds are training funds, a log of past runs) in a private skill of your own on top of this one, not
in a fork of this repository.
