# @accounter/scraper-app

## 0.1.0

### Minor Changes

- [#5208](https://github.com/Urigo/accounter-fullstack/pull/5208) [`75fefc2`](https://github.com/Urigo/accounter-fullstack/commit/75fefc2892045283deca62d22f865b5188cd83d0) Thanks [@Urigo](https://github.com/Urigo)! - Store Bank Leumi data. Three new upload mutations (`uploadLeumiIlsTransactions`,
  `uploadLeumiForeignTransactions`, `uploadLeumiCreditCardTransactions`) write to new raw tables, and
  each row becomes a charge and transaction, as for the other banks. The scraper app gains a Bank
  Leumi source: it signs in, reads the shekel account, the foreign-currency accounts and the bank's
  own credit cards, and uploads them after the discovered accounts and cards are approved.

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

- [#5471](https://github.com/Urigo/accounter-fullstack/pull/5471) [`3a972cd`](https://github.com/Urigo/accounter-fullstack/commit/3a972cd11b605b85ad49e2774305bcebf7725fed) Thanks [@Urigo](https://github.com/Urigo)! - The saved beneficiaries of a Poalim account's foreign transfers are scraped
  (`getForeignTransferBeneficiaries`), uploaded (`uploadPoalimForeignTransferBeneficiaries`) and
  kept in `poalim_foreign_transfer_beneficiaries`, each with the business it is. That business is
  set by a person (`setBankTransferBeneficiaryBusiness`, listed by `bankTransferBeneficiaries`), or
  by the manual automations once every assigned transfer to the beneficiary agrees on one. A
  transfer to a saved beneficiary with a business gets that business as its counterparty first, as
  the new `SAVED_BENEFICIARY` match reason.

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

- [#6211](https://github.com/Urigo/accounter-fullstack/pull/6211) [`9f0656d`](https://github.com/Urigo/accounter-fullstack/commit/9f0656dcae60ebb5029a3a87d0bb3fda5534ffb5) Thanks [@Urigo](https://github.com/Urigo)! - One vault can now upload to several Accounter businesses. Add each business with its own API key in
  the new Businesses tab, and choose in the Accounts tab which one every account goes to, or ignore
  it. A run uploads each account to its own business, with one login and one OTP per source, and pauses
  for an account you haven't decided about. A vault with a single API key opens as before: the key
  becomes its first business, and the accepted accounts go to it. Once a vault is saved with this
  version, an older version of the app no longer finds an API key in it.

- [#5375](https://github.com/Urigo/accounter-fullstack/pull/5375) [`cf5e956`](https://github.com/Urigo/accounter-fullstack/commit/cf5e9569761e3ac7529be37823b637c09aec921f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A task whose scrape found accounts that need approving no longer fails as blocked. It pauses
  instead, keeping what it read: approve or ignore the new accounts in the Accounts tab, then click
  "Check again" and the task carries on to upload, without scraping again. "Cancel" ends the task as
  before (blocked, or failed with the accounts to create in Accounter). A paused task gives up by
  itself after 15 minutes, and when the app's window is closed.

- [#5401](https://github.com/Urigo/accounter-fullstack/pull/5401) [`b9d23a5`](https://github.com/Urigo/accounter-fullstack/commit/b9d23a50be08d516aa437f4caab67c84a4fc40da) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Accounts tab is now the one place to choose which accounts and cards a source scrapes. The
  "Accepted / ignored account, branch and card numbers" lists on the Poalim, Isracard, Amex, Cal and
  Max source forms are gone. When a vault opens, their entries move into the Accounts tab (listed
  cards become accepted or ignored records, and an account already accepted or ignored there keeps
  its status), and the vault shows an unsaved change until you save it. Poalim's lists only update
  accounts the Accounts tab already has. An account that an "accepted" list used to skip silently now
  comes up as pending, so the first run pauses on it until you accept or ignore it. Saving an
  Isracard or Amex source no longer drops its card number mapping.

- [#5565](https://github.com/Urigo/accounter-fullstack/pull/5565) [`dcbec48`](https://github.com/Urigo/accounter-fullstack/commit/dcbec48742a159272501205241b3a3f48c27d7fc) Thanks [@Urigo](https://github.com/Urigo)! - The scraper app links each new and changed transaction to its charge in Accounter. The upload
  results' `InsertedTransactionSummary` and `ChangedTransaction` carry a `chargeId`: the charge the
  scraped row is in, found through its transaction or, for a securities execution, the execution's
  charge link. A row without a charge (a SWIFT message, a security's reference data) has none and is
  shown without a link, as is every row when the Accounter address is not set in Settings.

- [#5509](https://github.com/Urigo/accounter-fullstack/pull/5509) [`96504b3`](https://github.com/Urigo/accounter-fullstack/commit/96504b3aa3713f3f240b88a043cfe687814ad7b6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop fetching Bank of Israel exchange rates: the Accounter server now syncs them on a schedule. The
  "Currency Rates (Bank of Israel)" run option and the "Fetch Bank of Israel exchange rates" setting
  are gone, along with the `fast-xml-parser` dependency. Vaults saved with the old setting still open.

- [#4729](https://github.com/Urigo/accounter-fullstack/pull/4729) [`223adab`](https://github.com/Urigo/accounter-fullstack/commit/223adab1c371c577bbbcf32cc2d69a8bb5db69a4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - **Breaking:** the vault is no longer stored on disk. The app opens your vault file in memory for
  the session, and you save changes back to it from the UI (in place in Chromium browsers, as a
  download elsewhere). A banner shows whenever the session has changes that your file doesn't.
  `VAULT_PATH` and the vault-location setting are gone; open your existing `.vault` file once from
  the new welcome screen. Run history is now kept for the session only unless you turn on "Save run
  history" in Settings.

- [#4903](https://github.com/Urigo/accounter-fullstack/pull/4903) [`af61d4d`](https://github.com/Urigo/accounter-fullstack/commit/af61d4d2983a598c5e8bad7ac3113946699f3bf9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - An Otsar Hahayal scrape now asks before it rewrites transactions the bank restated. When the upload
  finds Visa deals the bank rewrote (new date, full name, notes), the task pauses and its row lists
  each change with an Update/Skip choice, set to update. "Apply" updates the chosen ones and "Skip
  all" leaves every one as it is. A skipped change, or one left unanswered for 15 minutes or when the
  window closes, is offered again on the next scrape.

- [#5516](https://github.com/Urigo/accounter-fullstack/pull/5516) [`280ab9f`](https://github.com/Urigo/accounter-fullstack/commit/280ab9fecb0af61edb12d92a54b4d52a59f06faf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A failed task now says what went wrong in one plain sentence, shown in its row as soon as it fails
  (no Details toggle). Timeouts, network failures, a closed browser, a failed login, data in an
  unexpected format and an SMS code that wasn't entered in time each get their own wording; a short
  message of our own is kept as written. The original error, with its stack and any Playwright call
  log, is logged to the browser's developer console instead of being shown. The `task-error` message
  carries it as `technical`, in place of `stack`.

- [#5556](https://github.com/Urigo/accounter-fullstack/pull/5556) [`34e7d04`](https://github.com/Urigo/accounter-fullstack/commit/34e7d04046207050e298b29cedac469a64341df2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Poalim securities: holdings, prices by date, and rewritten price histories.
  
  A Poalim source that fetches securities now keeps the bank session open until the end of its task,
  and closes it on every path. After its accounts upload:
  
  - Each account's holdings, as the bank lists them, upload with `uploadPoalimSecurityBalances` (a new
    "Holdings" cell). Holdings that could not be read, a holding without units, or a holding that
    lacks a stored field or has one of another type send nothing for the account, with a warning:
    never an empty or partial list, and never a null over a stored value. An explicit null is sent as
    null, except for the sub-account, which identifies the holding and must be text. An account that
    holds nothing sends an empty list.
  - A "security prices" step asks Accounter which securities to price (`poalimSecurityPriceTargets`).
    It fetches their daily closes, and the last known price of securities whose history is empty in
    the range, on one trading-app session, and uploads them with `uploadPoalimSecurityPrices`. Rows
    the server would refuse are dropped and counted in NOT uploaded warnings: a date with no usable
    close (null or not positive), a date with two different closes, or a security without a currency
    code or a currency divider of 1 or 100.
  - When the upload reports that the bank rewrote a security's price history (as after a split), the
    task pauses for review like Otsar HaHayal's restated deals. There is one entry per security, with
    the implied ratio and the changed dates. An approved security's full history, up to today, is
    fetched again and applied with `applyPoalimSecurityPriceRestatements`, one security per call. A
    history with any date that has no usable close is not applied, since the apply would delete that
    date's stored close; it stays NOT applied until the bank publishes a close for that date. An apply
    that removed stored closes says how many. A refusal (shown with the server's reason), a skip, the
    timeout or a closed window leaves it to be offered again on the next scrape. When nobody
    answered (the timeout, or a closed window), a warning says the rewrites were NOT applied; an
    explicit skip says nothing.
  
  A response the bank changed adds its issue lines to the task's warnings, and its readable data still
  uploads. A failure in any of these steps is a warning saying what was NOT uploaded, and the step
  still ends. None of them fails the scrape, except a browser that is gone, which fails it as
  everywhere else; the uploads already made still count towards the run. The protocol gains
  `task-step-warning`, the `securityBalances` step, and `kind` with `title` and `note` on restatement
  reviews. Upload errors keep the server's error code and its own message.

- [#6212](https://github.com/Urigo/accounter-fullstack/pull/6212) [`3184942`](https://github.com/Urigo/accounter-fullstack/commit/3184942d0248bf37752f0d0b5cfa35630e885911) Thanks [@Urigo](https://github.com/Urigo)! - The scraper app has a new design, built from Accounter's own components and Hive's design tokens,
  with a light and a dark theme. Config is split into screens of their own: Sources lists each login
  with its accounts and the business each one goes to, next to Businesses, History and Settings. A run
  says what every source is doing and what it waits for, and ends with the new transactions of each
  business. What a source brought is listed on its card: new transactions with links to their charges,
  then what the bank changed, grouped by what changed. Lines a card company adds to sum up a day, and
  securities new on an account's list, are listed apart and no longer counted as new transactions. A
  source that failed also shows what it had uploaded before that.

- [#5374](https://github.com/Urigo/accounter-fullstack/pull/5374) [`a6ccaaf`](https://github.com/Urigo/accounter-fullstack/commit/a6ccaaf27fbcfa376c36a23e9b041d0886a28ec7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - When an upload is refused because an account or card isn't set up in Accounter, the task row
  lists the refused accounts. One that Accounter doesn't have gets a "Create in Accounter" link that
  opens Accounter's "New Account" form already filled in with what the scrape knows: type, number,
  bank, branch, currencies and a name. The user reviews and submits the form, signed in as
  themselves; the scraper's API key gets no new permission. One that Accounter has without bank
  details, or under another bank or branch, gets an "Open in Accounter" link and says what to
  correct instead. A "Run this source again" button then re-runs just that source. The links need
  the new "Accounter web app address" setting.

- [#5378](https://github.com/Urigo/accounter-fullstack/pull/5378) [`b02ee10`](https://github.com/Urigo/accounter-fullstack/commit/b02ee1063ee41f2861562d139d94f56b79bb01a9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Every source now checks its accounts as soon as it finds them, instead of after reading every
  month of every account, and pauses there when one needs approving: Otsar HaHayal as it lists each
  kind of account (and skips ignored ones), Poalim before reading, Cal before signing in when its
  card digits are set, Isracard, Amex and Discount after the first month, Payoneer right after
  signing in, and Max after its single read.

- [#5377](https://github.com/Urigo/accounter-fullstack/pull/5377) [`2c443a8`](https://github.com/Urigo/accounter-fullstack/commit/2c443a8df5a31dcc07c44fa804a272bdbd4c81be) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A Leumi run checks its accounts and cards as soon as Leumi lists them, before reading any
  transactions: approval in the Accounts tab, and set-up in Accounter (through the server's new
  `scraperAccountsSetUp` query, which checks them as the upload will). When one needs the user, the
  task pauses there, still signed in to the bank, and the same session carries on after "Check
  again". Leumi no longer reads accounts or cards the user ignores. A server without the query
  only loses the early warning: the upload still refuses, and lists, what isn't set up.

- [#5373](https://github.com/Urigo/accounter-fullstack/pull/5373) [`c3e3508`](https://github.com/Urigo/accounter-fullstack/commit/c3e3508a374d76cb340ebc77e36664b15b0f6014) Thanks [@gilgardosh](https://github.com/gilgardosh)! - When an upload is refused because an account or card isn't set up in Accounter
  (`ACCOUNT_NOT_SET_UP`), the task error now carries the refused accounts: each one's type, number,
  bank and branch where known, and why it was refused (not set up, set up without bank details, or
  set up under another bank or branch). This works for every source.
  
  A Leumi run no longer stops at the first account that isn't set up. It uploads the accounts that
  are, marks the refused ones on their steps, and fails once with every refused account listed,
  filled in with the branch and currencies the scrape found.

### Patch Changes

- [#4571](https://github.com/Urigo/accounter-fullstack/pull/4571) [`d394530`](https://github.com/Urigo/accounter-fullstack/commit/d394530d88cdc1243de19bd7a804acdc3fb26eac) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/websocket@11.3.3` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.3) (from `11.3.1`, in `dependencies`)
    - Updated dependency [`fast-xml-parser@5.11.2` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.11.2) (from `5.11.1`, in `dependencies`)

- [#4634](https://github.com/Urigo/accounter-fullstack/pull/4634) [`9c833a1`](https://github.com/Urigo/accounter-fullstack/commit/9c833a1af7a27d9aa0677e8db3648f061ea98439) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.6` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.6) (from `10.1.5`, in `dependencies`)
    - Updated dependency [`@fastify/websocket@11.3.4` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.4) (from `11.3.3`, in `dependencies`)

- [#4663](https://github.com/Urigo/accounter-fullstack/pull/4663) [`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.12.7` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.7) (from `5.12.5`, in `dependencies`)
    - Updated dependency [`zod@4.6.7` ↗︎](https://www.npmjs.com/package/zod/v/4.6.7) (from `4.6.5`, in `dependencies`)

- [#4684](https://github.com/Urigo/accounter-fullstack/pull/4684) [`8a9c5be`](https://github.com/Urigo/accounter-fullstack/commit/8a9c5be6042af604d8ca8058aa1a0b0965579cfc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Added dependency [`lucide-react@1.58.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.58.0) (to `dependencies`)

- [#4725](https://github.com/Urigo/accounter-fullstack/pull/4725) [`6a5f5b6`](https://github.com/Urigo/accounter-fullstack/commit/6a5f5b68ac675498cc3164ffc960d20c5524623c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react@19.3.1` ↗︎](https://www.npmjs.com/package/react/v/19.3.1) (from `19.3.0`, in `dependencies`)
    - Updated dependency [`react-dom@19.3.1` ↗︎](https://www.npmjs.com/package/react-dom/v/19.3.1) (from `19.3.0`, in `dependencies`)

- [#4729](https://github.com/Urigo/accounter-fullstack/pull/4729) [`223adab`](https://github.com/Urigo/accounter-fullstack/commit/223adab1c371c577bbbcf32cc2d69a8bb5db69a4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`lucide-react@1.57.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.57.0) (to `dependencies`)

- [#4739](https://github.com/Urigo/accounter-fullstack/pull/4739) [`e016edf`](https://github.com/Urigo/accounter-fullstack/commit/e016edf873da7b3018c4ab6a1b5e97e3fca3feac) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.61.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.61.0) (from `1.58.0`, in `dependencies`)

- [#4771](https://github.com/Urigo/accounter-fullstack/pull/4771) [`b13ce9c`](https://github.com/Urigo/accounter-fullstack/commit/b13ce9c11b690909367418625e2307421bae54f2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.7` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.7) (from `10.1.6`, in `dependencies`)

- [#4772](https://github.com/Urigo/accounter-fullstack/pull/4772) [`593ec81`](https://github.com/Urigo/accounter-fullstack/commit/593ec810870358bee0d9d0b5806e03bd32ee735b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.7` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.7) (from `10.1.6`, in `dependencies`)

- [#4773](https://github.com/Urigo/accounter-fullstack/pull/4773) [`f92ab61`](https://github.com/Urigo/accounter-fullstack/commit/f92ab612b56409ed71d733e888b62838b5300fbf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.7` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.7) (from `10.1.6`, in `dependencies`)

- [#4780](https://github.com/Urigo/accounter-fullstack/pull/4780) [`793503f`](https://github.com/Urigo/accounter-fullstack/commit/793503fb68471a79873c86f572509f783230935f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.61.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.61.0) (from `1.58.0`, in `dependencies`)

- [#4782](https://github.com/Urigo/accounter-fullstack/pull/4782) [`12a3ede`](https://github.com/Urigo/accounter-fullstack/commit/12a3ede0448264b9d8c68d51a7ffb5126297d6bb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.7` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.7) (from `10.1.6`, in `dependencies`)

- [#4852](https://github.com/Urigo/accounter-fullstack/pull/4852) [`01e40b4`](https://github.com/Urigo/accounter-fullstack/commit/01e40b425bc4b3a55cba5a59552995b02d610709) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.62.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.62.0) (from `1.61.0`, in `dependencies`)

- [#4860](https://github.com/Urigo/accounter-fullstack/pull/4860) [`37ac2cf`](https://github.com/Urigo/accounter-fullstack/commit/37ac2cf626f029221150149f3c16b6b76d3a0477) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`lucide-react@1.62.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.62.0) (from `1.61.0`, in `dependencies`)

- [#4874](https://github.com/Urigo/accounter-fullstack/pull/4874) [`1dec193`](https://github.com/Urigo/accounter-fullstack/commit/1dec19379335c45fe21a7d4bd7667921783ac8da) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.8` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.8) (from `10.1.7`, in `dependencies`)
    - Updated dependency [`@fastify/websocket@11.3.6` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.6) (from `11.3.4`, in `dependencies`)
    - Updated dependency [`fastify@5.12.8` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.8) (from `5.12.7`, in `dependencies`)
    - Updated dependency [`ws@8.22.1` ↗︎](https://www.npmjs.com/package/ws/v/8.22.1) (from `8.22.0`, in `dependencies`)

- [#4875](https://github.com/Urigo/accounter-fullstack/pull/4875) [`b924834`](https://github.com/Urigo/accounter-fullstack/commit/b924834c279b90834c839d760f6da1ae9cdcd386) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.66.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.66.0) (from `1.62.0`, in `dependencies`)

- [#4894](https://github.com/Urigo/accounter-fullstack/pull/4894) [`aceaaf6`](https://github.com/Urigo/accounter-fullstack/commit/aceaaf6e20b5f77623489edd58ce5dc10cde0969) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.8` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.8) (from `10.1.7`, in `dependencies`)
    - Updated dependency [`@fastify/websocket@11.3.6` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.6) (from `11.3.4`, in `dependencies`)
    - Updated dependency [`fastify@5.12.8` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.8) (from `5.12.7`, in `dependencies`)
    - Updated dependency [`lucide-react@1.66.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.66.0) (from `1.62.0`, in `dependencies`)
    - Updated dependency [`ws@8.22.1` ↗︎](https://www.npmjs.com/package/ws/v/8.22.1) (from `8.22.0`, in `dependencies`)

- [#4895](https://github.com/Urigo/accounter-fullstack/pull/4895) [`22fa0ec`](https://github.com/Urigo/accounter-fullstack/commit/22fa0ec02054f9286449c18253315fdad8394650) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.8` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.8) (from `10.1.7`, in `dependencies`)
    - Updated dependency [`@fastify/websocket@11.3.6` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.6) (from `11.3.4`, in `dependencies`)
    - Updated dependency [`fastify@5.12.8` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.8) (from `5.12.7`, in `dependencies`)
    - Updated dependency [`lucide-react@1.66.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.66.0) (from `1.62.0`, in `dependencies`)
    - Updated dependency [`ws@8.22.1` ↗︎](https://www.npmjs.com/package/ws/v/8.22.1) (from `8.22.0`, in `dependencies`)

- [#4896](https://github.com/Urigo/accounter-fullstack/pull/4896) [`c1a9d43`](https://github.com/Urigo/accounter-fullstack/commit/c1a9d43cc77faa4b88ab8a9b0322d8dfe39c1a97) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.8` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.8) (from `10.1.7`, in `dependencies`)
    - Updated dependency [`@fastify/websocket@11.3.6` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.6) (from `11.3.4`, in `dependencies`)
    - Updated dependency [`fastify@5.12.8` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.8) (from `5.12.7`, in `dependencies`)
    - Updated dependency [`lucide-react@1.66.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.66.0) (from `1.62.0`, in `dependencies`)
    - Updated dependency [`ws@8.22.1` ↗︎](https://www.npmjs.com/package/ws/v/8.22.1) (from `8.22.0`, in `dependencies`)

- [#4900](https://github.com/Urigo/accounter-fullstack/pull/4900) [`3215f80`](https://github.com/Urigo/accounter-fullstack/commit/3215f80bcd749eb68768c5722d772d8f107275a0) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.67.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.67.0) (from `1.66.0`, in `dependencies`)

- [#4906](https://github.com/Urigo/accounter-fullstack/pull/4906) [`d143427`](https://github.com/Urigo/accounter-fullstack/commit/d143427ad1b193a9b4920119d003fe7315674065) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fast-xml-parser@5.12.0` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.12.0) (from `5.11.2`, in `dependencies`)

- [#4913](https://github.com/Urigo/accounter-fullstack/pull/4913) [`0331df4`](https://github.com/Urigo/accounter-fullstack/commit/0331df4e3289bbce5a5dc236b09732d5ed35a892) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`fast-xml-parser@5.12.0` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.12.0) (from `5.11.2`, in `dependencies`)
    - Updated dependency [`lucide-react@1.67.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.67.0) (from `1.66.0`, in `dependencies`)

- [#4914](https://github.com/Urigo/accounter-fullstack/pull/4914) [`89ae7a9`](https://github.com/Urigo/accounter-fullstack/commit/89ae7a990e6c9bc2c24843b7c26b7eeb3fdbd404) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.10` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.10) (from `10.1.8`, in `dependencies`)
    - Updated dependency [`@fastify/websocket@11.3.7` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.7) (from `11.3.6`, in `dependencies`)
    - Updated dependency [`ws@8.22.2` ↗︎](https://www.npmjs.com/package/ws/v/8.22.2) (from `8.22.1`, in `dependencies`)

- [#4915](https://github.com/Urigo/accounter-fullstack/pull/4915) [`5f90cfa`](https://github.com/Urigo/accounter-fullstack/commit/5f90cfad6094a548ca17bebfba12808bdad1f7c6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.68.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.68.0) (from `1.67.0`, in `dependencies`)

- [#4940](https://github.com/Urigo/accounter-fullstack/pull/4940) [`b9a2faa`](https://github.com/Urigo/accounter-fullstack/commit/b9a2faa54e5630c31a651f2b33c6e7d7f3a36249) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.73.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.73.0) (from `1.68.0`, in `dependencies`)

- [#4964](https://github.com/Urigo/accounter-fullstack/pull/4964) [`633d2c3`](https://github.com/Urigo/accounter-fullstack/commit/633d2c3451a040fc4e34272ad040c7894a322037) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`ws@8.23.0` ↗︎](https://www.npmjs.com/package/ws/v/8.23.0) (from `8.22.2`, in `dependencies`)

- [#4969](https://github.com/Urigo/accounter-fullstack/pull/4969) [`d215099`](https://github.com/Urigo/accounter-fullstack/commit/d215099354861e9f98ffafa704379a36508690d5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.11` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.11) (from `10.1.10`, in `dependencies`)
    - Updated dependency [`fast-xml-parser@5.12.1` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.12.1) (from `5.12.0`, in `dependencies`)

- [#5010](https://github.com/Urigo/accounter-fullstack/pull/5010) [`922bfe5`](https://github.com/Urigo/accounter-fullstack/commit/922bfe5d08ba573620287df3f3243e4a098ece57) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.74.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.74.0) (from `1.73.0`, in `dependencies`)

- [#5089](https://github.com/Urigo/accounter-fullstack/pull/5089) [`5f1019d`](https://github.com/Urigo/accounter-fullstack/commit/5f1019dc4824e63e9151fc5f2d629f4aa38b4e15) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.76.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.76.0) (from `1.74.0`, in `dependencies`)

- [#5111](https://github.com/Urigo/accounter-fullstack/pull/5111) [`eae42de`](https://github.com/Urigo/accounter-fullstack/commit/eae42de930fa83503321b4249e3de71e9ef7824f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.12` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.12) (from `10.1.11`, in `dependencies`)

- [#5142](https://github.com/Urigo/accounter-fullstack/pull/5142) [`fe76576`](https://github.com/Urigo/accounter-fullstack/commit/fe7657671017d45ae72f16f7589c0bb9e711fa19) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.77.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.77.0) (from `1.76.0`, in `dependencies`)

- [#5154](https://github.com/Urigo/accounter-fullstack/pull/5154) [`9901e99`](https://github.com/Urigo/accounter-fullstack/commit/9901e994992d150d991480fad7d6768dba30af79) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.78.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.78.0) (from `1.77.0`, in `dependencies`)

- [#5167](https://github.com/Urigo/accounter-fullstack/pull/5167) [`2009156`](https://github.com/Urigo/accounter-fullstack/commit/2009156c7a94719917dfb24f36bc62ef52726e27) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.79.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.79.0) (from `1.78.0`, in `dependencies`)

- [#5210](https://github.com/Urigo/accounter-fullstack/pull/5210) [`69cd5a7`](https://github.com/Urigo/accounter-fullstack/commit/69cd5a7d793a58543979707bdfde81f84d145d78) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@11.0.0` ↗︎](https://www.npmjs.com/package/@fastify/static/v/11.0.0) (from `10.1.12`, in `dependencies`)

- [#5283](https://github.com/Urigo/accounter-fullstack/pull/5283) [`ff2afb7`](https://github.com/Urigo/accounter-fullstack/commit/ff2afb7293da3931b1334965f098cebb866dace0) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.85.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.85.0) (from `1.79.0`, in `dependencies`)

- [#5300](https://github.com/Urigo/accounter-fullstack/pull/5300) [`5da569c`](https://github.com/Urigo/accounter-fullstack/commit/5da569cd43365a104fe595c432ff0abe5be2ef53) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.88.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.88.0) (from `1.85.0`, in `dependencies`)

- [#5509](https://github.com/Urigo/accounter-fullstack/pull/5509) [`96504b3`](https://github.com/Urigo/accounter-fullstack/commit/96504b3aa3713f3f240b88a043cfe687814ad7b6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Removed dependency [`fast-xml-parser@5.12.1` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.12.1) (from `dependencies`)

- [#5531](https://github.com/Urigo/accounter-fullstack/pull/5531) [`a4e15e4`](https://github.com/Urigo/accounter-fullstack/commit/a4e15e4954232bb67eeb0bcf92d502267403f9dc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.89.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.89.0) (from `1.88.0`, in `dependencies`)

- [#5595](https://github.com/Urigo/accounter-fullstack/pull/5595) [`48ac8ff`](https://github.com/Urigo/accounter-fullstack/commit/48ac8ffea69b3b2945f76b8368f852760f3743c2) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.90.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.90.0) (from `1.89.0`, in `dependencies`)

- [#5669](https://github.com/Urigo/accounter-fullstack/pull/5669) [`328d309`](https://github.com/Urigo/accounter-fullstack/commit/328d309e1c20bfd62b89e4a47767cd61e95b1511) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.91.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.91.0) (from `1.90.0`, in `dependencies`)

- [#5679](https://github.com/Urigo/accounter-fullstack/pull/5679) [`ef31ae4`](https://github.com/Urigo/accounter-fullstack/commit/ef31ae44973d092ea5ac7387fa5a2e1dec93e95a) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`@fastify/websocket@11.3.8` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.8) (from `11.3.7`, in `dependencies`)
    - Updated dependency [`ws@8.23.2` ↗︎](https://www.npmjs.com/package/ws/v/8.23.2) (from `8.23.0`, in `dependencies`)

- [#5683](https://github.com/Urigo/accounter-fullstack/pull/5683) [`6f60eba`](https://github.com/Urigo/accounter-fullstack/commit/6f60ebaadee6453289615d441704061661a016eb) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Removed dependency [`graphql-request@7.4.0` ↗︎](https://www.npmjs.com/package/graphql-request/v/7.4.0) (from `dependencies`)

- [#5727](https://github.com/Urigo/accounter-fullstack/pull/5727) [`cf728de`](https://github.com/Urigo/accounter-fullstack/commit/cf728deba1c8c09e2ccc8340d66420d57a378835) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.92.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.92.0) (from `1.91.0`, in `dependencies`)

- [#5929](https://github.com/Urigo/accounter-fullstack/pull/5929) [`1a60ad0`](https://github.com/Urigo/accounter-fullstack/commit/1a60ad076d08daf28dfb435687ef6628d4d86727) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`fastify@5.12.10` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.10) (from `5.12.8`, in `dependencies`)
    - Updated dependency [`lucide-react@1.94.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.94.0) (from `1.92.0`, in `dependencies`)
    - Updated dependency [`ws@8.23.4` ↗︎](https://www.npmjs.com/package/ws/v/8.23.4) (from `8.23.2`, in `dependencies`)

- [#5996](https://github.com/Urigo/accounter-fullstack/pull/5996) [`158d47f`](https://github.com/Urigo/accounter-fullstack/commit/158d47ffc527a07f306886ecc5e3f2f0c690ec0e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.95.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.95.0) (from `1.94.0`, in `dependencies`)

- [#6045](https://github.com/Urigo/accounter-fullstack/pull/6045) [`cb3efa5`](https://github.com/Urigo/accounter-fullstack/commit/cb3efa5b8756e8ab5dba8a8002cc4532f0362e89) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.96.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.96.0) (from `1.95.0`, in `dependencies`)

- [#5126](https://github.com/Urigo/accounter-fullstack/pull/5126) [`cdd1232`](https://github.com/Urigo/accounter-fullstack/commit/cdd12320674486169b7b8fd6cda4a63a8cd2df6a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank deposits: `getDepositsTaxCollection` fetches Poalim's deposits tax-collection report
  (interest realized per deposit event and the tax on it), authenticated from the logged-in page like
  the other Poalim calls. scraper-app gets a per-source "Fetch deposits tax events" switch, uploads the
  rows through `uploadPoalimDepositTaxEvents` (skipping today's still-open events), and shows a
  "Deposit tax" cell per account in the task row.

- [#5683](https://github.com/Urigo/accounter-fullstack/pull/5683) [`6f60eba`](https://github.com/Urigo/accounter-fullstack/commit/6f60ebaadee6453289615d441704061661a016eb) Thanks [@Urigo](https://github.com/Urigo)! - Call the Accounter server with `fetch` instead of `graphql-request`. Requests and responses are
  unchanged, and the client's errors no longer carry the request's query and variables.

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

- [#5521](https://github.com/Urigo/accounter-fullstack/pull/5521) [`af13e61`](https://github.com/Urigo/accounter-fullstack/commit/af13e61944d6cfadb37ca12a1742aa2b1dbc1dae) Thanks [@Urigo](https://github.com/Urigo)! - Isracard and Amex accept statements of any year. The schema only allowed 2010–2026, so the January
  2027 statement, which lists December's purchases, failed validation. scraper-app now reports a month
  that fails validation or comes back empty as a month error, instead of skipping it without a word.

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

- [#5359](https://github.com/Urigo/accounter-fullstack/pull/5359) [`7f50b6d`](https://github.com/Urigo/accounter-fullstack/commit/7f50b6d26955383f3745cf76c0754d42f62936c7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Otsar Hahayal scraper now follows the `headless` and `userAgent` settings passed to `init()`,
  like the other scrapers do; the user agent is applied to its browser context. Callers of `init()`
  that don't set `headless` on `otsarHahayal` now get a headless browser by default instead of a
  visible one. Set `headless` on `init()`: the `headless` option on `otsarHahayal` is deprecated. If
  startup or login fails, `otsarHahayal` now closes its context and clears its 5-minute timer. The
  scraper app no longer repeats `headless` in the Otsar Hahayal options, and closes the browser when
  Otsar Hahayal login fails.

- [#6171](https://github.com/Urigo/accounter-fullstack/pull/6171) [`9d3a323`](https://github.com/Urigo/accounter-fullstack/commit/9d3a323a577c02316a4d3ea71ff99e8fe59b4b03) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Otsar HaHayal: the shekel upload no longer fails when the bank sends null for a transaction's name,
  customer name or reason. They are uploaded as empty text.

- [#5522](https://github.com/Urigo/accounter-fullstack/pull/5522) [`c46ae47`](https://github.com/Urigo/accounter-fullstack/commit/c46ae47e7846a9db6eb6aa5639a2b6bdb63619e2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Otsar Hahayal credit cards: the scrape now also reads the billing month after the end of the date
  range. The bank files a deal under the month it is debited in, so deals made since the last debit
  (for example, one made on 1 December and debited on 2 January) were never fetched.

- [#5345](https://github.com/Urigo/accounter-fullstack/pull/5345) [`5ebf618`](https://github.com/Urigo/accounter-fullstack/commit/5ebf618dbd2e8a621a6ccfd7a398579064daed26) Thanks [@Urigo](https://github.com/Urigo)! - Payoneer as a scraper-app source. `modern-poalim-scraper` gets a Playwright `payoneer()` scraper
  that signs in to the Payoneer web app in a visible browser (the email and password are filled in;
  the person enters the verification code), takes the credential the app's own API calls carry, and
  reads the activity list, each item's details and the app's description texts from that API.
  scraper-app adds a Payoneer source (Config → Credentials), discovers the Payoneer account for
  approval, and uploads completed activity through `uploadPayoneerTransactions`. The root
  `yarn payoneer:import` script and its codegen and CI wiring are removed.

- [#5478](https://github.com/Urigo/accounter-fullstack/pull/5478) [`99ed948`](https://github.com/Urigo/accounter-fullstack/commit/99ed9488372a2e988aec33564c5d20a99bd26f08) Thanks [@Urigo](https://github.com/Urigo)! - The Poalim foreign currency statement is requested for at most the last 12 months. The bank serves
  nothing older, and a request that reached further back came back empty for every currency, so any
  scrape longer than 12 months (including the default "last 12 months", which asks for 13 calendar
  months) read no foreign currency transactions at all. A longer run now says which part was not read.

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

- [#4687](https://github.com/Urigo/accounter-fullstack/pull/4687) [`36a4755`](https://github.com/Urigo/accounter-fullstack/commit/36a47555bc9264bd2ff27e345b531810d9ad3aee) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Poalim securities transactions with the `איחוד/הפחתת הון` (consolidation / capital reduction)
  payment type no longer fail schema validation. The value is accepted by the scraper schemas and
  exposed in GraphQL as the new `SecurityPaymentType.CONSOLIDATION_OR_CAPITAL_REDUCTION` member.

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

- [#5578](https://github.com/Urigo/accounter-fullstack/pull/5578) [`33447ae`](https://github.com/Urigo/accounter-fullstack/commit/33447ae5991a9b6a0fbd4905ba7403f2a1575c28) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A card scrape that ends early still counts the months it already stored. Isracard, Amex, Cal and
  Discount upload each month while the next is read, so when an upload fails, the scrape fails or an
  account blocks it, the months before are already in Accounter: the task and the run's totals now
  show them, where they showed none.

- [#5399](https://github.com/Urigo/accounter-fullstack/pull/5399) [`e761c4e`](https://github.com/Urigo/accounter-fullstack/commit/e761c4e3ba4bee1092aa2e34194e4c600012ce5b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Rename the `dev:server` script to `scraper:dev`, matching `client:dev` and `server:dev`, so the app
  starts from the repo root with `yarn scraper:dev`.

- [#5407](https://github.com/Urigo/accounter-fullstack/pull/5407) [`f88aa36`](https://github.com/Urigo/accounter-fullstack/commit/f88aa36c50e365718e59f22a7224b55f4c391835) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `dev:server` now builds the UI before it starts and rebuilds it on every change. It used to serve
  whatever `dist/ui` the last full build left, so after switching branches or changing the UI the page
  could show an old UI.

- [#5475](https://github.com/Urigo/accounter-fullstack/pull/5475) [`397cfe9`](https://github.com/Urigo/accounter-fullstack/commit/397cfe974d989750802033c40b75197bc8917e69) Thanks [@Urigo](https://github.com/Urigo)! - A Poalim account with no foreign transfer orders now shows its Transfers step as done (0 new)
  instead of spinning after the run has finished. The warnings of a run are also listed in full
  under the accounts table, still visible when it is collapsed, instead of only in the ⚠ tooltip.

- [#4989](https://github.com/Urigo/accounter-fullstack/pull/4989) [`e12aef5`](https://github.com/Urigo/accounter-fullstack/commit/e12aef5f274c5d86725f88006c6dc35961a70f7a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - README: documents every environment variable the app reads (`PORT`, plus `DEBUG` (`pw:api` /
  `pw:protocol`) for Playwright), notes that the app loads no `.env` file and that no secret belongs
  in a `VITE_` variable, and fixes the workspace name in the commands (`@accounter/scraper-app`), the
  production run path (`dist/server/index.js`) and the required Node.js version.

- [#5478](https://github.com/Urigo/accounter-fullstack/pull/5478) [`99ed948`](https://github.com/Urigo/accounter-fullstack/commit/99ed9488372a2e988aec33564c5d20a99bd26f08) Thanks [@Urigo](https://github.com/Urigo)! - The Poalim scrape logs how many foreign currency transactions the bank returned for each account and
  currency, and shows a warning on the account when the statement came back empty or missing, instead
  of reporting it as nothing to upload.

- [#4756](https://github.com/Urigo/accounter-fullstack/pull/4756) [`a6feedd`](https://github.com/Urigo/accounter-fullstack/commit/a6feeddb2a945af472fe9c56a9bd3ae8516fc11f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Round the scraped JPY exchange rate (converted from BOI's per-100-units quote) to the DB column's
  6-decimal precision, so floating-point noise (e.g. `0.018734999999999998`) no longer shows up as
  changed currency-rate rows.

- [#5598](https://github.com/Urigo/accounter-fullstack/pull/5598) [`9526045`](https://github.com/Urigo/accounter-fullstack/commit/9526045351b2ac9e6f6bdfacb167c20b7a84c031) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Leumi: the shekel account is read a month at a time. Asked for a long range at once, Leumi returned
  only about its last three months and said nothing of the rest. The foreign-currency page, which
  serves about two years, now warns on the account when it starts later than asked.
  
  The Run screen's "Last N months" starts from the default in Settings and is no longer capped at 24.
  Each source reads as far back as its bank serves instead (Leumi and Max: 36 months), and its task
  says from which date it read.

- [#5550](https://github.com/Urigo/accounter-fullstack/pull/5550) [`b3b5d8b`](https://github.com/Urigo/accounter-fullstack/commit/b3b5d8b9f7fc6f435f11a948c92f5507312fab79) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Poalim: a change in the bank's responses no longer fails the whole scrape. A response whose shape
  changed still uploads, and the account's step shows a warning listing every change the scraper
  detected. A response the scraper could not read is skipped for that account: its warning says plainly
  that it was NOT uploaded and why, the step ends, and the rest of the scrape goes on. Nothing records
  how far a scrape got, so the next scrape fetches the skipped range again.
  
  This covers:
  
  - the account list: its warning goes on each account's ILS step. An account the scraper could not
    read is left out, named by its index in the bank's list only, and NOT scraped; the others are. A
    list with no usable account still fails the scrape;
  - the ILS and foreign statements; a foreign statement the bank returned no content for is NOT
    uploaded, and says so;
  - SWIFT transfers: transfer details whose shape changed still upload, and a transfer whose details
    could not be read skips the account's whole SWIFT list;
  - transfer orders and saved beneficiaries: order details that could not be read upload without
    them, as before;
  - deposits tax events, which used to fail the whole scrape;
  - securities transactions, which now upload when only their shape changed (they were skipped).
  
  A field the server overwrites on a row it already has must be in the response, even if null: a
  field the bank renamed makes the data unusable, so it is NOT uploaded rather than null what is
  stored. The same goes for an executions or tax events list that was renamed: it is not read as an
  empty one.
  
  Every step ends, with a 0/0 done event when nothing uploads, also when there is no warning. A
  payload the upload check refuses is a NOT-uploaded warning for its step, never a failed scrape. So is
  a fetch that fails, for every step: the ILS, foreign and SWIFT statements and a SWIFT transfer's
  details included (an error page that is not JSON used to fail the whole scrape, for every account).
  Only a browser that is gone still stops the scrape.
  
  The Poalim payload checks before upload are copies of the scraper's core schemas, and a test runs
  the same fixtures through both. The securities transactions check no longer enforces the bank's
  closed sets and cross-field rules (the scraper reports those); it still requires full timestamps on
  real calendar days and a complete payment block.

- [#5365](https://github.com/Urigo/accounter-fullstack/pull/5365) [`679e416`](https://github.com/Urigo/accounter-fullstack/commit/679e416b43afa8c1ffca62011deb71e70bc7b204) Thanks [@Urigo](https://github.com/Urigo)! - The Payoneer source's browser profile folder must now be a full path (`~/` is expanded) outside
  the app's own code checkout. A path without its leading `/` used to be created inside the folder
  the app runs from, putting the unencrypted Payoneer session inside the git working tree. The run
  refuses such a folder saved earlier, emptying the field now clears it, and the Config screen shows
  the server's reason when it refuses a source.

- [#5560](https://github.com/Urigo/accounter-fullstack/pull/5560) [`156c32b`](https://github.com/Urigo/accounter-fullstack/commit/156c32bceb5ddd30d41522e162babd8a408c7e6d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Poalim: securities info and securities transactions no longer fail the scrape. A securities info
  response whose shape changed in a field the upload does not use still uploads, and the account's
  securities info step shows a warning listing every change the scraper detected. A response with no
  usable data, a securities transactions response that failed validation, and a fetch that throws (a
  network failure, a mytrade session that would not start) are skipped with a warning saying what
  was not uploaded; the step ends with nothing inserted, and the account's bank transactions and
  other data upload as usual. The securities transactions step also ends when the range had no
  executions. Only a browser that is gone (closed, or its page or context closed) still fails the
  scrape, as it would fail every later step anyway.

- [#5400](https://github.com/Urigo/accounter-fullstack/pull/5400) [`5f6f2ad`](https://github.com/Urigo/accounter-fullstack/commit/5f6f2ad616ba9c7900ca75ee094c4c5148811fe8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Accounts ignored in the Accounts tab are skipped for every source. Before, only Otsar HaHayal, Leumi
  and Payoneer skipped them: Poalim read and uploaded an ignored account anyway (so an ignored
  account whose data failed validation failed the run), and Isracard, Amex, Cal, Max and Discount
  uploaded its transactions. Poalim now doesn't read an ignored account at all; the card sources,
  which read every card in one call, drop an ignored card's transactions before uploading.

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

- [#5410](https://github.com/Urigo/accounter-fullstack/pull/5410) [`0104078`](https://github.com/Urigo/accounter-fullstack/commit/0104078e6727781a69415c26a8b206f7e8c6b910) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fixes found reviewing the accounts set-up work:
  
  - Opening an older vault no longer re-enables an account its source's "ignored" list excluded. An
    ignored list now wins over an account the Accounts tab had accepted, as the old filter dropped it
    either way. A Poalim account or branch the list ignored, but that the Accounts tab doesn't know
    yet, stays ignored: it takes that status when Poalim first lists the account. Isracard and Amex
    list entries that aren't four digits, which could never match a card, are dropped.
  - Closing the app's window mid-run no longer leaves a later task paused for 15 minutes (and new
    runs refused as "already in progress"): a task that reaches the accounts check after the window
    is gone ends at once.
  - An Isracard or Amex month with a card index that has no card number uploads again, as before:
    that index is dropped instead of failing the month.
  - A Cal card ignored in the Accounts tab is no longer signed in to and read.
  - A Leumi run that uploads some accounts and is refused for others counts what it uploaded in the
    run's totals and history.
  - An account refused at two branches is listed twice, once per branch.
  - Leumi cards, Otsar HaHayal foreign sub-accounts and cards, and Payoneer show a skipped account as
    ignored on the task row.
  - An Accounter web app address with a query or fragment keeps its sub-path in links, and typing the
    saved address back in clears an earlier error.

- [#5813](https://github.com/Urigo/accounter-fullstack/pull/5813) [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235) Thanks [@Urigo](https://github.com/Urigo)! - Build with TypeScript 7.1 (`tsc` 7.1.2). The emitted JavaScript is unchanged apart from where a few
  comments land; declaration files differ only in union member order and quote style.
- Updated dependencies [[`9c833a1`](https://github.com/Urigo/accounter-fullstack/commit/9c833a1af7a27d9aa0677e8db3648f061ea98439), [`a4121e9`](https://github.com/Urigo/accounter-fullstack/commit/a4121e9614f49dfe7a023f1f65d9e6a13dc0ecac), [`0cec65f`](https://github.com/Urigo/accounter-fullstack/commit/0cec65f89583a24fd86ff49c884b555a51e6866a), [`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d), [`8a9c5be`](https://github.com/Urigo/accounter-fullstack/commit/8a9c5be6042af604d8ca8058aa1a0b0965579cfc), [`35a00dd`](https://github.com/Urigo/accounter-fullstack/commit/35a00dd2b79ef43c684be0dcb74fb8a80b88320e), [`6a5f5b6`](https://github.com/Urigo/accounter-fullstack/commit/6a5f5b68ac675498cc3164ffc960d20c5524623c), [`d4f979f`](https://github.com/Urigo/accounter-fullstack/commit/d4f979ff3ea72e7508db7801d3e74d9dccb6bbf9), [`b13ce9c`](https://github.com/Urigo/accounter-fullstack/commit/b13ce9c11b690909367418625e2307421bae54f2), [`593ec81`](https://github.com/Urigo/accounter-fullstack/commit/593ec810870358bee0d9d0b5806e03bd32ee735b), [`f92ab61`](https://github.com/Urigo/accounter-fullstack/commit/f92ab612b56409ed71d733e888b62838b5300fbf), [`793503f`](https://github.com/Urigo/accounter-fullstack/commit/793503fb68471a79873c86f572509f783230935f), [`5e77e66`](https://github.com/Urigo/accounter-fullstack/commit/5e77e66344233868d7db934346ef4f91bd67197b), [`9d897fe`](https://github.com/Urigo/accounter-fullstack/commit/9d897feca750ae4c9d3a44ea065a7fe38a977b0d), [`f905c6c`](https://github.com/Urigo/accounter-fullstack/commit/f905c6c51511a7092a5d1cc1ee42bcf1a9ba6673), [`3c5bd29`](https://github.com/Urigo/accounter-fullstack/commit/3c5bd29c2e306f5b6da18056c5894fb669a70b2e), [`d215099`](https://github.com/Urigo/accounter-fullstack/commit/d215099354861e9f98ffafa704379a36508690d5), [`602e4af`](https://github.com/Urigo/accounter-fullstack/commit/602e4af6640dad5ff0d2e56ab7e38669db440cb8), [`eae42de`](https://github.com/Urigo/accounter-fullstack/commit/eae42de930fa83503321b4249e3de71e9ef7824f), [`bc48bf2`](https://github.com/Urigo/accounter-fullstack/commit/bc48bf2c96e304e545707525904f17a0673785d0), [`754a9aa`](https://github.com/Urigo/accounter-fullstack/commit/754a9aa5d61aa6c280cbb69c1ec4828cab55e5f9), [`baf12c2`](https://github.com/Urigo/accounter-fullstack/commit/baf12c2a6014ebae59ed1d92304098c44d2ea065), [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13), [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13), [`1a60ad0`](https://github.com/Urigo/accounter-fullstack/commit/1a60ad076d08daf28dfb435687ef6628d4d86727), [`cdd1232`](https://github.com/Urigo/accounter-fullstack/commit/cdd12320674486169b7b8fd6cda4a63a8cd2df6a), [`754a9aa`](https://github.com/Urigo/accounter-fullstack/commit/754a9aa5d61aa6c280cbb69c1ec4828cab55e5f9), [`280ab9f`](https://github.com/Urigo/accounter-fullstack/commit/280ab9fecb0af61edb12d92a54b4d52a59f06faf), [`53ebb1b`](https://github.com/Urigo/accounter-fullstack/commit/53ebb1ba263ebc7449cbca6d16d5628bb2d89d24), [`af13e61`](https://github.com/Urigo/accounter-fullstack/commit/af13e61944d6cfadb37ca12a1742aa2b1dbc1dae), [`62c7e7f`](https://github.com/Urigo/accounter-fullstack/commit/62c7e7fd83b1a55f8c5d57c7875b515d06f9457e), [`d79d844`](https://github.com/Urigo/accounter-fullstack/commit/d79d844fb066e62f9a78a2c70f71a2520e74844c), [`1c4cf9f`](https://github.com/Urigo/accounter-fullstack/commit/1c4cf9f52f0a0974e251020b6ef93051e02317b1), [`ad16307`](https://github.com/Urigo/accounter-fullstack/commit/ad1630772259c5dc2f1b000cd3bd1e56a9566a47), [`2b8c3ba`](https://github.com/Urigo/accounter-fullstack/commit/2b8c3ba04115e2e208d2791cefa2c0d73741c895), [`f66a008`](https://github.com/Urigo/accounter-fullstack/commit/f66a0085a05a8afa32bc6707da70f44c5c7e2196), [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13), [`712bfd3`](https://github.com/Urigo/accounter-fullstack/commit/712bfd39bf0910b7e28c29e64e1c14ea6055ada8), [`7f50b6d`](https://github.com/Urigo/accounter-fullstack/commit/7f50b6d26955383f3745cf76c0754d42f62936c7), [`9d3a323`](https://github.com/Urigo/accounter-fullstack/commit/9d3a323a577c02316a4d3ea71ff99e8fe59b4b03), [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13), [`5ebf618`](https://github.com/Urigo/accounter-fullstack/commit/5ebf618dbd2e8a621a6ccfd7a398579064daed26), [`77fa58b`](https://github.com/Urigo/accounter-fullstack/commit/77fa58b9c02b8f5af8cc8dfe88a2a76c55777cf3), [`65e5393`](https://github.com/Urigo/accounter-fullstack/commit/65e5393728d8e9d838fc9b2e87b18c0d20953e66), [`b9bcea7`](https://github.com/Urigo/accounter-fullstack/commit/b9bcea7769337d66b3f141b5eb714e517e3fae82), [`587ff43`](https://github.com/Urigo/accounter-fullstack/commit/587ff4387a6a964235c14b1779b3126821d992cc), [`40f7c5e`](https://github.com/Urigo/accounter-fullstack/commit/40f7c5e30c0b510e95652c60d3a7e78c461f2524), [`2a7724b`](https://github.com/Urigo/accounter-fullstack/commit/2a7724b454619ceaca4bfa0aa0e7882d4ef70e9f), [`4cbb532`](https://github.com/Urigo/accounter-fullstack/commit/4cbb532744910df4e565784d95b57a6bdc4b865b), [`5a01eeb`](https://github.com/Urigo/accounter-fullstack/commit/5a01eeb8930b2f992621683f0d1c3d40eb843bfd), [`0c27685`](https://github.com/Urigo/accounter-fullstack/commit/0c27685c5ca860c4da8636f46a721ccbf66f711f), [`99ed948`](https://github.com/Urigo/accounter-fullstack/commit/99ed9488372a2e988aec33564c5d20a99bd26f08), [`8a3e8b5`](https://github.com/Urigo/accounter-fullstack/commit/8a3e8b555bc5a265c7619cbb97dd00d5c698a3e6), [`7a4c8f6`](https://github.com/Urigo/accounter-fullstack/commit/7a4c8f658fe816f0045733c53379475e92630c0a), [`b3b5d8b`](https://github.com/Urigo/accounter-fullstack/commit/b3b5d8b9f7fc6f435f11a948c92f5507312fab79), [`825a129`](https://github.com/Urigo/accounter-fullstack/commit/825a129469a1c9aeccb4d8c45cd16013560e0fd2), [`3a972cd`](https://github.com/Urigo/accounter-fullstack/commit/3a972cd11b605b85ad49e2774305bcebf7725fed), [`36a4755`](https://github.com/Urigo/accounter-fullstack/commit/36a47555bc9264bd2ff27e345b531810d9ad3aee), [`9c6f15b`](https://github.com/Urigo/accounter-fullstack/commit/9c6f15be3362236901c45915d7bb0706aa22cdff), [`156c32b`](https://github.com/Urigo/accounter-fullstack/commit/156c32bceb5ddd30d41522e162babd8a408c7e6d), [`383451a`](https://github.com/Urigo/accounter-fullstack/commit/383451a05d91720b914a1f826b3c88f051b776d8), [`9b6095e`](https://github.com/Urigo/accounter-fullstack/commit/9b6095e7856da6401bb9df333e4a055ea052eee5), [`62c7e7f`](https://github.com/Urigo/accounter-fullstack/commit/62c7e7fd83b1a55f8c5d57c7875b515d06f9457e), [`79fc048`](https://github.com/Urigo/accounter-fullstack/commit/79fc0480cafeddbd9a0e7dd6d2f3e9611fabdc23), [`8311238`](https://github.com/Urigo/accounter-fullstack/commit/831123843b0f80691702e29390f8bfd664e069db), [`5ccb40d`](https://github.com/Urigo/accounter-fullstack/commit/5ccb40d67e4cb6e2ccd5cb68615276b7809791bd), [`702a3ab`](https://github.com/Urigo/accounter-fullstack/commit/702a3abb2b5fb873567325919cba89043aeed4c4), [`b341b65`](https://github.com/Urigo/accounter-fullstack/commit/b341b651f8e243443e2b5c7e01920424654ea003), [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235)]:
  - @accounter/modern-poalim-scraper@0.12.0

## 0.0.3

### Patch Changes

- [#3792](https://github.com/Urigo/accounter-fullstack/pull/3792) [`1a8e0ea`](https://github.com/Urigo/accounter-fullstack/commit/1a8e0eaee582464aa9ec79b71c8aadd618fc5a15) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.9.0` ↗︎](https://www.npmjs.com/package/fastify/v/5.9.0) (from `5.8.5`, in `dependencies`)

- [#3836](https://github.com/Urigo/accounter-fullstack/pull/3836) [`059b638`](https://github.com/Urigo/accounter-fullstack/commit/059b638702116701a5a0062a7ac3a58a28eeb004) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`fastify@5.10.0` ↗︎](https://www.npmjs.com/package/fastify/v/5.10.0) (from `5.9.0`, in `dependencies`)

- [#3842](https://github.com/Urigo/accounter-fullstack/pull/3842) [`f19c49c`](https://github.com/Urigo/accounter-fullstack/commit/f19c49cccfb84b5cd3b8b0455f241ef325b9facb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.10.0` ↗︎](https://www.npmjs.com/package/fastify/v/5.10.0) (from `5.9.0`, in `dependencies`)

- [#3871](https://github.com/Urigo/accounter-fullstack/pull/3871) [`8a38200`](https://github.com/Urigo/accounter-fullstack/commit/8a38200368a8e0e9a80a325e3bb878f99a26c38d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`msw@2.15.0` ↗︎](https://www.npmjs.com/package/msw/v/2.15.0) (from `2.14.6`, in `dependencies`)

- [#3873](https://github.com/Urigo/accounter-fullstack/pull/3873) [`246b1e4`](https://github.com/Urigo/accounter-fullstack/commit/246b1e4d41a6424c4b9f251ff0b8cf36c774ab30) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@9.3.0` ↗︎](https://www.npmjs.com/package/@fastify/static/v/9.3.0) (from `9.1.3`, in `dependencies`)
    - Updated dependency [`fast-xml-parser@5.10.0` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.10.0) (from `5.9.3`, in `dependencies`)
    - Updated dependency [`msw@2.15.0` ↗︎](https://www.npmjs.com/package/msw/v/2.15.0) (from `2.14.6`, in `dependencies`)

- [#3881](https://github.com/Urigo/accounter-fullstack/pull/3881) [`9556c7e`](https://github.com/Urigo/accounter-fullstack/commit/9556c7ed91f83629c76e6c502826aff948850354) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@9.3.0` ↗︎](https://www.npmjs.com/package/@fastify/static/v/9.3.0) (from `9.1.3`, in `dependencies`)

- [#3882](https://github.com/Urigo/accounter-fullstack/pull/3882) [`f9f80c8`](https://github.com/Urigo/accounter-fullstack/commit/f9f80c84fce8fbe32e58bd24e4ab0ae858e8fc46) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/websocket@11.3.0` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.0) (from `11.2.0`, in `dependencies`)

- [#3911](https://github.com/Urigo/accounter-fullstack/pull/3911) [`6c3406e`](https://github.com/Urigo/accounter-fullstack/commit/6c3406e6a5a8bd91f76f3b971db33f4a526de582) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fast-xml-parser@5.10.0` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.10.0) (from `5.9.3`, in `dependencies`)

- [#3912](https://github.com/Urigo/accounter-fullstack/pull/3912) [`494b8f8`](https://github.com/Urigo/accounter-fullstack/commit/494b8f87ffce00b37e1ebed571fb1026317a007f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.0` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.0) (from `9.3.0`, in `dependencies`)

- [#3923](https://github.com/Urigo/accounter-fullstack/pull/3923) [`9ee7ab8`](https://github.com/Urigo/accounter-fullstack/commit/9ee7ab89299fe08b12a5ac639dc84dfd25a390c7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/websocket@11.3.0` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.0) (from `11.2.0`, in `dependencies`)

- [#3925](https://github.com/Urigo/accounter-fullstack/pull/3925) [`547e405`](https://github.com/Urigo/accounter-fullstack/commit/547e40567b02e0e16a7f6d3cfdbf12fe5ae819b6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/websocket@11.3.0` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.0) (from `11.2.0`, in `dependencies`)

- [#3927](https://github.com/Urigo/accounter-fullstack/pull/3927) [`485dae7`](https://github.com/Urigo/accounter-fullstack/commit/485dae7f363133e7c794bb2a6ae50fe50fef2b9f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/websocket@11.3.0` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.0) (from `11.2.0`, in `dependencies`)

- [#3936](https://github.com/Urigo/accounter-fullstack/pull/3936) [`5b2ffbb`](https://github.com/Urigo/accounter-fullstack/commit/5b2ffbbec76719fb0b6cd17dbe535755a830287d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`ws@8.21.1` ↗︎](https://www.npmjs.com/package/ws/v/8.21.1) (from `8.21.0`, in `dependencies`)

- [#3938](https://github.com/Urigo/accounter-fullstack/pull/3938) [`2a0c041`](https://github.com/Urigo/accounter-fullstack/commit/2a0c041b0dc6104039304598f932e7990e84c2c0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.0` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.0) (from `9.3.0`, in `dependencies`)

- [#3939](https://github.com/Urigo/accounter-fullstack/pull/3939) [`aed9832`](https://github.com/Urigo/accounter-fullstack/commit/aed98323f04b757d0ad3d5b2b3b67280a1db61dc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.0` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.0) (from `9.3.0`, in `dependencies`)

- [#3942](https://github.com/Urigo/accounter-fullstack/pull/3942) [`57c9258`](https://github.com/Urigo/accounter-fullstack/commit/57c92581f2359697b84278ab40c56c9b0aa710f6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.0` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.0) (from `9.3.0`, in `dependencies`)

- [#3955](https://github.com/Urigo/accounter-fullstack/pull/3955) [`bdcc700`](https://github.com/Urigo/accounter-fullstack/commit/bdcc7001ddaa78524310952919ebf30d331447eb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fast-xml-parser@5.10.1` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.10.1) (from `5.10.0`, in `dependencies`)

- [#3964](https://github.com/Urigo/accounter-fullstack/pull/3964) [`49cd281`](https://github.com/Urigo/accounter-fullstack/commit/49cd281e9aa63832cd1eda409472d6074ad83ba4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`fast-xml-parser@5.10.1` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.10.1) (from `5.10.0`, in `dependencies`)

- [#4041](https://github.com/Urigo/accounter-fullstack/pull/4041) [`8b56b46`](https://github.com/Urigo/accounter-fullstack/commit/8b56b468e08154e0a496595c5c4a6b283bfb9bbb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.2` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.2) (from `10.1.0`, in `dependencies`)

- [#4042](https://github.com/Urigo/accounter-fullstack/pull/4042) [`a71f169`](https://github.com/Urigo/accounter-fullstack/commit/a71f16930752deda421e7a8cd280e2ba1c42a79f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react@19.2.8` ↗︎](https://www.npmjs.com/package/react/v/19.2.8) (from `19.2.7`, in `dependencies`)
    - Updated dependency [`react-dom@19.2.8` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.8) (from `19.2.7`, in `dependencies`)

- [#4057](https://github.com/Urigo/accounter-fullstack/pull/4057) [`9d7b4ff`](https://github.com/Urigo/accounter-fullstack/commit/9d7b4ff93bcbd19146aca8a6957625632ad1a53d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.11.0` ↗︎](https://www.npmjs.com/package/fastify/v/5.11.0) (from `5.10.0`, in `dependencies`)

- [#4072](https://github.com/Urigo/accounter-fullstack/pull/4072) [`9b0e91f`](https://github.com/Urigo/accounter-fullstack/commit/9b0e91ffa7916c70ad9ce769153ba6fd71186478) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.11.0` ↗︎](https://www.npmjs.com/package/fastify/v/5.11.0) (from `5.10.0`, in `dependencies`)

- [#4101](https://github.com/Urigo/accounter-fullstack/pull/4101) [`0e724c3`](https://github.com/Urigo/accounter-fullstack/commit/0e724c318b801b9ec616732cc1391da8915946c6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.11.2` ↗︎](https://www.npmjs.com/package/fastify/v/5.11.2) (from `5.11.0`, in `dependencies`)

- [#4120](https://github.com/Urigo/accounter-fullstack/pull/4120) [`73316d3`](https://github.com/Urigo/accounter-fullstack/commit/73316d3a7704b22a493d5357097a283baf3567ea) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.3` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.3) (from `10.1.2`, in `dependencies`)
    - Updated dependency [`ws@8.21.2` ↗︎](https://www.npmjs.com/package/ws/v/8.21.2) (from `8.21.1`, in `dependencies`)

- [#4121](https://github.com/Urigo/accounter-fullstack/pull/4121) [`b28d745`](https://github.com/Urigo/accounter-fullstack/commit/b28d745456f135d952437ca5ad7056f6188aae33) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`fastify@5.11.2` ↗︎](https://www.npmjs.com/package/fastify/v/5.11.2) (from `5.11.0`, in `dependencies`)

- [#4131](https://github.com/Urigo/accounter-fullstack/pull/4131) [`4cdb553`](https://github.com/Urigo/accounter-fullstack/commit/4cdb553058e07928815b9fedfd1ff7fb86e6e702) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`ws@8.21.2` ↗︎](https://www.npmjs.com/package/ws/v/8.21.2) (from `8.21.1`, in `dependencies`)

- [#4146](https://github.com/Urigo/accounter-fullstack/pull/4146) [`4b3cddc`](https://github.com/Urigo/accounter-fullstack/commit/4b3cddc633e8bcd1e4bf352623b8d59ecf0971e5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.3` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.3) (from `10.1.2`, in `dependencies`)

- [#4149](https://github.com/Urigo/accounter-fullstack/pull/4149) [`40e131e`](https://github.com/Urigo/accounter-fullstack/commit/40e131ea47520879f220c4c7bec2f0b58a52d729) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.11.3` ↗︎](https://www.npmjs.com/package/fastify/v/5.11.3) (from `5.11.2`, in `dependencies`)
    - Updated dependency [`ws@8.21.3` ↗︎](https://www.npmjs.com/package/ws/v/8.21.3) (from `8.21.2`, in `dependencies`)

- [#4206](https://github.com/Urigo/accounter-fullstack/pull/4206) [`8c0814b`](https://github.com/Urigo/accounter-fullstack/commit/8c0814b5d871eb348484effdce6c2fe38b3fbd6d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.12.0` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.0) (from `5.11.3`, in `dependencies`)

- [#4209](https://github.com/Urigo/accounter-fullstack/pull/4209) [`34d4c12`](https://github.com/Urigo/accounter-fullstack/commit/34d4c126f017b92d02b56de4b473f3075baa1996) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`fastify@5.12.0` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.0) (from `5.11.3`, in `dependencies`)

- [#4222](https://github.com/Urigo/accounter-fullstack/pull/4222) [`245ae73`](https://github.com/Urigo/accounter-fullstack/commit/245ae739ec296cf01f975c7734f2821616f7c409) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fast-xml-parser@5.11.0` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.11.0) (from `5.10.1`, in `dependencies`)

- [#4224](https://github.com/Urigo/accounter-fullstack/pull/4224) [`5566b76`](https://github.com/Urigo/accounter-fullstack/commit/5566b76657adf61b6306a24708d9fead83618ccd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.12.1` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.1) (from `5.12.0`, in `dependencies`)

- [#4253](https://github.com/Urigo/accounter-fullstack/pull/4253) [`223a6f6`](https://github.com/Urigo/accounter-fullstack/commit/223a6f6ee9c10ff5fd1bd514d0bed0fb5d3a78c5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`fast-xml-parser@5.11.0` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.11.0) (from `5.10.1`, in `dependencies`)

- [#4289](https://github.com/Urigo/accounter-fullstack/pull/4289) [`4e0a883`](https://github.com/Urigo/accounter-fullstack/commit/4e0a88388b7a4cec23636473010dcb4a54672800) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`fastify@5.12.1` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.1) (from `5.12.0`, in `dependencies`)

- [#4314](https://github.com/Urigo/accounter-fullstack/pull/4314) [`af3d19b`](https://github.com/Urigo/accounter-fullstack/commit/af3d19b71a9a3ef20c5753738ec16871223b74a9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.5.1` ↗︎](https://www.npmjs.com/package/zod/v/4.5.1) (from `4.4.3`, in `dependencies`)

- [#4324](https://github.com/Urigo/accounter-fullstack/pull/4324) [`03ad844`](https://github.com/Urigo/accounter-fullstack/commit/03ad844f400281551dda48dc8ff563083b00cceb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fast-xml-parser@5.11.1` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.11.1) (from `5.11.0`, in `dependencies`)
    - Updated dependency [`zod@4.5.4` ↗︎](https://www.npmjs.com/package/zod/v/4.5.4) (from `4.5.1`, in `dependencies`)

- [#4375](https://github.com/Urigo/accounter-fullstack/pull/4375) [`3650111`](https://github.com/Urigo/accounter-fullstack/commit/36501110521467d9485214011a9cfa53aad6e6fd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.12.3` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.3) (from `5.12.1`, in `dependencies`)

- [#4420](https://github.com/Urigo/accounter-fullstack/pull/4420) [`4afbdb9`](https://github.com/Urigo/accounter-fullstack/commit/4afbdb9617b5cb93baa3006c82e9cfad538e8541) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`fastify@5.12.3` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.3) (from `5.12.1`, in `dependencies`)

- [#4426](https://github.com/Urigo/accounter-fullstack/pull/4426) [`00b059f`](https://github.com/Urigo/accounter-fullstack/commit/00b059f5f06bc2b0e07cf18b7954b9c04b417f19) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4427](https://github.com/Urigo/accounter-fullstack/pull/4427) [`64890c1`](https://github.com/Urigo/accounter-fullstack/commit/64890c122c16e66bca3ad8508ff05c893d03427f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react@19.3.0` ↗︎](https://www.npmjs.com/package/react/v/19.3.0) (from `19.2.8`, in `dependencies`)
    - Updated dependency [`react-dom@19.3.0` ↗︎](https://www.npmjs.com/package/react-dom/v/19.3.0) (from `19.2.8`, in `dependencies`)

- [#4439](https://github.com/Urigo/accounter-fullstack/pull/4439) [`c515d1f`](https://github.com/Urigo/accounter-fullstack/commit/c515d1fb3ea5e8ce2da20160887543bdcd92c97d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`react@19.3.0` ↗︎](https://www.npmjs.com/package/react/v/19.3.0) (from `19.2.8`, in `dependencies`)
    - Updated dependency [`react-dom@19.3.0` ↗︎](https://www.npmjs.com/package/react-dom/v/19.3.0) (from `19.2.8`, in `dependencies`)

- [#4455](https://github.com/Urigo/accounter-fullstack/pull/4455) [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4464](https://github.com/Urigo/accounter-fullstack/pull/4464) [`c3de6f7`](https://github.com/Urigo/accounter-fullstack/commit/c3de6f768605d7b69b8e2ea84b170d7f726ce3de) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`fastify@5.12.4` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.4) (from `5.12.3`, in `dependencies`)

- [#4467](https://github.com/Urigo/accounter-fullstack/pull/4467) [`95a88a5`](https://github.com/Urigo/accounter-fullstack/commit/95a88a5ca3c1d3f0ecf5d5662baed90a3a0a3306) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4511](https://github.com/Urigo/accounter-fullstack/pull/4511) [`9652252`](https://github.com/Urigo/accounter-fullstack/commit/9652252f58fb02b15f61591c75052f26e23a7b0f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.4` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.4) (from `10.1.3`, in `dependencies`)
    - Updated dependency [`@fastify/websocket@11.3.1` ↗︎](https://www.npmjs.com/package/@fastify/websocket/v/11.3.1) (from `11.3.0`, in `dependencies`)
    - Updated dependency [`fastify@5.12.5` ↗︎](https://www.npmjs.com/package/fastify/v/5.12.5) (from `5.12.4`, in `dependencies`)

- [#4546](https://github.com/Urigo/accounter-fullstack/pull/4546) [`1d14be2`](https://github.com/Urigo/accounter-fullstack/commit/1d14be24e6db0e7b0023d582234729f7b176eb77) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.5` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.5) (from `10.1.4`, in `dependencies`)

- [#4548](https://github.com/Urigo/accounter-fullstack/pull/4548) [`4a7eef4`](https://github.com/Urigo/accounter-fullstack/commit/4a7eef40fc3b2f30660b605769fb981fee4f4ce9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`ws@8.22.0` ↗︎](https://www.npmjs.com/package/ws/v/8.22.0) (from `8.21.3`, in `dependencies`)

- [#4552](https://github.com/Urigo/accounter-fullstack/pull/4552) [`0bae9a1`](https://github.com/Urigo/accounter-fullstack/commit/0bae9a1cf359c1140537799422655e48e5a7947e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`ws@8.22.0` ↗︎](https://www.npmjs.com/package/ws/v/8.22.0) (from `8.21.3`, in `dependencies`)

- [#4567](https://github.com/Urigo/accounter-fullstack/pull/4567) [`178871a`](https://github.com/Urigo/accounter-fullstack/commit/178871a5d6c78306057b5eb77fdf5e88176f16ae) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@fastify/static@10.1.5` ↗︎](https://www.npmjs.com/package/@fastify/static/v/10.1.5) (from `10.1.4`, in `dependencies`)

- [#4573](https://github.com/Urigo/accounter-fullstack/pull/4573) [`bfa48e8`](https://github.com/Urigo/accounter-fullstack/commit/bfa48e817a1564a250cb33774307dbf3e9c3f144) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Removed dependency [`msw@2.15.0` ↗︎](https://www.npmjs.com/package/msw/v/2.15.0) (from `dependencies`)

- [#4578](https://github.com/Urigo/accounter-fullstack/pull/4578) [`aa00f57`](https://github.com/Urigo/accounter-fullstack/commit/aa00f5741af6299f6deb54cedf9daef628bc0704) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Removed dependency [`msw@2.15.0` ↗︎](https://www.npmjs.com/package/msw/v/2.15.0) (from `dependencies`)

- [#4065](https://github.com/Urigo/accounter-fullstack/pull/4065) [`b218e17`](https://github.com/Urigo/accounter-fullstack/commit/b218e17e1f96d9e12f6c9a825dd8bba7a32f6af6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Align the MAX credit card ingestion path with what MAX actually returns.
  
  The Zod payload schema for MAX was `.loose()` and covered only a handful of fields, so the nested
  `dealData`, `merchantData` and `runtimeReference` blocks were never validated and were passed
  through to the GraphQL mutation unflattened. `max.schema.ts` now models the full transaction
  strictly, and `maxVars` flattens those nested blocks into the `MaxTransactionInput` columns the
  server expects.
  
  MAX omits large parts of `dealData` for some transaction types, so the `MaxTransactionInput` fields
  backing those columns are now nullable, and the numeric ones (`dealDataAmount`, `dealDataAmountIls`,
  `dealDataExchangeRate`, `originalAmount`, …) are typed as `Float` rather than `String`. Boolean
  fields backing `bit` columns are converted to `1`/`0` via a new `convertBooleanToBit` helper —
  previously a JS boolean was sent to a `bit` column, which Postgres rejects.
  
  Also fixes a few typing gaps in `scraper-app` that surfaced alongside this: the upload client
  derives its result types from the generated mutation types instead of a hand-maintained
  `ScraperUploadResult`, `filterPayload` handles the two `otsar-hahayal` source types instead of
  falling through, the config screen gets an explicit `CONFIGURABLE_SOURCE_TYPES` list, and the
  package's tsconfig resolves `@accounter/modern-poalim-scraper` to its build output.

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

- [#3949](https://github.com/Urigo/accounter-fullstack/pull/3949) [`36a1832`](https://github.com/Urigo/accounter-fullstack/commit/36a1832ad9da82660379109bd688c8f4e4d60d9f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Surface Poalim schema validation failures instead of silently swallowing them. The
  modern-poalim-scraper runs Zod validation internally (`validateSchema: true`) and returns
  `{ data, isValid, errors }`, setting `data` to `null` and `isValid` to `false` on a failed
  validation. `scrapePoalim` only read `data`, so a failed `getAccountsData` validation looked like
  "no accounts" and the run reported success with no data; the same silent swallow applied to the
  per-account ILS, foreign, and SWIFT requests. Each Poalim request now checks `isValid` and throws a
  descriptive error (including the validation issues), which propagates to the run runner and is
  emitted as a `task-error` so the user is notified.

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

- [#4557](https://github.com/Urigo/accounter-fullstack/pull/4557) [`569bbbf`](https://github.com/Urigo/accounter-fullstack/commit/569bbbf5e30e1a1f5cc4921eea637a85b45cc212) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Show a readable error when a scraper upload fails, instead of `Unexpected error.` followed by the
  whole request payload.
  
  A statement rejected inside an upload — a row-level security violation, a constraint, a bad value —
  reached yoga as a plain error, which its default error masking replaced with `Unexpected error.`.
  `graphql-request` then embedded the entire request, query and every transaction, in the message, so
  the scraper task row showed kilobytes of JSON (twice, via the stack trace) and nothing about the
  cause, which was only in the server log.
  
  **Server.** Every scraper upload mutation now runs through `withScraperUploadErrors`, which turns a
  Postgres error into a `GraphQLError` carrying a readable message, the failing trigger function and a
  code: `DB_PERMISSION_DENIED`, `DB_CONFLICT`, `DB_REFERENCE_MISSING`, `DB_INVALID_DATA`,
  `DB_REJECTED`, or `SERVICE_UNAVAILABLE` for a dropped connection. Postgres' own message is returned
  only for RLS/privilege and constraint violations, whose messages name schema objects only; type
  errors and trigger `RAISE EXCEPTION` messages can echo uploaded values, so those return the
  category hint instead. The raw message and the SQL statement from Postgres' `where` context stay in
  the server log, and any other error keeps its message out of the response. The
  error is built with `createGraphQLError`, the factory yoga itself uses, and never sets
  `originalError`, since yoga masks any error whose `originalError` is not a `GraphQLError`. Each failure
  is logged once as a single line; the providers' own `console.error` + rethrow blocks are removed.
  The Poalim securities uploads' missing-business-context error is now a `FORBIDDEN` `GraphQLError`,
  so its message reaches the client too.
  
  **Scraper app.** Upload failures become an `UploadError` with the server's message and supporting
  details (code, hint, table, constraint), and none of the payload. The task row shows those details
  in place of a stack trace. A rejected API key (HTTP 401/403) and an unreachable server get their own
  messages.

- [#3803](https://github.com/Urigo/accounter-fullstack/pull/3803) [`9bd0c32`](https://github.com/Urigo/accounter-fullstack/commit/9bd0c32ec5279fd98e7c41d3a17e9cd64a943dfc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Updated `amex.test.ts`, `cal.test.ts`, `discount.test.ts`, and `isracard.test.ts` to set
    `vi.setConfig({ testTimeout: 30_000 })`
  - Added explanatory comments referencing PR [#3795](https://github.com/urigo/accounter-fullstack/issues/3795) which introduced the 2-5s per-month delays in
    scrapers

- [#4246](https://github.com/Urigo/accounter-fullstack/pull/4246) [`cab8a23`](https://github.com/Urigo/accounter-fullstack/commit/cab8a238ae7683e19629179b9a4adca85fade063) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Skip Max transactions with `runtimeReference.type === 0` — these are declarations of transactions
  not received by the credit card company and are missing many required attributes, which previously
  failed payload validation and aborted the whole Max scrape.
- Updated dependencies [[`670f7cc`](https://github.com/Urigo/accounter-fullstack/commit/670f7cc2bd58c04da5dd151e4878382916700a8e), [`50ca939`](https://github.com/Urigo/accounter-fullstack/commit/50ca939661d9eb5b31e134c54d12015e524fac1c), [`7a7dc71`](https://github.com/Urigo/accounter-fullstack/commit/7a7dc71ba2dc9a660f150340f2352704d571f367), [`fd69847`](https://github.com/Urigo/accounter-fullstack/commit/fd698477f09c7bbf245bcb011afc359f47521da3), [`e3f2337`](https://github.com/Urigo/accounter-fullstack/commit/e3f233710a581a48dee6e45e956170dc3c2799c3), [`568beb7`](https://github.com/Urigo/accounter-fullstack/commit/568beb7c49949f553c9e6cce54ab248123ba86b3), [`3910f54`](https://github.com/Urigo/accounter-fullstack/commit/3910f548f6da8ec4130878766853ec326df37b94), [`f899b37`](https://github.com/Urigo/accounter-fullstack/commit/f899b37a1561ef168398d122f214d9802178707d), [`73316d3`](https://github.com/Urigo/accounter-fullstack/commit/73316d3a7704b22a493d5357097a283baf3567ea), [`9571ea2`](https://github.com/Urigo/accounter-fullstack/commit/9571ea22c35a030112b2631a8a4e2c0c212098fa), [`75b5f17`](https://github.com/Urigo/accounter-fullstack/commit/75b5f17f1d642d2ac8f97d62f7e7d1cbb20cda24), [`4eb395f`](https://github.com/Urigo/accounter-fullstack/commit/4eb395fc0436adeca029f2a8bb49e0aef8f22c66), [`87e374e`](https://github.com/Urigo/accounter-fullstack/commit/87e374e340733845f3c6ff9616f2a475d390788d), [`34d4c12`](https://github.com/Urigo/accounter-fullstack/commit/34d4c126f017b92d02b56de4b473f3075baa1996), [`5566b76`](https://github.com/Urigo/accounter-fullstack/commit/5566b76657adf61b6306a24708d9fead83618ccd), [`a6291cb`](https://github.com/Urigo/accounter-fullstack/commit/a6291cbc20de9a52d0a8c4fc7cca8bd1e9f15bdf), [`223a6f6`](https://github.com/Urigo/accounter-fullstack/commit/223a6f6ee9c10ff5fd1bd514d0bed0fb5d3a78c5), [`066ed03`](https://github.com/Urigo/accounter-fullstack/commit/066ed034de845025e11a7cdfcd25b829258353c2), [`4e0a883`](https://github.com/Urigo/accounter-fullstack/commit/4e0a88388b7a4cec23636473010dcb4a54672800), [`af3d19b`](https://github.com/Urigo/accounter-fullstack/commit/af3d19b71a9a3ef20c5753738ec16871223b74a9), [`03ad844`](https://github.com/Urigo/accounter-fullstack/commit/03ad844f400281551dda48dc8ff563083b00cceb), [`b2f2bbd`](https://github.com/Urigo/accounter-fullstack/commit/b2f2bbd1424bc0b8a92e057f7a2b365ff733063a), [`c7932d8`](https://github.com/Urigo/accounter-fullstack/commit/c7932d82771f47f94a854a45ee2c7901babf839b), [`4afbdb9`](https://github.com/Urigo/accounter-fullstack/commit/4afbdb9617b5cb93baa3006c82e9cfad538e8541), [`00b059f`](https://github.com/Urigo/accounter-fullstack/commit/00b059f5f06bc2b0e07cf18b7954b9c04b417f19), [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463), [`201bf79`](https://github.com/Urigo/accounter-fullstack/commit/201bf790182e97db713dcacdf29ed6306c970046), [`95a88a5`](https://github.com/Urigo/accounter-fullstack/commit/95a88a5ca3c1d3f0ecf5d5662baed90a3a0a3306), [`0790e5c`](https://github.com/Urigo/accounter-fullstack/commit/0790e5cf945afc3cb71a954b17196c0f6cc77807), [`6dc346b`](https://github.com/Urigo/accounter-fullstack/commit/6dc346bee5790ba18dd5e3fe295f59a7a3435874), [`2addf91`](https://github.com/Urigo/accounter-fullstack/commit/2addf91beada7816dca4adaefed8a5c6a7003df8), [`5cc4eff`](https://github.com/Urigo/accounter-fullstack/commit/5cc4eff60d8ea47b0bac8a5788681de029f50fd5), [`a1fa3fd`](https://github.com/Urigo/accounter-fullstack/commit/a1fa3fdcae8a96002404e9bb9a41aa77399e2272), [`efd7a18`](https://github.com/Urigo/accounter-fullstack/commit/efd7a180122a82826276a144bc3fdca9c182ab8a), [`4eb395f`](https://github.com/Urigo/accounter-fullstack/commit/4eb395fc0436adeca029f2a8bb49e0aef8f22c66), [`bb8cc37`](https://github.com/Urigo/accounter-fullstack/commit/bb8cc3743043d2bb11595ccc8f49e6e52eccedfc), [`3c7762d`](https://github.com/Urigo/accounter-fullstack/commit/3c7762d6263cc3e16efdeeff0de63dd3b7f67653), [`9a38125`](https://github.com/Urigo/accounter-fullstack/commit/9a3812588d0ed0ebcee304122073950e9990abc8), [`c406f51`](https://github.com/Urigo/accounter-fullstack/commit/c406f5151625b26768c3764ee302ef5e1aa80c05), [`ca7f72e`](https://github.com/Urigo/accounter-fullstack/commit/ca7f72e80dc2e6ffdede9344850a3f229fbe376a)]:
  - @accounter/modern-poalim-scraper@0.11.0

## 0.0.2

### Patch Changes

- [#3454](https://github.com/Urigo/accounter-fullstack/pull/3454)
  [`0b654ef`](https://github.com/Urigo/accounter-fullstack/commit/0b654ef08495e1632ccc75942d6a1a3142924d9f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`fast-xml-parser@5.7.3` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.7.3) (from
    `5.7.2`, in `dependencies`)
  - Updated dependency [`msw@2.14.3` ↗︎](https://www.npmjs.com/package/msw/v/2.14.3) (from `2.14.2`,
    in `dependencies`)
  - Updated dependency [`react@19.2.6` ↗︎](https://www.npmjs.com/package/react/v/19.2.6) (from
    `19.2.5`, in `dependencies`)
  - Updated dependency [`react-dom@19.2.6` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.6)
    (from `19.2.5`, in `dependencies`)

- [#3465](https://github.com/Urigo/accounter-fullstack/pull/3465)
  [`89e36f3`](https://github.com/Urigo/accounter-fullstack/commit/89e36f3f76ac3a1c315bd305d55c0f1704efe8ac)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`msw@2.14.2` ↗︎](https://www.npmjs.com/package/msw/v/2.14.2) (from `2.13.6`,
    in `dependencies`)

- [#3481](https://github.com/Urigo/accounter-fullstack/pull/3481)
  [`9fcf835`](https://github.com/Urigo/accounter-fullstack/commit/9fcf8357867e437f39c33fc7c056cdb3f749a5fc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.4.3` ↗︎](https://www.npmjs.com/package/zod/v/4.4.3) (from `4.3.6`, in
    `dependencies`)

- [#3503](https://github.com/Urigo/accounter-fullstack/pull/3503)
  [`dab1752`](https://github.com/Urigo/accounter-fullstack/commit/dab17529ee68305203d59d8a195763191baea3d5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`msw@2.14.5` ↗︎](https://www.npmjs.com/package/msw/v/2.14.5) (from `2.14.3`,
    in `dependencies`)

- [#3506](https://github.com/Urigo/accounter-fullstack/pull/3506)
  [`b68dc3a`](https://github.com/Urigo/accounter-fullstack/commit/b68dc3ab5b3653de616077734ffa6ae9401d4307)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`msw@2.14.5` ↗︎](https://www.npmjs.com/package/msw/v/2.14.5) (from `2.14.3`,
    in `dependencies`)

- [#3517](https://github.com/Urigo/accounter-fullstack/pull/3517)
  [`771084b`](https://github.com/Urigo/accounter-fullstack/commit/771084ba04be2aa0cf42904ab5591534b60af680)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`msw@2.14.6` ↗︎](https://www.npmjs.com/package/msw/v/2.14.6) (from `2.14.5`,
    in `dependencies`)

- [#3524](https://github.com/Urigo/accounter-fullstack/pull/3524)
  [`dda0668`](https://github.com/Urigo/accounter-fullstack/commit/dda066884da59c5b3a1b962a1d8e1364972e965d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`fast-xml-parser@5.8.0` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.8.0) (from
    `5.7.3`, in `dependencies`)

- [#3534](https://github.com/Urigo/accounter-fullstack/pull/3534)
  [`54c0e4b`](https://github.com/Urigo/accounter-fullstack/commit/54c0e4b840e1efea5744647745a1b031cfa0f5de)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ws@8.20.1` ↗︎](https://www.npmjs.com/package/ws/v/8.20.1) (from `8.20.0`, in
    `dependencies`)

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

- [#3559](https://github.com/Urigo/accounter-fullstack/pull/3559)
  [`43b3575`](https://github.com/Urigo/accounter-fullstack/commit/43b3575f981c01e3caafc7170cb30358ed227c3b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.3.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.3.0) (from
    `4.2.1`, in `dependencies`)

- [#3561](https://github.com/Urigo/accounter-fullstack/pull/3561)
  [`4298298`](https://github.com/Urigo/accounter-fullstack/commit/429829867e1f9c70619c6a18d8bd9dee8cab1ea4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ws@8.21.0` ↗︎](https://www.npmjs.com/package/ws/v/8.21.0) (from `8.20.1`, in
    `dependencies`)

- [#3603](https://github.com/Urigo/accounter-fullstack/pull/3603)
  [`cca7787`](https://github.com/Urigo/accounter-fullstack/commit/cca778797ff2252e52bf9dcf0777e2d385ac68d3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.4.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.4.0) (from
    `4.3.0`, in `dependencies`)

- [#3613](https://github.com/Urigo/accounter-fullstack/pull/3613)
  [`7397aad`](https://github.com/Urigo/accounter-fullstack/commit/7397aad6a9bf7d120218e6a8274a539eb1e76160)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`react@19.2.7` ↗︎](https://www.npmjs.com/package/react/v/19.2.7) (from
    `19.2.6`, in `dependencies`)
  - Updated dependency [`react-dom@19.2.7` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.7)
    (from `19.2.6`, in `dependencies`)

- [#3687](https://github.com/Urigo/accounter-fullstack/pull/3687)
  [`2130c0d`](https://github.com/Urigo/accounter-fullstack/commit/2130c0d38bd8f53b16a8d95a1eb87d363d6644ab)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`fast-xml-parser@5.9.0` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.9.0) (from
    `5.8.0`, in `dependencies`)

- [#3720](https://github.com/Urigo/accounter-fullstack/pull/3720)
  [`452d0ed`](https://github.com/Urigo/accounter-fullstack/commit/452d0ede302ac26f9aad5d76afc53e72d6d99977)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`fast-xml-parser@5.9.3` ↗︎](https://www.npmjs.com/package/fast-xml-parser/v/5.9.3) (from
    `5.9.0`, in `dependencies`)

- [#3554](https://github.com/Urigo/accounter-fullstack/pull/3554)
  [`5d1b2a3`](https://github.com/Urigo/accounter-fullstack/commit/5d1b2a373dd76f12186fff325d57d80bfd286fec)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Scraper Implementation**: Added a
  comprehensive scraper for Otsar Hahayal, supporting ILS, foreign currency, and credit card
  transactions.
  - **Infrastructure Integration**: Integrated the new scraper into the existing system, including
    GraphQL mutation updates and UI configuration support.

- [#3463](https://github.com/Urigo/accounter-fullstack/pull/3463)
  [`2d320ea`](https://github.com/Urigo/accounter-fullstack/commit/2d320ea2340a57b9bac1b8f597a2a16aff61cf5b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Granular Progress Events**: Replaced
  legacy progress messages with 10 precisely-typed WebSocket events, providing real-time visibility
  into per-month and per-account scraping progress.
  - **Non-Fatal Scrape Loops**: Updated Isracard, Amex, Discount, and Cal scrapers to use a
    non-fatal month-by-month loop, allowing tasks to continue even if a specific month fails.
  - **UI Progress Tracking**: Added a new TaskSteps sub-component to the UI, enabling users to
    monitor granular progress via collapsible sub-rows for months or accounts.
  - **Poalim Account Discovery**: Implemented per-account and per-transaction-type progress
    reporting for Poalim, including vault status checks.

- [#3515](https://github.com/Urigo/accounter-fullstack/pull/3515)
  [`0c2b8d1`](https://github.com/Urigo/accounter-fullstack/commit/0c2b8d1076b5ca1a478d21f98f64d9db723358a7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Vault API Endpoints**: Added GET
  /api/vault/env-path, GET /api/vault/download, and POST /api/vault/upload to support vault file
  management, including atomic writes and binary streaming.
  - **Vault Path Configuration**: Introduced a configurable vaultPath in SettingsSchema, allowing
    users to specify and update the storage location of their vault file.
  - **Atomic Vault Migration**: Implemented moveVaultFile in the server store to atomically relocate
    the vault file on disk when the vaultPath setting is updated.
  - **UI Integration**: Added file upload functionality to both the setup and unlock screens, and
    enabled vault downloading and path editing in the settings tab.

- [#3474](https://github.com/Urigo/accounter-fullstack/pull/3474)
  [`1e70928`](https://github.com/Urigo/accounter-fullstack/commit/1e709282f39c9f722bb3ce5289a8edcda826012c)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Emit detailed currency rates and Max
  scrapers task status
  - For Max accounts, the websocket logic was updated to process accounts individually

- [#3459](https://github.com/Urigo/accounter-fullstack/pull/3459)
  [`6bd3b40`](https://github.com/Urigo/accounter-fullstack/commit/6bd3b40e1d128429e2fdcf8c06a16af2fbabe3a4)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Scraper App Package**: Added the new
  `@accounter-helper/scraper-app` package to the monorepo, including its build configuration and
  initial server/UI structure.
  - **Vault Configuration**: Updated the codegen configuration to include the new scraper app's
    GraphQL mutations and added a comprehensive implementation blueprint for the refactor.

- [#3627](https://github.com/Urigo/accounter-fullstack/pull/3627)
  [`4f0c31c`](https://github.com/Urigo/accounter-fullstack/commit/4f0c31c03761d0f915ddbdd5104bcaec0a042dfe)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Updated `parseForeignXls` to support
  `subAccount` identification, ensuring foreign transactions are correctly associated with their
  respective sub-accounts.
  - Improved browser launch configuration to explicitly check for `headless` mode.
  - Updated types to include `subAccount` in `ForeignAccountMetadata`.
  - **Database Migrations:**
    - Added a new migration to flag fees in Otsar Hahayal transactions (ILS, foreign, and credit
      card) based on description and name patterns.
    - Updated the migration runner to include the new fee-flagging migration.

- [#3466](https://github.com/Urigo/accounter-fullstack/pull/3466)
  [`249ad87`](https://github.com/Urigo/accounter-fullstack/commit/249ad87809e104c6c0ffc02971f3cee5dac478b1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Scraper Enhancements**: Updated
  currency rate and Poalim scrapers to accept specific date ranges, improving flexibility and data
  accuracy.
  - **Transaction Ingestion Logic**: Implemented advanced transaction diffing and change detection
    for Isracard, Amex, and currency rates to identify updates to existing records rather than just
    inserting new ones.
  - **Data Type Normalization**: Standardized card identifiers to strings across the ingestion
    pipeline and updated GraphQL schemas to reflect these changes.

- [#3497](https://github.com/Urigo/accounter-fullstack/pull/3497)
  [`ce62b25`](https://github.com/Urigo/accounter-fullstack/commit/ce62b2576b1bfc86344fe40e272f58cd3b45d956)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Enhance OTP dialog: enable manual closing,
  auto-close on done

- Updated dependencies
  [[`b4d8625`](https://github.com/Urigo/accounter-fullstack/commit/b4d8625fcdec44818ffc81f363eab652074a2fa6),
  [`82f07c2`](https://github.com/Urigo/accounter-fullstack/commit/82f07c25cd88fbcef8d29ef3d32230cfce168caa),
  [`a5e6d19`](https://github.com/Urigo/accounter-fullstack/commit/a5e6d19bf96173dde9097985a8df0065b9c3e499),
  [`a92aeb2`](https://github.com/Urigo/accounter-fullstack/commit/a92aeb20551558fc2e32d9ac427e47eab52ddb52),
  [`f94b2da`](https://github.com/Urigo/accounter-fullstack/commit/f94b2dadb2431f5a386217d716b72c15cff0ddd0),
  [`46f9fc5`](https://github.com/Urigo/accounter-fullstack/commit/46f9fc5592590a765770592efab440a0374e9bde),
  [`ba0531a`](https://github.com/Urigo/accounter-fullstack/commit/ba0531acbe4936cca371e553cfe7120329acec25),
  [`1ad8a10`](https://github.com/Urigo/accounter-fullstack/commit/1ad8a10f3dd92b38c04ccea15b90cc7f9dc43887),
  [`0b654ef`](https://github.com/Urigo/accounter-fullstack/commit/0b654ef08495e1632ccc75942d6a1a3142924d9f),
  [`e76cee0`](https://github.com/Urigo/accounter-fullstack/commit/e76cee0916c6a9f6cc445d228642bc3caf767f86),
  [`771084b`](https://github.com/Urigo/accounter-fullstack/commit/771084ba04be2aa0cf42904ab5591534b60af680),
  [`b7634ad`](https://github.com/Urigo/accounter-fullstack/commit/b7634ad71fa879662cbcbc2ccca796016dc3f8e1),
  [`c6555f5`](https://github.com/Urigo/accounter-fullstack/commit/c6555f5d6a731b05f26ae58a47c485a905e4ec55),
  [`9d9ce57`](https://github.com/Urigo/accounter-fullstack/commit/9d9ce57f4058c0d66b8c1ea383030a57692fe607),
  [`ae5aa31`](https://github.com/Urigo/accounter-fullstack/commit/ae5aa311e4beb3d5b9ded7a0c0fadaf00b796e2e),
  [`5d1b2a3`](https://github.com/Urigo/accounter-fullstack/commit/5d1b2a373dd76f12186fff325d57d80bfd286fec),
  [`43b3575`](https://github.com/Urigo/accounter-fullstack/commit/43b3575f981c01e3caafc7170cb30358ed227c3b),
  [`5d9a79a`](https://github.com/Urigo/accounter-fullstack/commit/5d9a79aab5c5b75cf09c2dcc0df7f76513a05ba9),
  [`f7a8d24`](https://github.com/Urigo/accounter-fullstack/commit/f7a8d244660fb59627da16b90ef2263fa8aa7718),
  [`cca7787`](https://github.com/Urigo/accounter-fullstack/commit/cca778797ff2252e52bf9dcf0777e2d385ac68d3),
  [`7397aad`](https://github.com/Urigo/accounter-fullstack/commit/7397aad6a9bf7d120218e6a8274a539eb1e76160),
  [`fb74946`](https://github.com/Urigo/accounter-fullstack/commit/fb7494648b7e0a73d72e802c4dbff791e3583767),
  [`452d0ed`](https://github.com/Urigo/accounter-fullstack/commit/452d0ede302ac26f9aad5d76afc53e72d6d99977),
  [`64119ef`](https://github.com/Urigo/accounter-fullstack/commit/64119ef336f825399c7cf46bdc33e3f7ae1009dd),
  [`5d1b2a3`](https://github.com/Urigo/accounter-fullstack/commit/5d1b2a373dd76f12186fff325d57d80bfd286fec),
  [`4f0c31c`](https://github.com/Urigo/accounter-fullstack/commit/4f0c31c03761d0f915ddbdd5104bcaec0a042dfe)]:
  - @accounter/modern-poalim-scraper@0.10.6
