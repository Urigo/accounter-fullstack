---
'@accounter/server': minor
---

Connect an Oracle NetSuite account. `setNetSuiteCredentials` saves the account ID, the integration
record's client ID, the certificate ID and the private key (encrypted, never returned); the server
signs OAuth 2.0 client-credentials tokens with the key, so no client secret is kept. The new
`netSuiteAccount` query reads the account live: subsidiaries, employees, expense categories and
expense reports with their lines, including the Israeli localization's Travel Record and
non-deductible account fields. Nothing is stored or written back to NetSuite yet.
