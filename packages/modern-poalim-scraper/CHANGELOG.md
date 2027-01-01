# @accounter/modern-poalim-scraper

## 0.12.0

### Minor Changes

- [#5411](https://github.com/Urigo/accounter-fullstack/pull/5411) [`754a9aa`](https://github.com/Urigo/accounter-fullstack/commit/754a9aa5d61aa6c280cbb69c1ec4828cab55e5f9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Puppeteer is gone: the `puppeteer`, `puppeteer-extra` and `puppeteer-extra-plugin-stealth`
  dependencies and the Puppeteer helpers are removed, and every scraper, Otsar Hahayal included, now
  runs on `init()`'s shared Playwright browser (`playwright install chromium` is the only browser
  install needed). Nothing exported from the package entry point was removed or changed.
  
  - Otsar Hahayal opens its own context on the shared browser instead of launching a browser. The
    result of `init().otsarHahayal()` has the same shape; its `close()` and its 5-minute safety timer
    now close that scraper's context only, and `init().close()` still closes the browser. The
    deprecated `headless` option of `otsarHahayal` is now ignored with a warning: set `headless` on
    `init()`.
    Its browser fingerprint changes with this: it used to run in its own headless-shell launch,
    without `--disable-blink-features=AutomationControlled`; it now runs in the shared
    `channel: 'chromium'` browser (new headless, or headed) with the minimal anti-bot set, so the
    site sees a different fingerprint.
  - The client hints sent with an overridden user agent now include a `fullVersionList` that matches
    the brands and version, so `Sec-CH-UA-Full-Version-List` no longer reveals the real browser build
    next to a configured user agent. When no `userAgent` is passed to `init()`, the browser's default
    user agent is synthesized from its version and the platform (nothing is probed), and every page
    of the context, including a popup the site opens itself, sends it from its first request instead
    of `HeadlessChrome`.
  - `init().close()` can be retried: when closing the browser fails, a second call closes it again
    instead of doing nothing.
  - `waitUntil` clears its timeout timer when it succeeds and stops polling after a timeout or a
    failed poll, and rejects with the poll's own error rather than `undefined`.

