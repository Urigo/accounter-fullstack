---
'@accounter/mcp-server': minor
'@accounter/server': patch
---

Two MCP tools for the saved beneficiaries of foreign bank transfers:
`accounter_list_transfer_beneficiaries` lists them with the business each one is (filter by name,
or to those without a business), and `accounter_set_transfer_beneficiary_business` sets or clears
that business, which later transfers to the beneficiary take as their counterparty. On the server,
`bankTransferBeneficiaries` now returns every beneficiary in the request's business scope (it read
only the admin context's business), and `BankTransferBeneficiary` gains `ownerId`.
