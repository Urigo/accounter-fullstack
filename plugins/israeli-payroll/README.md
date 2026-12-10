# israeli-payroll

An agent skill for paying an Israeli small business's monthly payroll after the payroll accountant
sends the payslips, the pension report (תשלומי גמל) and Form 102:

1. reconcile net pay per employee, each pension fund and the Form 102 total, and get your approval;
2. prepare the salary and pension batches at Bank Hapoalim Business by duplicating last month's;
3. pay Bituach Leumi through the payment-only form, and the bi-monthly income-tax withholding when
   due;
4. draft the pension payment confirmation back to the accountant.

You log in, type every one-time code and press every send, sign and pay button. The agent never
types a bank account number. The steps are in
[`skills/israeli-monthly-payroll/SKILL.md`](skills/israeli-monthly-payroll/SKILL.md).

If [Accounter](https://github.com/Urigo/accounter-fullstack) is connected to your assistant, the
agent reads the business's Bituach Leumi and withholding ids from it. Without it, the agent asks you
for them.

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
