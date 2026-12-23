---
'@accounter/client': patch
---

Extract the printable official-form building blocks of the Form 901א screen into a shared kit
(`screens/reports/tax-form-print-kit`): the A4 right-to-left sheet and its primitives, the issues
panel, the year/company controls and the print page shell. Form 901א now uses it; nothing changes
for its users. Form 973 will print with the same kit.
