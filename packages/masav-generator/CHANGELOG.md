# @accounter/masav-generator

## 0.1.0

### Minor Changes

- [#5539](https://github.com/Urigo/accounter-fullstack/pull/5539) [`451bb64`](https://github.com/Urigo/accounter-fullstack/commit/451bb64679c05975ad618897c71609381d382e22) Thanks [@Urigo](https://github.com/Urigo)! - New package: generate MASAV (מס"ב) credit-transfer files, such as a monthly salary run, from the
  institution's MASAV codes, a payment date and a list of payments. `generateMasavCreditFile` checks
  the whole input (reporting every problem with its path), sorts and balances the records as the
  MASAV specification requires, and returns the CP862 bytes with the total and warnings.
