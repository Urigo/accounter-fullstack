# masav-generator Package

MASAV credit-transfer file generator. The format, the choices the spec leaves open (Hebrew encoding
and order) and the sources are in `README.md`; keep it in step with the code.

- `tests/fixtures/salary-run.msv` was built from the spec's position tables, not by the generator.
  Never regenerate it from the generator's output: the test that compares the two is what checks the
  generator against the spec. It is `binary` in `.gitattributes`, so its CR LF endings survive.
- The repo is public. Every name, ID number, account and MASAV code in tests and docs must be made
  up.

## Verify

```bash
yarn workspace @accounter/masav-generator typecheck
yarn workspace @accounter/masav-generator build
yarn workspace @accounter/masav-generator test --run
```