- [#6231](https://github.com/Urigo/accounter-fullstack/pull/6231) [`53ebb1b`](https://github.com/Urigo/accounter-fullstack/commit/53ebb1ba263ebc7449cbca6d16d5628bb2d89d24) Thanks [@Urigo](https://github.com/Urigo)! - Isracard and Amex: one odd value no longer costs a login its whole month, and a scrape stops when the
  site refuses more requests.
  
  - `getMonthTransactions` checks a month card by card. A card with something unexpected among its
    transactions is left out of `data` and listed in the new `unreadCards`; the other cards stay. An
    unexpected total is only reported. Such a month has `isValid: false` together with its `data`.
  - `errors` are now readable lines, as Poalim's are, instead of zod issues. They name the field inside
    the card, what was expected and, for a code, what came. They used to say only
    `CardsTransactionsListBean.Index1: Invalid input`. A card holder's ID number is not shown.
  - `currentPaymentCurrency`, what a purchase abroad was made in, takes any three-letter code.
  - The error of a refused request has the bank's HTTP `status`.
  - scraper-app uploads the cards that could be read and warns about each that was left out, unless the
    user chose not to scrape it. At the first HTTP 429 it stops, keeps what it read, and names the
    months that are left. It used to ask for every remaining month.
  - The number of transactions that scraper-app shows for a month includes purchases abroad that come
    in one group with purchases in Israel.

- [#5205](https://github.com/Urigo/accounter-fullstack/pull/5205) [`1c4cf9f`](https://github.com/Urigo/accounter-fullstack/commit/1c4cf9f52f0a0974e251020b6ef93051e02317b1) Thanks [@Urigo](https://github.com/Urigo)! - Add a Bank Leumi scraper for personal accounts (`init().leumi(...)`). It signs in through the
  browser and then reads the bank's own JSON API directly: accounts, shekel transactions, credit cards
  and their billing cycles, mortgages and their tracks, deposits, and the securities profile.
  Foreign-currency accounts are read from the bank's rendered page. Every response is checked against
  a strict schema and returned as `{ data, isValid, errors }`.

- [#5359](https://github.com/Urigo/accounter-fullstack/pull/5359) [`7f50b6d`](https://github.com/Urigo/accounter-fullstack/commit/7f50b6d26955383f3745cf76c0754d42f62936c7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Otsar Hahayal scraper now follows the `headless` and `userAgent` settings passed to `init()`,
  like the other scrapers do; the user agent is applied to its browser context. Callers of `init()`
  that don't set `headless` on `otsarHahayal` now get a headless browser by default instead of a
  visible one. Set `headless` on `init()`: the `headless` option on `otsarHahayal` is deprecated. If
  startup or login fails, `otsarHahayal` now closes its context and clears its 5-minute timer. The
  scraper app no longer repeats `headless` in the Otsar Hahayal options, and closes the browser when
  Otsar Hahayal login fails.

- [#5402](https://github.com/Urigo/accounter-fullstack/pull/5402) [`40f7c5e`](https://github.com/Urigo/accounter-fullstack/commit/40f7c5e30c0b510e95652c60d3a7e78c461f2524) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Isracard now runs on Playwright instead of Puppeteer. `init()` launches its browsers lazily, on the
  first scraper call that needs them, and all migrated scrapers share one Playwright browser, so a run
  that only uses migrated scrapers no longer starts Puppeteer's Chrome. A browser that fails to launch
  now surfaces its error from the first scraper call instead of from `init()`, and scraper calls made
  after `close()` reject. Playwright's Chromium is required (`playwright install chromium`), and the
  anti-bot approach changed from the stealth plugin to a minimal set: Playwright's full Chromium in
  new headless mode, `--disable-blink-features=AutomationControlled` and the user-agent override.

- [#5467](https://github.com/Urigo/accounter-fullstack/pull/5467) [`8a3e8b5`](https://github.com/Urigo/accounter-fullstack/commit/8a3e8b555bc5a265c7619cbb97dd00d5c698a3e6) Thanks [@Urigo](https://github.com/Urigo)! - Outgoing Poalim foreign transfers now get their counterparty from the bank's transfer order. The
  scraper fetches the account's foreign-trade orders and their details (`getForeignTransferOrders`,
  `getForeignTransferOrder`), and the scraper app uploads them after the SWIFT step with the new
  `uploadPoalimForeignTransferOrders` mutation. The server keeps them in
  `poalim_foreign_transfer_orders` and links each executed order to the transaction of its statement
  row (same account, amount and currency, and the order's event serial ending in the row's reference).
  
  With an order linked, the transaction exposes it as `Transaction.transferOrder`, and the business
  suggestion names the beneficiary's business: by an earlier transfer to the same IBAN or saved
  beneficiary, then by name, then by suggestion phrase. A small transfer with an order is no longer
  taken for a bank fee. Two new manual automation steps assign those counterparties in bulk and fill a
  business's empty address, city, zip code and country from the order that paid it.

- [#6230](https://github.com/Urigo/accounter-fullstack/pull/6230) [`7a4c8f6`](https://github.com/Urigo/accounter-fullstack/commit/7a4c8f658fe816f0045733c53379475e92630c0a) Thanks [@Urigo](https://github.com/Urigo)! - Poalim: a long run reads the whole shekel statement.
  
  The bank answers with one page, the newest 200 transactions or so of the days it is asked for, and
  says nothing about the rest. A long run on a busy account lost its older transactions that way,
  without a warning.
  
  - The statement is read three months at a time, and days that come back as a full page are read again
    in halves. A run of the last three months is still one request.
  - The last day of a date range counts. The statement used to be read up to today, and from up to a
    month before the first day.
  - Days that could not be read, or not in full, are named in a warning, and the rest is uploaded. When
    the bank says from which day it serves the statement, so does the warning.
  - The app uploads the statement 500 transactions at a time. The server cannot store more than 1,337
    of them in one upload, which no run could reach before.
  - `getILSTransactions` takes an optional range of days (`{ fromDate, toDate }`; without one, the
    `duration` of the scraper as before) and returns the unread days in `truncated`.
  - For a date range that ended in the past, the foreign currency statement is read back to its first
    day. It used to be read for as many months as the range has, counted from today.

- [#5550](https://github.com/Urigo/accounter-fullstack/pull/5550) [`b3b5d8b`](https://github.com/Urigo/accounter-fullstack/commit/b3b5d8b9f7fc6f435f11a948c92f5507312fab79) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Hapoalim: the older getters validate in two tiers, like `getSecuritiesInfo` and
  `getSecurityPrices`: `getAccountsData`, `getILSTransactions`, `getForeignTransactions`,
  `getForeignSwiftTransactions`, `getForeignSwiftTransaction`, `getForeignTransferOrders`,
  `getForeignTransferOrder`, `getForeignTransferBeneficiaries`, `getDepositsTaxCollection` and
  `getSecuritiesTransactions`.
  
  - `isValid` is the strict verdict. It is false for any difference from a strict schema that models
    every field the bank sends.
  - `errors` lists every difference as readable `path: message` lines (`string[]`), instead of zod
    issues, a `ZodError` or a string.
  - `data` is returned whenever a core schema passes, even when `isValid` is false.
    - The core checks the fields the upload uses: required where the server requires them. A field
      the server overwrites on a row it already has (securities executions, deposits tax events,
      saved beneficiaries, transfer-order summaries, a SWIFT transfer's beneficiary address) may be
      `null`, but its key must be there: a renamed field gives no data rather than null the stored
      value. The other uploaded fields (insert-only statements) may be missing or `null`. Closed sets
      of values are checked as their base type.
    - Everything else passes through as sent.
    - A response is one unit: a row the core cannot read makes `data` `null`, never a list with that
      row dropped. The account list is the exception: each account addresses its own calls, so an
      account the core cannot read is left out, its index in the new `unreadableRows`, and `data` is
      `null` only when no account is usable.
    - A missing executions list (`Account.Execution`) or tax events list is an empty one only when its
      parent carries nothing else (`PageState`, `messages`); next to other keys it was most likely
      renamed, and `data` is `null`.
  - A closed-set field's line says what was received when the field is named as a code (`…Code`,
    `…Switch`, `…Indication`, `…Type`, Hebrew `kod…`) and the value is a small integer or a short
    token: `eventActivityTypeCode: Invalid input (got 3)`, or a new SWIFT tag. Never free text, an
    amount, a date, or a value that identifies an account, a person or a security, even where a strict
    schema pins an amount to a literal.
  - A foreign statement with no body (a 204) gives `data: null` and
    `errors: ['the bank returned no content']`.
  - The bank's "Data seems unreachable" error body now gives `data: null` and
    `errors: ['Data seems unreachable. Is the account active?']`, where the body itself used to be
    returned as `data` with the message as a string. `getForeignSwiftTransaction` no longer returns
    the raw body as `data` when it fails.
  - `getSecuritiesTransactions`:
    - Its core keeps the bank's full timestamp format, on a real calendar day, for every timestamp
      the server stores, and the check that `PaymentType`, `PaymentDate` and `ExDate` are set
      together. The other invariants (trade and transaction types agreeing, one currency per
      execution, and so on) are reported by the strict schema only. The strict schema now also
      rejects a timestamp on no calendar day.
    - Its errors are plain issue lines, no longer one text block naming the security and trade date.
      They describe a value by its shape (type, sign, length; a timestamp of digits and separators by
      its form, digits as `d`) and never show it: no amount, date, name, account, ISIN or security
      number. Only a new label of one of the bank's closed vocabularies (trade type, currency, …) is
      shown, when it reads as one: at most 40 characters, with no run of 5 or more digits.
    - The first page's execution list is checked before the pages are merged, so a list that is not a
      list, or renamed, gives no data instead of an empty window. On a later page, it ends the paging
      with the `truncated` note, so the window is never read as complete.
    - A mytrade error page returns `data: null` with the error as its one line, instead of the page
      as `data`.
  - `getDeposits` and `getForeignDeposits` keep their strict-only check (no data when it fails), with
    `errors` as readable lines.
  
  Type changes:
  
  - These are now the core types, with the fields the upload uses typed and the rest `unknown`:
    `HapoalimAccountData`, `HapoalimILSTransactions`, `SwiftTransactions`, `SwiftTransaction`,
    `HapoalimForeignTransferOrders`, `HapoalimForeignTransferOrderSummary`,
    `HapoalimForeignTransferOrder`, `HapoalimForeignTransferBeneficiaries`,
    `HapoalimForeignTransferBeneficiary`, `HapoalimDepositsTaxCollection`, `PoalimDepositTaxEvent`,
    `HapoalimSecuritiesTransactions` and `PoalimSecurityTransaction`. Each has a `…Strict` type for
    the full shape.
  - `getForeignTransactions` returns the new `HapoalimForeignTransactions` core type for both views.
    `HapoalimForeignTransactionsBusiness` and `HapoalimForeignTransactionsPersonal` stay the strict
    types.
  - `HapoalimResult<T>` names the getters' `{ data, isValid, errors }` envelope.
  - The core schemas of the uploaded responses are exported (`HapoalimILSTransactionsCoreSchema`,
    `HapoalimForeignTransactionsCoreSchema`, `SwiftTransactionsCoreSchema`,
    `HapoalimForeignTransferOrdersCoreSchema`, `HapoalimForeignTransferBeneficiariesCoreSchema`,
    `HapoalimDepositsTaxCollectionCoreSchema`, `HapoalimSecuritiesTransactionsCoreSchema`), so a
    consumer that keeps a copy of one can check that the two agree.
  
  The frozen legacy CLI (`scraper-local-app`) is affected only on a rollback build:
  
  - It imports these types (the account list, ILS, foreign and SWIFT ones), so reads of fields
    outside the core no longer typecheck.
  - It compares a foreign result's `errors` to the "unreachable" string, which no longer matches an
    array.
  - It treats `isValid: false` as a failure even when `data` is present.

- [#5471](https://github.com/Urigo/accounter-fullstack/pull/5471) [`3a972cd`](https://github.com/Urigo/accounter-fullstack/commit/3a972cd11b605b85ad49e2774305bcebf7725fed) Thanks [@Urigo](https://github.com/Urigo)! - The saved beneficiaries of a Poalim account's foreign transfers are scraped
  (`getForeignTransferBeneficiaries`), uploaded (`uploadPoalimForeignTransferBeneficiaries`) and
  kept in `poalim_foreign_transfer_beneficiaries`, each with the business it is. That business is
  set by a person (`setBankTransferBeneficiaryBusiness`, listed by `bankTransferBeneficiaries`), or
  by the manual automations once every assigned transfer to the beneficiary agrees on one. A
  transfer to a saved beneficiary with a business gets that business as its counterparty first, as
  the new `SAVED_BENEFICIARY` match reason.

- [#5560](https://github.com/Urigo/accounter-fullstack/pull/5560) [`156c32b`](https://github.com/Urigo/accounter-fullstack/commit/156c32bceb5ddd30d41522e162babd8a408c7e6d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Hapoalim: `getSecuritiesInfo` now types `View.Account` and the account's holdings
  (`View.Account.AccountPosition.Balance[]`), and validates in two tiers. `isValid` and `errors`
  report every difference from a strict schema that models every field the bank sends, including
  every field of a holding and of a `View.Meta` security, as readable `path: message` lines. `data` is
  returned whenever the fields callers use are intact, even when `isValid` is false, so a response
  that only gained a field, or changed one that is not used, keeps its data.
  
  **Breaking for `getSecuritiesInfo` callers:**
  
  - `data` can now be non-null while `isValid` is false; check `isValid` and `errors` before trusting
    it. Any schema failure used to give `data: null`.
  - `errors` is now a list of readable lines (`string[]`), not zod issues.
  - An error body gives `data: null`, with the error described in `errors`; it used to come back as
    `data`.
  - `View.Account` may be `null`, which means its holdings could not be read: a holding whose used
    fields broke, or a missing `AccountPosition` or `Balance` key (a renamed one, say), which no
    longer reads as an empty list. No holding is returned on its own and no partial list either; the
    `View.Meta` securities are kept, and `errors` says why. An empty portfolio is an empty `Balance`
    list: the bank's own `Account: null` or `''`, and an `AccountPosition` or `Balance` that is
    `null`, `''` or `[]`, all become that. An absent `View.Account` stays absent (no snapshot), and is
    reported as `View.Account: missing: …` with `isValid: false`. If the first live runs show the bank
    omits it for accounts with no securities, that report will be dropped.
  - `View.Meta` is checked loosely in the core, so a field the bank adds to a security is only
    reported. `data` is still `null` when a field that is used is missing or of another type, or when
    `Security` is not a list of objects.

- [#5541](https://github.com/Urigo/accounter-fullstack/pull/5541) [`383451a`](https://github.com/Urigo/accounter-fullstack/commit/383451a05d91720b914a1f826b3c88f051b776d8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Hapoalim securities: security prices, and two-tier validation of the mytrade responses. This entry
  covers [#5559](https://github.com/urigo/accounter-fullstack/issues/5559) (two-tier validation), [#5561](https://github.com/urigo/accounter-fullstack/issues/5561) (one mytrade session for several calls) and [#5541](https://github.com/urigo/accounter-fullstack/issues/5541)
  (security prices). [#5560](https://github.com/urigo/accounter-fullstack/issues/5560)'s `getSecuritiesInfo` change has its own entry.
  
  `getSecurityPrices(targets, { toDate })` fetches the market prices of securities from the mytrade
  market data API: each target's daily history from its `fromDate` (`market/history`), and the latest
  known price of all of them in batches (`market/table/page`). Every call runs on one mytrade tab and
  session, one at a time, and each response comes back in its own `{ data, isValid, errors }`, so a
  failure on one security does not hide the others. The other mytrade getters work as before, one
  session per call, on the same session code.
  
  The package now exports `MytradeSessionEndedError`, which `getSecurityPrices` throws when the
  mytrade session dies mid-run, and `MytradeSessionTimeoutError`, which the mytrade getters throw when
  the SPA never boots, so callers can tell them apart.
  
  `getSecurityPrices` validates in two tiers, as `getSecuritiesInfo` does. `isValid` and `errors`
  report every difference from a strict schema that models every field the bank sends, as readable
  `path: message` lines. The same issue on several list items is one line naming their indices and a
  count (`Entry[0,7].NewField: … (×2)`), and the list is cut at 50 lines, the last saying how many
  more there were; `getSecuritiesInfo`'s `errors` read the same way. `data` is returned whenever the
  fields callers use are intact, even when `isValid` is false, so a response that only gained a field,
  or changed one that is not used, keeps its data.
  
  `getSecurityPrices` drops a response's data (`data: null`) when a used field broke anywhere in it,
  for an error body, for a history answered for another key, and for a history whose entry dates are
  not the exchange's midnight (`T00:00:00` or `T00:00:01` with its offset, or a date alone), since the
  day of such a price is ambiguous. Every date must be a real calendar day. A table row's
  `LastKnownRateDate` is read by its date part at any time of day; an intraday time at UTC offset 0 is
  reported in the strict tier (the bank may have switched to UTC), a rule to tighten after the first
  live run. It also checks each answer against its request, keeping the data but setting
  `isValid: false`: a history with entries outside its range or two entries on one date, and a table
  batch that does not answer for exactly the keys it asked for, once each, or whose `-Total` is
  missing, not a number, or differs from the rows returned. The problem comes first in `errors`,
  naming up to ten dates or keys. Consumers use only the entries and rows asked for, skip any key with
  more than one row, skip an entry whose close is null, and dedupe history entries on (key, date).

- [#5568](https://github.com/Urigo/accounter-fullstack/pull/5568) [`8311238`](https://github.com/Urigo/accounter-fullstack/commit/831123843b0f80691702e29390f8bfd664e069db) Thanks [@Urigo](https://github.com/Urigo)! - A scrape run takes less time.
  
  - Different banks are scraped at the same time (up to four); one bank's sources still run one
    after another. This is the new default of the "Scrape different banks at the same time" setting.
  - Bank Hapoalim boots its trading app (securities info and every page of executions) once per
    scrape instead of once per request, reads an account's endpoints at the same time, and fetches
    SWIFT and transfer-order details four at a time. Its OTP form gets 1.5 seconds, not 5, to
    submit itself before Enter is pressed.
  - The card companies no longer pause before their first month, and pause 0.8–1.8 seconds instead
    of 2–5 between months. Isracard and Amex wait at most 5 seconds, not 15, for the login page to
    go quiet.
  - Isracard, Amex, Cal and Discount upload each month as soon as it is read and checked, while
    the next month is read, instead of all months after the last. Uploads still go one at a time,
    in order; a failed upload ends the scrape at the next month.
  - Every task shows how long it took.
  - The Isracard and Amex uploads read only the stored rows of the billing dates they carry, not a
    card's whole history, and new indexes serve the lookups the Poalim insert triggers make for
    every conversion and SWIFT row.

- [#5991](https://github.com/Urigo/accounter-fullstack/pull/5991) [`702a3ab`](https://github.com/Urigo/accounter-fullstack/commit/702a3abb2b5fb873567325919cba89043aeed4c4) Thanks [@Urigo](https://github.com/Urigo)! - A bank's failed response now stops the call with a clear error, instead of passing for a response
  with no transactions:
  
  - Hapoalim, Discount, Isracard, Amex, Max, Cal and Otsar Hahayal check the HTTP status of every
    in-page request, and name the request and the status in the error. A web page in place of data
    says that the session may have expired, instead of `Unexpected token '<'`.
  - Cal: `getMonthTransactions` throws with the reason when Cal refuses the request, where it returned
    an empty list. `getTransactions` throws when one of the cards cannot be read, where it logged the
    failure and left that card out.

### Patch Changes

- [#4634](https://github.com/Urigo/accounter-fullstack/pull/4634) [`9c833a1`](https://github.com/Urigo/accounter-fullstack/commit/9c833a1af7a27d9aa0677e8db3648f061ea98439) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`uuid@14.0.3` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.3) (from `14.0.2`, in `dependencies`)

- [#4639](https://github.com/Urigo/accounter-fullstack/pull/4639) [`a4121e9`](https://github.com/Urigo/accounter-fullstack/commit/a4121e9614f49dfe7a023f1f65d9e6a13dc0ecac) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.64.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.64.0) (from `1.63.0`, in `dependencies`)

- [#4643](https://github.com/Urigo/accounter-fullstack/pull/4643) [`0cec65f`](https://github.com/Urigo/accounter-fullstack/commit/0cec65f89583a24fd86ff49c884b555a51e6866a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.13.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.13.0) (from `25.12.0`, in `dependencies`)

- [#4663](https://github.com/Urigo/accounter-fullstack/pull/4663) [`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.6.7` ↗︎](https://www.npmjs.com/package/zod/v/4.6.7) (from `4.6.5`, in `dependencies`)

- [#4684](https://github.com/Urigo/accounter-fullstack/pull/4684) [`8a9c5be`](https://github.com/Urigo/accounter-fullstack/commit/8a9c5be6042af604d8ca8058aa1a0b0965579cfc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.14.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.14.0) (from `25.13.0`, in `dependencies`)

- [#4723](https://github.com/Urigo/accounter-fullstack/pull/4723) [`35a00dd`](https://github.com/Urigo/accounter-fullstack/commit/35a00dd2b79ef43c684be0dcb74fb8a80b88320e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.14.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.14.0) (from `25.13.0`, in `dependencies`)

- [#4725](https://github.com/Urigo/accounter-fullstack/pull/4725) [`6a5f5b6`](https://github.com/Urigo/accounter-fullstack/commit/6a5f5b68ac675498cc3164ffc960d20c5524623c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.64.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.64.1) (from `1.64.0`, in `dependencies`)

- [#4763](https://github.com/Urigo/accounter-fullstack/pull/4763) [`d4f979f`](https://github.com/Urigo/accounter-fullstack/commit/d4f979ff3ea72e7508db7801d3e74d9dccb6bbf9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.15.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.15.0) (from `25.14.0`, in `dependencies`)

- [#4771](https://github.com/Urigo/accounter-fullstack/pull/4771) [`b13ce9c`](https://github.com/Urigo/accounter-fullstack/commit/b13ce9c11b690909367418625e2307421bae54f2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.16.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.16.0) (from `25.15.0`, in `dependencies`)

- [#4772](https://github.com/Urigo/accounter-fullstack/pull/4772) [`593ec81`](https://github.com/Urigo/accounter-fullstack/commit/593ec810870358bee0d9d0b5806e03bd32ee735b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.16.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.16.0) (from `25.15.0`, in `dependencies`)

- [#4773](https://github.com/Urigo/accounter-fullstack/pull/4773) [`f92ab61`](https://github.com/Urigo/accounter-fullstack/commit/f92ab612b56409ed71d733e888b62838b5300fbf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.16.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.16.0) (from `25.15.0`, in `dependencies`)

- [#4780](https://github.com/Urigo/accounter-fullstack/pull/4780) [`793503f`](https://github.com/Urigo/accounter-fullstack/commit/793503fb68471a79873c86f572509f783230935f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.15.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.15.0) (from `25.14.0`, in `dependencies`)

- [#4792](https://github.com/Urigo/accounter-fullstack/pull/4792) [`5e77e66`](https://github.com/Urigo/accounter-fullstack/commit/5e77e66344233868d7db934346ef4f91bd67197b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.16.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.16.0) (from `25.15.0`, in `dependencies`)

- [#4927](https://github.com/Urigo/accounter-fullstack/pull/4927) [`9d897fe`](https://github.com/Urigo/accounter-fullstack/commit/9d897feca750ae4c9d3a44ea065a7fe38a977b0d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.65.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.65.0) (from `1.64.1`, in `dependencies`)

- [#4941](https://github.com/Urigo/accounter-fullstack/pull/4941) [`f905c6c`](https://github.com/Urigo/accounter-fullstack/commit/f905c6c51511a7092a5d1cc1ee42bcf1a9ba6673) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`node-xlsx@0.25.0` ↗︎](https://www.npmjs.com/package/node-xlsx/v/0.25.0) (from `0.24.0`, in `dependencies`)

- [#4943](https://github.com/Urigo/accounter-fullstack/pull/4943) [`3c5bd29`](https://github.com/Urigo/accounter-fullstack/commit/3c5bd29c2e306f5b6da18056c5894fb669a70b2e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.17.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.17.0) (from `25.16.0`, in `dependencies`)

- [#4969](https://github.com/Urigo/accounter-fullstack/pull/4969) [`d215099`](https://github.com/Urigo/accounter-fullstack/commit/d215099354861e9f98ffafa704379a36508690d5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.65.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.65.1) (from `1.65.0`, in `dependencies`)

- [#5037](https://github.com/Urigo/accounter-fullstack/pull/5037) [`602e4af`](https://github.com/Urigo/accounter-fullstack/commit/602e4af6640dad5ff0d2e56ab7e38669db440cb8) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.18.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.18.0) (from `25.17.0`, in `dependencies`)

- [#5111](https://github.com/Urigo/accounter-fullstack/pull/5111) [`eae42de`](https://github.com/Urigo/accounter-fullstack/commit/eae42de930fa83503321b4249e3de71e9ef7824f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.18.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.18.1) (from `25.18.0`, in `dependencies`)

- [#5202](https://github.com/Urigo/accounter-fullstack/pull/5202) [`bc48bf2`](https://github.com/Urigo/accounter-fullstack/commit/bc48bf2c96e304e545707525904f17a0673785d0) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.19.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.19.0) (from `25.18.1`, in `dependencies`)

- [#5411](https://github.com/Urigo/accounter-fullstack/pull/5411) [`754a9aa`](https://github.com/Urigo/accounter-fullstack/commit/754a9aa5d61aa6c280cbb69c1ec4828cab55e5f9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Removed dependency [`puppeteer@25.19.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.19.0) (from `dependencies`)
    - Removed dependency [`puppeteer-extra@3.3.6` ↗︎](https://www.npmjs.com/package/puppeteer-extra/v/3.3.6) (from `dependencies`)
    - Removed dependency [`puppeteer-extra-plugin-stealth@2.11.2` ↗︎](https://www.npmjs.com/package/puppeteer-extra-plugin-stealth/v/2.11.2) (from `dependencies`)

- [#5577](https://github.com/Urigo/accounter-fullstack/pull/5577) [`baf12c2`](https://github.com/Urigo/accounter-fullstack/commit/baf12c2a6014ebae59ed1d92304098c44d2ea065) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.66.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.66.0) (from `1.65.1`, in `dependencies`)

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Removed dependency [`node-fetch@3.3.2` ↗︎](https://www.npmjs.com/package/node-fetch/v/3.3.2) (from `dependencies`)
    - Removed dependency [`uuid@14.0.3` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.3) (from `dependencies`)

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Removed dependency [`node-fetch@3.3.2` ↗︎](https://www.npmjs.com/package/node-fetch/v/3.3.2) (from `dependencies`)
    - Removed dependency [`uuid@14.0.3` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.3) (from `dependencies`)

- [#5929](https://github.com/Urigo/accounter-fullstack/pull/5929) [`1a60ad0`](https://github.com/Urigo/accounter-fullstack/commit/1a60ad076d08daf28dfb435687ef6628d4d86727) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`playwright@1.66.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.66.1) (from `1.66.0`, in `dependencies`)

- [#5126](https://github.com/Urigo/accounter-fullstack/pull/5126) [`cdd1232`](https://github.com/Urigo/accounter-fullstack/commit/cdd12320674486169b7b8fd6cda4a63a8cd2df6a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank deposits: `getDepositsTaxCollection` fetches Poalim's deposits tax-collection report
  (interest realized per deposit event and the tax on it), authenticated from the logged-in page like
  the other Poalim calls. scraper-app gets a per-source "Fetch deposits tax events" switch, uploads the
  rows through `uploadPoalimDepositTaxEvents` (skipping today's still-open events), and shows a
  "Deposit tax" cell per account in the task row.

- [#5516](https://github.com/Urigo/accounter-fullstack/pull/5516) [`280ab9f`](https://github.com/Urigo/accounter-fullstack/commit/280ab9fecb0af61edb12d92a54b4d52a59f06faf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank Hapoalim's business login no longer hangs after the SMS code is typed. The code form now
  submits itself once the code is complete, so clicking its button (disabled while it submits, then
  gone) waited out its timeout even though the login had gone through. The scraper now waits for the
  page to move on, watching from before the first digit is typed, and submits by hand only when it
  has not: Enter in the code field after 5 seconds, then the form's button 5 seconds later. Both are
  pressed only while the code field is still on the page, so a late retry can never land on the page
  that follows.

- [#5521](https://github.com/Urigo/accounter-fullstack/pull/5521) [`af13e61`](https://github.com/Urigo/accounter-fullstack/commit/af13e61944d6cfadb37ca12a1742aa2b1dbc1dae) Thanks [@Urigo](https://github.com/Urigo)! - Isracard and Amex accept statements of any year. The schema only allowed 2010–2026, so the January
  2027 statement, which lists December's purchases, failed validation. scraper-app now reports a month
  that fails validation or comes back empty as a month error, instead of skipping it without a word.

- [#5436](https://github.com/Urigo/accounter-fullstack/pull/5436) [`62c7e7f`](https://github.com/Urigo/accounter-fullstack/commit/62c7e7fd83b1a55f8c5d57c7875b515d06f9457e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Leumi shekel transactions no longer fail for a date range with no booked transactions, where the
  bank sends `null` instead of an empty list.

- [#5340](https://github.com/Urigo/accounter-fullstack/pull/5340) [`d79d844`](https://github.com/Urigo/accounter-fullstack/commit/d79d844fb066e62f9a78a2c70f71a2520e74844c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Leumi sign-in gives the sign-in page a moment (at most 3 seconds) to finish loading before it types
  the credentials, reads each field back and retypes it when keystrokes were lost, and does not
  submit a form whose fields differ from the credentials. The bank's "שהוקלדו שגויים" wording of a
  rejected sign-in is now reported as invalid credentials instead of timing out.
  
  Leumi responses the bank changed are accepted again: shekel transactions may carry an
  `OutputType_XlFile` key, and an account with no cards gets `null` card lists and no `PilotFlag`
  (the card lists are now typed nullable).
  
  Leumi uploads check that every account and card is set up for the business before storing
  anything, and refuse with `ACCOUNT_NOT_SET_UP` naming the missing ones, instead of the insert
  trigger's "a database trigger or function rejected the data". scraper-app no longer keeps the
  failed GraphQL request on an upload error, so logging the error does not write the uploaded
  transactions to its log.

- [#5337](https://github.com/Urigo/accounter-fullstack/pull/5337) [`ad16307`](https://github.com/Urigo/accounter-fullstack/commit/ad1630772259c5dc2f1b000cd3bd1e56a9566a47) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Export the Leumi scraper's runtime values from the package root: `LeumiLoginError`,
  `LeumiRequestError`, `mapLeumiCurrencyLabel` and `parseLeumiAmount`. Until now the root only
  re-exported Leumi types, so a caller could not check `instanceof LeumiLoginError`, and the scraper
  app kept its own copy of the amount parser. It now uses `parseLeumiAmount`.

- [#5564](https://github.com/Urigo/accounter-fullstack/pull/5564) [`2b8c3ba`](https://github.com/Urigo/accounter-fullstack/commit/2b8c3ba04115e2e208d2791cefa2c0d73741c895) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Poalim securities prices, after the first live run:
  
  - The bank's no-date value (`0001-01-01T00:00:00`, .NET's `DateTime.MinValue`) in a latest-price
    row's `LastKnownRateDate` reads as no date: the row keeps its currency and divider, and is not
    reported as an API change. That is the only field where it passes: every other date refuses it,
    so as a history entry's date it is reported and the history is unreadable.
  - Every mytrade date must fall in the years 1900-2999 (the server refuses some dates after 2999),
    so one absurd date is refused as one row instead of failing the whole price upload. Calendar days
    are now checked correctly in every year.
  - A latest-prices batch with one unreadable row keeps the other rows; the dropped row is reported.
    Rows are counted per key as the bank sent them: every row of a key sent more than once is taken
    out, so dropping one of them never leaves the other looking certain. A row with no readable key
    makes the whole batch unreadable.
  - The scraper app reports each asked-for key a readable batch has no row for, once, with or without
    a history: "N securities had no single readable row in the bank's latest prices; their prices
    were NOT uploaded." A latest price with no date, for a key with no history in range, is reported
    as NOT uploaded. A key that another batch returned a row for unasked is treated as listed twice,
    and NOT uploaded.
  - A history may hold one entry before the start date (the bank adds the latest prior close) without
    being reported; two or more, or any entry after the end date, still are. Consumers still use only
    the entries inside the range.
  - A history entry without `AvgRate` (unused) is no longer reported as an API change.

- [#5586](https://github.com/Urigo/accounter-fullstack/pull/5586) [`f66a008`](https://github.com/Urigo/accounter-fullstack/commit/f66a0085a05a8afa32bc6707da70f44c5c7e2196) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A mytrade tab or browser that closes while the trading app is booting now fails the Poalim scrape,
  as a closed browser does everywhere else in it, instead of ending the securities steps with a "NOT
  uploaded" warning and the task "done". The session capture rejects with the new exported
  `MytradePageClosedError`, whose message carries Playwright's wording for a closed target ("Target
  page, context or browser has been closed"), so scraper-app treats it as a gone browser. A boot that
  times out with the browser still open is still an ordinary `MytradeSessionTimeoutError`, reported
  and skipped.

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - Use what Node.js and the platform provide instead of five packages:
  
  - **server:** UUID v5 from `node:crypto` instead of `uuid` (same ids, checked against an
    independent implementation); Windows-1255 decoding with `TextDecoder` instead of `iconv-lite`;
    the OCR prompt as plain lines instead of `strip-indent`, which left 24 spaces at the start of
    every line it sent to the model.
  - **client:** `dequal` instead of `deep-equal`. `useStableValue` compares each refetched result, and
    `deep-equal` took hundreds of milliseconds for a few hundred charges; `dequal` takes under one. It
    also compares strictly: `null` no longer equals `undefined`, nor `1` equal `'1'`.
  - **modern-poalim-scraper:** `crypto.randomUUID()` instead of `uuid`; drops `node-fetch`, which
    nothing imported.

- [#5227](https://github.com/Urigo/accounter-fullstack/pull/5227) [`712bfd3`](https://github.com/Urigo/accounter-fullstack/commit/712bfd39bf0910b7e28c29e64e1c14ea6055ada8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Otsar Hahayal foreign-currency scraper: close the calendar popup that opens when the date inputs
  are filled. It stayed open and covered the export controls, so the scrape stalled until someone
  clicked outside it.

- [#6171](https://github.com/Urigo/accounter-fullstack/pull/6171) [`9d3a323`](https://github.com/Urigo/accounter-fullstack/commit/9d3a323a577c02316a4d3ea71ff99e8fe59b4b03) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Otsar HaHayal: the shekel upload no longer fails when the bank sends null for a transaction's name,
  customer name or reason. They are uploaded as empty text.

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - Fixes found when linting moved to Oxlint:
  
  - Server: the Deel and Green Invoice clients no longer inject the environment, which neither read.
  - Client: the trial balance report no longer writes a default sort code into the query result it
    groups.
  - Poalim scraper: the bank app's `window.bnhpApp` is declared on `Window`, and the Leumi login
    options are passed without a needless spread.

- [#5345](https://github.com/Urigo/accounter-fullstack/pull/5345) [`5ebf618`](https://github.com/Urigo/accounter-fullstack/commit/5ebf618dbd2e8a621a6ccfd7a398579064daed26) Thanks [@Urigo](https://github.com/Urigo)! - Payoneer as a scraper-app source. `modern-poalim-scraper` gets a Playwright `payoneer()` scraper
  that signs in to the Payoneer web app in a visible browser (the email and password are filled in;
  the person enters the verification code), takes the credential the app's own API calls carry, and
  reads the activity list, each item's details and the app's description texts from that API.
  scraper-app adds a Payoneer source (Config → Credentials), discovers the Payoneer account for
  approval, and uploads completed activity through `uploadPayoneerTransactions`. The root
  `yarn payoneer:import` script and its codegen and CI wiring are removed.

- [#5403](https://github.com/Urigo/accounter-fullstack/pull/5403) [`77fa58b`](https://github.com/Urigo/accounter-fullstack/commit/77fa58b9c02b8f5af8cc8dfe88a2a76c55777cf3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Amex now runs on Playwright, on the shared browser `init()` already uses for Isracard, so it no
  longer starts Puppeteer's Chrome. It moves from the stealth plugin to the minimal anti-bot set (see
  the Isracard changeset) and needs Playwright's Chromium (`playwright install chromium`). Isracard
  and Amex share one module for their common login and month-fetching logic.

- [#5405](https://github.com/Urigo/accounter-fullstack/pull/5405) [`65e5393`](https://github.com/Urigo/accounter-fullstack/commit/65e5393728d8e9d838fc9b2e87b18c0d20953e66) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Cal scraper now runs on Playwright instead of Puppeteer: it moves from the stealth plugin to the
  minimal anti-bot set shared by the migrated scrapers, and needs Playwright's Chromium
  (`playwright install chromium`).

- [#5404](https://github.com/Urigo/accounter-fullstack/pull/5404) [`b9bcea7`](https://github.com/Urigo/accounter-fullstack/commit/b9bcea7769337d66b3f141b5eb714e517e3fae82) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Discount now runs on Playwright instead of Puppeteer, on the shared Playwright browser. A wrong
  password now fails as soon as the bank shows its error, instead of after the dashboard wait.

- [#5408](https://github.com/Urigo/accounter-fullstack/pull/5408) [`587ff43`](https://github.com/Urigo/accounter-fullstack/commit/587ff4387a6a964235c14b1779b3126821d992cc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank Hapoalim now runs on Playwright instead of Puppeteer, on the shared Playwright browser.
  Business login (with the SMS code), personal login and the password-expiry flow wait for an
  explicit outcome with finite timeouts, and the securities (mytrade) tab opens in the logged-in
  context. After a forced password change the REST context is read again, so the API calls no longer
  go to a broken URL. The Poalim fetch helpers take a Playwright `Page`. New `openScraperTab(context)`
  opens a tab with the same user-agent override as the first page already applied, so its first
  request is not headless.

- [#5409](https://github.com/Urigo/accounter-fullstack/pull/5409) [`2a7724b`](https://github.com/Urigo/accounter-fullstack/commit/2a7724b454619ceaca4bfa0aa0e7882d4ef70e9f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Leumi scraper now runs on Playwright instead of Puppeteer: it moves from the stealth plugin to
  the minimal anti-bot set shared by the migrated scrapers, and needs Playwright's Chromium
  (`playwright install chromium`). Attaching to a signed-in browser (`LEUMI_BROWSER_URL` in
  `scrape-leumi`) uses `connectOverCDP`. With no scraper left on Puppeteer, `init()` no longer
  launches or loads it.

- [#5406](https://github.com/Urigo/accounter-fullstack/pull/5406) [`4cbb532`](https://github.com/Urigo/accounter-fullstack/commit/4cbb532744910df4e565784d95b57a6bdc4b865b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Max scraper now runs on Playwright instead of Puppeteer: it moves from the stealth plugin to the
  minimal anti-bot set shared by the migrated scrapers, and needs Playwright's Chromium
  (`playwright install chromium`).

- [#5362](https://github.com/Urigo/accounter-fullstack/pull/5362) [`5a01eeb`](https://github.com/Urigo/accounter-fullstack/commit/5a01eeb8930b2f992621683f0d1c3d40eb843bfd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Otsar Hahayal scraper now presents a Chrome-on-Windows user agent with matching client hints,
  instead of the headless browser's own; this is the same disguise the other scrapers already use, and
  a user agent passed to `init()` is rewritten the same way.

- [#5124](https://github.com/Urigo/accounter-fullstack/pull/5124) [`0c27685`](https://github.com/Urigo/accounter-fullstack/commit/0c27685c5ca860c4da8636f46a721ccbf66f711f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Hapoalim foreign transactions (personal) schema: the `contraCurrencyCode`, `currencyRate` and
  `rateFixingCode` metadata attributes no longer require both `disabled` and `hidden`, so responses
  that carry only one of them pass validation.

- [#5478](https://github.com/Urigo/accounter-fullstack/pull/5478) [`99ed948`](https://github.com/Urigo/accounter-fullstack/commit/99ed9488372a2e988aec33564c5d20a99bd26f08) Thanks [@Urigo](https://github.com/Urigo)! - The Poalim foreign currency statement is requested for at most the last 12 months. The bank serves
  nothing older, and a request that reached further back came back empty for every currency, so any
  scrape longer than 12 months (including the default "last 12 months", which asks for 13 calendar
  months) read no foreign currency transactions at all. A longer run now says which part was not read.

- [#5566](https://github.com/Urigo/accounter-fullstack/pull/5566) [`825a129`](https://github.com/Urigo/accounter-fullstack/commit/825a129469a1c9aeccb4d8c45cd16013560e0fd2) Thanks [@Urigo](https://github.com/Urigo)! - Highlights what matters among the rows the banks send again with different values, and reports every change.
  
  - A value date restated on a row whose charge already has a ledger, or that falls on or before the
    ledger lock, is listed first in the scraper app, and shown on the charge
    (`ChargeMetadata.bankValueDateRestatements`) until the ledger is regenerated or the note is
    dismissed (`dismissBankValueDateRestatement`).
  - `Transaction.swiftStatus` gives the bank's status of the SWIFT transfer a transaction came from,
    shown as a badge in the transactions table; the charges filter `withIncompleteTransfers` keeps
    charges with a transfer that is not done.
  - Cal, Max, Discount, Bank Leumi and Poalim saved-beneficiary uploads report what the bank changed in
    a row it sent before (`changedTransactions`), as the other uploads do. They reported nothing.
  - The SWIFT scraper accepts status `1C` (cancelled by the sender).

- [#4687](https://github.com/Urigo/accounter-fullstack/pull/4687) [`36a4755`](https://github.com/Urigo/accounter-fullstack/commit/36a47555bc9264bd2ff27e345b531810d9ad3aee) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Poalim securities transactions with the `איחוד/הפחתת הון` (consolidation / capital reduction)
  payment type no longer fail schema validation. The value is accepted by the scraper schemas and
  exposed in GraphQL as the new `SecurityPaymentType.CONSOLIDATION_OR_CAPITAL_REDUCTION` member.

- [#5562](https://github.com/Urigo/accounter-fullstack/pull/5562) [`9c6f15b`](https://github.com/Urigo/accounter-fullstack/commit/9c6f15be3362236901c45915d7bb0706aa22cdff) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `getSecuritiesInfo` knows the eight fields Bank Hapoalim added to each holding
  (`View.Account.AccountPosition.Balance[]`): `BaseRateChangePercentage`, `Rating`, `RatingVL`,
  `SubAccountName`, `AveragePriceProfitLoss`, `AveragePriceProfitLossNis`,
  `AveragePriceProfitLossPercentage` and `OnlinePercentage`, all nullable, `SubAccountName` a string
  and the rest numbers. A response that carries them is valid again, where every holding used to
  report them as unrecognized keys.

- [#5080](https://github.com/Urigo/accounter-fullstack/pull/5080) [`9b6095e`](https://github.com/Urigo/accounter-fullstack/commit/9b6095e7856da6401bb9df333e4a055ea052eee5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Store the document type code of Poalim SWIFT transfers. Poalim now sends an integer
  `documentTypeCode` on every SWIFT item instead of `null`, which failed the scraper's schema
  validation and stopped the Poalim scrape. The scraper now requires the field, the scraper app sends
  it as `PoalimSwiftTransactionInput.documentTypeCode`, and the server stores it in the new
  `poalim_swift_account_transactions.document_type_code` column. A code that differs from the stored
  one is reported as a changed field. Deploy the server before the scraper app: an older server
  rejects the new input field.

- [#5436](https://github.com/Urigo/accounter-fullstack/pull/5436) [`62c7e7f`](https://github.com/Urigo/accounter-fullstack/commit/62c7e7fd83b1a55f8c5d57c7875b515d06f9457e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Poalim securities scrapes accept TASE-listed holdings: 6-digit security numbers, the "מניות" and
  "תעודות סל מניתיות" groups, non-tradable securities, full fund names over 30 characters, and the
  catch-all "אחר" transaction type, which the API exposes as `SecurityTransactionType.OTHER`.

- [#4994](https://github.com/Urigo/accounter-fullstack/pull/4994) [`79fc048`](https://github.com/Urigo/accounter-fullstack/commit/79fc0480cafeddbd9a0e7dd6d2f3e9611fabdc23) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Each scraper now documents its environment variables in a `.env.template`: new templates for the
  etana, etherscan and kraken scrapers (their READMEs point at them instead of inline blocks), and a
  new modern-poalim-scraper template holding the bank credentials its `src/test` dev scripts read (moved out of the root template, plus the missing
  `OTSAR_HAHAYAL_*`). A repo-wide test now fails when any template lists a variable no code reads.

- [#5520](https://github.com/Urigo/accounter-fullstack/pull/5520) [`5ccb40d`](https://github.com/Urigo/accounter-fullstack/commit/5ccb40d67e4cb6e2ccd5cb68615276b7809791bd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Scraper fixes for Isracard, Amex, Poalim, Leumi and Max:
  
  - Isracard and Amex: tests pin that no month is left on "Fetching" in the UI (the fix itself
    shipped separately).
  - Poalim securities transactions: the new optional `ValidityDate` field on executions is accepted
    (it is validated but not stored), so it no longer fails the whole Poalim scrape.
  - Poalim: when the mytrade app does not issue its session request in time, the call is retried once
    in a fresh tab; the final error says where the tab ended up.
  - Leumi: the sign-in page's new cookie-consent banner is closed whenever its overlay blocks a click.
  - Max: the login menu is opened with `element.click()` again, as before the move to Playwright, so
    a homepage element lying over its links no longer takes the click. When the site's bot protection
    blocks the login (its CAPTCHA, or the site's error page on the way to it), the error says so
    instead of reporting a timeout. With a visible browser, a CAPTCHA on the welcome page is left for
    a person to solve (up to 5 minutes) and the login then carries on. `init()` passes its `headless`
    setting to the Max scraper through a new optional `MaxOptions.headless`.

- [#5948](https://github.com/Urigo/accounter-fullstack/pull/5948) [`b341b65`](https://github.com/Urigo/accounter-fullstack/commit/b341b651f8e243443e2b5c7e01920424654ea003) Thanks [@Urigo](https://github.com/Urigo)! - Lint with all of Oxlint's correctness rules, in test files too. On the way, the server's leftover
  `console.log` calls became structured log lines without names or descriptions, and the client stopped
  printing the financial account form's values to the browser console.

- [#5813](https://github.com/Urigo/accounter-fullstack/pull/5813) [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235) Thanks [@Urigo](https://github.com/Urigo)! - Build with TypeScript 7.1 (`tsc` 7.1.2). The emitted JavaScript is unchanged apart from where a few
  comments land; declaration files differ only in union member order and quote style.

## 0.11.0

### Minor Changes

- [#4194](https://github.com/Urigo/accounter-fullstack/pull/4194) [`4eb395f`](https://github.com/Urigo/accounter-fullstack/commit/4eb395fc0436adeca029f2a8bb49e0aef8f22c66) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Ingest static foreign-securities reference data from Bank Hapoalim.
  
  Poalim's "mytrade" portfolio app exposes the static details of every security held in a trading
  account — name, symbol, exchange, currency, instrument type. Accounter already had a
  `FOREIGN_SECURITIES` account type and recognised securities fees, but had no record of *which*
  securities an account holds, so securities transactions could not be resolved against instrument
  metadata. This adds the full ingestion path for that list. Live portfolio balances
  (`View.Account`, `View.Account.AccountPosition.Balance`) and open orders (`View.Orders`) are out of
  scope; nothing reads the stored rows yet.
  
  `modern-poalim-scraper` gains `getSecurities(account)`, following the same
  `{ data, isValid, errors }` contract as its siblings, plus the exported `HapoalimSecurities` /
  `PoalimSecurity` types. Two things about this endpoint differ from the rest of the Poalim surface
  and are worth knowing:
  
  - It addresses the account as `branch-account` (no bank number), unlike the three-part `accountId`
    every other method uses.
  - It is only served to callers running on the mytrade SPA's own page, and requires a `session`
    header holding a **server-issued** key — inventing one is rejected with `InvalidSessionException`.
    So the request is issued from a short-lived sibling tab on the logged-in browser context, and
    `captureMytradeSession` listens for the SPA's own `/mytrade/api/` call to harvest the real
    `session` / `csession` headers rather than guessing where the SPA stores them.
  
  Accounts with no securities portfolio omit `View.Meta.Security` entirely; that is treated as an
  empty portfolio rather than a malformed response, so it no longer fails the whole Poalim run.
  
  `server` gains `uploadPoalimSecurities(securities: [PoalimSecurityInput!]!)` on the scraper-ingestion
  module, backed by a new `accounter_schema.poalim_securities` table (migration
  `2026-08-11T12-00-00.add-poalim-securities-table`) that mirrors the source fields one-to-one. The
  table is owner-scoped with RLS and a `tenant_isolation` policy, and deduplicates on
  `(bank_number, branch_number, account_number, security_key)`. Re-scrapes are no-ops, and changed
  attributes are reported through the shared `changedTransactions` result — `as_of_date` is excluded
  from that comparison since it moves on every scrape and would otherwise flag every row. These rows
  are reference data, not cash movements, so there is deliberately no insert trigger and no
  `transactions_raw_list` wiring.
  
  `scraper-app` gets a per-source "Fetch foreign securities" option (off by default — the endpoint is
  portfolio-specific), a `securities` column in the run progress table, and the fetch/upload steps.
  
  Also tightens two things that this work surfaced: the shared XSRF lookup now reads cookies from the
  browser context instead of the deprecated page-level cookie API, filtered by cookie domain — all
  scrapers share the default browser context, so an unfiltered lookup could pick up another bank's
  `XSRF-TOKEN`.

- [#4203](https://github.com/Urigo/accounter-fullstack/pull/4203) [`9a38125`](https://github.com/Urigo/accounter-fullstack/commit/9a3812588d0ed0ebcee304122073950e9990abc8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Ingest securities portfolio activity from Bank Hapoalim.
  
  The previous securities work stored *what* an account holds; this adds *what happened* in it —
  buys, sells, dividend and interest payments, redemptions, deposit transfers and other corporate
  actions — from the "mytrade" order executions history
  (`/mytrade/api/v2/json2/order/executions/history`). Nothing reads the stored rows yet.
  
  Because there are now two securities feeds, the static one is renamed throughout so the two are
  never confused:
  
  - `modern-poalim-scraper`: `getSecurities` → `getSecuritiesInfo`; `HapoalimSecuritiesSchema` →
    `HapoalimSecuritiesInfoSchema`; the `HapoalimSecurities` / `PoalimSecurity` types →
    `HapoalimSecuritiesInfo` / `PoalimSecurityInfo`. **Breaking** for direct consumers of those
    exports.
  - `scraper-app`: payload type `poalim-securities` → `poalim-securities-info`, `poalimSecuritiesVars`
    → `poalimSecuritiesInfoVars`, WebSocket `txnType` `securities` → `securitiesInfo`.
  
  The server's `uploadPoalimSecurities` mutation and the `accounter_schema.poalim_securities` table
  keep their names — they are persisted API and schema, and read fine as the reference feed alongside
  the new table.
  
  `modern-poalim-scraper` gains `getSecuritiesTransactions(account, range?)`, following the same
  `{ data, isValid, errors }` contract as its siblings, plus the exported
  `HapoalimSecuritiesTransactions` / `PoalimSecurityTransaction` types. It shares the sibling-tab and
  `captureMytradeSession` mechanics with `getSecuritiesInfo` (both now go through a common
  `fetchFromMytrade` helper), with two differences: this endpoint is a **GET** — sending it as POST
  returns nothing, so `fetchPoalimMytradeWithinPage` took a `method` parameter — and it takes a
  `ddMMyyyy` date range, defaulting to the scraper's configured `duration` window.
  
  The response schema is strict rather than permissive, on both the scraper and the scraper-app side:
  closed enums for the bank's own vocabularies (transaction and trade types, payment types,
  currencies, security groups, the `כן`/`לא` flags), formats for timestamps, ISIN, security numbers
  and branch/account strings, ranges for percentages and non-negative amounts, and the cross-field
  invariants the bank's data obeys — a buy/sell `TradeType` iff the matching `TransactionType`, the
  `PaymentType`/`PaymentDate`/`ExDate` block filled all-or-nothing and never on a trade, the
  `FinancialAccount*` strings agreeing with `Branch`/`Account`, one currency across issue/trade/
  settlement, and `IsUSEquity` agreeing with the issuer country. The intent is that a bank-side change
  is a loud, located failure rather than a silently mis-typed column: every constraint carries a
  message naming the field, the offending value and what to widen, and
  `describeSecuritiesTransactionsError` annotates each issue with the security and trade date of the
  row it came from (the raw Zod path points at `Account.Execution.37.TradeType`, which says nothing
  about which execution that is). `PayloadValidationError` now prints a capped `path: message` list
  instead of dumping the whole `ZodError` as JSON.
  
  `server` gains `uploadPoalimSecuritiesTransactions(transactions: [PoalimSecurityTransactionInput!]!)`
  on the scraper-ingestion module, backed by a new `accounter_schema.poalim_securities_transactions`
  table (migration `2026-08-13T12-00-00.add-poalim-securities-transactions-table`) that mirrors the
  source fields one-to-one, bank misspellings included (`israe_tax_value`, `peyment_pecentage`,
  `trade_currnecy_rate`, `last_tranaction_date`, `fund_plus_accumulated_inerest_value`) so the mapping
  stays mechanical. It is owner-scoped with RLS and a `tenant_isolation` policy, and joins to
  `poalim_securities` on `security` / `security_key`. The response carries no per-execution id, so
  deduplication uses the natural key — account, security, the trade/value/settlement dates, trade and
  transaction type, quantity, price, net value and the corporate-action dates — with
  `NULLS NOT DISTINCT`, since most of those are null on a plain trade. That key is verified unique
  across a full year of real executions; shorter keys are not (two same-day dividends on one security
  collide). Re-scrapes are no-ops and restated values are reported through the shared
  `changedTransactions` result. Like `poalim_securities`, these rows are not cash movements: no insert
  trigger, no `transactions_raw_list` wiring.
  
  The date columns are `DATE`, matching every other `poalim_*` table. The bank sends calendar dates
  dressed as instants — always midnight, carrying the Israel offset of that date — so storing them as
  `TIMESTAMPTZ` (as the first cut did, fixed by migration
  `2026-08-14T10-00-00.poalim-securities-transactions-calendar-dates`) put the stored instant at 21:00
  or 22:00 UTC the day before, and anything rendering it outside Israel time reported the wrong day.
  For the same reason the ingestion provider compares and queries these as calendar dates rather than
  converting through `Date`, which would shift the day on any server not running on Israel time.
  
  `scraper-app` fetches and uploads both securities feeds under the existing per-source option (now
  labelled "Fetch securities portfolio (info + activity)"), with separate progress columns for each.
  
  Also extends the foreign-transactions `metadata.messages[].messageCode` lists, which the enumerated
  unions rejected on an account whose informational banners differed from the ones already listed.

### Patch Changes

- [#3738](https://github.com/Urigo/accounter-fullstack/pull/3738) [`670f7cc`](https://github.com/Urigo/accounter-fullstack/commit/670f7cc2bd58c04da5dd151e4878382916700a8e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.2.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.2.0) (from `25.1.0`, in `dependencies`)

- [#3762](https://github.com/Urigo/accounter-fullstack/pull/3762) [`50ca939`](https://github.com/Urigo/accounter-fullstack/commit/50ca939661d9eb5b31e134c54d12015e524fac1c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.2.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.2.0) (from `25.1.0`, in `dependencies`)

- [#3768](https://github.com/Urigo/accounter-fullstack/pull/3768) [`7a7dc71`](https://github.com/Urigo/accounter-fullstack/commit/7a7dc71ba2dc9a660f150340f2352704d571f367) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.61.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.61.1) (from `1.61.0`, in `dependencies`)
    - Updated dependency [`puppeteer@25.2.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.2.1) (from `25.2.0`, in `dependencies`)

- [#3821](https://github.com/Urigo/accounter-fullstack/pull/3821) [`fd69847`](https://github.com/Urigo/accounter-fullstack/commit/fd698477f09c7bbf245bcb011afc359f47521da3) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.3.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.3.0) (from `25.2.1`, in `dependencies`)

- [#4037](https://github.com/Urigo/accounter-fullstack/pull/4037) [`e3f2337`](https://github.com/Urigo/accounter-fullstack/commit/e3f233710a581a48dee6e45e956170dc3c2799c3) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.62.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.62.0) (from `1.61.1`, in `dependencies`)

- [#4056](https://github.com/Urigo/accounter-fullstack/pull/4056) [`568beb7`](https://github.com/Urigo/accounter-fullstack/commit/568beb7c49949f553c9e6cce54ab248123ba86b3) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.4.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.4.0) (from `25.3.0`, in `dependencies`)

- [#4066](https://github.com/Urigo/accounter-fullstack/pull/4066) [`3910f54`](https://github.com/Urigo/accounter-fullstack/commit/3910f548f6da8ec4130878766853ec326df37b94) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.62.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.62.1) (from `1.62.0`, in `dependencies`)

- [#4081](https://github.com/Urigo/accounter-fullstack/pull/4081) [`f899b37`](https://github.com/Urigo/accounter-fullstack/commit/f899b37a1561ef168398d122f214d9802178707d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`playwright@1.62.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.62.1) (from `1.62.0`, in `dependencies`)

- [#4120](https://github.com/Urigo/accounter-fullstack/pull/4120) [`73316d3`](https://github.com/Urigo/accounter-fullstack/commit/73316d3a7704b22a493d5357097a283baf3567ea) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.5.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.5.0) (from `25.4.0`, in `dependencies`)

- [#4125](https://github.com/Urigo/accounter-fullstack/pull/4125) [`9571ea2`](https://github.com/Urigo/accounter-fullstack/commit/9571ea22c35a030112b2631a8a4e2c0c212098fa) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.5.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.5.0) (from `25.4.0`, in `dependencies`)

- [#4185](https://github.com/Urigo/accounter-fullstack/pull/4185) [`75b5f17`](https://github.com/Urigo/accounter-fullstack/commit/75b5f17f1d642d2ac8f97d62f7e7d1cbb20cda24) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.6.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.6.0) (from `25.5.0`, in `dependencies`)

- [#4194](https://github.com/Urigo/accounter-fullstack/pull/4194) [`4eb395f`](https://github.com/Urigo/accounter-fullstack/commit/4eb395fc0436adeca029f2a8bb49e0aef8f22c66) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Removed dependency [`inquirer@14.0.2` ↗︎](https://www.npmjs.com/package/inquirer/v/14.0.2) (from `dependencies`)

- [#4207](https://github.com/Urigo/accounter-fullstack/pull/4207) [`87e374e`](https://github.com/Urigo/accounter-fullstack/commit/87e374e340733845f3c6ff9616f2a475d390788d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.7.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.7.0) (from `25.6.0`, in `dependencies`)

- [#4209](https://github.com/Urigo/accounter-fullstack/pull/4209) [`34d4c12`](https://github.com/Urigo/accounter-fullstack/commit/34d4c126f017b92d02b56de4b473f3075baa1996) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.7.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.7.0) (from `25.6.0`, in `dependencies`)

- [#4224](https://github.com/Urigo/accounter-fullstack/pull/4224) [`5566b76`](https://github.com/Urigo/accounter-fullstack/commit/5566b76657adf61b6306a24708d9fead83618ccd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`uuid@14.0.2` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.2) (from `14.0.1`, in `dependencies`)

- [#4230](https://github.com/Urigo/accounter-fullstack/pull/4230) [`a6291cb`](https://github.com/Urigo/accounter-fullstack/commit/a6291cbc20de9a52d0a8c4fc7cca8bd1e9f15bdf) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.8.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.8.0) (from `25.7.0`, in `dependencies`)

- [#4253](https://github.com/Urigo/accounter-fullstack/pull/4253) [`223a6f6`](https://github.com/Urigo/accounter-fullstack/commit/223a6f6ee9c10ff5fd1bd514d0bed0fb5d3a78c5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.8.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.8.0) (from `25.7.0`, in `dependencies`)

- [#4285](https://github.com/Urigo/accounter-fullstack/pull/4285) [`066ed03`](https://github.com/Urigo/accounter-fullstack/commit/066ed034de845025e11a7cdfcd25b829258353c2) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.9.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.9.0) (from `25.8.0`, in `dependencies`)

- [#4289](https://github.com/Urigo/accounter-fullstack/pull/4289) [`4e0a883`](https://github.com/Urigo/accounter-fullstack/commit/4e0a88388b7a4cec23636473010dcb4a54672800) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.9.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.9.0) (from `25.8.0`, in `dependencies`)
    - Updated dependency [`uuid@14.0.2` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.2) (from `14.0.1`, in `dependencies`)

- [#4314](https://github.com/Urigo/accounter-fullstack/pull/4314) [`af3d19b`](https://github.com/Urigo/accounter-fullstack/commit/af3d19b71a9a3ef20c5753738ec16871223b74a9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.5.1` ↗︎](https://www.npmjs.com/package/zod/v/4.5.1) (from `4.4.3`, in `dependencies`)

- [#4324](https://github.com/Urigo/accounter-fullstack/pull/4324) [`03ad844`](https://github.com/Urigo/accounter-fullstack/commit/03ad844f400281551dda48dc8ff563083b00cceb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.5.4` ↗︎](https://www.npmjs.com/package/zod/v/4.5.4) (from `4.5.1`, in `dependencies`)

- [#4373](https://github.com/Urigo/accounter-fullstack/pull/4373) [`b2f2bbd`](https://github.com/Urigo/accounter-fullstack/commit/b2f2bbd1424bc0b8a92e057f7a2b365ff733063a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.10.0) (from `25.9.0`, in `dependencies`)

- [#4388](https://github.com/Urigo/accounter-fullstack/pull/4388) [`c7932d8`](https://github.com/Urigo/accounter-fullstack/commit/c7932d82771f47f94a854a45ee2c7901babf839b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.63.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.63.0) (from `1.62.1`, in `dependencies`)

- [#4420](https://github.com/Urigo/accounter-fullstack/pull/4420) [`4afbdb9`](https://github.com/Urigo/accounter-fullstack/commit/4afbdb9617b5cb93baa3006c82e9cfad538e8541) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`puppeteer@25.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.10.0) (from `25.9.0`, in `dependencies`)

- [#4426](https://github.com/Urigo/accounter-fullstack/pull/4426) [`00b059f`](https://github.com/Urigo/accounter-fullstack/commit/00b059f5f06bc2b0e07cf18b7954b9c04b417f19) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4455](https://github.com/Urigo/accounter-fullstack/pull/4455) [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4466](https://github.com/Urigo/accounter-fullstack/pull/4466) [`201bf79`](https://github.com/Urigo/accounter-fullstack/commit/201bf790182e97db713dcacdf29ed6306c970046) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.11.0) (from `25.10.0`, in `dependencies`)

- [#4467](https://github.com/Urigo/accounter-fullstack/pull/4467) [`95a88a5`](https://github.com/Urigo/accounter-fullstack/commit/95a88a5ca3c1d3f0ecf5d5662baed90a3a0a3306) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4470](https://github.com/Urigo/accounter-fullstack/pull/4470) [`0790e5c`](https://github.com/Urigo/accounter-fullstack/commit/0790e5cf945afc3cb71a954b17196c0f6cc77807) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.11.0) (from `25.10.0`, in `dependencies`)

- [#4503](https://github.com/Urigo/accounter-fullstack/pull/4503) [`6dc346b`](https://github.com/Urigo/accounter-fullstack/commit/6dc346bee5790ba18dd5e3fe295f59a7a3435874) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.11.0) (from `25.10.0`, in `dependencies`)

- [#4538](https://github.com/Urigo/accounter-fullstack/pull/4538) [`2addf91`](https://github.com/Urigo/accounter-fullstack/commit/2addf91beada7816dca4adaefed8a5c6a7003df8) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`puppeteer@25.12.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.12.0) (from `25.11.0`, in `dependencies`)

- [#4463](https://github.com/Urigo/accounter-fullstack/pull/4463) [`5cc4eff`](https://github.com/Urigo/accounter-fullstack/commit/5cc4eff60d8ea47b0bac8a5788681de029f50fd5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fail loudly when Amex or Isracard login is rejected, instead of continuing with an unauthenticated
  session.
  
  Both scrapers posted to `performLogonI` and discarded the response. The endpoint answers `200` with a
  JSON body describing the outcome, so a rejected login — wrong ID, password or card suffix, or a
  locked account — looked identical to a successful one. The scraper carried on to `DashboardMonth` and
  `CardsTransactionsList`, which returned whatever the site serves an anonymous session; with
  `validateSchema` off, that surfaced much later as empty or nonsensical results, and with it on, as a
  Zod parse error pointing at the transactions schema rather than at the credentials.
  
  `login()` now types the response and throws before returning. Amex rejects on `status === '2'` or
  `returnCode === 'E'`; Isracard requires `status === '1'` and `returnCode === '1'`, since its success
  codes are the documented pair and anything else is a failure. The thrown message prefers the
  response's `message` field, which carries the site's readable Hebrew text (e.g. `לפחות אחד מהפרטים לא
  מתאים, יש לבדוק ולנסות שוב`). It falls back to `clbMessage` — the same text reversed — when `message`
  is empty, and finally to the raw `status`/`returnCode` pair, so the error is never blank. A `null`
  body (the `204` case in `fetchPostWithinPage`) also throws, rather than being treated as success.

- [#4378](https://github.com/Urigo/accounter-fullstack/pull/4378) [`a1fa3fd`](https://github.com/Urigo/accounter-fullstack/commit/a1fa3fdcae8a96002404e9bb9a41aa77399e2272) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Validate the Poalim account-list response per portal
  
  The personal portal returns three per-account fields the business portal never sends —
  `defaultSwitch`, `isClosed` and `isPinned`. The item schema is strict, so a single shape cannot
  cover both: `AccountDataItemSchema` is now split into `AccountDataItemBusinessSchema` and
  `AccountDataItemPersonalSchema` over a shared base shape, with matching
  `HapoalimAccountData{Business,Personal}Schema` arrays, and `getAccountsData` picks one based on
  `options.isBusiness` — the same way `getForeignTransactions` already branches.
  
  The exported `HapoalimAccountData` stays a single array type whose item keeps those three fields
  optional, so consumers reading either portal's response are unaffected.

- [#4064](https://github.com/Urigo/accounter-fullstack/pull/4064) [`efd7a18`](https://github.com/Urigo/accounter-fullstack/commit/efd7a180122a82826276a144bc3fdca9c182ab8a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tighten the Hapoalim deposits Zod schema: metadata, attributes, message and `links` objects now use
  `.strict()` instead of `.passthrough()`, so unexpected fields in the bank's response fail validation
  instead of being silently carried through.

- [#4234](https://github.com/Urigo/accounter-fullstack/pull/4234) [`bb8cc37`](https://github.com/Urigo/accounter-fullstack/commit/bb8cc3743043d2bb11595ccc8f49e6e52eccedfc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Accept the Poalim securities feed's non-USD currencies, and page past its 150-execution response cap
  
  The executions schema only knew `שקל חדש` and `דולר ארה"ב`, so any non-US listing failed validation;
  `אירו`, `לירה שטרלינג` and `ין יפני` are now accepted and mapped to `Currency` on read. The endpoint
  also caps a response at 150 executions without saying it truncated, so a full page is re-requested
  with the window's ceiling pulled back to the oldest day that page reached, and the pages are merged
  and deduplicated.

- [#4270](https://github.com/Urigo/accounter-fullstack/pull/4270) [`3c7762d`](https://github.com/Urigo/accounter-fullstack/commit/3c7762d6263cc3e16efdeeff0de63dd3b7f67653) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Page Poalim securities executions with the bank's own cursor, and stop the scraper-app from
  answering misrouted uploads with its SPA.
  
  `getSecuritiesTransactions` used to detect a full 150-row response and re-request the window with its
  ceiling pulled back to the oldest day that page reached. The endpoint actually returns an opaque
  cursor at `Account.PageState`, so `fetchAllExecutions` now repeats the request with the date window
  **unchanged**, passing the previous response's cursor as a `pageState` query param, and follows it
  until it comes back null. Row counts no longer decide anything — a short page with a cursor keeps
  paging and a long page without one stops. This removes the walk-back's blind spot, where more than
  150 executions on a single day could not be paged past. The loop is bounded by a raised round cap and
  stops early if the cursor ever repeats itself; either case reports a truncation, which is now
  surfaced to `scraper-app` as a per-account warning instead of being dropped (the rows still upload,
  since ingestion is idempotent).
  
  The scraper-app's SPA fallback no longer catches API calls, websocket upgrades, or non-GET verbs.
  `reply.sendFile` responds with a 200, so a mistyped URL — notably a vault `serverUrl` pointing at the
  scraper-app itself rather than the Accounter server — used to return `index.html` with a 200 and
  surface as `Invalid execution result: result is not object or array` out of graphql-request. Those
  requests now get a plain 404. Relatedly, `/api/vault/test-connection` reported such a config as
  healthy: it only checked the status code, and probed with `Authorization: Bearer` rather than the
  `X-API-Key` header the upload client and the server actually use. It now sends the right header and
  requires a parseable GraphQL result, naming the missing `/graphql` path when the endpoint answers
  with something that is not JSON.

- [#3950](https://github.com/Urigo/accounter-fullstack/pull/3950) [`c406f51`](https://github.com/Urigo/accounter-fullstack/commit/c406f5151625b26768c3764ee302ef5e1aa80c05) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add `accountName` to `AccountDataItemSchema`wq

- [#4422](https://github.com/Urigo/accounter-fullstack/pull/4422) [`ca7f72e`](https://github.com/Urigo/accounter-fullstack/commit/ca7f72e80dc2e6ffdede9344850a3f229fbe376a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix a green build that emits nothing: move every emitting program's TypeScript build info inside
  its own `outDir`.
  
  Staging stopped booting after [#4418](https://github.com/urigo/accounter-fullstack/issues/4418) with a build that reported success:
  
  ```
  Error [ERR_MODULE_NOT_FOUND]: Cannot find module
    '/opt/render/project/src/packages/server/dist/bootstrap-telemetry.js'
  ```
  
  `tsc` trusts its build info without ever checking that the output it describes is still on disk. If
  the build info outlives its `dist`, the next build decides everything is up to date, skips the emit
  and **exits 0 having produced nothing at all** — not a stale `dist`, an absent one. [#4418](https://github.com/urigo/accounter-fullstack/issues/4418) put the
  build info under `node_modules/.cache/tsbuildinfo/`, which is precisely the arrangement that pulls
  the two apart on a deploy: the platform restores a cached `node_modules` (build info intact) over a
  fresh checkout that has no git-ignored `dist`.
  
  Reproduced end-to-end against `packages/server` before the fix — a cold build emits 22 files, and
  the very next build, with only `dist` removed, exits 0 and leaves `dist` with **0 entries**.
  
  The four programs that emit via `tsc` now keep their build info at `dist/.tsbuildinfo`, so output
  and build info are created and discarded together:
  
  - `packages/server/tsconfig.build.json`
  - `packages/mcp-server/tsconfig.json`
  - `packages/email-ingestion-gateway/tsconfig.json`
  - `packages/modern-poalim-scraper/tsconfig.json`
  
  The `--noEmit` type-checking programs (`server` `tsconfig.json`, `client`, and the `typecheck`
  scripts of the `tsup`-built packages) stay under `node_modules/.cache/tsbuildinfo/`: they produce no
  output that can fall out of sync, and that is where the measured typecheck speedups came from, so
  the CI cache keeps covering them.
  
  CI had the same latent defect, and it was worse there than on staging: both `publish` jobs restore
  that cache and then run `yarn build`, so a cache hit could have published `@accounter/server` and
  `@accounter/modern-poalim-scraper` with no compiled output. The cache comment in
  `.github/actions/setup` claimed a stale restore "costs a full rebuild, never a wrong one" — true
  only for the `--noEmit` programs still cached there, and now scoped to say so.
  
  `scripts/__tests__/tsbuildinfo-placement.test.ts` guards the rule: it walks each package's `build`
  script, resolves which tsconfig every `tsc` invocation actually uses (following `yarn <script>`
  chains and `extends` for `noEmit`/`outDir`/`tsBuildInfoFile`), and fails if an emitting program
  points its build info outside its `outDir`. It rediscovers exactly the four configs above from the
  build scripts rather than a hardcoded list, so a fifth emitting package is covered the day it is
  added.

## 0.10.6

### Patch Changes

- [#3290](https://github.com/Urigo/accounter-fullstack/pull/3290)
  [`b4d8625`](https://github.com/Urigo/accounter-fullstack/commit/b4d8625fcdec44818ffc81f363eab652074a2fa6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.4.1` ↗︎](https://www.npmjs.com/package/inquirer/v/13.4.1) (from
    `13.3.2`, in `dependencies`)

- [`82f07c2`](https://github.com/Urigo/accounter-fullstack/commit/82f07c25cd88fbcef8d29ef3d32230cfce168caa)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`inquirer@13.4.1` ↗︎](https://www.npmjs.com/package/inquirer/v/13.4.1) (from
    `13.3.2`, in `dependencies`)

- [#3333](https://github.com/Urigo/accounter-fullstack/pull/3333)
  [`a5e6d19`](https://github.com/Urigo/accounter-fullstack/commit/a5e6d19bf96173dde9097985a8df0065b9c3e499)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.4.2` ↗︎](https://www.npmjs.com/package/inquirer/v/13.4.2) (from
    `13.4.1`, in `dependencies`)

- [#3334](https://github.com/Urigo/accounter-fullstack/pull/3334)
  [`a92aeb2`](https://github.com/Urigo/accounter-fullstack/commit/a92aeb20551558fc2e32d9ac427e47eab52ddb52)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.42.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.42.0)
    (from `24.40.0`, in `dependencies`)

- [#3377](https://github.com/Urigo/accounter-fullstack/pull/3377)
  [`f94b2da`](https://github.com/Urigo/accounter-fullstack/commit/f94b2dadb2431f5a386217d716b72c15cff0ddd0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`uuid@14.0.0` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.0) (from
    `13.0.0`, in `dependencies`)

- [#3387](https://github.com/Urigo/accounter-fullstack/pull/3387)
  [`46f9fc5`](https://github.com/Urigo/accounter-fullstack/commit/46f9fc5592590a765770592efab440a0374e9bde)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`uuid@14.0.0` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.0) (from
    `13.0.0`, in `dependencies`)

- [#3388](https://github.com/Urigo/accounter-fullstack/pull/3388)
  [`ba0531a`](https://github.com/Urigo/accounter-fullstack/commit/ba0531acbe4936cca371e553cfe7120329acec25)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`puppeteer-extra@3.3.6` ↗︎](https://www.npmjs.com/package/puppeteer-extra/v/3.3.6) (to
    `dependencies`)
  - Added dependency
    [`puppeteer-extra-plugin-stealth@2.11.2` ↗︎](https://www.npmjs.com/package/puppeteer-extra-plugin-stealth/v/2.11.2)
    (to `dependencies`)

- [#3440](https://github.com/Urigo/accounter-fullstack/pull/3440)
  [`1ad8a10`](https://github.com/Urigo/accounter-fullstack/commit/1ad8a10f3dd92b38c04ccea15b90cc7f9dc43887)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.4.2` ↗︎](https://www.npmjs.com/package/zod/v/4.4.2) (from `4.3.6`, in
    `dependencies`)

- [#3454](https://github.com/Urigo/accounter-fullstack/pull/3454)
  [`0b654ef`](https://github.com/Urigo/accounter-fullstack/commit/0b654ef08495e1632ccc75942d6a1a3142924d9f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.4.3` ↗︎](https://www.npmjs.com/package/zod/v/4.4.3) (from `4.4.2`, in
    `dependencies`)

- [#3473](https://github.com/Urigo/accounter-fullstack/pull/3473)
  [`e76cee0`](https://github.com/Urigo/accounter-fullstack/commit/e76cee0916c6a9f6cc445d228642bc3caf767f86)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.43.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.43.0)
    (from `24.42.0`, in `dependencies`)

- [#3517](https://github.com/Urigo/accounter-fullstack/pull/3517)
  [`771084b`](https://github.com/Urigo/accounter-fullstack/commit/771084ba04be2aa0cf42904ab5591534b60af680)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.4.3` ↗︎](https://www.npmjs.com/package/inquirer/v/13.4.3) (from
    `13.4.2`, in `dependencies`)
  - Updated dependency [`puppeteer@24.43.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.43.1)
    (from `24.43.0`, in `dependencies`)

- [#3540](https://github.com/Urigo/accounter-fullstack/pull/3540)
  [`b7634ad`](https://github.com/Urigo/accounter-fullstack/commit/b7634ad71fa879662cbcbc2ccca796016dc3f8e1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@25.0.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.0.2)
    (from `24.43.1`, in `dependencies`)

- [#3548](https://github.com/Urigo/accounter-fullstack/pull/3548)
  [`c6555f5`](https://github.com/Urigo/accounter-fullstack/commit/c6555f5d6a731b05f26ae58a47c485a905e4ec55)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.2.1` ↗︎](https://www.npmjs.com/package/date-fns/v/4.2.1) (from
    `4.1.0`, in `dependencies`)

- [#3551](https://github.com/Urigo/accounter-fullstack/pull/3551)
  [`9d9ce57`](https://github.com/Urigo/accounter-fullstack/commit/9d9ce57f4058c0d66b8c1ea383030a57692fe607)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.2.1` ↗︎](https://www.npmjs.com/package/date-fns/v/4.2.1) (from
    `4.1.0`, in `dependencies`)

- [#3553](https://github.com/Urigo/accounter-fullstack/pull/3553)
  [`ae5aa31`](https://github.com/Urigo/accounter-fullstack/commit/ae5aa311e4beb3d5b9ded7a0c0fadaf00b796e2e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@25.0.4` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.0.4)
    (from `25.0.2`, in `dependencies`)

- [#3554](https://github.com/Urigo/accounter-fullstack/pull/3554)
  [`5d1b2a3`](https://github.com/Urigo/accounter-fullstack/commit/5d1b2a373dd76f12186fff325d57d80bfd286fec)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`node-xlsx@0.24.0` ↗︎](https://www.npmjs.com/package/node-xlsx/v/0.24.0) (to
    `dependencies`)
  - Added dependency [`playwright@1.60.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.60.0) (to
    `dependencies`)

- [#3559](https://github.com/Urigo/accounter-fullstack/pull/3559)
  [`43b3575`](https://github.com/Urigo/accounter-fullstack/commit/43b3575f981c01e3caafc7170cb30358ed227c3b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.3.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.3.0) (from
    `4.2.1`, in `dependencies`)

- [#3589](https://github.com/Urigo/accounter-fullstack/pull/3589)
  [`5d9a79a`](https://github.com/Urigo/accounter-fullstack/commit/5d9a79aab5c5b75cf09c2dcc0df7f76513a05ba9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@14.0.0` ↗︎](https://www.npmjs.com/package/inquirer/v/14.0.0) (from
    `13.4.3`, in `dependencies`)

- [#3594](https://github.com/Urigo/accounter-fullstack/pull/3594)
  [`f7a8d24`](https://github.com/Urigo/accounter-fullstack/commit/f7a8d244660fb59627da16b90ef2263fa8aa7718)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@25.1.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.1.0)
    (from `25.0.4`, in `dependencies`)

- [#3603](https://github.com/Urigo/accounter-fullstack/pull/3603)
  [`cca7787`](https://github.com/Urigo/accounter-fullstack/commit/cca778797ff2252e52bf9dcf0777e2d385ac68d3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.4.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.4.0) (from
    `4.3.0`, in `dependencies`)

- [#3613](https://github.com/Urigo/accounter-fullstack/pull/3613)
  [`7397aad`](https://github.com/Urigo/accounter-fullstack/commit/7397aad6a9bf7d120218e6a8274a539eb1e76160)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@14.0.2` ↗︎](https://www.npmjs.com/package/inquirer/v/14.0.2) (from
    `14.0.0`, in `dependencies`)

- [#3703](https://github.com/Urigo/accounter-fullstack/pull/3703)
  [`fb74946`](https://github.com/Urigo/accounter-fullstack/commit/fb7494648b7e0a73d72e802c4dbff791e3583767)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`playwright@1.61.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.61.0)
    (from `1.60.0`, in `dependencies`)

- [#3720](https://github.com/Urigo/accounter-fullstack/pull/3720)
  [`452d0ed`](https://github.com/Urigo/accounter-fullstack/commit/452d0ede302ac26f9aad5d76afc53e72d6d99977)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`uuid@14.0.1` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.1) (from
    `14.0.0`, in `dependencies`)

- [#3749](https://github.com/Urigo/accounter-fullstack/pull/3749)
  [`64119ef`](https://github.com/Urigo/accounter-fullstack/commit/64119ef336f825399c7cf46bdc33e3f7ae1009dd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@25.2.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/25.2.0)
    (from `25.1.0`, in `dependencies`)

- [#3554](https://github.com/Urigo/accounter-fullstack/pull/3554)
  [`5d1b2a3`](https://github.com/Urigo/accounter-fullstack/commit/5d1b2a373dd76f12186fff325d57d80bfd286fec)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Scraper Implementation**: Added a
  comprehensive scraper for Otsar Hahayal, supporting ILS, foreign currency, and credit card
  transactions.
  - **Dependency Updates**: Added `playwright` and `node-xlsx` for scraping and parsing, while
    removing unused `json-schema-to-typescript` tooling.

- [#3627](https://github.com/Urigo/accounter-fullstack/pull/3627)
  [`4f0c31c`](https://github.com/Urigo/accounter-fullstack/commit/4f0c31c03761d0f915ddbdd5104bcaec0a042dfe)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Updated the scraper runner to pass the
  `headless` option.
  - Refactored account identification logic to include `subAccount` in the `accountId` string,
    ensuring uniqueness.
  - Updated `useRunSocket` to separate `accountSteps` and `monthSteps` in the task state, improving
    the reliability of progress tracking.
  - Refactored the UI to use a new `CollapsibleSection` component for cleaner organization of task
    steps (Accounts vs. Months).
  - **Database Migrations:**
    - Added a new migration to flag fees in Otsar Hahayal transactions (ILS, foreign, and credit
      card) based on description and name patterns.
    - Updated the migration runner to include the new fee-flagging migration.

## 0.10.5

### Patch Changes

- [#3034](https://github.com/Urigo/accounter-fullstack/pull/3034)
  [`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.6.2` ↗︎](https://www.npmjs.com/package/inquirer/v/12.6.2) (from
    `12.6.1`, in `dependencies`)

- [#2954](https://github.com/Urigo/accounter-fullstack/pull/2954)
  [`79fef66`](https://github.com/Urigo/accounter-fullstack/commit/79fef668ca7a7f2b2411ae5f5d4d0bdc5bb2fa2b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.3.6` ↗︎](https://www.npmjs.com/package/zod/v/4.3.6) (from `4.3.5`, in
    `dependencies`)

- [#2959](https://github.com/Urigo/accounter-fullstack/pull/2959)
  [`e537756`](https://github.com/Urigo/accounter-fullstack/commit/e53775641982f103baa9f02a250d2a05b36acd8f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.36.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.36.0)
    (from `24.35.0`, in `dependencies`)

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.37.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.37.2)
    (from `24.37.0`, in `dependencies`)

- [#2988](https://github.com/Urigo/accounter-fullstack/pull/2988)
  [`3c2df4f`](https://github.com/Urigo/accounter-fullstack/commit/3c2df4f4cb79ec90fc5cfe372f7cede5e56f27e7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.2.2` ↗︎](https://www.npmjs.com/package/inquirer/v/13.2.2) (from
    `13.2.1`, in `dependencies`)
  - Updated dependency [`puppeteer@24.36.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.36.1)
    (from `24.36.0`, in `dependencies`)

- [#2999](https://github.com/Urigo/accounter-fullstack/pull/2999)
  [`1f9675e`](https://github.com/Urigo/accounter-fullstack/commit/1f9675e5ae7e516770b7a052a79bbcfcd758b748)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`inquirer@13.2.2` ↗︎](https://www.npmjs.com/package/inquirer/v/13.2.2) (from
    `13.2.1`, in `dependencies`)
  - Updated dependency [`puppeteer@24.36.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.36.1)
    (from `24.36.0`, in `dependencies`)

- [#3006](https://github.com/Urigo/accounter-fullstack/pull/3006)
  [`65a1eb6`](https://github.com/Urigo/accounter-fullstack/commit/65a1eb649dc9271a4fbd0a135eae98fd21474243)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.37.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.37.0)
    (from `24.36.1`, in `dependencies`)

- [#3025](https://github.com/Urigo/accounter-fullstack/pull/3025)
  [`0b5b2ea`](https://github.com/Urigo/accounter-fullstack/commit/0b5b2ea65abe31286a97615a46cad149da72f235)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.37.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.37.2)
    (from `24.37.0`, in `dependencies`)

- [#3034](https://github.com/Urigo/accounter-fullstack/pull/3034)
  [`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.2.4` ↗︎](https://www.npmjs.com/package/inquirer/v/13.2.4) (from
    `13.2.2`, in `dependencies`)
  - Updated dependency [`puppeteer@24.37.3` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.37.3)
    (from `24.37.2`, in `dependencies`)

- [#3066](https://github.com/Urigo/accounter-fullstack/pull/3066)
  [`560aaa4`](https://github.com/Urigo/accounter-fullstack/commit/560aaa4e320f71cc9a721945d3ead070c4b5cfed)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.2.5` ↗︎](https://www.npmjs.com/package/inquirer/v/13.2.5) (from
    `13.2.4`, in `dependencies`)
  - Updated dependency [`puppeteer@24.37.5` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.37.5)
    (from `24.37.3`, in `dependencies`)

- [#3102](https://github.com/Urigo/accounter-fullstack/pull/3102)
  [`19ad0a2`](https://github.com/Urigo/accounter-fullstack/commit/19ad0a2a7cadbed93232b8702619e2faf778aba9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.3.0` ↗︎](https://www.npmjs.com/package/inquirer/v/13.3.0) (from
    `13.2.5`, in `dependencies`)

- [#3158](https://github.com/Urigo/accounter-fullstack/pull/3158)
  [`494cf3f`](https://github.com/Urigo/accounter-fullstack/commit/494cf3f49c62f76de9f95dbec9b606fac2daa01f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.38.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.38.0)
    (from `24.37.5`, in `dependencies`)

- [#3188](https://github.com/Urigo/accounter-fullstack/pull/3188)
  [`0e5f15c`](https://github.com/Urigo/accounter-fullstack/commit/0e5f15cca0258136adbc66f3552169b269e70422)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.39.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.39.0)
    (from `24.38.0`, in `dependencies`)

- [#3207](https://github.com/Urigo/accounter-fullstack/pull/3207)
  [`556b274`](https://github.com/Urigo/accounter-fullstack/commit/556b274ac6f4ed6481c22646505d86ff4760e5a6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.39.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.39.1)
    (from `24.39.0`, in `dependencies`)

- [#3214](https://github.com/Urigo/accounter-fullstack/pull/3214)
  [`69a150b`](https://github.com/Urigo/accounter-fullstack/commit/69a150bcb25903593316b4c9d3f344b428585a72)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.3.2` ↗︎](https://www.npmjs.com/package/inquirer/v/13.3.2) (from
    `13.3.0`, in `dependencies`)

- [#3229](https://github.com/Urigo/accounter-fullstack/pull/3229)
  [`ac3fcb6`](https://github.com/Urigo/accounter-fullstack/commit/ac3fcb6c14332669fa11fce514cc5ec720c88dc1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.40.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.40.0)
    (from `24.39.1`, in `dependencies`)

- [#3246](https://github.com/Urigo/accounter-fullstack/pull/3246)
  [`cb0dbc5`](https://github.com/Urigo/accounter-fullstack/commit/cb0dbc518e8f31a0e69180d83c444658a6ca019e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`inquirer@13.3.2` ↗︎](https://www.npmjs.com/package/inquirer/v/13.3.2) (from
    `13.3.0`, in `dependencies`)

- [#3038](https://github.com/Urigo/accounter-fullstack/pull/3038)
  [`4d4e60d`](https://github.com/Urigo/accounter-fullstack/commit/4d4e60dd85f6c7779c556b513e2de844615dd293)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Configurable NPM Registry in CI**: The
  GitHub Actions setup now includes a `registryUrl` input, allowing for flexible specification of
  the NPM registry during package publishing.
  - **Deterministic Dependency Installation**: The `yarn install` command in the CI workflow was
    updated to use `--frozen-lockfile`, ensuring consistent and reproducible builds by preventing
    modifications to the `yarn.lock` file.
  - **Standardized Package Metadata**: `package.json` files across several packages were updated to
    include comprehensive and consistent metadata, such as `description`, `repository` details,
    `homepage`, `bugs` URL, and `author` information.
  - **Explicit NPM Registry Configuration**: The `publishConfig` in multiple `package.json` files
    was modified to explicitly set the `registry` to `https://registry.npmjs.org`, clarifying the
    target for package publication.

- [#3270](https://github.com/Urigo/accounter-fullstack/pull/3270)
  [`1815013`](https://github.com/Urigo/accounter-fullstack/commit/181501367c4dbdeb0010296e7d418af955f4e75e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Environment Variable Cleanup**: Removed
  hardcoded and auto-generated environment variables like DEFAULT_FINANCIAL_ENTITY_ID and Gmail
  credentials from the main configuration, promoting a cleaner and more secure setup.
  - **Configuration Loading Improvements**: Updated various packages to support loading environment
    variables from both local and parent directory files, improving flexibility across different
    environments.

## 0.10.4

### Patch Changes

- [#2817](https://github.com/Urigo/accounter-fullstack/pull/2817)
  [`c0f92c5`](https://github.com/Urigo/accounter-fullstack/commit/c0f92c52dcf9a8533fd5fc82283d68d806563b69)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.33.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.33.0)
    (from `24.32.1`, in `dependencies`)

- [#2821](https://github.com/Urigo/accounter-fullstack/pull/2821)
  [`2ff48f9`](https://github.com/Urigo/accounter-fullstack/commit/2ff48f94b7a3ae9d2964ff193ba51ed657cdfe2e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.1.0` ↗︎](https://www.npmjs.com/package/inquirer/v/13.1.0) (from
    `13.0.2`, in `dependencies`)

- [#2824](https://github.com/Urigo/accounter-fullstack/pull/2824)
  [`ca5e62b`](https://github.com/Urigo/accounter-fullstack/commit/ca5e62b91faaf33c99ac178575304797150efe1a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.2.0` ↗︎](https://www.npmjs.com/package/zod/v/4.2.0) (from `4.1.13`, in
    `dependencies`)

- [#2825](https://github.com/Urigo/accounter-fullstack/pull/2825)
  [`7820649`](https://github.com/Urigo/accounter-fullstack/commit/7820649ce56fd2f5c980fcec47591ef115273bf0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Removed dependency [`ajv@8.17.1` ↗︎](https://www.npmjs.com/package/ajv/v/8.17.1) (from
    `dependencies`)
  - Removed dependency [`ajv-formats@3.0.1` ↗︎](https://www.npmjs.com/package/ajv-formats/v/3.0.1)
    (from `dependencies`)

- [#2829](https://github.com/Urigo/accounter-fullstack/pull/2829)
  [`73b11ba`](https://github.com/Urigo/accounter-fullstack/commit/73b11ba1fd676a21b4ba44fe99e2bfd181e513dc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.2.1` ↗︎](https://www.npmjs.com/package/zod/v/4.2.1) (from `4.2.0`, in
    `dependencies`)

- [#2838](https://github.com/Urigo/accounter-fullstack/pull/2838)
  [`8714356`](https://github.com/Urigo/accounter-fullstack/commit/87143565511953c4ccf72200c0a5862d75f66243)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.33.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.33.1)
    (from `24.33.0`, in `dependencies`)

- [#2847](https://github.com/Urigo/accounter-fullstack/pull/2847)
  [`827634d`](https://github.com/Urigo/accounter-fullstack/commit/827634dfce2a661e8368990c60065c44e09a7502)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.34.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.34.0)
    (from `24.33.1`, in `dependencies`)

- [#2873](https://github.com/Urigo/accounter-fullstack/pull/2873)
  [`eea8a89`](https://github.com/Urigo/accounter-fullstack/commit/eea8a89638a3893814fd9a341e0080922fc703a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.3.2` ↗︎](https://www.npmjs.com/package/zod/v/4.3.2) (from `4.2.1`, in
    `dependencies`)

- [#2877](https://github.com/Urigo/accounter-fullstack/pull/2877)
  [`1c209c8`](https://github.com/Urigo/accounter-fullstack/commit/1c209c8a6045bef747039bbff3780812c6b8678f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.3.4` ↗︎](https://www.npmjs.com/package/zod/v/4.3.4) (from `4.3.2`, in
    `dependencies`)

- [#2881](https://github.com/Urigo/accounter-fullstack/pull/2881)
  [`bc3ab26`](https://github.com/Urigo/accounter-fullstack/commit/bc3ab260704b677363561ef1c9403eac704a29aa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.3.5` ↗︎](https://www.npmjs.com/package/zod/v/4.3.5) (from `4.3.4`, in
    `dependencies`)

- [#2906](https://github.com/Urigo/accounter-fullstack/pull/2906)
  [`727f27f`](https://github.com/Urigo/accounter-fullstack/commit/727f27fa505c57b8736941b34d903d50570749d6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.2.0` ↗︎](https://www.npmjs.com/package/inquirer/v/13.2.0) (from
    `13.1.0`, in `dependencies`)

- [#2909](https://github.com/Urigo/accounter-fullstack/pull/2909)
  [`f95116f`](https://github.com/Urigo/accounter-fullstack/commit/f95116fabaa702e3cc0a8fe528dac97f26405ca8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.35.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.35.0)
    (from `24.34.0`, in `dependencies`)

- [#2946](https://github.com/Urigo/accounter-fullstack/pull/2946)
  [`32fb7b4`](https://github.com/Urigo/accounter-fullstack/commit/32fb7b496fbe5a42badd5cddb8608f7e7f260cd3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.2.1` ↗︎](https://www.npmjs.com/package/inquirer/v/13.2.1) (from
    `13.2.0`, in `dependencies`)

- [#2825](https://github.com/Urigo/accounter-fullstack/pull/2825)
  [`7820649`](https://github.com/Urigo/accounter-fullstack/commit/7820649ce56fd2f5c980fcec47591ef115273bf0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Schema Migration**: The project has
  been migrated from using AJV (JSON Schema) for data validation to Zod, a TypeScript-first schema
  declaration and validation library.
  - **Dependency Removal**: The `ajv` and `ajv-formats` packages have been removed from the project
    dependencies, streamlining the validation stack.
  - **Schema File Refactoring**: All `.json` schema definition files have been removed and replaced
    with new `.ts` files defining Zod schemas, improving type safety and developer experience.
  - **Validation Logic Update**: Scraper modules now utilize Zod's `safeParse` method for data
    validation, replacing the previous `validateSchema` utility.
  - **Centralized Type Exports**: A new `types.ts` file has been introduced within the `zod-schemas`
    directory to centralize the export of all Zod-generated types, simplifying type imports across
    the application.

## 0.10.3

### Patch Changes

- [#2744](https://github.com/Urigo/accounter-fullstack/pull/2744)
  [`ef68321`](https://github.com/Urigo/accounter-fullstack/commit/ef68321608d60a7208e82a2c413f27beb502e3cc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.13` ↗︎](https://www.npmjs.com/package/zod/v/4.1.13) (from `4.1.12`,
    in `dependencies`)

- [#2765](https://github.com/Urigo/accounter-fullstack/pull/2765)
  [`cbf2717`](https://github.com/Urigo/accounter-fullstack/commit/cbf27175d72499a6f7509eecee351f4831227f12)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.0.2` ↗︎](https://www.npmjs.com/package/inquirer/v/13.0.2) (from
    `13.0.1`, in `dependencies`)

- [#2775](https://github.com/Urigo/accounter-fullstack/pull/2775)
  [`3ace155`](https://github.com/Urigo/accounter-fullstack/commit/3ace1558465d4246a815b238543beb68527c4be0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.32.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.32.0)
    (from `24.31.0`, in `dependencies`)

- [#2778](https://github.com/Urigo/accounter-fullstack/pull/2778)
  [`eb4e853`](https://github.com/Urigo/accounter-fullstack/commit/eb4e853581ac5cded01c5c804ee4894f9fb7dff6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.32.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.32.1)
    (from `24.32.0`, in `dependencies`)

## 0.10.2

### Patch Changes

- [#2537](https://github.com/Urigo/accounter-fullstack/pull/2537)
  [`da5c478`](https://github.com/Urigo/accounter-fullstack/commit/da5c478e05379bdc81217794bed436e8f8c65b42)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.23.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.23.0)
    (from `24.22.3`, in `dependencies`)

- [#2543](https://github.com/Urigo/accounter-fullstack/pull/2543)
  [`65e3c7f`](https://github.com/Urigo/accounter-fullstack/commit/65e3c7f01993eb4f41244a40feefefa08b31a4e6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.12` ↗︎](https://www.npmjs.com/package/zod/v/4.1.12) (from `4.1.11`,
    in `dependencies`)

- [#2564](https://github.com/Urigo/accounter-fullstack/pull/2564)
  [`db6907d`](https://github.com/Urigo/accounter-fullstack/commit/db6907d59f233df4059ab3de1b4ece3735ae02f1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.25.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.25.0)
    (from `24.23.0`, in `dependencies`)

- [#2568](https://github.com/Urigo/accounter-fullstack/pull/2568)
  [`c59df40`](https://github.com/Urigo/accounter-fullstack/commit/c59df402cd1c3453d9bee18e0e974d5f1e2a2b27)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.10.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.10.0)
    (from `12.9.6`, in `dependencies`)

- [#2595](https://github.com/Urigo/accounter-fullstack/pull/2595)
  [`738c3d7`](https://github.com/Urigo/accounter-fullstack/commit/738c3d75046cbd3b6a091b3ede84f292ebf7e12c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.0)
    (from `24.25.0`, in `dependencies`)

- [#2605](https://github.com/Urigo/accounter-fullstack/pull/2605)
  [`863a592`](https://github.com/Urigo/accounter-fullstack/commit/863a592f83b480a82156c829914b7e7a270a3f96)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.0)
    (from `24.25.0`, in `dependencies`)

- [#2612](https://github.com/Urigo/accounter-fullstack/pull/2612)
  [`232f7c2`](https://github.com/Urigo/accounter-fullstack/commit/232f7c2276aad578000ff99f264ea0b978079906)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2618](https://github.com/Urigo/accounter-fullstack/pull/2618)
  [`5d24324`](https://github.com/Urigo/accounter-fullstack/commit/5d24324d9f5ba6e5875a331afe55d999e510451f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.0)
    (from `24.23.0`, in `dependencies`)

- [#2626](https://github.com/Urigo/accounter-fullstack/pull/2626)
  [`b2049c0`](https://github.com/Urigo/accounter-fullstack/commit/b2049c0a242afb4dc1f63366a6e4611050b3c7c0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2629](https://github.com/Urigo/accounter-fullstack/pull/2629)
  [`6244c1b`](https://github.com/Urigo/accounter-fullstack/commit/6244c1bbafa7029f426bdaf796d830ff62cee006)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2634](https://github.com/Urigo/accounter-fullstack/pull/2634)
  [`b05ab20`](https://github.com/Urigo/accounter-fullstack/commit/b05ab20692349fbc7b74f36d9f0f19c02f5ba9a3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2639](https://github.com/Urigo/accounter-fullstack/pull/2639)
  [`0792f80`](https://github.com/Urigo/accounter-fullstack/commit/0792f80e6c83326e63066e3d51c65cf554cb0a6e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.27.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.27.0)
    (from `24.26.1`, in `dependencies`)

- [#2655](https://github.com/Urigo/accounter-fullstack/pull/2655)
  [`e3dc806`](https://github.com/Urigo/accounter-fullstack/commit/e3dc80677201cdbdd038953b572486c25119989e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.29.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.29.0)
    (from `24.28.0`, in `dependencies`)

- [#2662](https://github.com/Urigo/accounter-fullstack/pull/2662)
  [`fa15c75`](https://github.com/Urigo/accounter-fullstack/commit/fa15c754be3cf82893a3573b4ebe60776c96a296)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.28.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.28.0)
    (from `24.27.0`, in `dependencies`)

- [#2672](https://github.com/Urigo/accounter-fullstack/pull/2672)
  [`1161b70`](https://github.com/Urigo/accounter-fullstack/commit/1161b70fb160f4518a69ac50f9ff38323b1b73d7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.29.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.29.0)
    (from `24.28.0`, in `dependencies`)

- [#2683](https://github.com/Urigo/accounter-fullstack/pull/2683)
  [`8697586`](https://github.com/Urigo/accounter-fullstack/commit/869758633e572a70ee38ea437616a9b371731032)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.11.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.11.0)
    (from `12.10.0`, in `dependencies`)

- [#2685](https://github.com/Urigo/accounter-fullstack/pull/2685)
  [`80402e0`](https://github.com/Urigo/accounter-fullstack/commit/80402e07198a7c6bb78aa9402df7ea4ead779411)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.29.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.29.1)
    (from `24.29.0`, in `dependencies`)

- [#2687](https://github.com/Urigo/accounter-fullstack/pull/2687)
  [`051f82a`](https://github.com/Urigo/accounter-fullstack/commit/051f82aaf9f49dc49875a52e18713f6ed7b3408f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.11.1` ↗︎](https://www.npmjs.com/package/inquirer/v/12.11.1)
    (from `12.11.0`, in `dependencies`)

- [#2698](https://github.com/Urigo/accounter-fullstack/pull/2698)
  [`693ae31`](https://github.com/Urigo/accounter-fullstack/commit/693ae31a912394f807db35939b572cab294b6254)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.30.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.30.0)
    (from `24.29.1`, in `dependencies`)

- [#2709](https://github.com/Urigo/accounter-fullstack/pull/2709)
  [`031f013`](https://github.com/Urigo/accounter-fullstack/commit/031f013dbad4ed669d758c32258aeb489e46f8bd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@13.0.1` ↗︎](https://www.npmjs.com/package/inquirer/v/13.0.1) (from
    `12.11.1`, in `dependencies`)

- [#2731](https://github.com/Urigo/accounter-fullstack/pull/2731)
  [`1c5fbf5`](https://github.com/Urigo/accounter-fullstack/commit/1c5fbf58f10dab080c9a47897c15d320fda79560)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.31.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.31.0)
    (from `24.30.0`, in `dependencies`)

## 0.10.1

### Patch Changes

- [#2431](https://github.com/Urigo/accounter-fullstack/pull/2431)
  [`ba17ccf`](https://github.com/Urigo/accounter-fullstack/commit/ba17ccf0b15293482de55a1cc7a61ff96c1fc757)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.9.3` ↗︎](https://www.npmjs.com/package/inquirer/v/12.9.3) (from
    `12.9.1`, in `dependencies`)
  - Updated dependency [`puppeteer@24.16.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.16.2)
    (from `24.16.1`, in `dependencies`)
  - Updated dependency [`zod@4.0.17` ↗︎](https://www.npmjs.com/package/zod/v/4.0.17) (from `4.0.13`,
    in `dependencies`)

- [#2447](https://github.com/Urigo/accounter-fullstack/pull/2447)
  [`bea6736`](https://github.com/Urigo/accounter-fullstack/commit/bea67367a767eed5cb9680953bf04a3f21f168eb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.17.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.17.0)
    (from `24.16.2`, in `dependencies`)

- [#2456](https://github.com/Urigo/accounter-fullstack/pull/2456)
  [`3fe961a`](https://github.com/Urigo/accounter-fullstack/commit/3fe961a8338359ed544ce4de5730a1898fb1cc43)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.0` ↗︎](https://www.npmjs.com/package/zod/v/4.1.0) (from `4.0.17`, in
    `dependencies`)

- [#2457](https://github.com/Urigo/accounter-fullstack/pull/2457)
  [`16b0040`](https://github.com/Urigo/accounter-fullstack/commit/16b0040862d1bf9d65eb9829e8eb33117d60a1c2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.1` ↗︎](https://www.npmjs.com/package/zod/v/4.1.1) (from `4.1.0`, in
    `dependencies`)

- [#2469](https://github.com/Urigo/accounter-fullstack/pull/2469)
  [`7176d0d`](https://github.com/Urigo/accounter-fullstack/commit/7176d0d3e1808cc1800e1cabe121b380f0480d63)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.3` ↗︎](https://www.npmjs.com/package/zod/v/4.1.3) (from `4.1.1`, in
    `dependencies`)

- [#2477](https://github.com/Urigo/accounter-fullstack/pull/2477)
  [`b735a60`](https://github.com/Urigo/accounter-fullstack/commit/b735a605ecd10bf153a9015873e3a09a96696e49)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.18.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.18.0)
    (from `24.17.0`, in `dependencies`)

- [#2478](https://github.com/Urigo/accounter-fullstack/pull/2478)
  [`86e628e`](https://github.com/Urigo/accounter-fullstack/commit/86e628e40cc0d8fac239cfea2563326094013df4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.5` ↗︎](https://www.npmjs.com/package/zod/v/4.1.5) (from `4.1.3`, in
    `dependencies`)

- [#2483](https://github.com/Urigo/accounter-fullstack/pull/2483)
  [`43760d7`](https://github.com/Urigo/accounter-fullstack/commit/43760d77cb29ea44257d37ca0bc7a97e17aa1c89)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.9.6` ↗︎](https://www.npmjs.com/package/inquirer/v/12.9.6) (from
    `12.9.4`, in `dependencies`)
  - Updated dependency [`zod@4.1.8` ↗︎](https://www.npmjs.com/package/zod/v/4.1.8) (from `4.1.5`, in
    `dependencies`)

- [#2487](https://github.com/Urigo/accounter-fullstack/pull/2487)
  [`b271a72`](https://github.com/Urigo/accounter-fullstack/commit/b271a727016449234cb6f83f1cadf4696816b018)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.20.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.20.0)
    (from `24.18.0`, in `dependencies`)

- [#2489](https://github.com/Urigo/accounter-fullstack/pull/2489)
  [`05129a7`](https://github.com/Urigo/accounter-fullstack/commit/05129a7913520dcbc129fcac05787280834db8a5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.20.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.20.0)
    (from `24.18.0`, in `dependencies`)
  - Updated dependency [`uuid@13.0.0` ↗︎](https://www.npmjs.com/package/uuid/v/13.0.0) (from
    `11.1.0`, in `dependencies`)

- [#2494](https://github.com/Urigo/accounter-fullstack/pull/2494)
  [`c423d0d`](https://github.com/Urigo/accounter-fullstack/commit/c423d0d649d6682d539a193fcb32072fe5de023f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`uuid@13.0.0` ↗︎](https://www.npmjs.com/package/uuid/v/13.0.0) (from
    `11.1.0`, in `dependencies`)

- [#2499](https://github.com/Urigo/accounter-fullstack/pull/2499)
  [`4e931f8`](https://github.com/Urigo/accounter-fullstack/commit/4e931f8767ae1a6a2ed10a120147ca42c2730273)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.20.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.20.0)
    (from `24.18.0`, in `dependencies`)
  - Updated dependency [`uuid@13.0.0` ↗︎](https://www.npmjs.com/package/uuid/v/13.0.0) (from
    `11.1.0`, in `dependencies`)

- [#2506](https://github.com/Urigo/accounter-fullstack/pull/2506)
  [`066c15b`](https://github.com/Urigo/accounter-fullstack/commit/066c15bb397680086f265754f83578d30efbc753)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.21.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.21.0)
    (from `24.20.0`, in `dependencies`)

- [#2512](https://github.com/Urigo/accounter-fullstack/pull/2512)
  [`590823c`](https://github.com/Urigo/accounter-fullstack/commit/590823cf7105b018a3127abc2343ac714f2845ac)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.9` ↗︎](https://www.npmjs.com/package/zod/v/4.1.9) (from `4.1.8`, in
    `dependencies`)

- [#2515](https://github.com/Urigo/accounter-fullstack/pull/2515)
  [`ce8be3d`](https://github.com/Urigo/accounter-fullstack/commit/ce8be3d02d7add80e30bcac39facd4b775e1dc76)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.22.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.22.0)
    (from `24.21.0`, in `dependencies`)

- [#2522](https://github.com/Urigo/accounter-fullstack/pull/2522)
  [`df6b635`](https://github.com/Urigo/accounter-fullstack/commit/df6b63558a951ae7a318515d1d8b86b1b49a74a0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.22.3` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.22.3)
    (from `24.22.0`, in `dependencies`)
  - Updated dependency [`zod@4.1.11` ↗︎](https://www.npmjs.com/package/zod/v/4.1.11) (from `4.1.9`,
    in `dependencies`)

## 0.10.0

### Minor Changes

- [#2288](https://github.com/Urigo/accounter-fullstack/pull/2288)
  [`ed672ff`](https://github.com/Urigo/accounter-fullstack/commit/ed672ffb1d94ebda17534161d1c9fca69f359dc4)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Poalim Swift JSON schemas with
  updated, stricter Zod schemas

### Patch Changes

- [#2262](https://github.com/Urigo/accounter-fullstack/pull/2262)
  [`85837b6`](https://github.com/Urigo/accounter-fullstack/commit/85837b61315e64bc46e23f0f1fafaa7ab5bd4225)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.11.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.11.2)
    (from `24.11.1`, in `dependencies`)

- [#2265](https://github.com/Urigo/accounter-fullstack/pull/2265)
  [`4c651e4`](https://github.com/Urigo/accounter-fullstack/commit/4c651e43a1e59e2ce9414ca45bbcdbfa0f699a92)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.7.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.7.0) (from
    `12.6.3`, in `dependencies`)

- [#2282](https://github.com/Urigo/accounter-fullstack/pull/2282)
  [`4cb0e51`](https://github.com/Urigo/accounter-fullstack/commit/4cb0e5157c86afa4f0463678497aac95a2d745e3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.12.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.12.0)
    (from `24.11.2`, in `dependencies`)

- [#2289](https://github.com/Urigo/accounter-fullstack/pull/2289)
  [`bd7a74b`](https://github.com/Urigo/accounter-fullstack/commit/bd7a74b173994b6449d250e4868509a1243e5af6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.12.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.12.1)
    (from `24.12.0`, in `dependencies`)

- [#2293](https://github.com/Urigo/accounter-fullstack/pull/2293)
  [`3a511ca`](https://github.com/Urigo/accounter-fullstack/commit/3a511ca20d9cf7f62f0d5f6c1f8283d103160de4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.12.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.12.1)
    (from `24.12.0`, in `dependencies`)

- [#2316](https://github.com/Urigo/accounter-fullstack/pull/2316)
  [`d4a89ca`](https://github.com/Urigo/accounter-fullstack/commit/d4a89cab625acc4508c5c24406d854b81e0dca17)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.14.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.14.0)
    (from `24.12.1`, in `dependencies`)

- [#2325](https://github.com/Urigo/accounter-fullstack/pull/2325)
  [`407a763`](https://github.com/Urigo/accounter-fullstack/commit/407a7632092ee4571fb27781f7da9f9251240f34)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.8.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.8.0) (from
    `12.7.0`, in `dependencies`)

- [#2331](https://github.com/Urigo/accounter-fullstack/pull/2331)
  [`dd85a17`](https://github.com/Urigo/accounter-fullstack/commit/dd85a1724bd8a262d0e072e93b53015662d7f987)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.8.1` ↗︎](https://www.npmjs.com/package/inquirer/v/12.8.1) (from
    `12.8.0`, in `dependencies`)

- [#2335](https://github.com/Urigo/accounter-fullstack/pull/2335)
  [`a51a0d9`](https://github.com/Urigo/accounter-fullstack/commit/a51a0d95a5cf6e4346ac131ec90ee172fe9b02ef)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.8.2` ↗︎](https://www.npmjs.com/package/inquirer/v/12.8.2) (from
    `12.8.1`, in `dependencies`)

- [#2340](https://github.com/Urigo/accounter-fullstack/pull/2340)
  [`c780752`](https://github.com/Urigo/accounter-fullstack/commit/c7807521d63627f4013fd76df546a038df484c05)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.15.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.15.0)
    (from `24.14.0`, in `dependencies`)

- [#2350](https://github.com/Urigo/accounter-fullstack/pull/2350)
  [`38349f1`](https://github.com/Urigo/accounter-fullstack/commit/38349f10ccc4194e6c433fde5291d7fe828d98af)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.9.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.9.0) (from
    `12.8.2`, in `dependencies`)

- [#2401](https://github.com/Urigo/accounter-fullstack/pull/2401)
  [`1e77823`](https://github.com/Urigo/accounter-fullstack/commit/1e7782360c45edcce414b9f0ed69e2edf7ef572c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.16.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.16.1)
    (from `24.15.0`, in `dependencies`)

- [#2402](https://github.com/Urigo/accounter-fullstack/pull/2402)
  [`b1352c4`](https://github.com/Urigo/accounter-fullstack/commit/b1352c4190bad2d93d1be823d96ff2b53df7387a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.9.1` ↗︎](https://www.npmjs.com/package/inquirer/v/12.9.1) (from
    `12.9.0`, in `dependencies`)

- [#2434](https://github.com/Urigo/accounter-fullstack/pull/2434)
  [`a177bab`](https://github.com/Urigo/accounter-fullstack/commit/a177babe10e956c1b5d21406ce158c1390519d5f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`zod@4.0.13` ↗︎](https://www.npmjs.com/package/zod/v/4.0.13) (to
    `dependencies`)

- [#2434](https://github.com/Urigo/accounter-fullstack/pull/2434)
  [`a177bab`](https://github.com/Urigo/accounter-fullstack/commit/a177babe10e956c1b5d21406ce158c1390519d5f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Extension**: A new
  database migration has been added to extend the `isracard_creditcard_transactions` and
  `amex_creditcard_transactions` tables. This migration introduces a new `esb_services_call` column
  of type `text` to both tables, allowing for the storage of additional service call information
  related to these transactions.
  - **Schema Validation Modernization (JSON Schema to Zod)**: The data validation mechanism for
    Isracard and Amex transaction lists has been modernized by migrating from a traditional JSON
    schema to a Zod-based schema. This involved removing the old JSON schema file, adding the `zod`
    library as a dependency, and creating a new TypeScript file defining the
    `IsracardCardsTransactionsListSchema` using Zod. The `amex.ts` and `isracard.ts` scrapers were
    updated to utilize this new, type-safe validation approach.
  - **Transaction Processing Updates**: The transaction processing logic in `isracard-amex-month.ts`
    has been updated to accommodate the new `esb_services_call` column. This includes modifying SQL
    insert statements to correctly store data in the new column and adjusting the attribute checking
    logic to properly handle the new field during transaction processing.

- [#2261](https://github.com/Urigo/accounter-fullstack/pull/2261)
  [`1815661`](https://github.com/Urigo/accounter-fullstack/commit/1815661ea012daa4e5a1d84b4fee795459421042)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Adjust the scraper to multiple users
  scraping: remove user role code validation (as it could be owner OR viewer), update API schema

## 0.9.16

### Patch Changes

- [#1997](https://github.com/Urigo/accounter-fullstack/pull/1997)
  [`4c91e4e`](https://github.com/Urigo/accounter-fullstack/commit/4c91e4ee9d2bee269148a6ea2837382a37bed255)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.5.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.5.0)
    (from `24.4.0`, in `dependencies`)

- [#2012](https://github.com/Urigo/accounter-fullstack/pull/2012)
  [`24a9877`](https://github.com/Urigo/accounter-fullstack/commit/24a987795b86ee2347d6ceee747c9f4c3291db5b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.6.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.6.0)
    (from `24.5.0`, in `dependencies`)

- [#2020](https://github.com/Urigo/accounter-fullstack/pull/2020)
  [`b242f4c`](https://github.com/Urigo/accounter-fullstack/commit/b242f4cfccadcc6dae83c7c6055ba8795ce4c770)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.5.2` ↗︎](https://www.npmjs.com/package/inquirer/v/12.5.2) (from
    `12.5.0`, in `dependencies`)

- [#2021](https://github.com/Urigo/accounter-fullstack/pull/2021)
  [`026df05`](https://github.com/Urigo/accounter-fullstack/commit/026df059d7ccb8ef67602106b01d5020e936b418)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`inquirer@12.5.2` ↗︎](https://www.npmjs.com/package/inquirer/v/12.5.2) (from
    `12.5.0`, in `dependencies`)

- [#2042](https://github.com/Urigo/accounter-fullstack/pull/2042)
  [`68f2f27`](https://github.com/Urigo/accounter-fullstack/commit/68f2f2712ad7342e03394b55118c5797fcc7d7e9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.6.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.6.1)
    (from `24.6.0`, in `dependencies`)

- [#2075](https://github.com/Urigo/accounter-fullstack/pull/2075)
  [`1552b0e`](https://github.com/Urigo/accounter-fullstack/commit/1552b0e2e9527411beb6594c96476b154d7306e4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.7.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.7.1)
    (from `24.6.1`, in `dependencies`)

- [#2086](https://github.com/Urigo/accounter-fullstack/pull/2086)
  [`5308911`](https://github.com/Urigo/accounter-fullstack/commit/530891185ab33f53299fa7fc8c623104e1b1dc94)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`inquirer@12.6.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.6.0) (from
    `12.5.2`, in `dependencies`)
  - Updated dependency [`puppeteer@24.8.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.8.0)
    (from `24.7.1`, in `dependencies`)

- [#2100](https://github.com/Urigo/accounter-fullstack/pull/2100)
  [`8af4bdb`](https://github.com/Urigo/accounter-fullstack/commit/8af4bdb8abc2ae36c8c3e2e3a75a201f9071c8d1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.6.1` ↗︎](https://www.npmjs.com/package/inquirer/v/12.6.1) (from
    `12.6.0`, in `dependencies`)
  - Updated dependency [`puppeteer@24.8.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.8.2)
    (from `24.8.0`, in `dependencies`)

- [#2151](https://github.com/Urigo/accounter-fullstack/pull/2151)
  [`9ea714e`](https://github.com/Urigo/accounter-fullstack/commit/9ea714e072e1b846f2543885b600984c0cb51be3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.9.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.9.0)
    (from `24.8.2`, in `dependencies`)

- [#2159](https://github.com/Urigo/accounter-fullstack/pull/2159)
  [`f850fb6`](https://github.com/Urigo/accounter-fullstack/commit/f850fb62ba36ed46344b937e790a8cccb80e9f7d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.6.2` ↗︎](https://www.npmjs.com/package/inquirer/v/12.6.2) (from
    `12.6.1`, in `dependencies`)

- [#2160](https://github.com/Urigo/accounter-fullstack/pull/2160)
  [`433c1b8`](https://github.com/Urigo/accounter-fullstack/commit/433c1b8c272980f9ba3fa1f39ef731d642ae80c1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.10.0)
    (from `24.9.0`, in `dependencies`)

- [#2171](https://github.com/Urigo/accounter-fullstack/pull/2171)
  [`d873ff8`](https://github.com/Urigo/accounter-fullstack/commit/d873ff800da448fbed8a8d8149408e4133e40999)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.6.3` ↗︎](https://www.npmjs.com/package/inquirer/v/12.6.3) (from
    `12.6.2`, in `dependencies`)

- [#2182](https://github.com/Urigo/accounter-fullstack/pull/2182)
  [`a271789`](https://github.com/Urigo/accounter-fullstack/commit/a2717899d25c4b476ac1e12cd70a08a39ad2b924)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.10.0)
    (from `24.9.0`, in `dependencies`)

- [#2218](https://github.com/Urigo/accounter-fullstack/pull/2218)
  [`2325c46`](https://github.com/Urigo/accounter-fullstack/commit/2325c467ab09cd9414f4dcf82a0646847d2dc974)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.10.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.10.1)
    (from `24.10.0`, in `dependencies`)

- [#2222](https://github.com/Urigo/accounter-fullstack/pull/2222)
  [`0edd716`](https://github.com/Urigo/accounter-fullstack/commit/0edd71632c36a652b438fd8839b68491668ed365)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.10.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.10.2)
    (from `24.10.1`, in `dependencies`)

- [#2245](https://github.com/Urigo/accounter-fullstack/pull/2245)
  [`1cc91dc`](https://github.com/Urigo/accounter-fullstack/commit/1cc91dc08196ecf6b9bafbeece23ceee908f4cfb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.11.0)
    (from `24.10.2`, in `dependencies`)

- [#2246](https://github.com/Urigo/accounter-fullstack/pull/2246)
  [`12a8f20`](https://github.com/Urigo/accounter-fullstack/commit/12a8f205c1081a4f540bf14072ded447fbf619b0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.11.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.11.1)
    (from `24.11.0`, in `dependencies`)

- [#2242](https://github.com/Urigo/accounter-fullstack/pull/2242)
  [`3f87740`](https://github.com/Urigo/accounter-fullstack/commit/3f87740025c0a32a6399657b69e33e656d5b44bc)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Merge multiple Poalim foreign currencies
  into one task

## 0.9.15

### Patch Changes

- [#1246](https://github.com/Urigo/accounter-fullstack/pull/1246)
  [`f4a1c28`](https://github.com/Urigo/accounter-fullstack/commit/f4a1c28419d6960a5dcecd09592a59b4c6595cbe)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.2.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.2.0) (from
    `10.2.2`, in `dependencies`)

- [#1377](https://github.com/Urigo/accounter-fullstack/pull/1377)
  [`2d08623`](https://github.com/Urigo/accounter-fullstack/commit/2d0862346bfdd883862b245ba6c4655bdadffcba)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`date-fns@4.1.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.1.0) (to
    `dependencies`)

- [#1519](https://github.com/Urigo/accounter-fullstack/pull/1519)
  [`a60016c`](https://github.com/Urigo/accounter-fullstack/commit/a60016ce4fdff20715dc0b00340e343dd5493c1b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.11.0)
    (from `23.10.4`, in `dependencies`)

- [#1528](https://github.com/Urigo/accounter-fullstack/pull/1528)
  [`f592f83`](https://github.com/Urigo/accounter-fullstack/commit/f592f838216f794f911e53365fd740fb87e07ace)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.11.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.11.1)
    (from `23.11.0`, in `dependencies`)

- [#1532](https://github.com/Urigo/accounter-fullstack/pull/1532)
  [`58c2009`](https://github.com/Urigo/accounter-fullstack/commit/58c20096ebb13f62b1fe32a4c578e30f9b4c7ed4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.3.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.3.0) (from
    `12.2.0`, in `dependencies`)

- [#1537](https://github.com/Urigo/accounter-fullstack/pull/1537)
  [`cce465e`](https://github.com/Urigo/accounter-fullstack/commit/cce465e84cc756e882aac932f3fbc912c8dd214e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.3.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.3.0) (from
    `12.2.0`, in `dependencies`)

- [#1558](https://github.com/Urigo/accounter-fullstack/pull/1558)
  [`d2bbb2a`](https://github.com/Urigo/accounter-fullstack/commit/d2bbb2a42056f54c59993b3a8a34daa9d7612cbc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`uuid@11.0.4` ↗︎](https://www.npmjs.com/package/uuid/v/11.0.4) (from
    `11.0.3`, in `dependencies`)

- [#1583](https://github.com/Urigo/accounter-fullstack/pull/1583)
  [`9e07bd5`](https://github.com/Urigo/accounter-fullstack/commit/9e07bd5bbaa8dcf62ba820bbbab2348a1bd7e54c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.0.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.0.0)
    (from `23.11.1`, in `dependencies`)

- [#1587](https://github.com/Urigo/accounter-fullstack/pull/1587)
  [`6d56b87`](https://github.com/Urigo/accounter-fullstack/commit/6d56b87180d569a263fc382b1614a0f27145a3ba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.3.1` ↗︎](https://www.npmjs.com/package/inquirer/v/12.3.1) (from
    `12.3.0`, in `dependencies`)
  - Updated dependency [`uuid@11.0.5` ↗︎](https://www.npmjs.com/package/uuid/v/11.0.5) (from
    `11.0.4`, in `dependencies`)

- [#1596](https://github.com/Urigo/accounter-fullstack/pull/1596)
  [`c845a24`](https://github.com/Urigo/accounter-fullstack/commit/c845a24450cecedf40b9e32568a5008cd0d63da9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`inquirer@12.3.2` ↗︎](https://www.npmjs.com/package/inquirer/v/12.3.2) (from
    `12.3.1`, in `dependencies`)
  - Updated dependency [`puppeteer@24.1.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.1.0)
    (from `24.0.0`, in `dependencies`)

- [#1598](https://github.com/Urigo/accounter-fullstack/pull/1598)
  [`685ba5b`](https://github.com/Urigo/accounter-fullstack/commit/685ba5b01a3894547e91b1f7a71dc6e224a16568)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.1.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.1.0)
    (from `24.0.0`, in `dependencies`)

- [#1600](https://github.com/Urigo/accounter-fullstack/pull/1600)
  [`6c9a985`](https://github.com/Urigo/accounter-fullstack/commit/6c9a98525f1423b46f90b66baea71a0c8705df72)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.3.2` ↗︎](https://www.npmjs.com/package/inquirer/v/12.3.2) (from
    `12.3.1`, in `dependencies`)

- [#1629](https://github.com/Urigo/accounter-fullstack/pull/1629)
  [`424065e`](https://github.com/Urigo/accounter-fullstack/commit/424065ea0311f8293b3b5f00d69b0fc561e47442)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.1.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.1.1)
    (from `24.1.0`, in `dependencies`)

- [#1646](https://github.com/Urigo/accounter-fullstack/pull/1646)
  [`a637011`](https://github.com/Urigo/accounter-fullstack/commit/a637011c1c51bff71c240ab4e7e795bfd6fa5f13)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.3.3` ↗︎](https://www.npmjs.com/package/inquirer/v/12.3.3) (from
    `12.3.2`, in `dependencies`)

- [#1669](https://github.com/Urigo/accounter-fullstack/pull/1669)
  [`2fa0b7e`](https://github.com/Urigo/accounter-fullstack/commit/2fa0b7e1ddc4243ef0ea5783f0875e672fbc0c05)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.4.1` ↗︎](https://www.npmjs.com/package/inquirer/v/12.4.1) (from
    `12.3.3`, in `dependencies`)

- [#1677](https://github.com/Urigo/accounter-fullstack/pull/1677)
  [`8fac177`](https://github.com/Urigo/accounter-fullstack/commit/8fac1774d963db56ebfbbee0b7d1d1c02af3cced)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.2.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.2.0)
    (from `24.1.1`, in `dependencies`)

- [#1706](https://github.com/Urigo/accounter-fullstack/pull/1706)
  [`eaf31e9`](https://github.com/Urigo/accounter-fullstack/commit/eaf31e9cfe56ac1f2a954dc986148fcb38d1e63b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.4.2` ↗︎](https://www.npmjs.com/package/inquirer/v/12.4.2) (from
    `12.4.1`, in `dependencies`)
  - Updated dependency [`puppeteer@24.2.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.2.1)
    (from `24.2.0`, in `dependencies`)

- [#1768](https://github.com/Urigo/accounter-fullstack/pull/1768)
  [`7ee6e81`](https://github.com/Urigo/accounter-fullstack/commit/7ee6e81c63d279d9e6b1f12c56a62087c3da238d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`uuid@11.1.0` ↗︎](https://www.npmjs.com/package/uuid/v/11.1.0) (from
    `11.0.5`, in `dependencies`)

- [#1790](https://github.com/Urigo/accounter-fullstack/pull/1790)
  [`56a0d24`](https://github.com/Urigo/accounter-fullstack/commit/56a0d243c46ec3bf22f31c5b2ef8276e4a79ced5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.3.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.3.0)
    (from `24.2.1`, in `dependencies`)

- [#1796](https://github.com/Urigo/accounter-fullstack/pull/1796)
  [`591f4ba`](https://github.com/Urigo/accounter-fullstack/commit/591f4bab12eb88b045cf15f6f6644e8419baf122)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.3.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.3.0)
    (from `24.2.1`, in `dependencies`)

- [#1841](https://github.com/Urigo/accounter-fullstack/pull/1841)
  [`d460cd1`](https://github.com/Urigo/accounter-fullstack/commit/d460cd1cdd7d7af6beeffbbb29356273181eb143)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.3.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.3.1)
    (from `24.3.0`, in `dependencies`)

- [#1861](https://github.com/Urigo/accounter-fullstack/pull/1861)
  [`c636553`](https://github.com/Urigo/accounter-fullstack/commit/c636553dd611676a967a9f6abdd0ec57df3bb27a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.4.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.4.0)
    (from `24.3.1`, in `dependencies`)

- [#1871](https://github.com/Urigo/accounter-fullstack/pull/1871)
  [`fb3fc0a`](https://github.com/Urigo/accounter-fullstack/commit/fb3fc0a1b409c088561d1aa4197221c5559f5763)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.4.3` ↗︎](https://www.npmjs.com/package/inquirer/v/12.4.3) (from
    `12.4.2`, in `dependencies`)

- [#1911](https://github.com/Urigo/accounter-fullstack/pull/1911)
  [`7de124b`](https://github.com/Urigo/accounter-fullstack/commit/7de124b4003e3b2e8de60d2991f681a3f3e53462)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.5.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.5.0) (from
    `12.4.3`, in `dependencies`)

- [#1918](https://github.com/Urigo/accounter-fullstack/pull/1918)
  [`588cf4a`](https://github.com/Urigo/accounter-fullstack/commit/588cf4abd6260fd296af15d70d105c56320b4131)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@12.5.0` ↗︎](https://www.npmjs.com/package/inquirer/v/12.5.0) (from
    `12.4.3`, in `dependencies`)

## 0.9.14

### Patch Changes

- [#1217](https://github.com/Urigo/accounter-fullstack/pull/1217)
  [`865f18c`](https://github.com/Urigo/accounter-fullstack/commit/865f18c99ebe1156e5173233ef8a374c4278a072)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.4.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.4.1)
    (from `23.4.0`, in `dependencies`)

- [#1242](https://github.com/Urigo/accounter-fullstack/pull/1242)
  [`c8d4af1`](https://github.com/Urigo/accounter-fullstack/commit/c8d4af1914704e67ed27dda2246aa197a8e6fa78)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.5.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.5.0)
    (from `23.4.1`, in `dependencies`)

- [#1249](https://github.com/Urigo/accounter-fullstack/pull/1249)
  [`997a9e7`](https://github.com/Urigo/accounter-fullstack/commit/997a9e741ee6ec740723a23bac8e3e4b2fe581b3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.5.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.5.1)
    (from `23.5.0`, in `dependencies`)

- [#1257](https://github.com/Urigo/accounter-fullstack/pull/1257)
  [`5258eef`](https://github.com/Urigo/accounter-fullstack/commit/5258eefe1a946b53c519c8d115d1caf901e47d1f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.5.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.5.2)
    (from `23.5.1`, in `dependencies`)

- [#1261](https://github.com/Urigo/accounter-fullstack/pull/1261)
  [`f5ae7a3`](https://github.com/Urigo/accounter-fullstack/commit/f5ae7a346d7309a7d24a04641c667de0a483aff4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.5.3` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.5.3)
    (from `23.5.2`, in `dependencies`)

- [#1277](https://github.com/Urigo/accounter-fullstack/pull/1277)
  [`0fd1c01`](https://github.com/Urigo/accounter-fullstack/commit/0fd1c0195c38c92b601c51120d82004b36875001)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.6.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.6.0)
    (from `23.5.3`, in `dependencies`)

- [#1299](https://github.com/Urigo/accounter-fullstack/pull/1299)
  [`10c7c50`](https://github.com/Urigo/accounter-fullstack/commit/10c7c50e09987c82ba6a19bcde579efdbf10a5bf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`uuid@11.0.1` ↗︎](https://www.npmjs.com/package/uuid/v/11.0.1) (from
    `10.0.0`, in `dependencies`)

- [#1304](https://github.com/Urigo/accounter-fullstack/pull/1304)
  [`c4e068b`](https://github.com/Urigo/accounter-fullstack/commit/c4e068b59ce59fd5ad94a6591f22c5680f0e8bd1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.6.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.6.1)
    (from `23.6.0`, in `dependencies`)

- [#1306](https://github.com/Urigo/accounter-fullstack/pull/1306)
  [`e7f78bf`](https://github.com/Urigo/accounter-fullstack/commit/e7f78bfb011114540283f311c34e8077b5885580)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`uuid@11.0.2` ↗︎](https://www.npmjs.com/package/uuid/v/11.0.2) (from
    `11.0.1`, in `dependencies`)

- [#1320](https://github.com/Urigo/accounter-fullstack/pull/1320)
  [`d3286d1`](https://github.com/Urigo/accounter-fullstack/commit/d3286d125dc631e7156eaf9acf03bfe7e2e1a56a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.7.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.7.0)
    (from `23.6.1`, in `dependencies`)

- [#1331](https://github.com/Urigo/accounter-fullstack/pull/1331)
  [`2840cd8`](https://github.com/Urigo/accounter-fullstack/commit/2840cd8f5287cd16fc3526d25975697c04dded84)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.7.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.7.1)
    (from `23.7.0`, in `dependencies`)

- [#1354](https://github.com/Urigo/accounter-fullstack/pull/1354)
  [`105f2c5`](https://github.com/Urigo/accounter-fullstack/commit/105f2c58562554bff626130ccc3f8af10da06e10)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`uuid@11.0.3` ↗︎](https://www.npmjs.com/package/uuid/v/11.0.3) (from
    `11.0.2`, in `dependencies`)

- [#1367](https://github.com/Urigo/accounter-fullstack/pull/1367)
  [`13ded2a`](https://github.com/Urigo/accounter-fullstack/commit/13ded2a8a4c8877a88aa9dd4eb0b1241de614bc8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.8.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.8.0)
    (from `23.7.1`, in `dependencies`)

- [#1402](https://github.com/Urigo/accounter-fullstack/pull/1402)
  [`9d68596`](https://github.com/Urigo/accounter-fullstack/commit/9d68596ac33d436cb0f38d3e58187ddb540d97ab)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.9.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.9.0)
    (from `23.8.0`, in `dependencies`)

- [#1441](https://github.com/Urigo/accounter-fullstack/pull/1441)
  [`8de1073`](https://github.com/Urigo/accounter-fullstack/commit/8de1073ca3403af9be338429687ea792aa4cf714)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.10.0)
    (from `23.9.0`, in `dependencies`)

- [#1446](https://github.com/Urigo/accounter-fullstack/pull/1446)
  [`e63dd34`](https://github.com/Urigo/accounter-fullstack/commit/e63dd34f98dd61eda3d31b3e419124a05bc6f0a7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.10.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.10.1)
    (from `23.10.0`, in `dependencies`)

- [#1465](https://github.com/Urigo/accounter-fullstack/pull/1465)
  [`80db5f9`](https://github.com/Urigo/accounter-fullstack/commit/80db5f942012c2ed5e57ac28e7e45f1eedd746b0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.10.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.10.2)
    (from `23.10.1`, in `dependencies`)

- [#1471](https://github.com/Urigo/accounter-fullstack/pull/1471)
  [`c156ef8`](https://github.com/Urigo/accounter-fullstack/commit/c156ef8c85f8540147db506aef4e11e2a9c0ea66)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.10.3` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.10.3)
    (from `23.10.2`, in `dependencies`)

- [#1488](https://github.com/Urigo/accounter-fullstack/pull/1488)
  [`6581954`](https://github.com/Urigo/accounter-fullstack/commit/6581954f05f7d216c24d7fb13772d2941ca241a4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.10.4` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.10.4)
    (from `23.10.3`, in `dependencies`)

## 0.9.13

### Patch Changes

- [#1096](https://github.com/Urigo/accounter-fullstack/pull/1096)
  [`ea79af7`](https://github.com/Urigo/accounter-fullstack/commit/ea79af7090008572abdeaae7362dafa74453c298)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.1.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.1.1)
    (from `23.1.0`, in `dependencies`)

- [#1129](https://github.com/Urigo/accounter-fullstack/pull/1129)
  [`93d20ec`](https://github.com/Urigo/accounter-fullstack/commit/93d20ec62c74e3c78c23007e78150ad321b2dd97)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.2.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.2.0)
    (from `23.1.1`, in `dependencies`)

- [#1139](https://github.com/Urigo/accounter-fullstack/pull/1139)
  [`158ed9b`](https://github.com/Urigo/accounter-fullstack/commit/158ed9bebd6d4e2c1bca27fbebe539b7805e034d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.2.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.2.1)
    (from `23.2.0`, in `dependencies`)

- [#1153](https://github.com/Urigo/accounter-fullstack/pull/1153)
  [`ac91f3f`](https://github.com/Urigo/accounter-fullstack/commit/ac91f3f8e278027172a44dffba141ab3fe1163ec)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.2.0` ↗︎](https://www.npmjs.com/package/inquirer/v/10.2.0) (from
    `10.1.8`, in `dependencies`)

- [#1156](https://github.com/Urigo/accounter-fullstack/pull/1156)
  [`c2144ab`](https://github.com/Urigo/accounter-fullstack/commit/c2144abb23d5f45465ea5b1d3bad22c5595cd490)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.2.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.2.2)
    (from `23.2.1`, in `dependencies`)

- [#1167](https://github.com/Urigo/accounter-fullstack/pull/1167)
  [`6ad14cb`](https://github.com/Urigo/accounter-fullstack/commit/6ad14cbc773cfab4218b8e85950571a42f6962c6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.3.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.3.0)
    (from `23.2.2`, in `dependencies`)

- [#1178](https://github.com/Urigo/accounter-fullstack/pull/1178)
  [`d67572c`](https://github.com/Urigo/accounter-fullstack/commit/d67572cbc82d7da308e7f37430c0d05ef8573915)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.2.2` ↗︎](https://www.npmjs.com/package/inquirer/v/10.2.2) (from
    `10.2.0`, in `dependencies`)
  - Updated dependency [`puppeteer@23.3.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.3.1)
    (from `23.3.0`, in `dependencies`)

- [#1200](https://github.com/Urigo/accounter-fullstack/pull/1200)
  [`91a52bf`](https://github.com/Urigo/accounter-fullstack/commit/91a52bfd20f0c66f115ba6c23419fa9ab6fd6806)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.4.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.4.0)
    (from `23.3.1`, in `dependencies`)

- [#1203](https://github.com/Urigo/accounter-fullstack/pull/1203)
  [`29a9c19`](https://github.com/Urigo/accounter-fullstack/commit/29a9c19e060284e9079851c178688d5d96ef3edf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.4.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.4.0)
    (from `23.3.1`, in `dependencies`)

## 0.9.12

### Patch Changes

- [#1017](https://github.com/Urigo/accounter-fullstack/pull/1017)
  [`7d8656c`](https://github.com/Urigo/accounter-fullstack/commit/7d8656c7a71b8a32f9c5e57b6d3f34d4a10b0f14)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.1.7` ↗︎](https://www.npmjs.com/package/inquirer/v/10.1.7) (from
    `10.1.6`, in `dependencies`)

- [#1025](https://github.com/Urigo/accounter-fullstack/pull/1025)
  [`41322e0`](https://github.com/Urigo/accounter-fullstack/commit/41322e07ff2da95eba52021531346aeb0c0515f0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.1.8` ↗︎](https://www.npmjs.com/package/inquirer/v/10.1.8) (from
    `10.1.7`, in `dependencies`)

- [#1029](https://github.com/Urigo/accounter-fullstack/pull/1029)
  [`fd4e46f`](https://github.com/Urigo/accounter-fullstack/commit/fd4e46fa007790936fa71acd65a55f9d1e068940)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.0.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.0.1)
    (from `22.15.0`, in `dependencies`)

- [#1043](https://github.com/Urigo/accounter-fullstack/pull/1043)
  [`bfc6db0`](https://github.com/Urigo/accounter-fullstack/commit/bfc6db02175a59b5e23dcfe1053bb1626e682228)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.0.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.0.2)
    (from `23.0.1`, in `dependencies`)

- [#1062](https://github.com/Urigo/accounter-fullstack/pull/1062)
  [`a6a1869`](https://github.com/Urigo/accounter-fullstack/commit/a6a1869f9e86ef1f714f2ff48fdb8915b0596982)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@23.1.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/23.1.0)
    (from `23.0.2`, in `dependencies`)

- [#462](https://github.com/Urigo/accounter-fullstack/pull/462)
  [`9908666`](https://github.com/Urigo/accounter-fullstack/commit/9908666f53cb05623f8f9485621e500cb1be77d2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@22.4.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.4.0)
    (from `22.1.0`, in `dependencies`)

- [#470](https://github.com/Urigo/accounter-fullstack/pull/470)
  [`4c86678`](https://github.com/Urigo/accounter-fullstack/commit/4c866780ef1c78880f9b62854d5ab9a5eb74db95)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@22.4.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.4.1)
    (from `22.4.0`, in `dependencies`)

- [#485](https://github.com/Urigo/accounter-fullstack/pull/485)
  [`1fce494`](https://github.com/Urigo/accounter-fullstack/commit/1fce494a31b12738439a9bb021bc7f39617ec622)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.2.16` ↗︎](https://www.npmjs.com/package/inquirer/v/9.2.16) (from
    `9.2.15`, in `dependencies`)

- [#493](https://github.com/Urigo/accounter-fullstack/pull/493)
  [`8f9129d`](https://github.com/Urigo/accounter-fullstack/commit/8f9129da17b6880770a701ba08c95bc9a6e505af)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.5.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.5.0)
    (from `22.4.1`, in `dependencies`)

- [#510](https://github.com/Urigo/accounter-fullstack/pull/510)
  [`45971d4`](https://github.com/Urigo/accounter-fullstack/commit/45971d447361a58dd6b9578710c7d1f0b2188499)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.6.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.6.0)
    (from `22.5.0`, in `dependencies`)

- [#522](https://github.com/Urigo/accounter-fullstack/pull/522)
  [`0c0b2e2`](https://github.com/Urigo/accounter-fullstack/commit/0c0b2e24ddf9777262ced77f75f8044a0ad6990d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.2.17` ↗︎](https://www.npmjs.com/package/inquirer/v/9.2.17) (from
    `9.2.16`, in `dependencies`)

- [#525](https://github.com/Urigo/accounter-fullstack/pull/525)
  [`a82e289`](https://github.com/Urigo/accounter-fullstack/commit/a82e289b9f11ee91f17f04997c1168c24ffd50b7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@22.6.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.6.1)
    (from `22.6.0`, in `dependencies`)

- [#534](https://github.com/Urigo/accounter-fullstack/pull/534)
  [`49ce475`](https://github.com/Urigo/accounter-fullstack/commit/49ce47508dff287d664b6124507eafd3c6b7ecea)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv-formats@3.0.1` ↗︎](https://www.npmjs.com/package/ajv-formats/v/3.0.1)
    (from `2.1.1`, in `dependencies`)

- [#548](https://github.com/Urigo/accounter-fullstack/pull/548)
  [`efac26d`](https://github.com/Urigo/accounter-fullstack/commit/efac26d2fc628c516d35c18f30080fb74477d3f2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.6.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.6.2)
    (from `22.6.1`, in `dependencies`)

- [#568](https://github.com/Urigo/accounter-fullstack/pull/568)
  [`25997c6`](https://github.com/Urigo/accounter-fullstack/commit/25997c6096bc7b8b2aa751ab3f3f7d707651f055)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.6.3` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.6.3)
    (from `22.6.2`, in `dependencies`)

- [#604](https://github.com/Urigo/accounter-fullstack/pull/604)
  [`3d84bf4`](https://github.com/Urigo/accounter-fullstack/commit/3d84bf4fadf8a7d92b16f3117db5064857a9ce29)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.2.19` ↗︎](https://www.npmjs.com/package/inquirer/v/9.2.19) (from
    `9.2.17`, in `dependencies`)
  - Updated dependency [`puppeteer@22.6.5` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.6.5)
    (from `22.6.3`, in `dependencies`)

- [#620](https://github.com/Urigo/accounter-fullstack/pull/620)
  [`52100a9`](https://github.com/Urigo/accounter-fullstack/commit/52100a91229bf9606c787f70d2caf930851d3466)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.7.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.7.0)
    (from `22.6.5`, in `dependencies`)

- [#624](https://github.com/Urigo/accounter-fullstack/pull/624)
  [`0857f2e`](https://github.com/Urigo/accounter-fullstack/commit/0857f2e9eb2d0530735506202a45d9f999477298)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.7.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.7.1)
    (from `22.7.0`, in `dependencies`)

- [#627](https://github.com/Urigo/accounter-fullstack/pull/627)
  [`2c7e966`](https://github.com/Urigo/accounter-fullstack/commit/2c7e96669df9997cee868089fcd53213c35e3bf2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.2.20` ↗︎](https://www.npmjs.com/package/inquirer/v/9.2.20) (from
    `9.2.19`, in `dependencies`)

- [#630](https://github.com/Urigo/accounter-fullstack/pull/630)
  [`c14a717`](https://github.com/Urigo/accounter-fullstack/commit/c14a7177450ed1356c1207def795b91322306593)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv@8.13.0` ↗︎](https://www.npmjs.com/package/ajv/v/8.13.0) (from `8.12.0`,
    in `dependencies`)

- [#638](https://github.com/Urigo/accounter-fullstack/pull/638)
  [`d4c95ce`](https://github.com/Urigo/accounter-fullstack/commit/d4c95ce52f0558ae0a8721291a9c42165d1ea81d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.8.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.8.0)
    (from `22.7.1`, in `dependencies`)

- [#663](https://github.com/Urigo/accounter-fullstack/pull/663)
  [`da3a8bc`](https://github.com/Urigo/accounter-fullstack/commit/da3a8bc33b7bca0ccde2fba8e2b67e4e961dbabf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.8.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.8.1)
    (from `22.8.0`, in `dependencies`)

- [#669](https://github.com/Urigo/accounter-fullstack/pull/669)
  [`589ec6b`](https://github.com/Urigo/accounter-fullstack/commit/589ec6bc3e987c8bc670b05b0022d59422131934)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.2.21` ↗︎](https://www.npmjs.com/package/inquirer/v/9.2.21) (from
    `9.2.20`, in `dependencies`)

- [#670](https://github.com/Urigo/accounter-fullstack/pull/670)
  [`76bae0d`](https://github.com/Urigo/accounter-fullstack/commit/76bae0d19642fa9837ad44287809798f37dbfc25)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.9.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.9.0)
    (from `22.8.1`, in `dependencies`)

- [#673](https://github.com/Urigo/accounter-fullstack/pull/673)
  [`3566a2e`](https://github.com/Urigo/accounter-fullstack/commit/3566a2e313af504d3a770ce52eeaa28f540f9766)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.2.22` ↗︎](https://www.npmjs.com/package/inquirer/v/9.2.22) (from
    `9.2.21`, in `dependencies`)

- [#699](https://github.com/Urigo/accounter-fullstack/pull/699)
  [`8d09ef1`](https://github.com/Urigo/accounter-fullstack/commit/8d09ef1946fb078429504fd519366ddd32869bf8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.10.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.10.0)
    (from `22.9.0`, in `dependencies`)

- [#703](https://github.com/Urigo/accounter-fullstack/pull/703)
  [`a7c92f9`](https://github.com/Urigo/accounter-fullstack/commit/a7c92f994d22b4d6b058523576efc207ef7327c1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv@8.14.0` ↗︎](https://www.npmjs.com/package/ajv/v/8.14.0) (from `8.13.0`,
    in `dependencies`)

- [#727](https://github.com/Urigo/accounter-fullstack/pull/727)
  [`a55189c`](https://github.com/Urigo/accounter-fullstack/commit/a55189c8ac1f6a2dc789b0350aa312b076461505)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.2.23` ↗︎](https://www.npmjs.com/package/inquirer/v/9.2.23) (from
    `9.2.22`, in `dependencies`)

- [#743](https://github.com/Urigo/accounter-fullstack/pull/743)
  [`061976d`](https://github.com/Urigo/accounter-fullstack/commit/061976d60098b21b8a5a5aef7c7746f27fb58a66)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv@8.16.0` ↗︎](https://www.npmjs.com/package/ajv/v/8.16.0) (from `8.14.0`,
    in `dependencies`)

- [#758](https://github.com/Urigo/accounter-fullstack/pull/758)
  [`d7e28b5`](https://github.com/Urigo/accounter-fullstack/commit/d7e28b51c744fe0e8653c5f985eb479426f38caa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`uuid@10.0.0` ↗︎](https://www.npmjs.com/package/uuid/v/10.0.0) (from `9.0.1`,
    in `dependencies`)

- [#768](https://github.com/Urigo/accounter-fullstack/pull/768)
  [`29fb7ae`](https://github.com/Urigo/accounter-fullstack/commit/29fb7aec6783d3c022ab172d0d62fe8bca9273df)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.11.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.11.0)
    (from `22.10.0`, in `dependencies`)

- [#775](https://github.com/Urigo/accounter-fullstack/pull/775)
  [`2d6e286`](https://github.com/Urigo/accounter-fullstack/commit/2d6e2867deba31a6b493241f175b88bc11408c3e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.11.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.11.1)
    (from `22.11.0`, in `dependencies`)

- [#779](https://github.com/Urigo/accounter-fullstack/pull/779)
  [`7bbafe2`](https://github.com/Urigo/accounter-fullstack/commit/7bbafe2e1926677d67676292443d81eba32912a0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.11.2` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.11.2)
    (from `22.11.1`, in `dependencies`)

- [#793](https://github.com/Urigo/accounter-fullstack/pull/793)
  [`6408af9`](https://github.com/Urigo/accounter-fullstack/commit/6408af98843ce8e54205e14e29237d7a665dc824)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.12.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.12.0)
    (from `22.11.2`, in `dependencies`)

- [#811](https://github.com/Urigo/accounter-fullstack/pull/811)
  [`10b4fa0`](https://github.com/Urigo/accounter-fullstack/commit/10b4fa03cd4a38fcdb4069a1c2ea42d1713c040c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.12.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.12.1)
    (from `22.12.0`, in `dependencies`)

- [#814](https://github.com/Urigo/accounter-fullstack/pull/814)
  [`0316e04`](https://github.com/Urigo/accounter-fullstack/commit/0316e04e4d014dd08e22648c8187d7c5a1cf5656)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.3.0` ↗︎](https://www.npmjs.com/package/inquirer/v/9.3.0) (from
    `9.2.23`, in `dependencies`)

- [#815](https://github.com/Urigo/accounter-fullstack/pull/815)
  [`9a573ee`](https://github.com/Urigo/accounter-fullstack/commit/9a573ee4a12546ab5c38c2647869872ee831a4e6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`inquirer@9.3.0` ↗︎](https://www.npmjs.com/package/inquirer/v/9.3.0) (from
    `9.2.23`, in `dependencies`)

- [#818](https://github.com/Urigo/accounter-fullstack/pull/818)
  [`bacb1ae`](https://github.com/Urigo/accounter-fullstack/commit/bacb1ae4091e167da27a902e093df6268eb0aecb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.3.1` ↗︎](https://www.npmjs.com/package/inquirer/v/9.3.1) (from
    `9.3.0`, in `dependencies`)

- [#827](https://github.com/Urigo/accounter-fullstack/pull/827)
  [`c9d0e34`](https://github.com/Urigo/accounter-fullstack/commit/c9d0e34cf45f2e4a5f4ba2c3c09e62cd9ca1c929)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.3.2` ↗︎](https://www.npmjs.com/package/inquirer/v/9.3.2) (from
    `9.3.1`, in `dependencies`)

- [#850](https://github.com/Urigo/accounter-fullstack/pull/850)
  [`fd7ae9b`](https://github.com/Urigo/accounter-fullstack/commit/fd7ae9b50f9f32b54508b0532a0ca5f1a18c1670)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.3.4` ↗︎](https://www.npmjs.com/package/inquirer/v/9.3.4) (from
    `9.3.2`, in `dependencies`)

- [#860](https://github.com/Urigo/accounter-fullstack/pull/860)
  [`272c74e`](https://github.com/Urigo/accounter-fullstack/commit/272c74e99b52e57e513bebe5f4a2b1c68f88670a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@9.3.5` ↗︎](https://www.npmjs.com/package/inquirer/v/9.3.5) (from
    `9.3.4`, in `dependencies`)

- [#862](https://github.com/Urigo/accounter-fullstack/pull/862)
  [`e8f6c24`](https://github.com/Urigo/accounter-fullstack/commit/e8f6c24f0f8e65c2a3c86c2d28bb18586a7e27d1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.0.0` ↗︎](https://www.npmjs.com/package/inquirer/v/10.0.0) (from
    `9.3.5`, in `dependencies`)

- [#891](https://github.com/Urigo/accounter-fullstack/pull/891)
  [`31a5422`](https://github.com/Urigo/accounter-fullstack/commit/31a5422f9fc8c53bbb6b685bb6a980eac5cd2991)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.0.1` ↗︎](https://www.npmjs.com/package/inquirer/v/10.0.1) (from
    `10.0.0`, in `dependencies`)

- [#897](https://github.com/Urigo/accounter-fullstack/pull/897)
  [`5a4d273`](https://github.com/Urigo/accounter-fullstack/commit/5a4d27306a45298c8d2d9518a84ea31fc9f3e70a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.13.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.13.0)
    (from `22.12.1`, in `dependencies`)

- [#901](https://github.com/Urigo/accounter-fullstack/pull/901)
  [`52a41f4`](https://github.com/Urigo/accounter-fullstack/commit/52a41f4f81c53ebde729bc15ff209a1d6eb8a7fe)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ajv@8.17.1` ↗︎](https://www.npmjs.com/package/ajv/v/8.17.1) (from `8.16.0`,
    in `dependencies`)

- [#931](https://github.com/Urigo/accounter-fullstack/pull/931)
  [`666bb07`](https://github.com/Urigo/accounter-fullstack/commit/666bb0718426deb854d52603585f16b4c69feae6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.0.3` ↗︎](https://www.npmjs.com/package/inquirer/v/10.0.3) (from
    `10.0.1`, in `dependencies`)
  - Updated dependency [`puppeteer@22.13.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.13.1)
    (from `22.13.0`, in `dependencies`)

- [#932](https://github.com/Urigo/accounter-fullstack/pull/932)
  [`ef42bdc`](https://github.com/Urigo/accounter-fullstack/commit/ef42bdc3774e4ac4b797fb74f237157bf52315c3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`inquirer@10.0.1` ↗︎](https://www.npmjs.com/package/inquirer/v/10.0.1) (from
    `10.0.2`, in `dependencies`)

- [#949](https://github.com/Urigo/accounter-fullstack/pull/949)
  [`dd98233`](https://github.com/Urigo/accounter-fullstack/commit/dd98233cea5142000c5c1d54767b85edbded432b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.1.0` ↗︎](https://www.npmjs.com/package/inquirer/v/10.1.0) (from
    `10.0.1`, in `dependencies`)

- [#969](https://github.com/Urigo/accounter-fullstack/pull/969)
  [`7694d53`](https://github.com/Urigo/accounter-fullstack/commit/7694d53f200b349096afd06f2a17ef5cbef0e94c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.14.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.14.0)
    (from `22.13.1`, in `dependencies`)

- [#974](https://github.com/Urigo/accounter-fullstack/pull/974)
  [`5671d0c`](https://github.com/Urigo/accounter-fullstack/commit/5671d0c74be8fd10028120ffda7cd9b0fc15416e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.1.2` ↗︎](https://www.npmjs.com/package/inquirer/v/10.1.2) (from
    `10.1.0`, in `dependencies`)

- [#982](https://github.com/Urigo/accounter-fullstack/pull/982)
  [`22884b3`](https://github.com/Urigo/accounter-fullstack/commit/22884b37545d431dc731145ebb98b247a7b8a18b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.1.4` ↗︎](https://www.npmjs.com/package/inquirer/v/10.1.4) (from
    `10.1.2`, in `dependencies`)

- [#990](https://github.com/Urigo/accounter-fullstack/pull/990)
  [`bd1a4b5`](https://github.com/Urigo/accounter-fullstack/commit/bd1a4b56c5a4b70345f7d3ee01512c04da08742d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.1.5` ↗︎](https://www.npmjs.com/package/inquirer/v/10.1.5) (from
    `10.1.4`, in `dependencies`)

- [#992](https://github.com/Urigo/accounter-fullstack/pull/992)
  [`c023486`](https://github.com/Urigo/accounter-fullstack/commit/c023486f82181bc6e7c2725a18d99cdf2ebeb40f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`inquirer@10.1.6` ↗︎](https://www.npmjs.com/package/inquirer/v/10.1.6) (from
    `10.1.5`, in `dependencies`)

- [#996](https://github.com/Urigo/accounter-fullstack/pull/996)
  [`c4fc0ff`](https://github.com/Urigo/accounter-fullstack/commit/c4fc0ffc061c54b31b2ea94e14aa2c59e6dc8a3c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@22.15.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/22.15.0)
    (from `22.14.0`, in `dependencies`)

- [#458](https://github.com/Urigo/accounter-fullstack/pull/458)
  [`4a7e801`](https://github.com/Urigo/accounter-fullstack/commit/4a7e80178cfe49fe99dbf592753af1a212988211)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Merge modern-poalim-scraper to the monorepo
