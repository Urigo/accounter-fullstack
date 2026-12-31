# Accounter bank feed for NetSuite

Brings the bank and credit card transactions Accounter scrapes from Israeli banks and card issuers
into Oracle NetSuite's bank data import, where finance matches them against NetSuite's own
transactions (Transactions > Bank > Bank Matching and Reconciliation > Match Bank Data). NetSuite's
own bank feeds cover banks in the US and Europe, not Israeli ones.

It is a NetSuite SuiteCloud Development Framework (SDF) project with two plug-ins:

- **Accounter Bank Feed** (Financial Institution Connectivity Plug-in): lists the business's bank
  accounts and cards in Accounter for linking, and downloads their transactions when an import runs.
- **Accounter Bank Feed Parser** (Financial Institution Parser Plug-in): turns the download into
  NetSuite's account and transaction data.

Both call Accounter's GraphQL API (`netSuiteBankFeedAccounts` and `netSuiteBankFeedTransactions`)
with an API key of the `netsuite_bank_feed` role. The role opens those two queries and nothing else.

Nothing here is built or published with the monorepo. It is deployed into each NetSuite account with
the SuiteCloud CLI or the SuiteCloud extension for VS Code; the SDF project folder is `src`.

A business that does not want to install anything can upload files instead: NetSuite > Bank feed in
Accounter downloads the same transactions as a CSV file in NetSuite's own template.

## What NetSuite receives

- One account per bank account and currency, since a NetSuite bank account has a single currency.
  The key it is linked by is the account number and the currency, e.g. `123456-ILS`.
- One account per credit card and the currency it is charged in, of NetSuite's type `CREDIT_CARD`,
  with a key such as `card-1234-ILS`. Only the last four digits of a card ever leave Accounter.
- When two banks gave the same account number, or two cards end in the same digits, the one whose
  lines came later has the end of its id in Accounter behind the key and the name.
