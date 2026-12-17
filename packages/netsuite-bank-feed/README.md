# Accounter bank feed for NetSuite

Brings the bank transactions Accounter scrapes from Israeli banks into Oracle NetSuite's bank data
import, where finance matches them against NetSuite's own transactions (Transactions > Bank > Match
Bank Data). NetSuite's own bank feeds cover banks in the US and Europe, not Israeli ones.

It is a NetSuite SuiteCloud Development Framework (SDF) project with two plug-ins:

- **Accounter Bank Feed** (Financial Institution Connectivity Plug-in): lists the business's bank
  accounts in Accounter for linking, and downloads their transactions when an import runs.
- **Accounter Bank Feed Parser** (Financial Institution Parser Plug-in): turns the download into
  NetSuite's account and transaction data.

Both call Accounter's GraphQL API (`netSuiteBankFeedAccounts` and `netSuiteBankFeedTransactions`)
with an API key of the `netsuite_bank_feed` role. The role cannot change anything in Accounter. Like
the other API key roles, it can also read the queries that need only a signed-in caller, not just
the two above.

Nothing here is built or published with the monorepo. It is deployed into each NetSuite account with
the SuiteCloud CLI or the SuiteCloud extension for VS Code; the SDF project folder is `src`.

## What NetSuite receives

- One account per Accounter bank account and currency, since a NetSuite bank account has a single
  currency. The key it is linked by is the account number and the currency, e.g. `410915-ILS`.
  Accounts without transactions are not listed. Credit cards are not offered yet.
- For each transaction: the date it happened, the amount (positive for money in), a type code
  (`CREDIT`, `DEBIT` or `FEE`, mapped to NetSuite's bank data types of the same names), the
  counterparty's name in Accounter as the payee, the bank's description as the memo, the bank's
  reference number, and the Accounter transaction id, which NetSuite uses to skip duplicates.
- The account's balance at the end of the requested range, where the bank reports balances.

An account NetSuite asks for that Accounter no longer has comes back with a failure reason, which
NetSuite shows in the Banking Import History.

## Setting it up in a NetSuite account

1. **In Accounter**, as the business owner: Settings > API keys, generate a key with the role
   NetSuite Bank Feed. It is shown once.
2. **Set the server URL**: in `src/FileCabinet/SuiteScripts/accounter/accounter_bank_feed_lib.js`,
   set `ACCOUNTER_GRAPHQL_URL` to the Accounter server's GraphQL endpoint.
3. **Deploy** the `src` project to the NetSuite account (`suitecloud project:deploy`). The account
   needs server-side SuiteScript.
4. **Store the API key** in NetSuite: Setup > Company > API Secrets > New, with the ID
   `custsecret_accounter_bank_feed_key` and the key as the password. Restrict it to the two
   Accounter Bank Feed scripts and to the Accounter server's domain.
5. **Enable the plug-ins**: Customization > Plug-ins > Manage Plug-ins, tick Accounter Bank Feed and
   Accounter Bank Feed Parser. Both are deployed with status Testing; set them to Released once
   checked.
6. **Create the format profile**: Setup > Accounting > Financial Institution > New, then a format
   profile of type Bank Reconciliation with Connectivity Method Accounter Bank Feed and Transaction
   Parser Accounter Bank Feed Parser. Saving it schedules a daily import.
7. **Link the accounts**: on the format profile's Account Linking subtab, map each Accounter account
   to its NetSuite bank account. The first import brings the last 60 days, or from the Earliest
   Transaction Date for Import if set.

NetSuite runs at most one import per format profile every 30 minutes. Update Imported Bank Data on
the format profile or on Match Bank Data runs one now.

## Limits and open points

- The API key and the server URL live in the NetSuite account, not on the format profile, so one
  deployment serves one Accounter business. A second business in the same NetSuite account would
  need its own copy.
- Each plug-in function has 1,000 usage units; one import is one request to Accounter.
- Not yet run inside a NetSuite account: the scripts are tested against stand-ins for NetSuite's
  modules, and the queries against the Accounter schema.

## Tests

`__tests__/bank-feed-plugins.test.ts` (in the monorepo's unit project) checks that each script
parses as ES5, which SuiteScript 2.0 requires, loads them with stand-ins for `define` and the `N/`
modules, and validates the GraphQL they send against `schema.graphql` when codegen has produced it.
Prettier keeps trailing commas out of function calls in these files (see `prettier.config.mjs`), and
ESLint skips them.
