---
'@accounter/shaam-uniform-format-generator': minor
'@accounter/server': patch
'@accounter/client': patch
---

- The header of the uniform format files no longer holds made-up software details. The package takes
  them in a new optional `software` input. What is left out is written as zeros (registration number,
  vendor VAT number) or as `unknown` (name, version, vendor name). Until now every file said
  `12345678`, `SHAAM Generator`, `1.0.0`, `123456782` and `Accounter`.
- The package also takes the company's number at the Registrar of Companies
  (`business.companyRegistrarNumber`) and its withholding file (`business.withholdingFileNumber`),
  and returns both when it parses files.
- The server reads the software details from the new optional `SOFTWARE_*` variables, and fills in the
  address, the company number and the withholding file of the business where the books hold them.
- While no registration number is set, every export warns that the software is not registered with the
  Tax Authority and that its files are not official files to hand in.
