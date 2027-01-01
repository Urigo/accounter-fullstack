# @accounter/masav-generator

## 0.1.0

### Minor Changes

- [#5986](https://github.com/Urigo/accounter-fullstack/pull/5986) [`9f8a50e`](https://github.com/Urigo/accounter-fullstack/commit/9f8a50ea38bb95be3b823902d3d71eda9b870dd6) Thanks [@Urigo](https://github.com/Urigo)! - The package is now ESM only and needs Node.js 22.12 or later (`green-invoice-graphql`: 22.15, as
  before). The API is unchanged. CommonJS code can still `require()` it on those versions; the separate
  CommonJS build is gone. Files under `dist` moved: `dist/esm`, `dist/cjs` and `dist/typings` are now
  just `dist`, so import from the package name. The npm package holds only the build, no longer the
  tests and sources.

- [#5539](https://github.com/Urigo/accounter-fullstack/pull/5539) [`451bb64`](https://github.com/Urigo/accounter-fullstack/commit/451bb64679c05975ad618897c71609381d382e22) Thanks [@Urigo](https://github.com/Urigo)! - New package: generate MASAV (מס"ב) credit-transfer files, such as a monthly salary run, from the
  institution's MASAV codes, a payment date and a list of payments. `generateMasavCreditFile` checks
  the whole input (reporting every problem with its path), sorts and balances the records as the
  MASAV specification requires, and returns the CP862 bytes with the total and warnings.

- [#6216](https://github.com/Urigo/accounter-fullstack/pull/6216) [`6bcddc4`](https://github.com/Urigo/accounter-fullstack/commit/6bcddc4adfa54e698b2b36541658bb483a4e04e5) Thanks [@Urigo](https://github.com/Urigo)! - `textEncoding` chooses how Hebrew names are written in the file, because banks read different ones:
  `CP862` (the default, as before), `MASAV_7BIT`, `WINDOWS_1255` or `UTF_8`.

### Patch Changes

- [#5813](https://github.com/Urigo/accounter-fullstack/pull/5813) [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235) Thanks [@Urigo](https://github.com/Urigo)! - Build with TypeScript 7.1 (`tsc` 7.1.2). The emitted JavaScript is unchanged apart from where a few
  comments land; declaration files differ only in union member order and quote style.
