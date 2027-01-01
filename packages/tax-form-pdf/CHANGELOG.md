# @accounter/tax-form-pdf

## 0.1.0

### Minor Changes

- [#6178](https://github.com/Urigo/accounter-fullstack/pull/6178) [`ab0fc87`](https://github.com/Urigo/accounter-fullstack/commit/ab0fc87194b34ae52a19cc463482cf38dd27f862) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 1214 has a "form for signature": the tax authority's own PDF of the form, filled in from the
  very file that is transmitted, to download, print and sign. Every page carries a short identifier of
  that file, which can be downloaded from the same page. The new `@accounter/tax-form-pdf` package
  fills in official forms and checks what a filled form shows; the blank PDFs of 2024 and 2025 are in the repository. `read1214Records` reads a file field
  by field.
