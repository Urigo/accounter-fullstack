---
'@accounter/israeli-payroll': patch
'@accounter/israeli-payroll-forms': patch
'@accounter/shaam-uniform-format-generator': patch
---

Declare class fields instead of constructor parameter properties, so the package compiles with
`erasableSyntaxOnly`. No change to the public API.
