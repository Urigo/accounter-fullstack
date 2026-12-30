---
"@accounter/tax-form-pdf": minor
"@accounter/opcn1214-generator": minor
"@accounter/israeli-payroll-forms": patch
"@accounter/server": minor
"@accounter/client": minor
---

Form 1214 has a "form for signature": the tax authority's own PDF of the form, filled in from the
very file that is transmitted, to download, print and sign. Every page carries a short identifier of
that file, which can be downloaded from the same page. The new `@accounter/tax-form-pdf` package
fills in official forms and checks what a filled form shows; the blank PDFs are downloaded with
`yarn workspace @accounter/opcn1214-generator fetch-templates`. `read1214Records` reads a file field
by field.
