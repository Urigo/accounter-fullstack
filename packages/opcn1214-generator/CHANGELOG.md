# @accounter/opcn1214-generator

## 0.2.0

### Minor Changes

- [#6178](https://github.com/Urigo/accounter-fullstack/pull/6178) [`ab0fc87`](https://github.com/Urigo/accounter-fullstack/commit/ab0fc87194b34ae52a19cc463482cf38dd27f862) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 1214 has a "form for signature": the tax authority's own PDF of the form, filled in from the
  very file that is transmitted, to download, print and sign. Every page carries a short identifier of
  that file, which can be downloaded from the same page. The new `@accounter/tax-form-pdf` package
  fills in official forms and checks what a filled form shows; the blank PDFs of 2024 and 2025 are in the repository. `read1214Records` reads a file field
  by field.

- [#6102](https://github.com/Urigo/accounter-fullstack/pull/6102) [`89bba4c`](https://github.com/Urigo/accounter-fullstack/commit/89bba4cdd06b95b6b661e90b9fe50062a1634c41) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 1214: the turnover above which form 6111 is due is a property of the tax year's form layout.
  
  - `@accounter/opcn1214-generator`: `YearLayout.form6111TurnoverThreshold`, the amount the year's
    form prints at declaration 834 (256,410 in 2024 and in 2025). The layout generator reads it from
    the name of the 834 row, so a new year cannot be added without it.
  - Server: the 834 answer from the turnover uses the layout's threshold instead of a table of its
    own, and `Report1214.form6111TurnoverThreshold` returns it.
  - Client: the declarations of form 1214 show the threshold of the report's year from the server
    instead of a copy of the 2025 amount; the 2024 report now shows it as well.

- [#5986](https://github.com/Urigo/accounter-fullstack/pull/5986) [`9f8a50e`](https://github.com/Urigo/accounter-fullstack/commit/9f8a50ea38bb95be3b823902d3d71eda9b870dd6) Thanks [@Urigo](https://github.com/Urigo)! - The package is now ESM only and needs Node.js 22.12 or later (`green-invoice-graphql`: 22.15, as
  before). The API is unchanged. CommonJS code can still `require()` it on those versions; the separate
  CommonJS build is gone. Files under `dist` moved: `dist/esm`, `dist/cjs` and `dist/typings` are now
  just `dist`, so import from the package name. The npm package holds only the build, no longer the
  tests and sources.

- [#5897](https://github.com/Urigo/accounter-fullstack/pull/5897) [`8c3867c`](https://github.com/Urigo/accounter-fullstack/commit/8c3867cff39c4b03269739145e472f4185a0f1bf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax year 2025 now uses SHAAM's own 2025 specification of the 1214 OPCN file (dated 01/03/2026)
  instead of a provisional copy of the 2024 layout.
  
  - `declarations.fewMembersCompany62A` (1000@1032) is a required yes/no in a 2025 report (`true` → 1,
    `false` → 2; absent is `field.required`). In 2024 it stays an optional mark.
  - New `declarations.undistributedProfitsSection6Applies` (1000@1103, yes/no), for 2025 only: a 2024
    report that sets it gets `input.shape`.
  - New record 1000 codes for 2025: `073`, `166`, `167`, `169`, `170`, `171`, `173`, `175` (amounts, 0
    allowed). In a 2024 report they are `input.unknownCode`.
  - The warning `struct.taxYear.provisionalLayout` is removed: no year borrows another year's layout
    any more.

- [#5076](https://github.com/Urigo/accounter-fullstack/pull/5076) [`62e60f7`](https://github.com/Urigo/accounter-fullstack/commit/62e60f7a15fe1ae0f3c1a41b626e7375e74d1f94) Thanks [@gilgardosh](https://github.com/gilgardosh)! - New package: generate, validate and parse SHAAM form 1214 (Israeli corporate annual return) OPCN
  files for tax years 2024 and 2025. `validate1214` returns every error and warning with a stable rule
  ID and input path, `generate1214` writes the windows-1255 file, `generate1214Batch` and
  `parse1214Batch` handle OPCN batch files of up to 50 reports, `parse1214` reads a file back into
  the typed input, and `parseResponseFile` reads SHAAM's response file (`shumot.shg`). The rule
  catalogue is exported as `RULES`.

- [#5717](https://github.com/Urigo/accounter-fullstack/pull/5717) [`7994d33`](https://github.com/Urigo/accounter-fullstack/commit/7994d338b83d59677512c33613da25a4aeef3e80) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Export `withholdingFileNumberProblem`, which checks a withholding file number (תיק ניכויים,
  1000@225) on its own by the rules a report applies to it: `'format'` when it is not 9 digits
  starting with 9 (`main.withholdingFile.format`), `'checkDigit'` when its check digit fails
  (`field.checkDigit`), `null` when it is valid. `main.withholdingFile.format` now uses the same
  pattern.

- [#5710](https://github.com/Urigo/accounter-fullstack/pull/5710) [`a5b530e`](https://github.com/Urigo/accounter-fullstack/commit/a5b530e1776d453d70edf0c6c7ceb773bb7bdabd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop requiring the withholding file number (תיק ניכויים, 1000@225) to be derived from the company
  file number. Per the Tax Authority's form 126 file structure it is `9`, a 2-digit assessing-office
  code, a 5-digit serial and a check digit, so the rule `main.withholdingFile.companyNumber` rejected
  real numbers. It is replaced by `main.withholdingFile.format` (9 digits starting
  with 9); the check digit is still checked by `field.checkDigit`.

### Patch Changes

- [#5039](https://github.com/Urigo/accounter-fullstack/pull/5039) [`2f28e2e`](https://github.com/Urigo/accounter-fullstack/commit/2f28e2e0ff970ab437f67f0aaf76f7de7e72a5ae) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`iconv-lite@0.7.3` ↗︎](https://www.npmjs.com/package/iconv-lite/v/0.7.3) (to `dependencies`)

- [#6169](https://github.com/Urigo/accounter-fullstack/pull/6169) [`7fe9d29`](https://github.com/Urigo/accounter-fullstack/commit/7fe9d293c186feea655c2fcecea93d8a5575d45e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`iconv-lite@0.7.4` ↗︎](https://www.npmjs.com/package/iconv-lite/v/0.7.4) (from `0.7.3`, in `dependencies`)

- [#6178](https://github.com/Urigo/accounter-fullstack/pull/6178) [`ab0fc87`](https://github.com/Urigo/accounter-fullstack/commit/ab0fc87194b34ae52a19cc463482cf38dd27f862) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`@accounter/tax-form-pdf@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/tax-form-pdf/v/workspace:^) (to `dependencies`)

- [#5035](https://github.com/Urigo/accounter-fullstack/pull/5035) [`c74729f`](https://github.com/Urigo/accounter-fullstack/commit/c74729f60ba556926deb5b68a601cf61cb52142f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add the developer specification, the implementation plan and the verified 2024 record layout data
  (CSV, extracted from SHAAM's form 1214 specification) for the form 1214 OPCN generator.

- [#5423](https://github.com/Urigo/accounter-fullstack/pull/5423) [`7cae75a`](https://github.com/Urigo/accounter-fullstack/commit/7cae75ad5d9ba36413cda04fdce88e327c61aab5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax incentive regimes: a new `tax_incentive_regimes` table records which regime of the Law for the
  Encouragement of Capital Investments a business holds (approved, benefited, preferred, special
  preferred, preferred technology or special preferred technology enterprise), over which tax years,
  with the development area, industrial flag, election year, form 908 date, notice date and tax ruling
  reference. Rows of different regimes may overlap; rows of the same regime may not (enforced by an
  exclusion constraint, which enables the `btree_gist` extension). The server gains the `tax-incentives`
  module (`AdminBusiness.taxIncentiveRegimes`, insert / update / delete mutations and
  `taxIncentivesForYear`, which derives the active regimes, whether form 901א is required, the form
  1214 defaults and the statutory tax rate), and the admin business page gains a "Tax incentives"
  section to view, add, edit and delete regimes. Nothing reads the regimes yet: reports keep their
  current behaviour until they are wired to them.
  
  `@accounter/opcn1214-generator` now exports `earliestNoticeDate`, so the notice date derived from a
  regime stays inside the window its validation rule accepts.

- [#5813](https://github.com/Urigo/accounter-fullstack/pull/5813) [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235) Thanks [@Urigo](https://github.com/Urigo)! - Build with TypeScript 7.1 (`tsc` 7.1.2). The emitted JavaScript is unchanged apart from where a few
  comments land; declaration files differ only in union member order and quote style.
- Updated dependencies [[`ab0fc87`](https://github.com/Urigo/accounter-fullstack/commit/ab0fc87194b34ae52a19cc463482cf38dd27f862)]:
  - @accounter/tax-form-pdf@0.1.0