- Accounts without transactions are not listed.
- For each transaction: the date it happened, the amount (positive for money in; on a card a
  purchase is negative and a refund positive), a type code (`CREDIT`, `DEBIT` or `FEE`, mapped to
  NetSuite's bank data types of the same names), the counterparty's name as the payee, the bank's
  description as the memo, the bank's reference number, and the Accounter transaction id, which
  NetSuite uses to skip duplicates. A card transaction has the amount the card was charged, in the
  currency it was charged in, also when the purchase was in another one, and the merchant as the
  payee.
- For money that came in: the customer and the invoices it seems to pay, so that NetSuite's rules
  can suggest the match. They are the invoices of the charge in Accounter or, when it has none, the
  one open invoice in NetSuite with exactly that amount. When the business chose its NetSuite
  subsidiary in Accounter, only what that subsidiary has open counts.
- What else is open in NetSuite and seems to belong to the line, named at the end of the memo since
  the bank data has no field for it: the sales order of the customer the bank names, when no invoice
  fits and the money may be an advance, and the vendor bill with exactly the amount that went out,
  e.g. `Standing order - Bill 4711 of Example Rentals`.

  When more than one document fits there is no hint. A person still approves every match in
  NetSuite.

- A bank account's balance at the end of the requested range, where the bank reports balances.

## When lines arrive

NetSuite imports once a day, at the hour it shows on the Import Schedule tab. Each time it asks for
the days since about a week before the account's last import, and skips the lines it has by their
id.

- **Lines that come late.** Card companies often report a purchase weeks after it, and every
  instalment has the date of the purchase, months back. So Accounter also sends what reached it
  since NetSuite first read the account, whatever its date. Only what happened, and was charged,
  before the first day NetSuite asked for stays out, such as a history that is loaded into Accounter
  later.
- **An account that is linked again.** From a first day after all that NetSuite has read, it starts
  anew: what reached Accounter in between counts as uploaded by files, and only what comes from then
  on is sent late. A first day within the time it has read looks like an import of any other day, so
  the lines of a file from that time come in again.
- **Failed imports, and several in one day.** NetSuite skips an account that was not updated since
  it last asked for it, even when that import failed, and then counts it as read up to that day. So
  Accounter says that every account was updated just now, and each import makes up for one that
  failed before it. When lines came after an import of the same day, Accounter says tomorrow, so
  that the next import brings them. After more than a week of failed imports, compare Match Bank
  Data with the bank once they work again, and upload a file for days that are missing.
- **A sandbox and production.** The plug-in says which NetSuite account it runs in, and Accounter
  remembers for each one what it read. Trying the feed in a sandbox changes nothing for production.

In Accounter, NetSuite > Bank feed shows when each NetSuite account last read each bank account and
card.

## Setting it up in a NetSuite account

1. **In Accounter**, as the business owner: Access Management > API Keys, generate a key with the
   role NetSuite Bank Feed. It is shown once.
2. **Set the server URL**: in `src/FileCabinet/SuiteScripts/accounter/accounter_bank_feed_lib.js`,
   set `ACCOUNTER_GRAPHQL_URL` to the Accounter server's GraphQL endpoint.
3. **Deploy** the `src` project to the NetSuite account (`suitecloud project:deploy`). The account
   needs server-side SuiteScript.
4. **Store the API key** in NetSuite: Setup > Company > API Secrets > Create New, with the ID
   `_accounter_bank_feed_key` (NetSuite puts `custsecret` before it) and the key as the password. On
   the Restrictions tab, allow it for the script Accounter Bank Feed and for the domain of the
   Accounter server.
5. **Enable the plug-ins**: Customization > Plug-ins > Manage Plug-ins, tick Accounter Bank Feed and
   Accounter Bank Feed Parser. Both are deployed with status Testing; set them to Released once
   checked, under Customization > Plug-ins > Plug-in Implementations.
6. **Create the financial institution**: Transactions > Bank > Banking Import History > Upload File,
   then the link Financial Institutions > New Financial Institution. Once it is saved, add a format
   profile on its Format Profile: Configuration tab, of type Bank Reconciliation with the
   Connectivity Method Accounter Bank Feed and the Transaction Parser Accounter Bank Feed Parser.
7. **Link the accounts** before saving the profile: its Account Linking tab lists the accounts of
   Accounter. Map a bank account to a NetSuite account of the type Bank and a card to one of the
   type Credit Card; NetSuite offers only those in the same currency. The first import brings the
   last 60 days, or from the Earliest Transaction Date for Import if set. Set it to the day after
   the last file when bank files were uploaded until now: NetSuite would take their lines a second
   time. The date can be set only while an account is being linked. To change it later, unlink the
   account, save, link it again, and save once more.
8. **Save the profile**. That starts the first import at once, and schedules one for every day; the
   hour is on the Import Schedule tab.

Update Imported Bank Data, on the format profile or on Match Bank Data, runs an import now, at most
once an hour for the financial institution. What each import did is in Transactions > Bank > Banking
Import History.

## When an import fails

NetSuite shows its own words for each kind of failure, with a number. What exactly went wrong is in
the Execution Log of the plug-in: Customization > Plug-ins > Plug-in Implementations > Accounter
Bank Feed.

| NetSuite says                         | What to do                                                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Connection issue (0000000001)         | Accounter did not answer, or something else did. Check the server URL, and that the API secret allows its domain |
| Data retrieval issue (0000000002)     | Accounter refused. The log has its words, usually because the API key was revoked                                |
| Account data unavailable (2000001400) | Accounter does not have this account any more. The others came in. Unlink it on the Account Linking tab          |

After either of the first two, NetSuite tries again by itself half an hour later, unless more than
one import failed in the past two hours.

## Files instead of the plug-in

A file is for an account that the plug-in does not read, and each period is uploaded once. NetSuite
sets a line of a file aside as a duplicate (Match Bank Data > Excluded > System - Duplicate) only
when every field is that of a line it has:

- The same line in a second file comes in again when Accounter has learned in between who paid,
  since the payee changed.
- A line that the plug-in brought comes in again from a file, although both carry the same bank
  reference.

## Limits and open points

- The API key and the server URL live in the NetSuite account, not on the format profile, so one
  deployment serves one Accounter business. A second business in the same NetSuite account would
  need its own copy.
- An answer of Accounter holds about 5,000 transactions, and the plug-in asks on until it has them
  all. A plug-in may use 1,000 units, and each request takes 10, so one import can bring about
  500,000.
- The hints from what is open in NetSuite need Accounter's own connection to the account (the page
  of the business > Admin Config > NetSuite) and a role there that may read invoices, sales orders
  and bills. Without them the feed works, without those hints.
- Run in a NetSuite test account with example data: linking accounts, the first import, the daily
  schedule, and suggested matches with bills and invoices. The automated tests use stand-ins for
  NetSuite's modules.

## Tests

`__tests__/bank-feed-plugins.test.ts` (in the monorepo's unit project) checks that each script
parses as ES5, which SuiteScript 2.0 requires, loads them with stand-ins for `define` and the `N/`
modules, and validates the GraphQL they send against `schema.graphql` when codegen has produced it.
Prettier keeps trailing commas out of function calls in these files (see `prettier.config.mjs`), and
Oxlint skips them (`.oxlintrc.json`).
