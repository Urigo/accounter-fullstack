# @accounter/server

## 0.3.0

### Minor Changes

- [#5230](https://github.com/Urigo/accounter-fullstack/pull/5230) [`37a0ce6`](https://github.com/Urigo/accounter-fullstack/commit/37a0ce6815f5f95d5b588368397a81a7120e3a75) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Admin business settings gain a "Tax Authority Representation" section: the tax assessing office
  (משרד פקיד השומה), the representative's name and the CPA licence no. (מ.ר.). Omitting a field on
  update keeps it and an empty value clears it; these details feed the upcoming form 1342
  depreciation printout.

- [#5465](https://github.com/Urigo/accounter-fullstack/pull/5465) [`65ee95a`](https://github.com/Urigo/accounter-fullstack/commit/65ee95a9d402e5b4cd66b224483d96ab3c680fb4) Thanks [@Urigo](https://github.com/Urigo)! - The GraphQL API is now the API agents use, with its safety in schema execution:
  
  - **Schema search** at `GET|POST /graphql/schema`: plain-language intents or names in, a valid SDL
    slice of the schema under a character budget out, with ready-made operations and notes from a
    reviewed catalog (`src/agent/`). Lexical (BM25), in-process, deterministic.
  - **`@agent` on mutations.** A request that carries `X-Agent-Client` may only call mutations marked
    `@agent`. `@agent(destructive: true)` is answered with a preview and a signed confirmation token
    instead of the change; `@agent(external: true)` cannot be dry-run.
  - **`@dryRun` and `@atomic`** on a mutation operation, for every caller: run the whole operation in
    one transaction and roll it back, or commit it only if every field succeeded.
  - **Operation limits** (depth, aliases, root fields, total fields) for every caller, configurable
    with `GRAPHQL_MAX_DEPTH`, `GRAPHQL_MAX_ALIASES`, `GRAPHQL_MAX_ROOT_FIELDS` and `GRAPHQL_MAX_FIELDS`.
  - **`submitAgentFeedback`** (new `agent` module and `agent_feedback` table): agents report what the
    API lacked or got wrong. Members of the business read it (`agentFeedback`, closed to requests that
    declare an agent client) and super admins triage it.
  - An agent is refused a move (`updateTransaction`, `updateTransactions`, `updateDocument`,
    `updateMiscExpense`) that would leave the former charge empty, because an emptied charge is
    deleted: it is sent to `mergeCharges`, which asks for a confirmation. Other callers are unchanged.
  - `lockLedgerRecords` now fails with an error where it used to return `false`.
  - `TenantAwareDBClient` refuses a write or a nested transaction that arrives after its transaction
    ended (`TRANSACTION_ENDED`), and no longer reports a commit when the connection was lost before it
    (`TRANSACTION_NOT_COMMITTED`).
  - Descriptions across the schema were rewritten to say what a field holds and what a filter tests.
    `ChargeFilter.unbalanced` and `ChargeFilter.businessTrip`, which the server already ignored, are
    now marked `@deprecated`.
  
  The design is in `docs/agent-api/README.md`.

- [#5017](https://github.com/Urigo/accounter-fullstack/pull/5017) [`34cf913`](https://github.com/Urigo/accounter-fullstack/commit/34cf913590141a38a36addc1b74a8205a5ace3e3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Annual audit step 09 now locks a final template per report — one for the Balance Sheet and one for
  Profit and Loss — and completes once both are locked (`setAnnualAuditStep09Status` takes an
  optional `reportType`; omitted locks the template for both). Step 05 opens each report with last
  year's final template for it. Years locked with a single template keep using it for both reports.

- [#5018](https://github.com/Urigo/accounter-fullstack/pull/5018) [`dfaf0db`](https://github.com/Urigo/accounter-fullstack/commit/dfaf0db78d3b53b7d65b8f3a644df1d39038415e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Annual audit: new `setAnnualAuditWorkingTemplate` mutation stores this year's working Balance Sheet
  and Profit and Loss templates on the step 05 status row (per report, or both when `reportType` is
  omitted; `null` clears). Renaming a dynamic report template follows it there, and deleting one
  removes it.

- [#5217](https://github.com/Urigo/accounter-fullstack/pull/5217) [`a2cbe69`](https://github.com/Urigo/accounter-fullstack/commit/a2cbe6912089725ece1d134fb25ce9b0016055bf) Thanks [@Urigo](https://github.com/Urigo)! - - **Server**: new `updateChargesFields(updates: [ChargeFieldsUpdateInput!]!)` mutation that sets
    each listed charge's own `userDescription` and/or `type` in one statement (up to 500 charges).
    The list is validated as a whole before anything is written; a type change degrades accountant
    approval, a description change does not.
  - **MCP**: new write tool `accounter_update_charges` over it, taking up to 50
    `{ chargeId, userDescription?, type? }` entries per call, so a categorisation pass no longer
    needs one `accounter_update_charge` call per charge.

- [#5509](https://github.com/Urigo/accounter-fullstack/pull/5509) [`96504b3`](https://github.com/Urigo/accounter-fullstack/commit/96504b3aa3713f3f240b88a043cfe687814ad7b6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Sync Bank of Israel exchange rates on the server. `ExchangeRatesSyncProvider` fetches BOI's
  representative rates (USD, EUR, GBP, CAD, JPY, AUD, SEK; edge.boi.gov.il, CSV) into the global
  `exchange_rates` table: a run at startup (a backfill from 2010 on an empty table, otherwise from a
  week before the latest stored date) and a daily run at 22:30 UTC, right after midnight in Israel.
  Disable it with `EXCHANGE_RATES_SYNC_ENABLED=0`. Today's rate is never stored. Existing rows only
  get missing currencies filled; a stored rate that differs from BOI's is kept and logged. An advisory
  lock keeps concurrent instances from writing at once. The super-admin `syncExchangeRates(full)`
  mutation runs it on demand; `full: true` re-fetches from 2010 to fill gaps left by manual scrapes.
  
  Synced rates are visible at once: `FiatExchangeProvider` is now Operation-scoped instead of keeping
  a 24-hour cache. `uploadCurrencyRates` is deprecated.

- [#4651](https://github.com/Urigo/accounter-fullstack/pull/4651) [`9a73cc9`](https://github.com/Urigo/accounter-fullstack/commit/9a73cc9e4477e3e747481e9a59bd1acce49c9260) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Filter the businesses directory server-side. `allBusinesses` takes a new `filters: BusinessFilter`
  input, applied in SQL before the count and the page slice:
  
  - `name`: case-insensitive substring of the name or Hebrew name
  - `taxCategoryIds` / `withoutTaxCategory` and `sortCodes` / `withoutSortCode`: a list match OR-ed
    with a "has none" match, to find uncategorized businesses
  - `countries` (the table's Locality), `isClient`, `isActive` and `isAdmin`
  
  `filters.name` and `filters.isClient` replace the top-level `name` and `isClient` arguments.
  
  The businesses page replaces its inline filter bar with a name search in the toolbar and a Filters
  dialog (tax category, sort code and country multi-selects, Any / Yes / No for client, active and
  admin, and "Unused only"). The applied filter is persisted in the `businessesFilters` URL parameter,
  so filtered views can be linked to, reloaded, and walked with back / forward. A business selected
  under one filter stays selected when a later filter hides it.

- [#4727](https://github.com/Urigo/accounter-fullstack/pull/4727) [`adc7f2c`](https://github.com/Urigo/accounter-fullstack/commit/adc7f2c0bd38b9de2fbab70f51d5e0a5e529c474) Thanks [@gilgardosh](https://github.com/gilgardosh)! - **Breaking API change:** remove the deprecated `name` and `isClient` arguments from
  `Query.allBusinesses`. Pass them as `filters.name` and `filters.isClient` instead. The client and
  the MCP server already do.

- [#5658](https://github.com/Urigo/accounter-fullstack/pull/5658) [`083ee38`](https://github.com/Urigo/accounter-fullstack/commit/083ee3816316604464615ca6f2020ae1ae85d97b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Discussion counts and the open issues filter:
  
  - `discussionSummary` on every charge, document and transaction: how many discussions it has, and
    how many are open issues. A charge counts its own and those on the documents and transactions it
    holds. A page of charges reads its summaries in one query.
  - `discussionCounts`: the open issues of the businesses the request reads, and how many of them
    mention the caller. Notes, resolved issues and removed messages are not counted.
  - `ChargeFilter.withOpenIssues`: charges with an open issue on themselves or on any document or
    transaction they hold. It combines with every other filter, the dates included. The charges tools
    of the MCP server accept it too.

- [#5656](https://github.com/Urigo/accounter-fullstack/pull/5656) [`7016baa`](https://github.com/Urigo/accounter-fullstack/commit/7016baab78472e3de3ef5b67bab791426be7211a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Edit and remove discussion messages:
  
  - `editDiscussionMessage` replaces a message's text and marks it as edited
    (`DiscussionMessage.editedAt`). `removeDiscussionMessage` erases its text from the database and
    leaves a removed marker in its place (`DiscussionMessage.removedAt`), so the replies around it keep
    their place; removing the first message keeps the discussion. Removing a removed message changes
    nothing; editing one is refused.
  - Only the message's author may do either (`DiscussionMessage.isMine`). A message an assistant wrote
    counts as its member's own, and keeps its assistant mark. Neither mutation is open to assistants.

- [#5659](https://github.com/Urigo/accounter-fullstack/pull/5659) [`97a7ffa`](https://github.com/Urigo/accounter-fullstack/commit/97a7ffaf8973f4294a2634fd6df786af01d21680) Thanks [@gilgardosh](https://github.com/gilgardosh)! - List and search discussions:
  
  - `discussions(filter, first, after)`: the discussions of the businesses the request reads where
    the caller is an owner or accountant, open issues first, then the latest message first, with no
    date range. `openOnly` keeps open issues, `mentionsMe` the discussions that mention the caller
    (open or resolved), and `text` searches every message, replies included. Removed messages never
    match, and through an assistant neither do messages an assistant wrote. A cursor connection of up
    to 200 discussions per request, with `totalCount`.
  - `Discussion.charge` links each result to the charge it shows on now.
  - The agent catalog has a `searchDiscussions` operation, a note on how discussions attach to
    charges, documents and transactions, and synonyms for comment, question, note and thread.

- [#5657](https://github.com/Urigo/accounter-fullstack/pull/5657) [`1f27284`](https://github.com/Urigo/accounter-fullstack/commit/1f2728446d08d512768537cff38948692f657057) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Mention members in discussion messages: write `@[Name](user:<userId>)` in `startDiscussion`, `replyToDiscussion` and `editDiscussionMessage`. The server refuses anyone who is not a current owner or accountant of the discussion's business, writes in each member's current name, and stores whom a message mentions. New query `discussionMembers(businessId)` lists the people who can be mentioned.

- [#5654](https://github.com/Urigo/accounter-fullstack/pull/5654) [`737edc8`](https://github.com/Urigo/accounter-fullstack/commit/737edc86434bbd42be6e86d7db7b384df58bd7b3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Reply to a discussion:
  
  - `replyToDiscussion` (open to assistants) adds a reply to a discussion of the business the request
    writes to, and returns the whole discussion. A discussion outside the request's businesses is not
    found; one of another of the member's businesses is refused.
  - `DiscussionPerson.isFormerMember`: a current member is shown under their name as it is now, a
    former member under the name they wrote with.
  - `Document.discussions` and `Transaction.discussions`: the discussions on that one item.

- [#5655](https://github.com/Urigo/accounter-fullstack/pull/5655) [`fa280d0`](https://github.com/Urigo/accounter-fullstack/commit/fa280d02faae12966780abf443fb55e5c64d03b1) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Resolve, reopen and change a discussion's kind:
  
  - `resolveDiscussion` resolves an open issue and records who resolved it and when
    (`Discussion.resolvedAt`, `Discussion.resolvedBy`, shown under the resolver's stored name once
    they are no longer a member). `reopenDiscussion` opens a resolved issue again. Any owner or
    accountant may do either; a note, or an issue already in that state, is refused.
  - `setDiscussionKind` changes a discussion between note and issue, for the member who started it
    only (`Discussion.canChangeKind`). A note turned into an issue is open; an issue turned into a note
    loses its resolution.
  - None of the three is open to assistants, and none changes the charge or its accountant approval.

- [#5653](https://github.com/Urigo/accounter-fullstack/pull/5653) [`967a027`](https://github.com/Urigo/accounter-fullstack/commit/967a0270ca5596cb46d1c02004844dc245f64f4c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Start a discussion and read it. `startDiscussion` (open to assistants) starts a note or an issue on
  one charge, document or transaction, with its first message; `Charge.discussions` lists the
  discussions on the charge itself and on every document and transaction it holds now, so a
  discussion follows its item when the item moves. The discussion takes its item's business, and a
  member of several businesses is refused on an item of a business the request does not write to. The
  author's name is stored with each message ("Unknown member" when none is known), and a message
  written through an assistant is marked `byAssistant`; its text is withheld from requests that come
  through an assistant (`contentState: WITHHELD`), and shown to people.

- [#5381](https://github.com/Urigo/accounter-fullstack/pull/5381) [`1b03466`](https://github.com/Urigo/accounter-fullstack/commit/1b034661e44f90b340eedd952697e969ea7d5973) Thanks [@Urigo](https://github.com/Urigo)! - All Charges can filter by missing info. `ChargeFilter.missingInfo` takes `MissingChargeInfo` reasons
  and keeps the charges missing any of them, computed in SQL by the same rules as `validationData`, so
  the filter works with paging and every other filter. The filter dialog's completeness section has a
  "Missing info" toggle per reason, with a chip for each selected one.

- [#4189](https://github.com/Urigo/accounter-fullstack/pull/4189) [`1741f93`](https://github.com/Urigo/accounter-fullstack/commit/1741f9341af8d3f2b1bc352f72cc1358836d7d3e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Let a user accept an invitation waiting for their verified email without the invitation link.
  
  Signing in before opening the invitation link was a dead end. Invitation tokens are stored hashed, so
  a listed invitation cannot be turned back into its link, and nothing sends the link: an operator
  passes it on by hand. A user who lost it had to ask for a new invitation.
  
  Server: `viewer.pendingInvitations` lists the unaccepted, unexpired invitations addressed to the
  caller's verified email, and a new `claimInvitation(invitationId)` mutation accepts one. Where
  `acceptInvitation` treats possession of the token as the proof, here the verified email is the only
  proof: an unverified address is never listed or matched. Missing, expired, already-accepted and
  wrong-recipient invitations all report the same error, which names no address, so the mutation
  cannot be used to probe for invitation ids. The verified email comes from the access token when it
  marks it verified, and otherwise from the Auth0 profile, as for `acceptInvitation`; `viewer` now
  reads the profile for an unverified token email too, not only for a missing one. Both acceptance
  paths share one tail (user linking, Auth0 placeholder cleanup, audit log), so they cannot drift
  apart.
  
  Client: `/welcome` lists the waiting invitations with one-click accept and returns to the app once
  one is accepted. An invitee whose email is not verified is still sent to their invitation link.

- [#4773](https://github.com/Urigo/accounter-fullstack/pull/4773) [`f92ab61`](https://github.com/Urigo/accounter-fullstack/commit/f92ab612b56409ed71d733e888b62838b5300fbf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `CloudinaryProvider` returns the uploaded file's `publicId` and `resourceType`, and can delete an
  upload (`deleteUpload`) — for removing files whose document was never saved.

- [#4784](https://github.com/Urigo/accounter-fullstack/pull/4784) [`c379561`](https://github.com/Urigo/accounter-fullstack/commit/c379561135a9345010136581da4d0774b9cde634) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Track the Israeli consumer price index (CPI) in the database. A new `price-indexes` module syncs CBS
  price indexes (api.cbs.gov.il) into the global `price_index_values` / `price_index_bases` tables: a
  full backfill at startup on an empty table and a daily incremental run at 17:00 UTC (disable with
  `PRICE_INDEX_SYNC_ENABLED=0`). `PriceIndexesProvider` resolves the "known" index (Income Tax
  Ordinance s.88) or the index for a month and links amounts between any two dates across base
  changes, matching the official CBS calculator. New GraphQL: `priceIndexValues`, `priceIndexLinkage`
  and the super-admin `syncPriceIndexes` mutation.

- [#4999](https://github.com/Urigo/accounter-fullstack/pull/4999) [`7df3f6e`](https://github.com/Urigo/accounter-fullstack/commit/7df3f6e7cba0282711f13f291e6488b14b1957fb) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `runCronJobs` now pulls Deel documents as its last step (`FETCH_DEEL_DOCUMENTS`), streaming a
  `DeelChargeSynced` event for each charge that got Deel invoices. A business without Deel
  credentials gets the new `NOT_CONFIGURED` step state instead of a failure, and running the step
  last means a Deel error never blocks the other automations. A failed step's error now includes its
  underlying cause when that cause is meant for users; database and validation errors stay in the
  server logs.

- [#5434](https://github.com/Urigo/accounter-fullstack/pull/5434) [`b77bca8`](https://github.com/Urigo/accounter-fullstack/commit/b77bca83ff25b77f5bb8c8c96118adc37f313baf) Thanks [@Urigo](https://github.com/Urigo)! - Deel sync: book prepaid credits and Deel-granted credits as misc expenses.
  
  - Provider integrations can set the tax categories their document sync books to: new nullable
    `provider_credentials.prepaid_credits_tax_category_id` and `fees_tax_category_id` columns,
    exposed on `providerCredentials` and set with the new `setProviderTaxCategories` mutation (`null`
    clears a category, an omitted one is kept). A category must belong to the workspace. Both start
    empty, and nothing is booked while a category is unset. The Deel card in the integration settings
    shows them and sets them in a new "Bookkeeping accounts" dialog.
  - A new prepaid credits purchase (a Deel invoice whose breakdown contract type is
    `prepaid_billing`, recorded as an `OTHER` document) books its total from the Deel business to the
    prepaid credits category, dated on the tenant's day of the payment. Only a paid invoice, paid in
    its own currency, is booked.
  - A credits purchase an earlier sync recorded before it was paid has an `INVOICE` document, made
    before the payment breakdown told it apart. When its payment is recorded and the document is
    still an `INVOICE`, the document becomes an `OTHER` document and the purchase is booked, in the
    same transaction. With nothing to book (the prepaid credits category unset, or Deel's data does
    not allow it), the document stays an `INVOICE`, so the purchase does not leave the books. A
    document of any other type was changed by hand and is left as it is, with nothing booked.
  - On the charge of a new payment receipt, the prepaid credits it used
    (`prepaid_billing_credits_used`) are booked from the prepaid credits category to the Deel
    business, and the Deel-granted credits it used (`deel_granted_credits_used`) from the fees
    category to the Deel business, in the payment currency. Prepaid credits held in another currency
    than the payment's are not booked.
  - Entries are written in the same transaction as the invoice or charge they belong to, and only for
    what the sync records for the first time or, for a credits purchase, records the payment of:
    charges recorded by an earlier sync are not back-filled. An entry the charge already holds (same
    sides, amount and description) is not booked again.
  - What the categories ask for but cannot be booked from Deel's data, and a credits purchase kept as
    an invoice or whose document was changed by hand, is listed in the Deel step of the manual
    automations run, which then completes with errors, for a person to book by hand.
  - Deposits and credit notes stay manual. Deel's payment breakdowns have no contract type for
    deposits, and the billing type on invoices is not in Deel's docs; only the line item types of a
    single invoice (`GET /invoices/{id}`) name deposits, and the sync does not read them. The sync
    also does not read which invoice a credit note credits, nor where its refund went, although Deel's
    credit documents name the invoice they credit and a refund statement names where the refund went.

- [#5432](https://github.com/Urigo/accounter-fullstack/pull/5432) [`4e92805`](https://github.com/Urigo/accounter-fullstack/commit/4e92805437b677697bbc9e8c1b32b5e3ca2e6536) Thanks [@Urigo](https://github.com/Urigo)! - The manual automations have a new last step, `MERGE_DEEL_PAYMENT_CHARGES`: it merges the charge of
  the bank transfer that paid a Deel receipt into the charge the Deel sync filed the receipt in, which
  had to be done by hand. A transfer matches a receipt when it is an outgoing bank-account transaction
  to the Deel business (or one the transaction suggestions would give the Deel business), alone in a
  charge with no documents, in the receipt's currency, for the receipt's total to the cent, dated up
  to 7 days before or after the day the receipt was paid (a wire usually leaves the bank before Deel
  marks the receipt paid). Only one-to-one matches are merged; a receipt with more than one candidate
  transfer, or a transfer that fits more than one receipt, is listed in the step's errors for a
  person to merge. Each merge and the accountant-approval re-flagging of the receipt's charge run in
  one transaction. The Manual Automations screen shows the merges in a card of their own.

- [#5635](https://github.com/Urigo/accounter-fullstack/pull/5635) [`8646517`](https://github.com/Urigo/accounter-fullstack/commit/86465171881b55aa2af5328df8a34f25d76e5ef5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The year-end tax expenses charge books deferred taxes. In a tax loss year (a negative annual tax) it
  debits deferred taxes receivable and credits deferred tax expenses with the negative tax. In a later
  profitable year it uses the asset carried in from earlier years, up to the year's tax: it debits
  deferred tax expenses, credits the asset and lowers the current tax by the same amount. The two tax
  categories are new optional admin context settings, `deferredTaxAssetTaxCategory` (a balance sheet
  category under the debtors sort code) and `deferredTaxExpensesTaxCategory` (on the sort code of the
  tax expenses), stored in `businesses_admin` and set with `updateAdminContext` or the MCP
  `accounter_update_admin_context` tool. A loss year with them unset gets a ledger error naming them,
  where it booked nothing before; so does a deferred tax expenses category on another sort code than
  the tax expenses. A profitable year reads the asset as the ledger stands, so the tax expenses charges
  are generated in year order.
  
  The ledger validation lists the settings to fix (`missingAdminContextTaxCategories`, an
  `AdminContextTaxCategoryRole` per setting), and the charge's error section offers a button for each:
  choose an existing tax category or create one (deferred tax expenses prefilled with the sort code of
  the tax expenses), save it to the business settings and regenerate the charge's ledger.

- [#4762](https://github.com/Urigo/accounter-fullstack/pull/4762) [`485cd32`](https://github.com/Urigo/accounter-fullstack/commit/485cd32625c0758b1849f8a2f59a3e3074d5922b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Charges left empty (no transactions, documents or misc expenses) after their records move to
  another charge or are deleted are now deleted, instead of lingering as ghost charges. This applies
  to `updateTransaction`, `updateTransactions`, `updateDocument`, `deleteDocument`,
  `updateMiscExpense`, `deleteMiscExpense` and the Deel documents fetch, through a shared
  `deleteChargesIfEmpty` helper. Moving onto an existing charge is now covered too (previously only
  unlinking was), as is unlinking several transactions of the same charge. Updates that do not change
  the charge skip the check.
  
  `UpdatedTransactionsSuccessfulResult` gains `deletedChargeIds: [UUID!]!`, and
  `UpdateDocumentSuccessfulResult.deletedChargeId` is now also set when a document moves onto an
  existing charge, so clients can drop the deleted charges' rows instead of refetching them.

- [#4674](https://github.com/Urigo/accounter-fullstack/pull/4674) [`a62a8b7`](https://github.com/Urigo/accounter-fullstack/commit/a62a8b73b4035d69210f310980466eb570a34f78) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Deprecate `user_context.foreign_securities_business_id` and
  `user_context.foreign_securities_fees_category_id`, superseded by `securities_context`. The server no
  longer reads or writes them (a migration copies any value still missing from `securities_context`
  once more and marks both columns `DEPRECATED` in their column comments; they will be dropped later).
  In GraphQL, `AdminContextInput.foreignSecuritiesBusinessId` / `foreignSecuritiesFeesCategoryId` are
  deprecated in favour of `updateSecuritiesContext` (they now write `securities_context`), and
  `AdminContextInfo.foreignSecuritiesBusiness` / `foreignSecuritiesFeesCategory` in favour of
  `securitiesContext`.

- [#5233](https://github.com/Urigo/accounter-fullstack/pull/5233) [`1455441`](https://github.com/Urigo/accounter-fullstack/commit/14554412b0c2b76945e7dca72f54dad461c8fc18) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The depreciation report gains a `form1342` field: the report laid out as Tax Authority form 1342
  (יא), with the form's Hebrew texts, its 11 columns, the header (tax file number, name, tax year,
  assessing office), category heading, asset and total rows, column 11 remarks (sale, write-off, cost
  refund and the reason for a claimed rate that differs from the statutory one) and the footer
  (column instructions, notes key, representative line, generation stamp in Asia/Jerusalem). It is
  the single model the upcoming print view and XLSX export render from.

- [#5236](https://github.com/Urigo/accounter-fullstack/pull/5236) [`1036dad`](https://github.com/Urigo/accounter-fullstack/commit/1036dadff097d3421d8af12eb26d2d34ea2e272b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - New `depreciationReportXlsx(filters)` query: the depreciation report as Tax Authority form 1342
  (יא) in an Excel workbook, returned as `{ id, fileName, mimeType, encodedContent }` (base64, named
  `1342_depreciation_<year>.xlsx`). It builds the same `form1342` model as the
  `depreciationReport.form1342` field, through the same code path (the header names the admin context
  owner), and renders it on one right-to-left, landscape sheet laid out like the accountant's working
  paper:
  
  - title block, header fields, group headings, column numbers and labels (repeated at the top of
    every printed page), category heading, asset and total rows, the total depreciation box and the
    footer;
  - amounts in the template's accounting format (zero shows as "-"), rates as percentages, real dates
    `dd/mm/yyyy`, notes one per line;
  - text right-aligned and read right to left; printed one page wide.
  
  Totals are plain values from the model, not SUM formulas: `write-excel-file` cannot write a
  formula's cached result, so viewers that do not recalculate on open would show blank or zero totals.
  Adds the `write-excel-file` dependency.

- [#5424](https://github.com/Urigo/accounter-fullstack/pull/5424) [`b39e2e6`](https://github.com/Urigo/accounter-fullstack/commit/b39e2e6859789938d9427cebfa28d7622d3d250c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 1214 and the 6111 report now read the business's tax incentive regimes. In form 1214 a
  declaration (849 claims Capital Investment Law benefits, 850 preferred enterprise, 851-852 benefited
  enterprise notice date) or amount code (018 company type, 102 benefit type) that the profile leaves
  unset takes the value the regimes imply for the year, within what the generator's rules accept (for
  example the notice date only inside its window, 018 values 5 and 6 for an approved or benefited
  enterprise in its last benefit year or the year before, and no 102, 850 or 851-852 default while 849
  is stored as "no"). A value stored in the profile is kept as an override, and a warning is raised
  when it differs from the regimes. Stored profiles are not rewritten. Amounts filled in from the
  regimes have a new `REGIME` source, and a new `INFO` issue severity (form 1214 and 6111) lists each
  declaration filled in this way. The 6111 report warns when the regimes and `corporate_tax_variables`
  disagree: a regime with a statutory rate while the tax rate is the regular one, a tax rate below the
  regular rate with no regime recorded for the year, or a tax rate above the regular rate (a data
  problem). The check runs only for the active business; for another one the report says so in an
  info note. The tax computation itself is unchanged. The tax report descriptions no longer call sort
  code 991 income "preferred-rate": it is taxed at the regular rate, while the rest of the income is
  taxed at the year's (possibly preferred) tax rate.

- [#5552](https://github.com/Urigo/accounter-fullstack/pull/5552) [`6ae3ae2`](https://github.com/Urigo/accounter-fullstack/commit/6ae3ae2a07d954774118e6fd676a98511c3777ed) Thanks [@Urigo](https://github.com/Urigo)! - A business owner can see what happened to each email sent to the business's ingest address: an
  Emails card on the business's Admin Config tab lists the sender, subject and outcome of every email
  of the last 180 days, says in plain words why an email did not become a charge (for example, that no
  link in the email matched a configured document link), and links to the charge it created. The
  gateway now reports what its treatment step did with each email, and the server keeps the log in a
  new tenant-scoped table, `email_ingestion_log`, served by the `emailIngestionLog` query.

- [#5495](https://github.com/Urigo/accounter-fullstack/pull/5495) [`91ae7d4`](https://github.com/Urigo/accounter-fullstack/commit/91ae7d46afad42295eb8d0456cbb0c10df449a31) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tag charges created from incoming email by who sent it. A business sets rules "mail from this
  address gets this tag" in the Email sender tags card of its Admin config tab (or with the
  `createEmailIngestionSenderTagRule`, `setEmailIngestionSenderTagRuleActive` and
  `deleteEmailIngestionSenderTagRule` mutations, listed by `emailIngestionSenderTagRules`). A rule
  matches the email's From address, the person who sent or forwarded it to the ingest address,
  ignoring case and any `+suffix`. The control step resolves the matching tags and binds them to the
  ingest grant (`email_ingestion_grants.tag_ids`), and the ingest step adds them to the new charge in
  the same transaction that creates it. Rules apply to newly received mail only. New table
  `email_ingestion_sender_tag_rules`.

- [#4669](https://github.com/Urigo/accounter-fullstack/pull/4669) [`e12d29b`](https://github.com/Urigo/accounter-fullstack/commit/e12d29bd67edffd02220d0f45d502c29352c7f08) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Foreign securities ledger generation now reads the security execution behind each cash movement:
  
  - dividends and bond interest are credited to (local or foreign) dividend / bond interest income
    instead of the securities account, with tax withheld from them booked to dividend or bond
    withholding tax; the reported tax is checked against gross minus net
  - a bond redemption credits the securities account with the FIFO purchase cost and books the
    difference to gain or loss from sale of foreign securities
  - a transaction with no matched execution, a purchase missing from the scraped history, or a
    missing securities tax category is reported as a ledger error, keeping the previous entry; the
    missing categories are also listed in the new `LedgerValidation.missingSecuritiesTaxCategories`
  
  Buys, sales and transfers are booked as before.

- [#5464](https://github.com/Urigo/accounter-fullstack/pull/5464) [`d74015e`](https://github.com/Urigo/accounter-fullstack/commit/d74015e023a8a28fc70a0d6f7db76d8ef33d8e46) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 1214 company details now come from the DB where the year's profile saves no override. The
  withholding file number is the admin business's withholding tax annual ID for the report year,
  falling back to the number the 6111 report picks; a malformed annual ID is skipped with a warning.
  `businesses_admin` gains `fax`, `occupation_description`, `mailing_address` and `books_address`
  (exposed on `AdminBusiness` and `updateAdminBusiness`; omit to keep, null or empty to clear), which
  feed the report's fax, line of business, mailing address (else the business address) and books
  address. A stored fax that does not parse is skipped with a warning. The new
  `Report1214.companyDbValues` field returns these DB values for the year next to the saved profile,
  and the form 901א header falls back to the admin business's line of business for its activity
  domain.

- [#5425](https://github.com/Urigo/accounter-fullstack/pull/5425) [`83db96e`](https://github.com/Urigo/accounter-fullstack/commit/83db96e5b9ab1d64e606647264b4b29d5de77ca0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Added the `report901a(ownerId, year)` query: the data of form 901א, the annual notice of an
  industrial preferred enterprise (s.18A of the Law for the Encouragement of Capital Investments). It
  is read-only and computed from the books: the header (company, file number, address, activity
  domain, assessing office, form 908 date, development area), the markets table (Israel, each market
  above 5% of the sales, the other markets and the total, in whole shekels and shares that add up to
  exactly 100%), the market population threshold of the year and the competitiveness test of s.18A(c)(1) (no market over 75% of the sales, or 25% to one large market). The
  total equals the Profit and Loss revenue; revenue with no customer or country is returned
  separately as an error issue. Issues also flag missing header data, likely foreign customers
  recorded as Israeli, and a mismatch with form 6111 (active business only). The report is returned
  with `required: false` when the owner's tax incentive regimes do not require the form for the year.

- [#5602](https://github.com/Urigo/accounter-fullstack/pull/5602) [`a32d5eb`](https://github.com/Urigo/accounter-fullstack/commit/a32d5ebb2da2f9160cbbc1be36d5fd02367e6278) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 973 Part C and benefited intangible assets. New `benefited_intangible_assets` table (tenant
  RLS): the patents, software, plant breeder's rights and other know-how a business holds under a
  technology regime, with the years they are benefited, an optional product group and the opening
  R&D balances Part D will use. The tax-incentives module exposes them as
  `AdminBusiness.benefitedIntangibleAssets` and the `insertBenefitedIntangibleAsset`,
  `updateBenefitedIntangibleAsset` and `deleteBenefitedIntangibleAsset` mutations (agent-enabled;
  delete is marked destructive). `Report973.partC` returns the four Part C boxes, with a description
  built from the assets active in the tax year, and the assets themselves. Part C is crossed out for a
  preferred enterprise and gets three warnings for a technology enterprise: `973.partC.noAsset`,
  `973.partC.multipleAssets` (more than one active asset that is not under one product group, labels
  compared trimmed and without regard to case) and `973.partC.developmentNotStarted`. An asset load
  failure is reported as the warning `973.assets.unavailable` instead of failing the report. The
  opening R&D balance is per asset: the pre-books R&D of that asset alone.

- [#5443](https://github.com/Urigo/accounter-fullstack/pull/5443) [`29407c5`](https://github.com/Urigo/accounter-fullstack/commit/29407c5ec7ffad647bd1c74f548301d876e9d5fa) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add the form 973 domain core (`report-973/domain`), the pure code behind the annual notice for a
  technological or preferred enterprise. It has the versioned form layout with stable cell IDs and
  Hebrew labels, the parts that apply to each regime family, Part A (identity and status, with field 7
  fixed to "לא" from tax year 2022), Part E (two-year average, change amount and change rate, with a
  zero baseline handled), and Part F (the allowed-cells matrix, the default split of a preferred
  enterprise, the split of a distributed enterprise by Area A share, column totals and the check
  against the books' taxable income). `buildForm973` composes the whole stage 1 form from one input.
  Every validation rule has a stable ID, a pass and a fail test case, and a row in
  `docs/form-973/knowledge.md`. An ESLint rule keeps providers, `graphql-modules` and `pg` out of the
  folder. Nothing is exposed through GraphQL yet.
  Field 3 (approval) is left blank, with the warning `973.partA.approvalUnanswered`, when no regime
  records an approval status, instead of stating "לא". Part E takes an optional per-year salary-record
  coverage (`coverage` on `buildPartE`, `partECoverage` on `buildForm973`) and warns with
  `973.partE.partialYear` when a year is covered for only 1 to 11 months.

- [#5610](https://github.com/Urigo/accounter-fullstack/pull/5610) [`c321941`](https://github.com/Urigo/accounter-fullstack/commit/c3219416e8dd6d273d54a624b3cc0135892bb59a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `Report973Profile.effectiveRndClassificationOverrides` lists the Part D classification overrides in
  force for the year (the entries of every profile up to the year, one per charge and tax category),
  each with the year of the profile that saved it, so that an editor can show an inherited override
  and start from its own members.

- [#5603](https://github.com/Urigo/accounter-fullstack/pull/5603) [`e6ce214`](https://github.com/Urigo/accounter-fullstack/commit/e6ce21481f96fe5d1f3f69ad73a72439172c92db) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 973 Part B in the `report973` query (technological enterprises): `Report973.partB` returns the
  open cells of rows 10 to 17, the grid they sit in (the columns each row leaves open and the id of
  each cell, so a client crosses out the rest) and the eligibility tests with their statuses. Revenue
  and R&D of Y-4 to Y come from the books' profit and loss, read from the owner's ledger on its own
  (so also when the tax computation is skipped or fails; if the ledger cannot be read the new warning
  `973.partB.booksFailed` says so). The books cover the years from the admin context's
  `initialAccounterYear` on (without it, from the first year with a profit-and-loss record); an
  earlier year is blank, never 0. The headcount comes from the same salary rows as Part E row 31, and
  the R&D employees from the new worker flag `rndEmployee` (`updateWorker`); with no flag stated and
  the whole gross salary of the year's salary charges booked under R&D sort codes, every employee
  counts (a split salary is not read as R&D, and reclassification charges outside the salary charges
  are not seen). Field 4 of Part A now comes from the new `vcInvestmentYear` of the admin business
  (`updateAdminBusiness`). New rules `973.partB.rdEmployeesDerived`, `973.partB.rdEmployeesUnstated`,
  `973.partB.rdEmployeesPartlyStated`, `973.partB.rdSalaryMismatch` and `973.partB.partialYear`.

- [#5601](https://github.com/Urigo/accounter-fullstack/pull/5601) [`e0f11c4`](https://github.com/Urigo/accounter-fullstack/commit/e0f11c42687c4d766cbf45adc84408b81311a301) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 973 Part B and the eligibility tests of a technological enterprise, in the pure domain
  (`report-973/domain`): rows 10 to 17 with their open and crossed cells, one-decimal headcounts and
  rates computed from the unrounded figures, "מעל 75" and "מעל 200", growth against a fixed base (Y-4,
  or the first year of activity when later), and a blank cell with a `973.partB.missingYear` warning,
  never a 0, for a year the books do not cover. The eligibility tests (R&D rate with one of four
  alternatives, or an Innovation Authority approval) return which hold, with `973.partB.eligibleBy` and
  `973.partB.notEligible`. `buildForm973` takes the figures as an optional `partB` input; the report
  loader does not supply them yet, so the form is unchanged for now. A Part B rate cell accepts an
  override that is a number or its text. The profit and loss lines of a list of years now come from one
  pure function, `profitLossByYears`, used by the P&L report and by `loadAnnualTaxData` (no change in
  what they return).
  An enterprise established within the three years before the tax year is judged over its active years
  (section 51כד(1)); a pending Innovation Authority request (field 3) gives an undetermined verdict,
  with the new `973.partB.eligibilityUndetermined` warning, rather than "not eligible"; and a Part B
  override with no Part B to apply it to is reported by `973.partB.overrideNotApplied`.

- [#5606](https://github.com/Urigo/accounter-fullstack/pull/5606) [`2b97554`](https://github.com/Urigo/accounter-fullstack/commit/2b97554de099c6a74df471b556e0945a5cff6471) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 973 Part D and the nexus ratio. `Report973.partD` computes the R&D expenses of a technological
  enterprise (rows 20 to 26) from the R&D lines of the ledger (sort codes 920 to 925, 930 and 931),
  pooling every asset active in the year, and the ratio of row 27 (`nexusRatio`, a fraction from 0 to
  1, `min(1, 1.3 × qualifying / total)`). Each ledger line is classified into rows 20 to 24 and Israel
  or abroad, qualifying or not, from its counterparty; the report returns the classification table
  and the profile accepts row 21 acquisitions, the `unrelatedAbroadQualifying` setting and
  classification overrides keyed by charge and tax category (`updateReport973Profile`). Businesses
  gain `relatedPartyRelation` and `rndRole` (`updateBusiness`; `UNRELATED` and `DEFAULT` clear them).
  The Part D profile is cumulative: overrides of every year up to the report year (the latest entry of a key replaces an earlier one; an entry with no member resets it; `overrideYear` on the classification rows), and each input member inherited from the latest year that stores it (`effectivePartDInputs`; a stored empty acquisition list stops the inheritance). Each row 21 acquisition has a year. Part D uses the form's six-column grid for rows 20 to 26 (row 25 in the three qualifying columns). New warnings: `973.partD.notComputed`, `booksMismatch`, `openingYearsDiffer`, `directRelated`, `poolGap`, `openingYearTooLate`, `negativeCell`, `qualifyingRowsDiffer`, `973.partD.unavailable`;
  errors and infos are listed in the rule table of `docs/form-973/knowledge.md`. The compliance
  report's R&D classification moved to `reports/helpers/rnd-classification.helper.ts` (no change in
  behaviour). Regulation 10 (the 2017 to 2021 transitional pooling) is not covered. Migration
  `2026-12-18T15-00-00.form-973-part-d-classification` adds the two business columns and the
  profile columns.

- [#5609](https://github.com/Urigo/accounter-fullstack/pull/5609) [`569a1c9`](https://github.com/Urigo/accounter-fullstack/commit/569a1c9c74f5be32af983152fddd411e4911dea3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 973 Part F for a technological enterprise (PTE / SPTE): rows 35 to 37 replace the stage 1
  withholding. Base = the taxable income outside sort code 991 less the production attribution P (row
  36) and the marketing attribution M (row 37, corporate column), both inputs of the year's profile
  (`partFInputs`, the existing fields; per year, not inherited, never derived from the cost of sales).
  Row 35 = base × Part D's final nexus ratio (after an override of its row 27), at 6% for a special
  enterprise, 7.5% in Area A and 12% elsewhere for a plain one, split by the Area A share for a
  distributed enterprise. The non-nexus part, base × (1 − ratio), goes to row 38 with the sort code 991
  income. P goes to the preferred rate column when a preferred regime is active too, else to מס
  חברות. Without a nexus ratio there is no row 35 default (`973.partF.noNexusRatio`); a loss year or
  attributions above the income place nothing in rows 35 to 37; the Part F total still reconciles with
  the books. Rows 35 and 37 are `AVAILABLE` for a technological enterprise. New rules:
  `973.partF.noNexusRatio`, `technologyDefaultPlaced`, `attributionExceedsIncome`,
  `attributionIgnored`, `mixedPreferredAndTechnology`, `attributionOverridden`; `973.partF.technologyRowsPending` is removed.

- [#5440](https://github.com/Urigo/accounter-fullstack/pull/5440) [`1bbbdd5`](https://github.com/Urigo/accounter-fullstack/commit/1bbbdd52deebc6b0488f87877413d076c604cd0c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 973: new `report_973_profiles` table (tenant RLS) and a `report-973` module with the
  `report973Profile` query and the `updateReport973Profile` mutation. A profile holds what the books
  cannot supply for one owner and tax year: group revenue, employees and salaries, Part E baseline
  overrides, the competitive-enterprise and regulation 10 answers, the declaration signer, Part F
  attribution inputs and cell overrides. Block semantics follow the form 1214 profile: an omitted
  block is kept, a provided block replaces it, and `null` clears it. Reads and writes need the
  `business_owner` or `accountant` role, and writes need the owner to be the active business.

- [#5445](https://github.com/Urigo/accounter-fullstack/pull/5445) [`f9f887a`](https://github.com/Urigo/accounter-fullstack/commit/f9f887a429464e936a97182ac8698b6fa2b31218) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add the `report973(ownerId, year)` GraphQL query: form 973 (the annual notice for a technological or
  preferred enterprise) for Parts A, E and F (rows 36 and 38) and the declaration. It builds the form
  from the owner's tax-incentive regimes (fields 2, 3 and 6, the Part E baseline years), the shared
  company identity (the same details as forms 1214 and 901א), the salaries (employees and employer
  cost in Israel, with the profile baseline taking precedence over the baseline years), the form 973
  profile (group figures, field 5 and 7 answers, the declaration and the cell overrides), the form
  901א competitiveness test (field 5, "ישיר") and the tax report's taxable income (Part F, reconciled
  with the books). Cells come with their stable ID, Hebrew label, footnote, source (computed,
  override or input) and computed value, and every finding is an issue with a stable rule ID. The
  books are only read for the active business; a skipped or failed read is reported as an issue. A
  year the regimes do not require the form for returns `required: false`, with the form still built.
  The months of each Part E year that have a salary record are passed to the form, which warns when a
  year's figures cover only part of it (`973.partE.partialYear`). Field 3 is left blank, with a
  warning, when no regime records the approval status, instead of reading "לא".

- [#5220](https://github.com/Urigo/accounter-fullstack/pull/5220) [`e05bd7d`](https://github.com/Urigo/accounter-fullstack/commit/e05bd7d309ffee083626f8c51b0ea95f06f99e82) Thanks [@Urigo](https://github.com/Urigo)! - `acceptInvitation` now reports `INVITATION_EMAIL_MISMATCH` (naming the invited and the signed-in
  address) and `EMAIL_NOT_VERIFIED` instead of a generic "Invalid invitation token", and the expired
  and already-used errors say which. `viewer` gains `isSuperAdmin` and `hasPendingInvitation`, and for
  an unlinked caller whose access token carries no email it reads the email from the Auth0 profile.

- [#5079](https://github.com/Urigo/accounter-fullstack/pull/5079) [`d4bf264`](https://github.com/Urigo/accounter-fullstack/commit/d4bf264d4caecfa7b33083a5b04564ff1f1b5687) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **IRS Codes Report**: a new report (`/reports/irs-codes`, query `irsCodesReport`) that sums
    ledger records for any period by IRS code. Under each code it lists the assigned financial
    entities (businesses and tax categories) with their own sums. An entity with no IRS code falls
    back to its sort code's default IRS code; entities with neither are grouped under Misc at the
    end. Each entity expands into its ledger records. Amounts are local-currency credit minus debit.

- [#4880](https://github.com/Urigo/accounter-fullstack/pull/4880) [`3b7668c`](https://github.com/Urigo/accounter-fullstack/commit/3b7668c405aa7afe3f6a1b2d1ff78103988d0d5c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Look up Israeli businesses in the Corporations Authority registry. A new
  `IsraeliCorporationsRegistryClient` app-provider wraps the public ica.justice.gov.il company search
  (cached for an hour, hits and misses alike), exposed as
  `israeliCorporation(corporationNumber: String!): IsraeliCorporation` — null when the registry doesn't
  list the number.
  
  When a business's country is Israel, the create-business dialog and the business contact section
  check the government ID as it is typed: a check-digit mismatch is flagged without a lookup, and a
  valid number shows a compact card with the company's Hebrew and English names, status, type,
  registration date, last annual report and registered address, plus a "Fill empty fields" button
  that copies the Hebrew name, address, city and zip code into the form. A number the registry
  doesn't list (sole proprietors, partnerships, non-profits) or a failed lookup only shows a notice
  and never blocks saving.
  
  The create-business dialog now actually requires the local name and government ID for Israeli
  businesses — the check compared the country to `'Israel'` instead of `'ISR'` and never ran — and
  reports each missing field under its own input.

- [#5663](https://github.com/Urigo/accounter-fullstack/pull/5663) [`801511d`](https://github.com/Urigo/accounter-fullstack/commit/801511d75452da21bc2eb86480313dc13669413c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A charge's first ledger is stored once, and shows the first time the charge is opened. Before, the
  two fields of the charge view that ask for `Ledger.validate` each stored the generated ledger (and a
  prefetch, a click or a second tab could add more copies), and the records and the count of that same
  response were read before the store, so the ledger section stayed hidden until the charge was opened
  again.
  
  - `Charge.ledger` takes `generateIfMissing: Boolean = false`. With `true`, a charge with no stored
    records has its ledger generated and stored before its records are answered, once per request.
  - `Ledger.validate` no longer stores anything: it is a pure read.
  - Storing a first ledger and regenerating a ledger check the stored records and write them in one
    transaction under a lock on the charge row, so concurrent requests cannot both write.
  - The charge view decides whether to show its ledger section by the records it receives, not by the
    count read before they were stored.

- [#5324](https://github.com/Urigo/accounter-fullstack/pull/5324) [`152b530`](https://github.com/Urigo/accounter-fullstack/commit/152b530d208b77e54765b7a7acf5974dab1b5e16) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `ledgerRecordsByFilters` takes an optional `newestFirst` filter. It orders by invoice date, value
  date and id descending, so when more records match than `limit`, the oldest are the ones left out.
  The default order is unchanged. The business and tax category Ledger tabs now ask for newest first,
  so a capped view drops the oldest records instead of the newest. The tab still shows them oldest
  first, and its truncation notice now says that older records may be missing.

- [#5208](https://github.com/Urigo/accounter-fullstack/pull/5208) [`75fefc2`](https://github.com/Urigo/accounter-fullstack/commit/75fefc2892045283deca62d22f865b5188cd83d0) Thanks [@Urigo](https://github.com/Urigo)! - Store Bank Leumi data. Three new upload mutations (`uploadLeumiIlsTransactions`,
  `uploadLeumiForeignTransactions`, `uploadLeumiCreditCardTransactions`) write to new raw tables, and
  each row becomes a charge and transaction, as for the other banks. The scraper app gains a Bank
  Leumi source: it signs in, reads the shekel account, the foreign-currency accounts and the bank's
  own credit cards, and uploads them after the discovered accounts and cards are approved.

- [#4810](https://github.com/Urigo/accounter-fullstack/pull/4810) [`76ec1a5`](https://github.com/Urigo/accounter-fullstack/commit/76ec1a597da18bf6868c43f676131b952794f00f) Thanks [@Urigo](https://github.com/Urigo)! - Expose bank-reported account balances. The server gains
  `financialAccountBalances(accountIds, ownerIds, asOfDate)`, which returns, per bank account and
  currency, the newest balance the bank reported, with the date it is from and the bank feed it was read
  from (`source`). Only rows a bank positively reported a balance on count, each feed by its own rule:
  Poalim (`serial_number` / `event_number` order the day) and Discount (`operation_order`) on every
  movement, Otsar Hahayal ILS on the row the bank marks as the last of its day, Otsar Hahayal foreign
  currency on the rows where the bank states one. Rows that store `0` for want of a balance (SWIFT fees,
  deposits, cards) are never read as one. `ownerIds` restricts the result to the given owning
  businesses. The MCP connector exposes it as `accounter_get_account_balances`, forwarding the caller's
  resolved scope as `ownerIds`, measuring freshness against today in Israel, with per-currency totals
  and caveats.
  
  Also fixes `Transaction.balance`, which labelled every balance as ILS: it now carries the transaction's
  own currency.

- [#5505](https://github.com/Urigo/accounter-fullstack/pull/5505) [`b5f050d`](https://github.com/Urigo/accounter-fullstack/commit/b5f050ddba259e5ac153f2274ed42fdac689b0f0) Thanks [@Urigo](https://github.com/Urigo)! - Make the "Invoice-Payment currency difference" switch reachable from the MCP server. The server
  gains a `withInvoicePaymentCurrencyDiff` `ChargeFilter` field that keeps only the charges with the
  switch on. `accounter_search_charges` and `accounter_get_charges` accept it, and
  `accounter_get_charges` reports each charge's `isInvoicePaymentDifferentCurrency` (false when
  unset).

- [#5355](https://github.com/Urigo/accounter-fullstack/pull/5355) [`4c043b6`](https://github.com/Urigo/accounter-fullstack/commit/4c043b635a2bded641fa7d6293df87d30c04e275) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A ledger error for a financial account with no tax category in a currency it books now names the
  account and its number (`Financial account "Broker" (U1234567) is missing a tax category for USD`)
  instead of its ID. `LedgerValidation` gains `missingFinancialAccountTaxCategories` (the account,
  the currency and the business that owns the account), and the charge errors show a "Set USD tax
  category for Broker" link for each. It opens the owning business's accounts tab with that account's
  edit dialog and a row for the missing currency already added, so only the tax category is left to
  choose. The link is `?tab=accounts&editAccount=<id>&currencies=USD`, read alongside the
  `?newAccount=1` prefill link and dropped from the address once the dialog opens.

- [#5206](https://github.com/Urigo/accounter-fullstack/pull/5206) [`9189596`](https://github.com/Urigo/accounter-fullstack/commit/91895968c1940bcdfc19e58a397bbb1716ac5fa0) Thanks [@Urigo](https://github.com/Urigo)! - Fix what stopped a newly created business from being set up in the app:
  
  - A business is created with its government ID and registration date. `bootstrapNewClient` takes
    both as required `governmentId` and `registrationDate` inputs and stores them, the create-tenant
    screen asks for them, and `yarn local:tenant` sets them (`--government-id`,
    `--registration-date`). `AdminBusiness.governmentId` and `registrationDate` stay non-null, so the
    admin record, and with it the Accounts and Admin tabs, loads from the first day.
  - The admin business registration date was saved to one column and read from another, so it could
    never be changed. `updateAdminBusiness` now writes the column that is read.
  - `socialSecurityDeductionsId` is null while there is no company tax ID to derive it from, instead
    of `null00`.
  - A bank account could be created without a bank number and branch number. It was stored, but could
    not be listed afterwards, and hid every other account of the business with it. The server now
    refuses it and the form asks for both numbers.

- [#5508](https://github.com/Urigo/accounter-fullstack/pull/5508) [`f6d1829`](https://github.com/Urigo/accounter-fullstack/commit/f6d1829d133586536c5721466d0b7ed1756c47a3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A business has one start date. `AdminBusiness.registrationDate` and `AdminContext.dateEstablished`
  now read and write the same value, `businesses_admin.registration_date`, so the annual audit sees
  the registration date shown and edited on the business's Admin tab. A migration merges the three
  places the date was kept. It keeps the first of these that is set:
  `business_registration_start_date` (where registration date edits went, unseen, until [#5206](https://github.com/urigo/accounter-fullstack/issues/5206)), then
  `user_context.date_established`, then `registration_date`. A business whose dates disagreed gets a
  `BUSINESS_START_DATE_MERGED` audit log entry with all three values. The migration also drops
  `businesses_admin` columns that nothing read, some of which may hold plaintext credentials
  (`password`, `username_vat_website`, `wizcloud_token`, …).
  
  `BootstrapClientInput.dateEstablished` is deprecated: it is accepted only when it equals
  `registrationDate`, and the create-tenant screen no longer asks for it.

- [#5570](https://github.com/Urigo/accounter-fullstack/pull/5570) [`863fe76`](https://github.com/Urigo/accounter-fullstack/commit/863fe76f2184490b9c2e84b2985763741f0af37b) Thanks [@Urigo](https://github.com/Urigo)! - Payroll runs in Accounter.
  
  - Workers: Israeli employees, Deel and other providers' workers, contractors and consultants, with
    the history of their employment terms, pension and training fund accounts and yearly tax profiles
    (Form 101 facts).
  - A month's payroll: a preview the accountant reviews, comments on and approves, then finalizes into
    the salary records of the month's salary charge. The spreadsheet upload stays, for months
    calculated elsewhere.
  - Forms 101, 102, 106 and 126, payslips, the uniform pension deposit file, a Pensions page, an audit
    of past months against the rules, and reconciliation on the salary charge.
  - Employees can be invited to see only their own payroll and enter their vacation and sick days.
  - Agents can set up workers (create and update a worker, add terms, fund accounts and tax profiles).
    Running, approving and finalizing a month, employer settings and invitations stay closed to them.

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

- [#5543](https://github.com/Urigo/accounter-fullstack/pull/5543) [`185571a`](https://github.com/Urigo/accounter-fullstack/commit/185571ac3ff2b0fb0036419ac9d8ef668268891b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Store the bank's own per-holding figures of Poalim securities accounts and compare them with the
  holdings the server derives from executions.
  
  The new `uploadPoalimSecurityBalances` mutation (scraper role) takes each securities account's full
  holdings list at a scrape: units, start-of-day units, rates, value in the holding's currency and in
  shekels, the bank's average cost, currency, source and sub-account. The server keeps one row per
  holding (security key and sub-account) per day in `poalim_security_balances`, the day's latest
  scrape, and records each account's latest scrape of the day in `poalim_security_balance_scrapes`,
  also when it listed nothing. The day is the scrape's calendar day in the tenant timezone constant.
  An account item no newer than the recorded scrape is skipped whole; a newer one replaces the day's
  holdings and marks those it no longer lists as unlisted, at zero units with their morning units.
  Concurrent uploads of one account and day run one after the other. Earlier days are never touched. It returns inserted, updated, unchanged and
  zeroed counts.
  
  `SecurityPosition.bankBalances` gives the bank's latest figures for a holding in each account it
  was listed or traded in, with the units the account's executions add up to by that day and whether
  they agree within 0.0001 units. Start-of-day units are compared with the executions before the day,
  or with those plus the day's transfers and stock distributions, so a split booked on the day is no
  mismatch. `SecurityPosition.bankUnitsMatch` is false when any account disagrees, which points to a
  missing or misread execution such as a split booked in an unusual way. A holding an account's latest
  scrape does not list is reported as held at zero and compared with every execution through that
  day, since its start-of-day units are not known; an account never scraped is left out.

- [#5542](https://github.com/Urigo/accounter-fullstack/pull/5542) [`8ef570e`](https://github.com/Urigo/accounter-fullstack/commit/8ef570ea4c06c7887a119f1661c923b5dff6e32f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stores the market prices of securities scraped from Bank Hapoalim, by owner, security and date, in
  the new `poalim_security_prices` table. `uploadPoalimSecurityPrices` (scraper role) upserts them in
  one transaction: a history close overwrites a last known price for the same date, never the other
  way round, and a price sent again unchanged has its `fetched_at` re-stamped. A history close that
  differs from the stored one is never written: the bank rewrote the security's history, so the upload
  records a restatement in the new `poalim_security_price_restatements` table and reports every open
  restatement of the business in `pendingRestatements`. Each stored price records the restatement it
  was written under. Once the user approves, `applyPoalimSecurityPriceRestatements` (scraper role)
  replaces the security's history with a full one fetched again and closes its open restatements; it
  refuses a stale fetch, a history that starts late or stops short of a close stored before the
  rewrite, and a security with no open restatement.
  `poalimSecurityPriceTargets` (scraper role) lists the securities to fetch prices for, each with the
  day to fetch from.

- [#4771](https://github.com/Urigo/accounter-fullstack/pull/4771) [`b13ce9c`](https://github.com/Urigo/accounter-fullstack/commit/b13ce9c11b690909367418625e2307421bae54f2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Provider integrations can record the business that represents the provider in the books: a new
  `provider_credentials.business_id` column, exposed as `providerCredentials.businessId` and
  `providerCredentials.business`, set via an optional `businessId` argument of `setDeelCredentials` or
  the new `setProviderBusiness` mutation (`null` clears it). The business must belong to the
  workspace. The column starts empty — set it per workspace in the Deel integration settings.
  Changing only the business no longer moves the credentials' `configuredAt`.

- [#5025](https://github.com/Urigo/accounter-fullstack/pull/5025) [`158de20`](https://github.com/Urigo/accounter-fullstack/commit/158de20d6b056889841b00512d2b5b7edf5c6212) Thanks [@gilgardosh](https://github.com/gilgardosh)! - **Breaking:** the server's cron-jobs API is renamed to match the Manual Automations screen, since
  nothing schedules these jobs. The `runCronJobs` mutation is now `runManualAutomations`, and its
  types are renamed: `CronJobsRun` → `ManualAutomationsRun`, `CronJobEvent` →
  `ManualAutomationEvent`, `CronJobStep` → `ManualAutomationStep`, `CronJobStepState` →
  `ManualAutomationStepState` and `CronJobStepStatus` → `ManualAutomationStepStatus`. The server
  module moves from `cron-jobs` to `manual-automations`.
  
  The deprecated `mergeChargesByTransactionReference`, `flagForeignFeeTransactions` and
  `calculateCreditcardTransactionsDebitDate` mutations are removed, together with the
  `MergeChargesByTransactionReferenceResult`, `MergeChargesByTransactionReferencePlan` and
  `FlagForeignFeeTransactionsResult` types. Use `runManualAutomations` instead.
  `fetchDeelDocuments` stays (deprecated), as the only way for an accountant to pull Deel documents.

- [#5189](https://github.com/Urigo/accounter-fullstack/pull/5189) [`c374699`](https://github.com/Urigo/accounter-fullstack/commit/c374699be54ad37c977c2cfedab2e02f03070918) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fill in form 1214 record 1000 amounts that Accounter can compute, under the profile's overrides.
  `report1214` gains an `amounts` field: one row per code of the report, sorted by code, with the
  amount used, its `source` (`COMPUTED` or `OVERRIDE`), the computed amount (also when an override
  replaces it) and the code's Hebrew name for computed codes. Only codes whose meaning the SHAAM
  layout specification states and that Accounter holds exactly are computed; for now that is code 165,
  the total of the R&D investments stored in the 1214 profile. Every other code, including the
  required ones, still comes from the profile's amount overrides. An override wins whenever it is
  set, so an override of 0 replaces the computed amount. No code is computed from the books yet. Once
  one is, the books are read only for the active business and a supported tax year; otherwise, or
  when the tax computation fails, the report carries an `accounter.amounts.computationSkipped` /
  `computationFailed` warning (without internal error details) and uses the overrides alone.

- [#5185](https://github.com/Urigo/accounter-fullstack/pull/5185) [`017ee76`](https://github.com/Urigo/accounter-fullstack/commit/017ee76524322fc0ed134e360b76e5a00d32f4fc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add the form 1214 profile API to the `report-1214` module: the data of the annual company report
  that the books cannot supply, stored per owner and tax year. The `report1214Profile(ownerId, year)`
  query returns the stored profile, or empty defaults when nothing is saved yet. The
  `updateReport1214Profile(ownerId, year, input)` mutation saves it block by block: company
  overrides (registered name, phone, fax, email, occupation, addresses, withholding file number),
  declarations, preparer, attachments, bank account, other taxable income, capital-gains summary,
  qualifying company, related companies, R&D investments and record 1000 amount overrides. An
  omitted block is kept, a provided block replaces the stored one, and `null` clears it. Blocks are
  stored in the input shape of `@accounter/opcn1214-generator`. Invalid input is rejected with
  `BAD_USER_INPUT` naming the field: unknown phone prefixes, phone numbers that are not 7 digits,
  non-digit file numbers, lists over a 50-item size limit, and amount codes that are unknown,
  repeated or derived by the report. The form's own limits (3 related companies, 5 R&D investments, 5
  reportable positions) are not enforced on save; the report validation reports them. An amount
  override of 0 is kept, which leaves a code that does not allow zero out of the report. `ownerId` defaults to the caller's active
  business, and writes to any other business are refused with `FORBIDDEN`.

- [#5188](https://github.com/Urigo/accounter-fullstack/pull/5188) [`7dc4d1c`](https://github.com/Urigo/accounter-fullstack/commit/7dc4d1cf2d6fbe32fa7915ce786e784456151c69) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add the form 1214 report query. `report1214(ownerId, year)` builds the
  `@accounter/opcn1214-generator` input of an owner's tax year from the books (company number,
  registered name, VAT and withholding file numbers, address, email and phone of the business) and the
  stored 1214 profile and shareholders, with profile overrides winning, and returns its `validation`
  (errors and warnings, each with a rule ID, path, code, record and spec reference) and the `file` to upload
  to SHAAM (Windows-1255 bytes as base64, with the generator's warnings and the zero-amount codes left out, by record and code).
  `file` is null with a `REPORT_1214_VALIDATION_FAILED` error while validation has errors. Data the
  books and the profile cannot supply is reported as `accounter.*` issues: an unsupported tax year, a
  missing company number, address or phone (including a business phone that is not an Israeli number
  form 1214 accepts), unanswered required declarations, and amount overrides of codes the report
  derives (left out, as a warning) and an incomplete stored bank account (left out, as a warning). The withholding file number is read from the admin business as the 6111 report reads it (now a shared helper, which also compares the company's own number trimmed, so a VAT number stored with stray whitespace is no longer picked as the withholding file in either report). Record 1000 amounts come only from the profile's overrides for
  now. `report1214SupportedYears` lists the tax years the report can be generated for.

- [#5184](https://github.com/Urigo/accounter-fullstack/pull/5184) [`22c8bdb`](https://github.com/Urigo/accounter-fullstack/commit/22c8bdbace9fdc6b9969356f3e7454e8aff92c5b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - New `report-1214` module with a shareholders API for the annual company report (form 1214). The
  `shareholders(ownerId, year)` query lists an owner's shareholders for a tax year in report order.
  `setShareholders` replaces the year's list in one transaction, and `copyShareholdersFromYear`
  copies one year's list into a year that has none yet (`SHAREHOLDERS_TARGET_YEAR_NOT_EMPTY`
  otherwise). ID numbers are stored zero-padded to 9 digits, and several shareholders may share the
  placeholder IDs 999999964 and 999999998. Invalid rows (more than 99 rows, names over 200
  characters, percentages outside 0-100 or with more than 4 decimals, repeated IDs) are rejected with
  `BAD_USER_INPUT` naming the row. A linked `businessId` must belong to the owner. `ownerId` defaults
  to the caller's active business, and writes to any other business are refused with `FORBIDDEN`.
  Merging businesses moves shareholder links to the merge target.
  An explicit `ownerId` also requires the caller to be a `business_owner` or `accountant` of that
  business.
  Without an `ownerId`, the role is checked in the active business, so it holds after a business
  switch too.

- [#4471](https://github.com/Urigo/accounter-fullstack/pull/4471) [`2e9364d`](https://github.com/Urigo/accounter-fullstack/commit/2e9364d8d4654fe4c2216e70dac487f51780d135) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a re-run OCR action for documents stuck on `UNPROCESSED`.
  
  A batch of documents was inserted with `type = 'UNPROCESSED'` and no extracted information at all —
  no amount, date, serial or counterparty — because the email-ingestion path catches every OCR failure
  and falls back to `UNPROCESSED` (`email-ingestion-ingest.provider.ts`). The document is still
  inserted and the ingest still reports `INSERTED` with its idempotency key persisted, so replaying
  the source email answers `DUPLICATE` and cannot recover it. The Cloudinary `file_url` survives,
  though, which is enough to extract from the file again.
  
  New mutations `reprocessDocumentOcr(documentId)` and `batchReprocessDocumentsOcr(documentIds)`
  re-fetch that stored file through the existing SSRF-hardened `fetchRemoteDocument`, run it back
  through `getOcrData`, and report which fields were filled. Surfaced in the client as a "Re-run OCR"
  item in the document actions menu and, on the documents screen, a bulk button over the unprocessed
  documents currently listed (pair it with the "Invalid documents only" filter).
  
  The write is additive on purpose: a column is filled only where the document is empty, so a value an
  accountant corrected by hand is never overwritten. The exception is `documentType`, which is replaced
  only while the document is still `UNPROCESSED`. A pass that extracts nothing new writes nothing at
  all, rather than bumping `updated_at` and dragging the charge's accountant approval back to `PENDING`
  for no gain.
  
  That rule is enforced by the UPDATE statement rather than by the caller. Minutes pass between reading
  a document and writing it back, and deciding which columns are blank from the pre-OCR read would mean
  overwriting a field an accountant filled during the extraction, using a decision made before they
  touched it. `COALESCE(column, $param)` — the reverse of the usual argument order — makes "never
  overwrite" a property of the statement, and repeating the conditions in its `WHERE` clause keeps a
  pass with nothing to contribute from matching any row at all.
  
  The document's owner is checked against the request's write target up front. Reads span the whole
  business scope while writes are pinned to one business, so the all-documents screen can list a row
  this request cannot write to; catching that late would mean paying for a download and an OCR call
  first.
  
  The documents table gains a selection column, keyed by document id so a selection survives paging,
  sorting and filtering, and a batch menu beside it offering "Re-run OCR" and "Delete" over the
  selected rows. It also gains an opt-in `preview` column showing each document's stored image,
  hidden by default because it costs one image request per visible row.
  
  When the stored original cannot be sent to OCR — the two MIME allowlists in play disagree in both
  directions, so a GIF is refused by the fetch layer and a HEIC is refused by the model — the Cloudinary
  `.jpg` derivative is used instead rather than failing.
  
  Two limits worth knowing. Nothing in the schema records whether OCR ever ran, failed, or was
  deliberately skipped, so the action cannot tell a recoverable failure from a document that will
  always be unreadable — retrying the latter costs an OCR pass and changes nothing. And the mutation
  holds the request open for the whole extraction (tens of seconds per document, no job queue in this
  server), which is why a batch is capped at 20 documents and runs three at a time.

- [#5376](https://github.com/Urigo/accounter-fullstack/pull/5376) [`3b579d5`](https://github.com/Urigo/accounter-fullstack/commit/3b579d592b08d93ba55e442024a4493fee308f98) Thanks [@gilgardosh](https://github.com/gilgardosh)! - New `scraperAccountsSetUp(source, accounts)` query for scraper API keys: which of the given
  accounts and cards an upload from that source would be refused for (`ACCOUNT_NOT_SET_UP`), and
  why (not set up, no bank details, or another bank or branch), without uploading anything. It
  checks them with the same rule the source's uploads use, so the pre-check and the upload cannot
  disagree. `LEUMI` is the first source it supports.

- [#5565](https://github.com/Urigo/accounter-fullstack/pull/5565) [`dcbec48`](https://github.com/Urigo/accounter-fullstack/commit/dcbec48742a159272501205241b3a3f48c27d7fc) Thanks [@Urigo](https://github.com/Urigo)! - The scraper app links each new and changed transaction to its charge in Accounter. The upload
  results' `InsertedTransactionSummary` and `ChangedTransaction` carry a `chargeId`: the charge the
  scraped row is in, found through its transaction or, for a securities execution, the execution's
  charge link. A row without a charge (a SWIFT message, a security's reference data) has none and is
  shown without a link, as is every row when the Accounter address is not set in Settings.

- [#4832](https://github.com/Urigo/accounter-fullstack/pull/4832) [`ebf75a7`](https://github.com/Urigo/accounter-fullstack/commit/ebf75a71a3a6e33a99531667d989164e14a5f797) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Expose a sale's or redemption's capital gain as `SecurityExecution.capitalGain`, from the FIFO lots
  of its account, at the Bank of Israel rates of the trade dates: in the origin currency, nominal, and
  split into price and exchange-rate parts, plus the s.88 inflationary amount and real gain using the
  CPI known on the trade dates — a company's split; an individual's foreign-currency securities take
  the exchange rate as the index, as the bank does. It is broken down by lot.

- [#4669](https://github.com/Urigo/accounter-fullstack/pull/4669) [`e12d29b`](https://github.com/Urigo/accounter-fullstack/commit/e12d29bd67edffd02220d0f45d502c29352c7f08) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a per-tenant securities ledger configuration: a new `user_context.securities_context` jsonb
  holds the general foreign-securities business, the tax categories that securities fees, dividends,
  bond interest, withheld tax and redemption gains/losses are booked to, plus the sort code new
  securities tax categories are created under. It supersedes the `foreign_securities_business_id` and
  `foreign_securities_fees_category_id` columns: their values are copied in by the migration, they are
  only read as a fallback, and a legacy `updateAdminContext` change to them is mirrored into it. It is
  exposed as `AdminContextInfo.securitiesContext` and set through the new `updateSecuritiesContext`
  mutation (business owners and accountants), which checks that every id belongs to the tenant.

- [#5483](https://github.com/Urigo/accounter-fullstack/pull/5483) [`9b5342c`](https://github.com/Urigo/accounter-fullstack/commit/9b5342c1743dd18e8d846783c8e8d8c50ebedd4c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a year-end securities fair value financial charge. Marketable securities held on 31/12 are
  measured at their 31/12 price per unit, entered by hand on the security's page
  (`upsertSecurityPrice` / `deleteSecurityPrice`, `SecurityBusiness.prices`), against the FIFO cost
  of the units held. The difference is booked per security to a fair value adjustment and an
  unrealized gain or loss, at the 31/12 exchange rate, and every entry is reversed on 1/1 of the next
  year, so the annual reports show fair value while sales, exchange revaluation and later years keep
  working from cost. Long-Term Investments stay at cost. Three new securities tax categories configure
  it (`FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT`, `_GAIN`, `_LOSS`). The charge is generated with
  `generateSecuritiesFairValueCharge` and from the annual audit's financial charges step, where it is
  required once the adjustment category is set. The unrealized gain or loss is taken out of taxable
  income (tax report `securitiesFairValue`, SHAAM 6111 lines 190/200).
  
  A Securities Year-End Prices screen (`/securities/year-end-prices?year=`) lists every Marketable
  security held on 31/12 with its units, FIFO cost and price, and saves the prices of the year at once
  (`securitiesYearEndPrices`, `setSecuritiesYearEndPrices`). When the charge lacks prices, its ledger
  validation reports them (`LedgerValidation.missingSecurityPrices`) and the charge errors link to the
  screen for that year.

- [#4796](https://github.com/Urigo/accounter-fullstack/pull/4796) [`eeea419`](https://github.com/Urigo/accounter-fullstack/commit/eeea419fee7c4c61f164952fda3a64fef5742d0b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Resolve the counterparty of a foreign-securities charge that holds trades of more than one
  security. Each traded security is its own business, so a charge that held two of them had two
  counterparty candidates, no counterparty, and was flagged as missing one.
  
  - When another security in the same charge was bought or sold, a security whose trades cancel out
    within the charge (a buy reversed by a sell of the same amount, as when a trade is rebooked to
    another series) no longer competes with it for the counterparty. A reversal on its own is still
    the charge's subject: a charge holding only a buy and the sell that cancels it keeps that
    security as its counterparty, and a reversed security is never dropped in favour of a candidate
    that is not a security. Fees are left out of the netting, which is rounded to the cent. This
    applies to both the single-charge path and the charges list.
  - A charge spanning several securities with real exposure in each (say, a switch from one fund to
    another) has no single counterparty and is no longer flagged as missing one, provided every
    candidate is a traded security. The tenant's general foreign-securities business, which stands
    for an unrecognized trade, does not count as one, so such a charge is still flagged.
  - A stock distribution's charge, which books the execution directly and holds no transaction,
    takes the distributed security's business as its counterparty (found by the execution's Poalim
    key, or its ISIN). Before, it had no counterparty at all. A merged-in commission fee doesn't
    change that.
  - The securities ledger books its main entries in the transactions' order rather than the order
    their lookups finish, and lets every bought security whose balance across the charge is still a
    debit keep it as a holding. Before, only the first booked main entry was allowed to stay
    unbalanced, so on a charge buying two securities the other one was reported as unbalanced; a
    security sold beyond what the charge bought is still reported.
  - New GraphQL fields: `ForeignSecuritiesCharge.counterparties` (the main-counterparty candidates),
    and `ChargeSecurity.netAmount` and `ChargeSecurity.isOffsetting`. Both read the charge's
    transactions by the security's business, so a security is offsetting exactly when it was left
    out of `counterparties`.
  - The charges table shows "N securities", with a popover listing them, instead of a red "Missing"
    for a multi-security charge. On a charge of several securities, the Foreign Securities section
    shows each security's role: main counterparty, counterparty k of N, or nets to zero. Securities
    that cancel out are dimmed and listed last. Every security shows its net amount.

- [#5244](https://github.com/Urigo/accounter-fullstack/pull/5244) [`31245bc`](https://github.com/Urigo/accounter-fullstack/commit/31245bc7ff43845e8dd30d20f49042ce5661f96d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Securities holdings can be narrowed to one account. The securities screen and a security's business
  tab gain an account picker: "All accounts" keeps the combined view, and picking one recomputes the
  positions (and, on the business tab, the execution history) from that account's executions only.
  `securityHoldings` and `securityBusinessHistory` take an optional `financialAccountId`, and the new
  `securityAccounts` query and `SecurityBusinessHistory.accounts` list the accounts securities were
  traded in.

- [#4829](https://github.com/Urigo/accounter-fullstack/pull/4829) [`89caeb2`](https://github.com/Urigo/accounter-fullstack/commit/89caeb24f7e08c54a7f5bcf6812cc6f46136de26) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Book sales of securities from their FIFO lots. A sale used to be booked as is, crediting the
  securities account with the proceeds, so no gain or loss was recognised. It is now booked like a
  redemption: the securities account gives up the FIFO cost at the cash leg's rate, and the difference
  is a gain or loss (`(sell price − buy price) × units × sale rate`). A sale with withheld tax, and a
  cancelled sale, keep the base entry with a ledger error. Existing sale ledgers change when
  regenerated; ledgers in a locked period are not touched.

- [#4830](https://github.com/Urigo/accounter-fullstack/pull/4830) [`6e997ca`](https://github.com/Urigo/accounter-fullstack/commit/6e997ca4311e7720c81bac16e9140257ee7c06b8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Book the exchange-rate part of a securities sale or redemption apart from its price part. A second,
  local-currency entry books each lot's cost × the change since the rate the securities account
  carries it at: the rate the purchase's cash movement was booked at (a dividend in kind's value
  date), or the rate of the last revaluation of the account it was held over, read from the
  revaluations actually booked. The account then gives up exactly what it carried the units at.
  
  - **New securities tax categories:** exchange-rate gain and loss on the sale of foreign securities.
    They are offered from the charge's ledger errors like the others, and can be pointed at the
    exchange-revaluation category to merge them.
  - Until they are set, or when a purchase's cash movement is not found, the disposal is still
    booked, without the rate entry, and the year-end revaluation takes the rate PnL up as before.

- [#4839](https://github.com/Urigo/accounter-fullstack/pull/4839) [`4bb7a0e`](https://github.com/Urigo/accounter-fullstack/commit/4bb7a0e8c8ddf4e534479bf52edfd53abde0a4b5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add `Query.securitiesSemiAnnualReport(year, half, priorYearsLosses, businessId)`: the semi-annual
  securities report (Income Tax Ordinance s.91(d)) — the half-year's sales turnover, real capital
  gains and losses, dividend and interest income, securities expenses, the tax on them and the
  advance due, as the accountant files it with the Tax Authority.
  
  Sales and redemptions are priced from their FIFO lots (`getSecurityCapitalGain`: Bank of Israel
  rates of the trade dates, CPI inflationary amount — a company's real gain). Dividends and interest
  come from the ledger's securities income tax categories, and the tax withheld on each record is
  split into foreign and Israeli tax by the execution behind it. A company is taxed at the regular
  corporate rate on all of it but local dividends (s.126(b)); foreign tax is credited per income
  bucket, capped at the tax on it, and Israeli tax withheld at source reduces the advance.
  Carried-forward losses are an input, and the second half carries the first half's unused loss. A
  capital loss of the year also offsets the securities dividends and interest (s.92(a)(4)). The
  securities expenses — what the ledger booked on the securities fees and the new
  `FINANCIAL_CONSULTANCY` securities tax category — come off the capital gain, then the income. What
  cannot be worked out is listed as issues rather than guessed.
  
  Also adds `SecuritiesTaxCategoryKey.FINANCIAL_CONSULTANCY`: a securities settings slot for the tax
  category investment advice is booked to; the ledger does not book to it.

- [#4785](https://github.com/Urigo/accounter-fullstack/pull/4785) [`13fa09e`](https://github.com/Urigo/accounter-fullstack/commit/13fa09ee95f9527d24f844643ccec662ad64d408) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Book Poalim stock distributions paid as a dividend in kind. Such an execution has no cash leg, so no
  bank transaction ever brought it into a charge and nothing booked it.
  
  - Ingesting securities executions now creates a `FOREIGN_SECURITIES` charge for each dividend in
    kind no charge books yet, and links the two in the new `charges_securities_executions` table.
    Cancelled distributions, distributions the bank later cancelled, and executions in a locked
    ledger period are skipped. The check runs over the
    whole owner, so distributions ingested earlier are picked up by the next upload.
  - The securities ledger books each linked distribution as Dr Foreign Securities [trade currency] /
    Cr foreign or local dividend income (by the issuer's locality), at the gross value of the shares
    and the ledger's exchange rate. A bank rate that differs is reported as a ledger error; withheld
    tax, a cancelled distribution and distributions other than a dividend in kind are reported and
    not booked.
  - The commission check now covers distributions. When the bank's commission fee sits in a charge of
    its own, the error asks to merge it into the distribution's charge.
  - A linked execution counts as charge content: the charge is not cleaned up as empty (deleting it
    explicitly dismisses the distribution, so the next upload does not recreate it), a merge moves
    the link (and types the merged charge as foreign securities), validation stops asking it for
    transactions or a counterparty, and the charges list filters and sorts it by the execution's date.
  - Units received as a dividend in kind now cost their gross value in the FIFO cost basis, so a
    later sale or redemption of them can be booked.
  - The charge's securities section and the security's history show the linked execution, and the
    executions table gains a gross value column.

- [#5348](https://github.com/Urigo/accounter-fullstack/pull/5348) [`51b3ff0`](https://github.com/Urigo/accounter-fullstack/commit/51b3ff054d924580624e19bfd3325c46d3867c20) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Split securities holdings into two groups, Marketable and Long-Term Investments, each with its own
  tax categories. Each security has a group (`isTradable`: Marketable when true, the default), set
  from its business page or with the `updateSecurityBusinessTradability` mutation. A securities
  financial account now keeps a Long-Term Investments tax category per currency next to its usual
  (Marketable) one (`CurrencyTaxCategory.nonTradableTaxCategory`, edited in the account dialog), and
  the securities ledger books a Long-Term Investments security's buys, sales and stock dividends under
  it. A missing one gets a quick-fix button in the charge's errors. Set the account's Long-Term
  Investments categories before moving a security there, and regenerate the ledger of its charges
  after changing its group.

- [#5546](https://github.com/Urigo/accounter-fullstack/pull/5546) [`ee1e599`](https://github.com/Urigo/accounter-fullstack/commit/ee1e599c2e2ace7cd051973cc77bb640bd91ff0b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Reads the securities' market prices scraped from Bank Hapoalim. `SecurityBusiness.marketPrice(date)`
  is the last price stored on or before a date, and `SecurityBusiness.marketPriceHistory(from, to)`
  lists the stored prices in a range. Each `SecurityMarketPrice` carries its own date and source, the
  bank's raw close, currency divider and currency code, and the price of one unit in the units the
  owner's executions count on that date. For a foreign security that price undoes the bank's split
  adjustment, using the splits the owner's execution records show and the bank's recorded rewrites of
  its price history. For any real price (every Tel Aviv price, and a last known one) it multiplies
  back a price from between a split taking effect and the bank booking it.
  `SecurityPosition.marketValue(date)` values a position on a date, in the price's currency and in
  the local currency, valuing each account's units with a split counted from that account's own
  booking of it. Its `splitAdjustmentConfirmed` says whether that value is settled. A split whose
  ratio cannot be read for certain (not a whole multiple, accounts disagreeing, or read off a holding
  traded in the booking lag with nothing to confirm it), and a split booked under another of the
  security's keys, convert nothing and leave unconfirmed every value that may lie across them. A
  split another key books as the same event as a resolved split of the key (a dual listing) joins
  it instead, each account counting it from its own booking.
  A rewrite of the bank's history that fits a later split and, read as a late rewrite, an earlier split
  of the same ratio too is given to neither until a later rewrite settles it: both splits stay
  unconfirmed meanwhile.

- [#4731](https://github.com/Urigo/accounter-fullstack/pull/4731) [`71db49d`](https://github.com/Urigo/accounter-fullstack/commit/71db49dcfb3630fbe9765bcea0c082224da1e0b3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Foreign-securities ledgers now book withheld tax to a local or a foreign tax category, by the
  issuer's country (as the income line already does): `SecuritiesTaxCategoryKey`
  `DIVIDEND_WITHHOLDING_TAX` and `BOND_WITHHOLDING_TAX` are replaced by
  `FOREIGN_`/`LOCAL_DIVIDEND_WITHHOLDING_TAX` and `FOREIGN_`/`LOCAL_BOND_WITHHOLDING_TAX`. A migration
  moves the tax category already set for each to its foreign key; the local ones start unset and are
  asked for from the charge's ledger errors. Stored ledger records are not changed — regenerating a
  charge's ledger suggests the new split.

- [#5470](https://github.com/Urigo/accounter-fullstack/pull/5470) [`15685f2`](https://github.com/Urigo/accounter-fullstack/commit/15685f245e439b2b50d836e69c8b260ada81cce2) Thanks [@Urigo](https://github.com/Urigo)! - Business suggestion data gains `transactionRules`: a rule suggests its business for a transaction
  when every condition it sets holds: all of its `phrases` in the description, an exact signed
  `amount`, a `sourceOrigin`, and a `direction` (`INCOME` or `EXPENSE`). They are matched together
  with the phrases: the higher priority wins, then the rule with more conditions. They are exposed as
  `Suggestions.transactionRules`, set through `SuggestionsInput.transactionRules` (and the
  `accounter_update_business` / `accounter_create_business` MCP tools), and replace the per-tenant
  business ids that were hard-coded in the transaction suggestions resolver. Saving a business's
  suggestions no longer drops its `emailIngestion` settings.

- [#5395](https://github.com/Urigo/accounter-fullstack/pull/5395) [`297744a`](https://github.com/Urigo/accounter-fullstack/commit/297744a589c2e1833ec1fbf4d5e8ed0d4fcb7e2d) Thanks [@Urigo](https://github.com/Urigo)! - Super-admin dashboard. The new `adminTenants` query lists every tenant with its country,
  registration date, member count, pending invitations and latest invitation; it refuses anyone who is
  not a super-admin. It reads across tenants by widening the RLS read scope for one transaction, so the
  super-admin is not made a member of any tenant. In the client, a "Super Admin" sidebar link (desktop
  and mobile, super-admins only) opens `/admin`, which lists the tenants and creates new ones from a
  dialog; the "Create Tenant" user-menu item is gone, and `/admin/create-tenant` redirects to the
  dialog. `bootstrapNewClient` now refuses a business name a tenant was already created under: the
  tenant id comes from the name, so the second create used to reuse the first tenant and invite the new
  owner into it.

- [#5634](https://github.com/Urigo/accounter-fullstack/pull/5634) [`9e9b3a6`](https://github.com/Urigo/accounter-fullstack/commit/9e9b3a624264db73703a9a190b6e066bb1c8133b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax categories and businesses follow their sort code's default IRS code unless they set their own,
  and the forms say which. Below the IRS code field, a note says "Derived from sort code …" when the
  tax category or business has none of its own. The note appears in the tax category form, the
  new-tax-category dialog, the business configuration and the new-business dialog. An IRS code equal
  to the sort code's default is flagged as a redundant override, with a button that clears it. Any
  other IRS code is shown as an override of the default it replaces. The tax category page header,
  the tax categories table and the businesses table show a derived IRS code, muted, and mark a
  redundant override. Picking a sort code that has a default clears the entity's own IRS code instead
  of copying the default in. Picking one without a default keeps a deliberate override, but clears an
  IRS code that is only a copy of the previous sort code's default.
  
  `insertTaxCategory` and `insertNewBusiness` no longer copy the sort code's default into an entity
  created without an IRS code; the reports already fall back to the sort code's default.
  `updateTaxCategory`, `updateBusiness` and `batchUpdateBusinesses` clear the IRS code when `irsCode`
  is an explicit `null`, so the entity follows its sort code again; an omitted `irsCode` still keeps
  the stored one. Clearing a business's IRS code in its configuration form used to be ignored on save;
  it now clears it. Existing tax categories and businesses are not changed.

- [#5619](https://github.com/Urigo/accounter-fullstack/pull/5619) [`eaf703d`](https://github.com/Urigo/accounter-fullstack/commit/eaf703d06cb06f065ccc334b259a51a8eea3735b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax categories take a `revalueAtYearEnd` flag (`tax_categories.revalue_at_year_end`, off by
  default). The year-end exchange revaluation charge (`generateRevaluationCharge`) also revalues the
  foreign-currency balance of every flagged tax category of the business, in each currency it holds,
  against the exchange revaluation tax category, as it does the tax categories of the financial
  accounts. It is for balances held with a supplier in foreign currency, such as Deel credits and
  deposits. A flagged tax category that is also an account's is revalued once, as the account's. The
  flag is set on the tax category page and form, shown in the tax categories table, and accepted by
  `insertTaxCategory`, `updateTaxCategory` and the MCP `accounter_create_tax_category` tool. It takes
  effect when the revaluation charge's ledger is generated again.

- [#5442](https://github.com/Urigo/accounter-fullstack/pull/5442) [`07395d5`](https://github.com/Urigo/accounter-fullstack/commit/07395d55066396e413975a2b24d8e6eb7c06d980) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax incentive regimes gain what annual form 973 needs. `development_area` accepts `DISTRIBUTED` (a
  distributed enterprise, מפעל מבוזר) with its `area_a_share`, and a regime records its approval
  (`approval_status`, `approval_authority`, `approval_date`: form 973 Part A field 3). A migration adds
  the columns and their constraints (the share is set exactly for a distributed enterprise; the
  authority and date only for a received approval). `taxIncentivesForYear` derives `requiresForm973`,
  `technologyEnterprise`, `firstBenefitYear` (the Part E baseline), `areaAShare` and `approval`, and its
  statutory rates list both the area A and the other-area rate of a distributed enterprise. Form 901א
  carries `DISTRIBUTED` in its header, and its printed sheet ticks both development area boxes for it.
  The admin "Tax incentives" section edits the new fields (the share is shown for a distributed
  enterprise, the authority and date for a received approval). Nothing computes form 973 yet.
  A regime whose approval status is not recorded (every existing row, until someone fills it in) is an
  open question, not a "no": when the best recorded status is `REQUESTED` or `NONE` and another active
  form 973 regime is not recorded, the derived approval has a `null` status. `RECEIVED` still wins.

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

- [#4592](https://github.com/Urigo/accounter-fullstack/pull/4592) [`66402a5`](https://github.com/Urigo/accounter-fullstack/commit/66402a500987c81b2d3fc530694b0f996430983c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Keep date-only values as `TimelessDateString` (`yyyy-mm-dd`) end to end, so calendar days no longer
  shift with the server's or browser's timezone:
  
  - Postgres `date` / `date[]` columns are read as `yyyy-mm-dd` strings (custom node-pg type parsers)
    and typed `TimelessDateString` by pgtyped (`typesOverrides`), instead of server-local `Date`s.
  - `Charge.min/max{Event,Debit,Documents}Date` and `LedgerRecord` / `SingleSidedLedgerRecord`
    `invoiceDate` / `valueDate` are now `TimelessDate` instead of `DateTime`: they return the day
    (`2026-05-01`), not a timezone-dependent ISO timestamp.
  - Server-side day arithmetic uses new timezone-independent helpers, fixing days that moved west of
    UTC: VAT / PCN874 report months, document and bank-deposit date inputs, salary and reserve ledger
    dates, revaluation dates, exchange-rate dates, corporate tax rates and more.
  - The tenant's calendar days are reckoned in `Asia/Jerusalem` (a `TENANT_TIMEZONE` constant, to be
    derived per tenant later) instead of the server's timezone: "today" (document dates and due
    dates, default VAT month, contract billing month, sync windows), current-year checks, the day of
    absolute instants (Otsar Hahayal and Poalim securities dates, balance-charge value dates) and the instant a day starts at (day-only crypto rate lookups, Green Invoice
    `firstPayment`).
  - `TimelessDateString` is now the pattern `${number}-${number}-${number}` instead of a union of
    every day in 2000-2049, which kept server type-checking fast and allows earlier years.
  - Client: the charges table, charge matching, ledger tables and CSV exports read these fields as
    calendar days, and every `dd/MM/yy` date cell (transactions, documents, business trips,
    depreciation, bank deposits) formats the `yyyy-mm-dd` string directly through a shared
    `formatTimelessDate` helper instead of `new Date(...)`, which showed the previous day west of UTC.

- [#5469](https://github.com/Urigo/accounter-fullstack/pull/5469) [`d983e6d`](https://github.com/Urigo/accounter-fullstack/commit/d983e6d1f4760940799df82f44fcdcd272687d8e) Thanks [@Urigo](https://github.com/Urigo)! - A new manual automation step, `MERGE_TRANSFER_ORDER_DOCUMENTS`, merges the charges of the invoices a
  bank transfer names into the charge of the transfer. It reads the invoice numbers in the transfer
  order's reference and payment details, and matches documents the business received that are not
  paid yet. It merges only when the documents add up to the amount sent in the same currency, were
  issued by the transaction's counterparty (when it has one), and no other transfer names them.

- [#5454](https://github.com/Urigo/accounter-fullstack/pull/5454) [`e71e032`](https://github.com/Urigo/accounter-fullstack/commit/e71e03201b063b8d38b464d1c5ed284fa79f4053) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The charges tables, All Charges included, now flag a bank deposit charge that is not assigned to a
  bank deposit yet: a "No deposit assigned" warning with a red dot under the Tax Category / Trip
  column, whose tooltip says to expand the charge to assign it. A charge that is assigned shows its
  deposit's name there instead. The server adds `BankDepositCharge.deposit`, the deposit the charge
  is assigned to (null until it is).

- [#5222](https://github.com/Urigo/accounter-fullstack/pull/5222) [`f448eea`](https://github.com/Urigo/accounter-fullstack/commit/f448eeaee335b82a1ba1a7b28d705d692a0c08d9) Thanks [@Urigo](https://github.com/Urigo)! - - **Server**: new `uncategorizedTransactionGroups` query: transactions with no counterparty,
    grouped by normalised source description, with count, per-currency totals, date range and
    sample transaction and charge ids per group, paged and filterable by date, minimum size and key.
  - **MCP**: new read tool `accounter_list_uncategorized_transaction_groups` over it, so an agent
    categorising a new business decides a few hundred groups instead of paging thousands of rows.

- [#4904](https://github.com/Urigo/accounter-fullstack/pull/4904) [`717f281`](https://github.com/Urigo/accounter-fullstack/commit/717f28197b5148e050959619c3a36af42ef33813) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Create a charge for uploaded documents from the MCP.
  
  - `accounter_upload_documents` now takes exactly one of `chargeId` (an existing charge) or
    `newCharge` (`{ description?, tagIds? }`). `newCharge` creates one charge for all the call's
    documents, the same document-only charge the ingestion email produces. The result returns its
    `chargeId` with `chargeCreated: true`.
  - `batchUploadDocuments`, `batchUploadDocumentsFromUrls` and `batchUploadDocumentsFromGoogleDrive`
    accept a `newCharge: NewDocumentsChargeInput` (description and tags) when no `chargeId` is given.
    The new charge is created after processing, in one transaction with its tags and documents, and
    only if at least one document succeeded, so a failed batch no longer leaves an empty charge.
  - `batchUploadDocuments` now reports each file's failure on its own position instead of failing the
    whole batch, and returns results in input order (they used to come back in completion order).

- [#4609](https://github.com/Urigo/accounter-fullstack/pull/4609) [`9487ae5`](https://github.com/Urigo/accounter-fullstack/commit/9487ae5d527bf879fbcf010552120e2ae8a369ec) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add `VatReportResult.summary`, the monthly VAT totals as filed in the PCN874 header.
  
  Until now the VAT report's totals existed only on the client, as a reduction over the report rows
  whose definitions differ from the PCN874 file: taxable sales included zero-VAT rows, "equipment
  inputs" was a pre-VAT amount where the file reports VAT, and other inputs VAT and the record counts
  were not computed at all. Any other consumer (the MCP connector, API users) would have had to
  re-implement that logic, and would still disagree with what was filed.
  
  The new `summary: VatReportSummary!` field mirrors the PCN874 header: `taxableSalesAmount`,
  `taxableSalesVat`, `salesRecordCount`, `zeroValOrExemptSalesAmount`, `otherInputsVat`,
  `equipmentInputsVat`, `inputsCount` and `totalVat`, amounts as `FinancialAmount` in the local
  currency. It goes through the PCN874 path itself rather than a parallel implementation: the header
  totals are factored out of `getHeaderDataFromRecords` into `getPcn874Totals`, which no longer needs a
  licensed dealer id, and both the file header and the summary are built from it over the records
  `transactionsFromVatReportRecords` produces.
  
  The summary is the filed figure, so it always covers the whole month and ignores the `chargesType`
  filter. When the report is requested without one, its own income and expenses already are that
  month and are reused; when it is filtered, the month is fetched again exactly as `getPcn874String`
  fetches it. It is a lazy field resolver, so queries that do not select `summary` pay nothing for it.
  
  The totals carry over the header's current coverage: entry types it does not handle yet (for example
  `S2`, `Y` and `R`) are left out of the summary just as they are left out of the file.
  
  Fixed along the way: the VAT report and the PCN874 file parsed the requested month with
  `new Date(monthDate)`, which reads a date-only string as UTC midnight. On a server west of UTC that
  is the previous local day, so a first-of-month request covered the month before, and the PCN874
  file could even be stamped with the previous month. The month is now read from the date string's
  year and month (`vatReportMonthStart`), for the report's date range, its VAT-date-override bounds,
  and the PCN874 file. Servers at UTC or east of it are unaffected.

### Patch Changes

- [#4571](https://github.com/Urigo/accounter-fullstack/pull/4571) [`d394530`](https://github.com/Urigo/accounter-fullstack/commit/d394530d88cdc1243de19bd7a804acdc3fb26eac) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.71` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.71) (from `4.0.65`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.7` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.7) (from `0.49.6`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@12.0.3` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/12.0.3) (from `12.0.1`, in `dependencies`)
    - Updated dependency [`@whatwg-node/fetch@0.12.1` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.12.1) (from `0.12.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.127` ↗︎](https://www.npmjs.com/package/ai/v/7.0.127) (from `7.0.118`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.5` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.5) (from `18.0.4`, in `dependencies`)
    - Updated dependency [`pg@8.23.1` ↗︎](https://www.npmjs.com/package/pg/v/8.23.1) (from `8.23.0`, in `dependencies`)

- [#4589](https://github.com/Urigo/accounter-fullstack/pull/4589) [`9f62301`](https://github.com/Urigo/accounter-fullstack/commit/9f6230174015dd423047d703f55f13647a5efc37) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.3.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.3.0) (from `7.2.0`, in `dependencies`)

- [#4595](https://github.com/Urigo/accounter-fullstack/pull/4595) [`a5767e0`](https://github.com/Urigo/accounter-fullstack/commit/a5767e0992e9a4e1ae4325853602f9e683ed1790) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@183.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/183.0.0) (from `182.0.0`, in `dependencies`)

- [#4620](https://github.com/Urigo/accounter-fullstack/pull/4620) [`965d1e8`](https://github.com/Urigo/accounter-fullstack/commit/965d1e8b5092aeb1d92ec035b18f3eb5a8efdcb3) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@envelop/generic-auth@11.2.3` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/11.2.3) (from `11.2.1`, in `dependencies`)
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.24.4` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.24.4) (from `3.24.1`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.24.4` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.24.4) (from `5.24.1`, in `dependencies`)

- [#4630](https://github.com/Urigo/accounter-fullstack/pull/4630) [`c34c478`](https://github.com/Urigo/accounter-fullstack/commit/c34c47859583d665f842aed49c7581e281d231b2) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.223.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.223.0) (from `0.222.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/resources@2.12.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/2.12.0) (from `2.11.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.223.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.223.0) (from `0.222.0`, in `dependencies`)

- [#4631](https://github.com/Urigo/accounter-fullstack/pull/4631) [`008d263`](https://github.com/Urigo/accounter-fullstack/commit/008d2635cbe27948048e9e91cbe8cc0da6783ae4) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.81.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.81.0) (from `0.80.0`, in `dependencies`)

- [#4634](https://github.com/Urigo/accounter-fullstack/pull/4634) [`9c833a1`](https://github.com/Urigo/accounter-fullstack/commit/9c833a1af7a27d9aa0677e8db3648f061ea98439) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.78` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.78) (from `4.0.71`, in `dependencies`)
    - Updated dependency [`ai@7.0.137` ↗︎](https://www.npmjs.com/package/ai/v/7.0.137) (from `7.0.127`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.7` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.7) (from `18.0.5`, in `dependencies`)
    - Updated dependency [`uuid@14.0.3` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.3) (from `14.0.2`, in `dependencies`)

- [#4637](https://github.com/Urigo/accounter-fullstack/pull/4637) [`4c34566`](https://github.com/Urigo/accounter-fullstack/commit/4c34566eb79e5fc49a880e81d943a601a4f5bfe7) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@184.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/184.0.0) (from `183.0.0`, in `dependencies`)

- [#4638](https://github.com/Urigo/accounter-fullstack/pull/4638) [`1dc623a`](https://github.com/Urigo/accounter-fullstack/commit/1dc623ac7c9009f71a21c2b0e7257c6c299fc2c5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@google-cloud/pubsub@6.2.0` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.2.0) (from `6.1.0`, in `dependencies`)

- [#4639](https://github.com/Urigo/accounter-fullstack/pull/4639) [`a4121e9`](https://github.com/Urigo/accounter-fullstack/commit/a4121e9614f49dfe7a023f1f65d9e6a13dc0ecac) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.64.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.64.0) (from `1.63.0`, in `dependencies`)

- [#4644](https://github.com/Urigo/accounter-fullstack/pull/4644) [`1e5eac3`](https://github.com/Urigo/accounter-fullstack/commit/1e5eac3957757dc0d39f4e39bea5294e2bef5849) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@185.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/185.0.0) (from `184.0.0`, in `dependencies`)

- [#4646](https://github.com/Urigo/accounter-fullstack/pull/4646) [`691b32a`](https://github.com/Urigo/accounter-fullstack/commit/691b32a4a7bd3d5961b49aca585c41f0ad36622e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.4.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.4.0) (from `7.3.0`, in `dependencies`)

- [#4663](https://github.com/Urigo/accounter-fullstack/pull/4663) [`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.79` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.79) (from `4.0.78`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.8` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.8) (from `0.49.7`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@12.0.4` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/12.0.4) (from `12.0.3`, in `dependencies`)
    - Updated dependency [`ai@7.0.138` ↗︎](https://www.npmjs.com/package/ai/v/7.0.138) (from `7.0.137`, in `dependencies`)
    - Updated dependency [`zod@4.6.7` ↗︎](https://www.npmjs.com/package/zod/v/4.6.7) (from `4.6.5`, in `dependencies`)

- [#4682](https://github.com/Urigo/accounter-fullstack/pull/4682) [`b743dc3`](https://github.com/Urigo/accounter-fullstack/commit/b743dc3eaa95cd77dc3f6081a39f031ae2105697) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@google-cloud/pubsub@6.3.0` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.3.0) (from `6.2.0`, in `dependencies`)

- [#4684](https://github.com/Urigo/accounter-fullstack/pull/4684) [`8a9c5be`](https://github.com/Urigo/accounter-fullstack/commit/8a9c5be6042af604d8ca8058aa1a0b0965579cfc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.24.6` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.24.6) (from `3.24.4`, in `dependencies`)
    - Updated dependency [`auth0@7.5.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.5.0) (from `7.4.0`, in `dependencies`)
    - Updated dependency [`googleapis@186.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/186.0.0) (from `185.0.0`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.24.6` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.24.6) (from `5.24.4`, in `dependencies`)

- [#4706](https://github.com/Urigo/accounter-fullstack/pull/4706) [`cae1bd9`](https://github.com/Urigo/accounter-fullstack/commit/cae1bd9d9987834e61802ff5f89671e70ac3b1e5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.24.5` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.24.5) (from `3.24.4`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.24.5` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.24.5) (from `5.24.4`, in `dependencies`)

- [#4719](https://github.com/Urigo/accounter-fullstack/pull/4719) [`e2e4338`](https://github.com/Urigo/accounter-fullstack/commit/e2e4338da3a0d7c4aa9588a0781ad55718793d35) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.5.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.5.0) (from `7.4.0`, in `dependencies`)

- [#4724](https://github.com/Urigo/accounter-fullstack/pull/4724) [`9469239`](https://github.com/Urigo/accounter-fullstack/commit/946923902d82de004985302df88de36d76571edf) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@186.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/186.0.0) (from `185.0.0`, in `dependencies`)

- [#4725](https://github.com/Urigo/accounter-fullstack/pull/4725) [`6a5f5b6`](https://github.com/Urigo/accounter-fullstack/commit/6a5f5b68ac675498cc3164ffc960d20c5524623c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.82` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.82) (from `4.0.79`, in `dependencies`)
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.81.2` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.81.2) (from `0.81.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.143` ↗︎](https://www.npmjs.com/package/ai/v/7.0.143) (from `7.0.138`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.8` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.8) (from `18.0.7`, in `dependencies`)
    - Updated dependency [`graphql-scalars@2.0.1` ↗︎](https://www.npmjs.com/package/graphql-scalars/v/2.0.1) (from `2.0.0`, in `dependencies`)
    - Updated dependency [`playwright@1.64.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.64.1) (from `1.64.0`, in `dependencies`)

- [#4733](https://github.com/Urigo/accounter-fullstack/pull/4733) [`801a3f2`](https://github.com/Urigo/accounter-fullstack/commit/801a3f2f46f4f6ed7594e0460e643d03d609a334) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-tools/utils@12.1.0` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/12.1.0) (from `12.0.4`, in `dependencies`)

- [#4734](https://github.com/Urigo/accounter-fullstack/pull/4734) [`0acd510`](https://github.com/Urigo/accounter-fullstack/commit/0acd510caf1b6dccfebeffb270c3089a9d01fdfc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.24.6` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.24.6) (from `3.24.5`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.24.6` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.24.6) (from `5.24.5`, in `dependencies`)

- [#4750](https://github.com/Urigo/accounter-fullstack/pull/4750) [`ef50aa6`](https://github.com/Urigo/accounter-fullstack/commit/ef50aa6e37da5d9c1c5bf296dcc31200ae53122b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.6.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.6.0) (from `7.5.0`, in `dependencies`)

- [#4751](https://github.com/Urigo/accounter-fullstack/pull/4751) [`d5af23f`](https://github.com/Urigo/accounter-fullstack/commit/d5af23fde546350ea061e6a2dd954f44328acab9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.84` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.84) (from `4.0.82`, in `dependencies`)
    - Updated dependency [`ai@7.0.146` ↗︎](https://www.npmjs.com/package/ai/v/7.0.146) (from `7.0.143`, in `dependencies`)
    - Updated dependency [`jose@6.2.13` ↗︎](https://www.npmjs.com/package/jose/v/6.2.13) (from `6.2.12`, in `dependencies`)

- [#4755](https://github.com/Urigo/accounter-fullstack/pull/4755) [`2841fb6`](https://github.com/Urigo/accounter-fullstack/commit/2841fb63014520c023173ad48f14f01f9ac412a1) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.84` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.84) (from `4.0.82`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.0.2` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.0.2) (from `12.1.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.146` ↗︎](https://www.npmjs.com/package/ai/v/7.0.146) (from `7.0.143`, in `dependencies`)
    - Updated dependency [`auth0@7.6.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.6.0) (from `7.5.0`, in `dependencies`)
    - Updated dependency [`jose@6.2.13` ↗︎](https://www.npmjs.com/package/jose/v/6.2.13) (from `6.2.12`, in `dependencies`)

- [#4771](https://github.com/Urigo/accounter-fullstack/pull/4771) [`b13ce9c`](https://github.com/Urigo/accounter-fullstack/commit/b13ce9c11b690909367418625e2307421bae54f2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.85` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.85) (from `4.0.84`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.3.1` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.3.1) (from `6.3.0`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.9` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.9) (from `0.49.8`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.1.2` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.1.2) (from `13.1.1`, in `dependencies`)
    - Updated dependency [`@opentelemetry/api@1.10.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/api/v/1.10.0) (from `1.9.1`, in `dependencies`)
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.82.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.82.0) (from `0.81.2`, in `dependencies`)
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.300.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.300.0) (from `0.223.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/resources@3.0.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/3.0.0) (from `2.12.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.300.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.300.0) (from `0.223.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.148` ↗︎](https://www.npmjs.com/package/ai/v/7.0.148) (from `7.0.146`, in `dependencies`)
    - Updated dependency [`googleapis@188.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/188.0.0) (from `187.0.0`, in `dependencies`)
    - Added dependency [`@opentelemetry/sdk-trace@3.0.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-trace/v/3.0.0) (to `dependencies`)

- [#4772](https://github.com/Urigo/accounter-fullstack/pull/4772) [`593ec81`](https://github.com/Urigo/accounter-fullstack/commit/593ec810870358bee0d9d0b5806e03bd32ee735b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.85` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.85) (from `4.0.84`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.3.1` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.3.1) (from `6.3.0`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.9` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.9) (from `0.49.8`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.1.2` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.1.2) (from `13.1.1`, in `dependencies`)
    - Updated dependency [`@opentelemetry/api@1.10.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/api/v/1.10.0) (from `1.9.1`, in `dependencies`)
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.82.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.82.0) (from `0.81.2`, in `dependencies`)
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.300.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.300.0) (from `0.223.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/resources@3.0.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/3.0.0) (from `2.12.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.300.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.300.0) (from `0.223.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.148` ↗︎](https://www.npmjs.com/package/ai/v/7.0.148) (from `7.0.146`, in `dependencies`)
    - Updated dependency [`googleapis@188.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/188.0.0) (from `187.0.0`, in `dependencies`)
    - Added dependency [`@opentelemetry/sdk-trace@3.0.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-trace/v/3.0.0) (to `dependencies`)

- [#4773](https://github.com/Urigo/accounter-fullstack/pull/4773) [`f92ab61`](https://github.com/Urigo/accounter-fullstack/commit/f92ab612b56409ed71d733e888b62838b5300fbf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.85` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.85) (from `4.0.84`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.3.1` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.3.1) (from `6.3.0`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.9` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.9) (from `0.49.8`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.1.2` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.1.2) (from `13.1.1`, in `dependencies`)
    - Updated dependency [`@opentelemetry/api@1.10.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/api/v/1.10.0) (from `1.9.1`, in `dependencies`)
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.82.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.82.0) (from `0.81.2`, in `dependencies`)
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.300.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.300.0) (from `0.223.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/resources@3.0.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/3.0.0) (from `2.12.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.300.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.300.0) (from `0.223.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.148` ↗︎](https://www.npmjs.com/package/ai/v/7.0.148) (from `7.0.146`, in `dependencies`)
    - Updated dependency [`googleapis@188.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/188.0.0) (from `187.0.0`, in `dependencies`)
    - Added dependency [`@opentelemetry/sdk-trace@3.0.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-trace/v/3.0.0) (to `dependencies`)

- [#4780](https://github.com/Urigo/accounter-fullstack/pull/4780) [`793503f`](https://github.com/Urigo/accounter-fullstack/commit/793503fb68471a79873c86f572509f783230935f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.84` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.84) (from `4.0.82`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.1.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.1.1) (from `12.1.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/api@1.10.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/api/v/1.10.0) (from `1.9.1`, in `dependencies`)
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.82.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.82.0) (from `0.81.2`, in `dependencies`)
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.300.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.300.0) (from `0.223.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/resources@3.0.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/3.0.0) (from `2.12.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.300.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.300.0) (from `0.223.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.146` ↗︎](https://www.npmjs.com/package/ai/v/7.0.146) (from `7.0.143`, in `dependencies`)
    - Updated dependency [`auth0@7.6.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.6.0) (from `7.5.0`, in `dependencies`)
    - Updated dependency [`googleapis@187.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/187.0.0) (from `186.0.0`, in `dependencies`)
    - Updated dependency [`jose@6.2.13` ↗︎](https://www.npmjs.com/package/jose/v/6.2.13) (from `6.2.12`, in `dependencies`)
    - Added dependency [`@opentelemetry/sdk-trace@3.0.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-trace/v/3.0.0) (to `dependencies`)

- [#4781](https://github.com/Urigo/accounter-fullstack/pull/4781) [`8676336`](https://github.com/Urigo/accounter-fullstack/commit/8676336574cc1362582532edeb3c11d9f4bed164) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@187.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/187.0.0) (from `186.0.0`, in `dependencies`)

- [#4782](https://github.com/Urigo/accounter-fullstack/pull/4782) [`12a3ede`](https://github.com/Urigo/accounter-fullstack/commit/12a3ede0448264b9d8c68d51a7ffb5126297d6bb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.85` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.85) (from `4.0.84`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.3.1` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.3.1) (from `6.3.0`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.9` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.9) (from `0.49.8`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.1.2` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.1.2) (from `13.1.1`, in `dependencies`)
    - Updated dependency [`ai@7.0.148` ↗︎](https://www.npmjs.com/package/ai/v/7.0.148) (from `7.0.146`, in `dependencies`)

- [#4783](https://github.com/Urigo/accounter-fullstack/pull/4783) [`b3c036f`](https://github.com/Urigo/accounter-fullstack/commit/b3c036f1fe04049c5a22af74f7ec7b9c15e7222f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-tools/utils@13.1.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.1.1) (from `13.0.2`, in `dependencies`)

- [#4800](https://github.com/Urigo/accounter-fullstack/pull/4800) [`ba41d42`](https://github.com/Urigo/accounter-fullstack/commit/ba41d420674702160dac92e34704e393a8ae516d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@188.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/188.0.0) (from `187.0.0`, in `dependencies`)

- [#4808](https://github.com/Urigo/accounter-fullstack/pull/4808) [`1df0199`](https://github.com/Urigo/accounter-fullstack/commit/1df0199e1c074204e967ac04af3e9dea08dc64cc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.88` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.88) (from `4.0.85`, in `dependencies`)
    - Updated dependency [`ai@7.0.153` ↗︎](https://www.npmjs.com/package/ai/v/7.0.153) (from `7.0.148`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.9` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.9) (from `18.0.8`, in `dependencies`)

- [#4844](https://github.com/Urigo/accounter-fullstack/pull/4844) [`71ea3d3`](https://github.com/Urigo/accounter-fullstack/commit/71ea3d397b569496980f2689aa67c7ce4f1e90de) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-tools/utils@13.2.0` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.2.0) (from `13.1.2`, in `dependencies`)

- [#4858](https://github.com/Urigo/accounter-fullstack/pull/4858) [`0c9a9e5`](https://github.com/Urigo/accounter-fullstack/commit/0c9a9e5ba46b1cd7e2ba17fd50d1d9b9b0d7d11d) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`ai@7.0.170` ↗︎](https://www.npmjs.com/package/ai/v/7.0.170) (from `7.0.169`, in `dependencies`)

- [#4860](https://github.com/Urigo/accounter-fullstack/pull/4860) [`37ac2cf`](https://github.com/Urigo/accounter-fullstack/commit/37ac2cf626f029221150149f3c16b6b76d3a0477) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.88` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.88) (from `4.0.85`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.2.0` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.2.0) (from `13.1.2`, in `dependencies`)
    - Updated dependency [`ai@7.0.153` ↗︎](https://www.npmjs.com/package/ai/v/7.0.153) (from `7.0.148`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.9` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.9) (from `18.0.8`, in `dependencies`)

- [#4863](https://github.com/Urigo/accounter-fullstack/pull/4863) [`bf61529`](https://github.com/Urigo/accounter-fullstack/commit/bf615299242c0c43ec35b08d8dccde4cc3703822) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/semantic-conventions@1.44.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.44.0) (from `1.43.0`, in `dependencies`)

- [#4874](https://github.com/Urigo/accounter-fullstack/pull/4874) [`1dec193`](https://github.com/Urigo/accounter-fullstack/commit/1dec19379335c45fe21a7d4bd7667921783ac8da) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.94` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.94) (from `4.0.88`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.3.2` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.3.2) (from `6.3.1`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.2.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.2.1) (from `13.2.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.159` ↗︎](https://www.npmjs.com/package/ai/v/7.0.159) (from `7.0.153`, in `dependencies`)
    - Updated dependency [`jose@6.2.15` ↗︎](https://www.npmjs.com/package/jose/v/6.2.15) (from `6.2.13`, in `dependencies`)

- [#4885](https://github.com/Urigo/accounter-fullstack/pull/4885) [`f2e052f`](https://github.com/Urigo/accounter-fullstack/commit/f2e052fba10b943415dd7be06f971190600853c0) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@189.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/189.0.0) (from `188.0.0`, in `dependencies`)

- [#4894](https://github.com/Urigo/accounter-fullstack/pull/4894) [`aceaaf6`](https://github.com/Urigo/accounter-fullstack/commit/aceaaf6e20b5f77623489edd58ce5dc10cde0969) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.94` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.94) (from `4.0.88`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.3.2` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.3.2) (from `6.3.1`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.2.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.2.1) (from `13.2.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/semantic-conventions@1.44.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.44.0) (from `1.43.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.159` ↗︎](https://www.npmjs.com/package/ai/v/7.0.159) (from `7.0.153`, in `dependencies`)
    - Updated dependency [`googleapis@189.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/189.0.0) (from `188.0.0`, in `dependencies`)
    - Updated dependency [`jose@6.2.15` ↗︎](https://www.npmjs.com/package/jose/v/6.2.15) (from `6.2.13`, in `dependencies`)

- [#4895](https://github.com/Urigo/accounter-fullstack/pull/4895) [`22fa0ec`](https://github.com/Urigo/accounter-fullstack/commit/22fa0ec02054f9286449c18253315fdad8394650) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.94` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.94) (from `4.0.88`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.3.2` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.3.2) (from `6.3.1`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.2.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.2.1) (from `13.2.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/semantic-conventions@1.44.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.44.0) (from `1.43.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.159` ↗︎](https://www.npmjs.com/package/ai/v/7.0.159) (from `7.0.153`, in `dependencies`)
    - Updated dependency [`googleapis@189.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/189.0.0) (from `188.0.0`, in `dependencies`)
    - Updated dependency [`jose@6.2.15` ↗︎](https://www.npmjs.com/package/jose/v/6.2.15) (from `6.2.13`, in `dependencies`)

- [#4896](https://github.com/Urigo/accounter-fullstack/pull/4896) [`c1a9d43`](https://github.com/Urigo/accounter-fullstack/commit/c1a9d43cc77faa4b88ab8a9b0322d8dfe39c1a97) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.94` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.94) (from `4.0.88`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.3.2` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.3.2) (from `6.3.1`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.2.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.2.1) (from `13.2.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/semantic-conventions@1.44.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.44.0) (from `1.43.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.159` ↗︎](https://www.npmjs.com/package/ai/v/7.0.159) (from `7.0.153`, in `dependencies`)
    - Updated dependency [`googleapis@189.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/189.0.0) (from `188.0.0`, in `dependencies`)
    - Updated dependency [`jose@6.2.15` ↗︎](https://www.npmjs.com/package/jose/v/6.2.15) (from `6.2.13`, in `dependencies`)

- [#4898](https://github.com/Urigo/accounter-fullstack/pull/4898) [`e02265e`](https://github.com/Urigo/accounter-fullstack/commit/e02265e2e2d4f6dd1a1139aa786cdb14a3304b36) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.95` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.95) (from `4.0.94`, in `dependencies`)
    - Updated dependency [`ai@7.0.161` ↗︎](https://www.npmjs.com/package/ai/v/7.0.161) (from `7.0.159`, in `dependencies`)

- [#4912](https://github.com/Urigo/accounter-fullstack/pull/4912) [`c98603b`](https://github.com/Urigo/accounter-fullstack/commit/c98603ba426914d085fce0e6a18b79239e738085) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.7.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.7.0) (from `7.6.0`, in `dependencies`)

- [#4913](https://github.com/Urigo/accounter-fullstack/pull/4913) [`0331df4`](https://github.com/Urigo/accounter-fullstack/commit/0331df4e3289bbce5a5dc236b09732d5ed35a892) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.95` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.95) (from `4.0.94`, in `dependencies`)
    - Updated dependency [`ai@7.0.161` ↗︎](https://www.npmjs.com/package/ai/v/7.0.161) (from `7.0.159`, in `dependencies`)

- [#4914](https://github.com/Urigo/accounter-fullstack/pull/4914) [`89ae7a9`](https://github.com/Urigo/accounter-fullstack/commit/89ae7a990e6c9bc2c24843b7c26b7eeb3fdbd404) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.102` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.102) (from `4.0.95`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@13.2.2` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/13.2.2) (from `13.2.1`, in `dependencies`)
    - Updated dependency [`ai@7.0.169` ↗︎](https://www.npmjs.com/package/ai/v/7.0.169) (from `7.0.161`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.10` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.10) (from `18.0.9`, in `dependencies`)
    - Updated dependency [`jose@6.2.17` ↗︎](https://www.npmjs.com/package/jose/v/6.2.17) (from `6.2.15`, in `dependencies`)

- [#4922](https://github.com/Urigo/accounter-fullstack/pull/4922) [`48c1dad`](https://github.com/Urigo/accounter-fullstack/commit/48c1dad9a4aaf04e0daeb5106d505999124e1b6c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`basic-auth@3.1.0` ↗︎](https://www.npmjs.com/package/basic-auth/v/3.1.0) (from `3.0.0`, in `dependencies`)

- [#4923](https://github.com/Urigo/accounter-fullstack/pull/4923) [`40572a6`](https://github.com/Urigo/accounter-fullstack/commit/40572a61467039821782104d41c45ed10faa2448) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`graphql@16.15.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.15.0) (from `16.14.2`, in `dependencies`)

- [#4926](https://github.com/Urigo/accounter-fullstack/pull/4926) [`6bc4627`](https://github.com/Urigo/accounter-fullstack/commit/6bc46274cdf294285d788f0d40994701cf59e2bc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.83.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.83.0) (from `0.82.0`, in `dependencies`)

- [#4927](https://github.com/Urigo/accounter-fullstack/pull/4927) [`9d897fe`](https://github.com/Urigo/accounter-fullstack/commit/9d897feca750ae4c9d3a44ea065a7fe38a977b0d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.65.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.65.0) (from `1.64.1`, in `dependencies`)

- [#4928](https://github.com/Urigo/accounter-fullstack/pull/4928) [`3c7b442`](https://github.com/Urigo/accounter-fullstack/commit/3c7b442c6f97208dc34fdff90eef1e268dd5adca) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.301.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.301.1) (from `0.300.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/resources@3.1.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/3.1.1) (from `3.0.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.301.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.301.1) (from `0.300.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-trace@3.1.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-trace/v/3.1.1) (from `3.0.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/semantic-conventions@1.45.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.45.0) (from `1.44.0`, in `dependencies`)

- [#4929](https://github.com/Urigo/accounter-fullstack/pull/4929) [`21d6674`](https://github.com/Urigo/accounter-fullstack/commit/21d6674045648add7944b976c58d77680422ae19) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-hive/yoga@0.50.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.50.0) (from `0.49.9`, in `dependencies`)

- [#4939](https://github.com/Urigo/accounter-fullstack/pull/4939) [`f1c8b39`](https://github.com/Urigo/accounter-fullstack/commit/f1c8b39f9208204a9039821cbb5540a688fe76cf) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@google-cloud/pubsub@6.4.1` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.4.1) (from `6.3.2`, in `dependencies`)

- [#4941](https://github.com/Urigo/accounter-fullstack/pull/4941) [`f905c6c`](https://github.com/Urigo/accounter-fullstack/commit/f905c6c51511a7092a5d1cc1ee42bcf1a9ba6673) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`node-xlsx@0.25.0` ↗︎](https://www.npmjs.com/package/node-xlsx/v/0.25.0) (from `0.24.0`, in `dependencies`)

- [#4942](https://github.com/Urigo/accounter-fullstack/pull/4942) [`4d12533`](https://github.com/Urigo/accounter-fullstack/commit/4d125337a1469d1568403b3322f335d3d0bc8a43) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Removed dependency [`@envelop/generic-auth@11.2.3` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/11.2.3) (from `dependencies`)

- [#4949](https://github.com/Urigo/accounter-fullstack/pull/4949) [`42d6431`](https://github.com/Urigo/accounter-fullstack/commit/42d64314848ca0fa680e3c34a015a7ff081b0e60) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`ai@7.0.170` ↗︎](https://www.npmjs.com/package/ai/v/7.0.170) (from `7.0.169`, in `dependencies`)

- [#4956](https://github.com/Urigo/accounter-fullstack/pull/4956) [`daa4d0b`](https://github.com/Urigo/accounter-fullstack/commit/daa4d0b392ecd8cb314677bd23a63cb91f137e13) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.8.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.8.0) (from `7.7.0`, in `dependencies`)

- [#4959](https://github.com/Urigo/accounter-fullstack/pull/4959) [`2d25547`](https://github.com/Urigo/accounter-fullstack/commit/2d2554794b59f3e252bdf0b7f3d7c2de3c779b17) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-hive/yoga@0.50.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.50.1) (from `0.50.0`, in `dependencies`)

- [#4965](https://github.com/Urigo/accounter-fullstack/pull/4965) [`67d63b5`](https://github.com/Urigo/accounter-fullstack/commit/67d63b502c406b01001c88d2bfa810e152c172fa) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@190.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/190.0.0) (from `189.0.0`, in `dependencies`)

- [#4969](https://github.com/Urigo/accounter-fullstack/pull/4969) [`d215099`](https://github.com/Urigo/accounter-fullstack/commit/d215099354861e9f98ffafa704379a36508690d5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.105` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.105) (from `4.0.102`, in `dependencies`)
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.83.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.83.1) (from `0.83.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.301.2` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.301.2) (from `0.301.1`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.301.2` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.301.2) (from `0.301.1`, in `dependencies`)
    - Updated dependency [`ai@7.0.173` ↗︎](https://www.npmjs.com/package/ai/v/7.0.173) (from `7.0.170`, in `dependencies`)
    - Updated dependency [`playwright@1.65.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.65.1) (from `1.65.0`, in `dependencies`)

- [#5003](https://github.com/Urigo/accounter-fullstack/pull/5003) [`fc9b23f`](https://github.com/Urigo/accounter-fullstack/commit/fc9b23f27d3d350c728dc5a085da2f831c582e2e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Removed dependency [`@google-cloud/pubsub@6.4.1` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.4.1) (from `dependencies`)
    - Removed dependency [`googleapis@190.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/190.0.0) (from `dependencies`)
    - Removed dependency [`playwright@1.65.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.65.1) (from `dependencies`)

- [#5084](https://github.com/Urigo/accounter-fullstack/pull/5084) [`f8d5f8c`](https://github.com/Urigo/accounter-fullstack/commit/f8d5f8c22452c685f97b3e267642625cca5d4147) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.106` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.106) (from `4.0.105`, in `dependencies`)
    - Updated dependency [`ai@7.0.176` ↗︎](https://www.npmjs.com/package/ai/v/7.0.176) (from `7.0.173`, in `dependencies`)
    - Updated dependency [`graphql-modules@3.1.3` ↗︎](https://www.npmjs.com/package/graphql-modules/v/3.1.3) (from `3.1.2`, in `dependencies`)

- [#5111](https://github.com/Urigo/accounter-fullstack/pull/5111) [`eae42de`](https://github.com/Urigo/accounter-fullstack/commit/eae42de930fa83503321b4249e3de71e9ef7824f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.107` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.107) (from `4.0.106`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.50.2` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.50.2) (from `0.50.1`, in `dependencies`)
    - Updated dependency [`ai@7.0.179` ↗︎](https://www.npmjs.com/package/ai/v/7.0.179) (from `7.0.176`, in `dependencies`)
    - Updated dependency [`jose@6.2.18` ↗︎](https://www.npmjs.com/package/jose/v/6.2.18) (from `6.2.17`, in `dependencies`)

- [#5144](https://github.com/Urigo/accounter-fullstack/pull/5144) [`89200c7`](https://github.com/Urigo/accounter-fullstack/commit/89200c74304a99df924c8d8849c2556219425e8b) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Removed dependency [`async-mutex@0.5.0` ↗︎](https://www.npmjs.com/package/async-mutex/v/0.5.0) (from `dependencies`)

- [#5146](https://github.com/Urigo/accounter-fullstack/pull/5146) [`b781567`](https://github.com/Urigo/accounter-fullstack/commit/b7815674bb7da318d9260b70c7d9159526c1b8e6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`ai@7.0.180` ↗︎](https://www.npmjs.com/package/ai/v/7.0.180) (from `7.0.179`, in `dependencies`)

- [#5153](https://github.com/Urigo/accounter-fullstack/pull/5153) [`4ede392`](https://github.com/Urigo/accounter-fullstack/commit/4ede392f4cad496925ef5a972b72670feac8a7d5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.9.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.9.0) (from `7.8.0`, in `dependencies`)

- [#5170](https://github.com/Urigo/accounter-fullstack/pull/5170) [`baecc23`](https://github.com/Urigo/accounter-fullstack/commit/baecc233f477e629aee3382845b2e6179c01fd89) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`graphql-modules@4.0.0` ↗︎](https://www.npmjs.com/package/graphql-modules/v/4.0.0) (from `3.1.3`, in `dependencies`)

- [#5182](https://github.com/Urigo/accounter-fullstack/pull/5182) [`545e7e9`](https://github.com/Urigo/accounter-fullstack/commit/545e7e929b95bfcb8efedbaee31a3596ba85d7ee) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`@accounter/opcn1214-generator@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/opcn1214-generator/v/workspace:^) (to `dependencies`)

- [#5199](https://github.com/Urigo/accounter-fullstack/pull/5199) [`65ebd3a`](https://github.com/Urigo/accounter-fullstack/commit/65ebd3ac8ecb6a5aef59a190fd7cd2aa9eb0769c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-hive/yoga@0.51.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.51.0) (from `0.50.2`, in `dependencies`)

- [#5236](https://github.com/Urigo/accounter-fullstack/pull/5236) [`1036dad`](https://github.com/Urigo/accounter-fullstack/commit/1036dadff097d3421d8af12eb26d2d34ea2e272b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`write-excel-file@4.1.1` ↗︎](https://www.npmjs.com/package/write-excel-file/v/4.1.1) (to `dependencies`)

- [#5332](https://github.com/Urigo/accounter-fullstack/pull/5332) [`88baec4`](https://github.com/Urigo/accounter-fullstack/commit/88baec4ef880fccbd06c506e7b1b0485e77882a9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.302.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.302.0) (from `0.301.2`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.302.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.302.0) (from `0.301.2`, in `dependencies`)

- [#5364](https://github.com/Urigo/accounter-fullstack/pull/5364) [`3fc8bd6`](https://github.com/Urigo/accounter-fullstack/commit/3fc8bd6828a6a44f2d5fd3012331da23a6e43435) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.84.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.84.1) (from `0.83.1`, in `dependencies`)

- [#5366](https://github.com/Urigo/accounter-fullstack/pull/5366) [`711c3c4`](https://github.com/Urigo/accounter-fullstack/commit/711c3c48da7672732fc0abb7854f94f82c9bd5fe) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`ai@7.1.0` ↗︎](https://www.npmjs.com/package/ai/v/7.1.0) (from `7.0.180`, in `dependencies`)

- [#5391](https://github.com/Urigo/accounter-fullstack/pull/5391) [`a8d9e09`](https://github.com/Urigo/accounter-fullstack/commit/a8d9e09bba28802674ae953b6fbed3e01e6bfd6e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`jose@6.3.0` ↗︎](https://www.npmjs.com/package/jose/v/6.3.0) (from `6.2.18`, in `dependencies`)

- [#5465](https://github.com/Urigo/accounter-fullstack/pull/5465) [`65ee95a`](https://github.com/Urigo/accounter-fullstack/commit/65ee95a9d402e5b4cd66b224483d96ab3c680fb4) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Added dependency [`@accounter/yoga-plugin-agent-api@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/yoga-plugin-agent-api/v/workspace:^) (to `dependencies`)

- [#5476](https://github.com/Urigo/accounter-fullstack/pull/5476) [`370397a`](https://github.com/Urigo/accounter-fullstack/commit/370397a96a40331a1a38205a443f93c4a3796c7d) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`@envelop/core@6.0.1` ↗︎](https://www.npmjs.com/package/@envelop/core/v/6.0.1) (from `5.6.1`, in `dependencies`)
    - Updated dependency [`@envelop/graphql-modules@10.0.1` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/10.0.1) (from `9.2.1`, in `dependencies`)
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@4.2.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/4.2.0) (from `3.24.6`, in `dependencies`)
    - Updated dependency [`graphql-yoga@6.2.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/6.2.0) (from `5.24.6`, in `dependencies`)
    - Added dependency [`@graphql-hive/logger@1.2.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/logger/v/1.2.0) (to `dependencies`)
    - Added dependency [`@whatwg-node/promise-helpers@2.0.2` ↗︎](https://www.npmjs.com/package/@whatwg-node/promise-helpers/v/2.0.2) (to `dependencies`)

- [#5489](https://github.com/Urigo/accounter-fullstack/pull/5489) [`2142801`](https://github.com/Urigo/accounter-fullstack/commit/21428014489daa0f3dd969390743bae58a6f334b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-hive/yoga@0.52.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.52.0) (from `0.51.0`, in `dependencies`)

- [#5526](https://github.com/Urigo/accounter-fullstack/pull/5526) [`062bd80`](https://github.com/Urigo/accounter-fullstack/commit/062bd80ddbaa50b288697ed8ae75650e43c1ad9a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.10.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.10.0) (from `7.9.0`, in `dependencies`)

- [#5555](https://github.com/Urigo/accounter-fullstack/pull/5555) [`66d66ec`](https://github.com/Urigo/accounter-fullstack/commit/66d66ec4d24208c8f8244ba47bba18b01233061f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-hive/yoga@0.51.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.51.0) (from `0.52.0`, in `dependencies`)

- [#5557](https://github.com/Urigo/accounter-fullstack/pull/5557) [`eea0901`](https://github.com/Urigo/accounter-fullstack/commit/eea0901f0285698f42c66479cb8125f4c0471ad1) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-hive/yoga@0.52.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.52.0) (from `0.51.0`, in `dependencies`)

- [#5570](https://github.com/Urigo/accounter-fullstack/pull/5570) [`863fe76`](https://github.com/Urigo/accounter-fullstack/commit/863fe76f2184490b9c2e84b2985763741f0af37b) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Added dependency [`@accounter/israeli-payroll@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/israeli-payroll/v/workspace:^) (to `dependencies`)
    - Added dependency [`@accounter/israeli-payroll-forms@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/israeli-payroll-forms/v/workspace:^) (to `dependencies`)
    - Added dependency [`@accounter/masav-generator@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/masav-generator/v/workspace:^) (to `dependencies`)

- [#5636](https://github.com/Urigo/accounter-fullstack/pull/5636) [`055abe4`](https://github.com/Urigo/accounter-fullstack/commit/055abe47bd635ef42ba4417f5f957c006dcee4d9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@envelop/core@6.0.2` ↗︎](https://www.npmjs.com/package/@envelop/core/v/6.0.2) (from `6.0.1`, in `dependencies`)
    - Updated dependency [`@envelop/graphql-modules@10.0.2` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/10.0.2) (from `10.0.1`, in `dependencies`)

- [#5711](https://github.com/Urigo/accounter-fullstack/pull/5711) [`2a97cb3`](https://github.com/Urigo/accounter-fullstack/commit/2a97cb3346b52d395371624864f1aed2a4233b35) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Removed dependency [`node-cache@5.1.2` ↗︎](https://www.npmjs.com/package/node-cache/v/5.1.2) (from `dependencies`)

- [#4664](https://github.com/Urigo/accounter-fullstack/pull/4664) [`f2d9df0`](https://github.com/Urigo/accounter-fullstack/commit/f2d9df0d6aa38eb625152291724754c6b3bd9dcd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `acceptInvitation` now requires a signed-in user, and the accepting account's verified email must
  match the invitation email. API-key and gateway control-plane callers are rejected with
  `UNAUTHENTICATED`. The GraphQL signature is unchanged; the client already signs users in before
  accepting.

- [#5372](https://github.com/Urigo/accounter-fullstack/pull/5372) [`79725c6`](https://github.com/Urigo/accounter-fullstack/commit/79725c6cf7011768e0dd4452092477ff8bb4ee57) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The `ACCOUNT_NOT_SET_UP` error a scraper upload is refused with now also carries `accountType`
  (the `financial_accounts.type` to create the missing accounts as) and `businessId` (the API key's
  business). With them, the scraper can link straight to Accounter's "New Account" form, prefilled.

- [#5439](https://github.com/Urigo/accounter-fullstack/pull/5439) [`39e0252`](https://github.com/Urigo/accounter-fullstack/commit/39e0252245bae48b4115f71c488042452cdc1fe3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Internal refactor, no behaviour change: the three guards that read session-scoped books only for the
  active business (the form 1214 amounts, the form 901א cross-check against form 6111, and the 6111
  tax-rate check) now share one helper, `withActiveOwnerBooks`. It returns a neutral outcome (loaded,
  skipped because the owner is not the active business or there is none, or failed) and each report
  keeps its own issues and messages.

- [#5533](https://github.com/Urigo/accounter-fullstack/pull/5533) [`8061f8e`](https://github.com/Urigo/accounter-fullstack/commit/8061f8e66beb73210ecf78b1458cd9da7cd27fbd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A business's admin context (its authorities, tax categories, financial-account businesses,
  locality, ledger lock and securities context) is stored on its `businesses_admin` row instead of a
  separate `user_context` row. A migration adds the columns, with their defaults and foreign keys,
  copies every context over, and points `charges_missing_info` and the Payoneer insert trigger at the
  new columns. The settings a context requires are all set or all empty (a CHECK constraint), since an
  admin business may have no context yet. The deprecated `foreign_securities_business_id` and
  `foreign_securities_fees_category_id` columns, superseded by the securities context, are not
  carried over ([#4676](https://github.com/urigo/accounter-fullstack/issues/4676)). `user_context` stays in place, no longer read or written, until it is dropped.
  The GraphQL API is unchanged.

- [#5569](https://github.com/Urigo/accounter-fullstack/pull/5569) [`f875da9`](https://github.com/Urigo/accounter-fullstack/commit/f875da9913bc3c1fe331e9971213fcebf10cad16) Thanks [@Urigo](https://github.com/Urigo)! - Agent feedback now has a page: super admins get an "Agent Feedback" link in the sidebar, badged
  with the count of new notes, that lists what agents sent through `accounter_feedback` for every
  business the viewer belongs to and lets them acknowledge, close, dismiss or reopen each note.
  `AgentFeedback` gains `businessId`, the business a note was sent for, so a status change can be
  sent to that business.

- [#5677](https://github.com/Urigo/accounter-fullstack/pull/5677) [`f1099bd`](https://github.com/Urigo/accounter-fullstack/commit/f1099bd4aa5b762ade1ced6a0a6f3656d64f6d26) Thanks [@Urigo](https://github.com/Urigo)! - Agents can record an expense refund paid with a salary (`reimburseExpenseWithSalary`), and remove
  one after confirming (`removeSalaryReimbursement`).

- [#5096](https://github.com/Urigo/accounter-fullstack/pull/5096) [`4d5ba86`](https://github.com/Urigo/accounter-fullstack/commit/4d5ba86a6d01a92bc48d13f2b1bebb4fd51d15ab) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Annual audit workflow: current tax is never negative. In a loss year the tax-expense charge books
  no tax entry (it used to book the absolute value of the negative tax as an expense and a liability),
  step 4 still finds the ledger-less tax charge, and the tax report shows tax 0 with the taxable loss.
  New `TaxReportYear.taxableLoss` and `TaxReportYear.mixedRateLoss` fields; the report warns when
  regular-rate and preferred-rate (sort code 991) incomes have opposite signs.

- [#5419](https://github.com/Urigo/accounter-fullstack/pull/5419) [`a58b7b9`](https://github.com/Urigo/accounter-fullstack/commit/a58b7b922b4026dfa0a4b592b670d36c9c356cb6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the Annual Revenue report amounts. Revenue is now taken from the income side of the ledger, so
  VAT is no longer included in domestic revenue, and it uses exactly the Profit & Loss "Revenue" line
  (sort codes 800 and 810, ledger records by invoice date) so the report total equals P&L revenue.
  Revenue that cannot be attributed to a single customer is no longer dropped: it is returned as
  `unattributedRecords` and shown in an "Unattributed" group on the screen, and counted in the total.
  The numbers shown on the Annual Revenue screen change accordingly.

- [#4765](https://github.com/Urigo/accounter-fullstack/pull/4765) [`bcd32d8`](https://github.com/Urigo/accounter-fullstack/commit/bcd32d862e7dfe960cb46a1136e732d080807953) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Switch document OCR (extraction and the follow-up business matching) from `claude-sonnet-4-5` to
  `claude-opus-5-5`, and enable server-side refusal fallbacks so a safety-classifier decline is
  retried on a fallback model instead of failing the extraction.

- [#5285](https://github.com/Urigo/accounter-fullstack/pull/5285) [`19f85d7`](https://github.com/Urigo/accounter-fullstack/commit/19f85d7ff3b3d8f6185ef837705740b76bb1a474) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Generating an API key no longer fails with `API_KEY_GENERATION_FAILED` for users whose account has a
  different local user id in each business. When the business scope selects a business, the request
  now acts as the user's membership in that business (its user id and role), not the most recently
  updated one. API key errors now say why they failed, and the original error is logged.

- [#5750](https://github.com/Urigo/accounter-fullstack/pull/5750) [`e50a832`](https://github.com/Urigo/accounter-fullstack/commit/e50a8329a94e9d0e533151595cf880510e46351b) Thanks [@Urigo](https://github.com/Urigo)! - The business and tax category Balance tabs, and the ledger summary, read the ledger records that
  name the entity directly, instead of listing every charge that involves it and then each charge's
  ledger.

- [#5248](https://github.com/Urigo/accounter-fullstack/pull/5248) [`a1d6581`](https://github.com/Urigo/accounter-fullstack/commit/a1d65811c95a0c07fde75951bfc3fcb396d65e53) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank deposits: a deposit redeemed at the end of its term no longer closes unbalanced. The bank's
  tax-collection row for a redemption ("פרעון") is now read as interest paid out, like a withdrawal
  ("משיכה"); a row with an unknown description is warned about (and read as paid out on the event that
  empties the deposit). Inferred capitalized interest never replaces a bank figure any more, and a
  closed deposit that still carries unexplained principal is reported instead of silently booked.

- [#5312](https://github.com/Urigo/accounter-fullstack/pull/5312) [`4ad4fbc`](https://github.com/Urigo/accounter-fullstack/commit/4ad4fbc7a18baf8691830d89f81c51e95bb608fb) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank deposits: when a deposit has several charges on one day, the check of the bank's paid-out
  interest now compares it with the interest lines of all those charges. It no longer warns when the
  interest line sits in a different charge of that day than the one the bank figures were matched to.

- [#5316](https://github.com/Urigo/accounter-fullstack/pull/5316) [`8d2d9f3`](https://github.com/Urigo/accounter-fullstack/commit/8d2d9f322ee1c1b0f5c656c042762b78648d7152) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank deposits: on a day several deposits of one account have an event, a capitalized-interest row
  of the bank's deposits tax report now goes to the same deposit as the paid-out row of its product
  that day, instead of being split between the deposits by principal. The split remains for a
  capitalized row with no such paid-out row.

- [#5125](https://github.com/Urigo/accounter-fullstack/pull/5125) [`ff88f0e`](https://github.com/Urigo/accounter-fullstack/commit/ff88f0e57ae789b761625eccbf1a71d053c749be) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank deposits: new `poalim_deposit_tax_events` table (1:1 with Poalim's deposits tax-collection
  `savingsAndCurrentProductsTaxEvents[]`, with RLS) and a scraper-role
  `uploadPoalimDepositTaxEvents` mutation that upserts on account + executing date + daily serial.
  `bank_deposits` now has RLS as well.

- [#5128](https://github.com/Urigo/accounter-fullstack/pull/5128) [`0fb61a3`](https://github.com/Urigo/accounter-fullstack/commit/0fb61a3b95ee19b7011a73d2c27e9ad9051657b2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank deposits: tax-adapted ledger. A deposit is replayed event by event the way the bank treats it:
  at every top-up or withdrawal the whole deposit is realized, so the deposit ledger now books the FX
  revaluation of the carried principal, the interest the bank capitalized into the deposit (from
  Poalim's deposits tax-collection rows, or inferred by accrual weight once the deposit is closed) and
  the tax withheld (new `bankDepositWithholdingTaxCategoryId` admin setting). This fixes the
  "over-withdrawn" deposits, partial withdrawals failing with "Deposit transaction does not match the
  withdrawal transaction", double-counted revaluations of breathing deposits, and the year-end
  revaluation summing all currencies (now per deposit). Deposit metadata balance and interest include
  capitalized interest; `potentialCloseDate` is set once the deposit is empty; `createDepositFromCharge`
  now links the charge with its account.

- [#5130](https://github.com/Urigo/accounter-fullstack/pull/5130) [`887c77d`](https://github.com/Urigo/accounter-fullstack/commit/887c77db0f8bb93cce7a4b2c6e7f2cddee826444) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank deposits: new `BankDeposit.timeline` (per-event principal flow, revaluation, capitalized
  interest, tax withheld, balance after, and where the figures come from: bank report, allocated or
  inferred), plus the bank tax rows of the deposit's account that match no deposit event. The deposit
  transactions table shows the capitalized interest, tax and revaluation rows in line, so the balance
  closes at zero, and warns about unmatched bank tax rows.

- [#5457](https://github.com/Urigo/accounter-fullstack/pull/5457) [`4cca360`](https://github.com/Urigo/accounter-fullstack/commit/4cca360032dbba3bd9b442ee6dd992b486b2a4f0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **All Charges batch action: accountant status.** With charges selected, a new "Accountant status"
    action sets Approved, Pending or Unapproved on all of them at once, after a confirmation. It is
    in the selection bar and in the batch menu of the charges tables.
  - New `batchUpdateChargesAccountantApproval(chargeIds, approvalStatus)` mutation: one statement
    for up to 500 charges, refused as a whole if any charge is not found. Setting the status
    explicitly does not degrade it.

- [#5148](https://github.com/Urigo/accounter-fullstack/pull/5148) [`3bec147`](https://github.com/Urigo/accounter-fullstack/commit/3bec14792deb60f3b17da7bef24fea3cd497cc0c) Thanks [@Urigo](https://github.com/Urigo)! - Fewer round trips on every load and page change. The app's boot request now also reads `viewer`,
  so for a provisioned user the onboarding guard no longer sends its own `Viewer` query (which went
  out twice per load, the second time after the boot request). GraphQL operations go to one URL as
  POST, and the API lets browsers cache a CORS preflight for two hours, so a new page or filter no
  longer pays a preflight round trip before its request.

- [#5212](https://github.com/Urigo/accounter-fullstack/pull/5212) [`c72d42a`](https://github.com/Urigo/accounter-fullstack/commit/c72d42a82c375ac5ba8ffcff0f0e5cb29d757a6a) Thanks [@Urigo](https://github.com/Urigo)! - `bootstrapNewClient` now fills the whole countries table instead of adding only the new tenant's own
  country (and under its code as the name). On a database that was never seeded by script, a new
  tenant could not create a business in any other country and the country pickers listed one entry.

- [#5276](https://github.com/Urigo/accounter-fullstack/pull/5276) [`3655295`](https://github.com/Urigo/accounter-fullstack/commit/36552954eb2f5095933467cc6ce32a02159e8f99) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The business Ledger tab now reads `ledgerRecordsByFilters` instead of
  `ledgerRecordsByFinancialEntity`. It also lists the records where the business sits in the second
  credit account (`credit_entity2`), which the old query never matched, and is scoped to the
  businesses in the active read scope. The tab is now capped at 10,000 records, listed oldest first,
  and a notice says so when the list stops at that cap (newer records may be missing).
  `ledgerRecordsByFinancialEntity` is deprecated in favour of `ledgerRecordsByFilters`; its behaviour
  is unchanged.

- [#5748](https://github.com/Urigo/accounter-fullstack/pull/5748) [`74d7fb5`](https://github.com/Urigo/accounter-fullstack/commit/74d7fb5feec740dd3f53c08662fef6686a87b84e) Thanks [@Urigo](https://github.com/Urigo)! - The business and tax category pages declare their data in Relay fragments and queries beside the
  components that read it, instead of Relay copies of urql queries. Businesses and tax categories
  implement `Node`, so `node(id:)` fetches them, and the charges filter narrows to the given
  businesses before it builds a charge's summary. Pointing at a tab of either page fetches its data,
  so it opens without waiting.

- [#5750](https://github.com/Urigo/accounter-fullstack/pull/5750) [`e50a832`](https://github.com/Urigo/accounter-fullstack/commit/e50a8329a94e9d0e533151595cf880510e46351b) Thanks [@Urigo](https://github.com/Urigo)! - The business page's Transactions and Documents tabs read less. Transactions no longer reads each
  transaction a second time to resolve its fields. Documents lists 50 documents with a "Show more"
  button instead of up to 1,000, and fetches the Green Invoice originals of a business's issued
  documents with a few client searches instead of one request per document.

- [#5592](https://github.com/Urigo/accounter-fullstack/pull/5592) [`14e58e9`](https://github.com/Urigo/accounter-fullstack/commit/14e58e903429544147bcd08ef9687651ca0d5452) Thanks [@Urigo](https://github.com/Urigo)! - `categorizeIntoExistingBusinessTripExpense` no longer fails when `amount` is omitted: it matches the
  whole transaction to the expense, as `categorizeBusinessTripExpense` does. Its errors now say what
  went wrong (expense or transaction not found) instead of "Error updating charge's business trip".

- [#4858](https://github.com/Urigo/accounter-fullstack/pull/4858) [`0c9a9e5`](https://github.com/Urigo/accounter-fullstack/commit/0c9a9e5ba46b1cd7e2ba17fd50d1d9b9b0d7d11d) Thanks [@Urigo](https://github.com/Urigo)! - `businesses(ids:)` now reports an unknown id as `Businesses not found: ID="…"` instead of the masked
  "Unexpected error.", so callers can tell a bad id from an outage. A failed load is still masked.

- [#4857](https://github.com/Urigo/accounter-fullstack/pull/4857) [`a76637e`](https://github.com/Urigo/accounter-fullstack/commit/a76637e0702b6af278a8aa3d8469d9f09090e6a8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Issued invoice-receipts can be cancelled with a credit invoice, like invoices. "Issue Document out
  of This Document" is now offered for an invoice-receipt even once it is closed (Green Invoice issues
  them closed), and drafts a credit invoice that cancels it. `newDocumentDraftByDocument` takes an
  optional `type`; a `CREDIT_INVOICE` draft now sends `linkType: CANCEL` to Green Invoice, carries no
  payment lines and no date (Green Invoice dates it on issue), and the original is recorded as
  `CANCELLED_BY_OTHER_DOC` instead of `CLOSED`. The issue form keeps the link type in step with the
  document type, and the server rejects a cancelling link on anything but a credit invoice. For a
  partial credit, a "Cancel the original document" switch in the issue form downgrades the credit
  invoice to a plain link; issuing a linked document now only closes linked documents that are still
  open.

- [#5517](https://github.com/Urigo/accounter-fullstack/pull/5517) [`e06f394`](https://github.com/Urigo/accounter-fullstack/commit/e06f394d34c5728e7fc39064bc9a4e5cc3f92388) Thanks [@Urigo](https://github.com/Urigo)! - An invoice cancelled by its credit note, with no transaction and no misc expense, no longer fails
  its ledger or shows as missing a transaction.
  
  - **Ledger:** when the two documents carry different exchange rates, the exchange-rate record that
    closes the counterparty is dated on the latest document, since there is no payment to date it.
    The difference goes to income exchange rates when the invoice billed a customer, and to exchange
    rates when it billed us. Before, generating the ledger failed.
  - **Validation:** a charge with no transactions is settled when its counterparty nets to zero in
    its ledger, whether a misc expense or a credit note settled it.

- [#5651](https://github.com/Urigo/accounter-fullstack/pull/5651) [`73cae67`](https://github.com/Urigo/accounter-fullstack/commit/73cae670751519b152ca19768b943c1cfbe85a7d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Keep charge discussions through merges and charge deletion: merging charges moves the merged
  charges' own discussions to the remaining charge; a charge with discussions of its own is no longer
  deleted when a move leaves it empty (nor is such a move refused to an assistant); and
  `deleteCharge` takes `discussionsToDelete`, refusing with `DISCUSSIONS_TO_DELETE_MISMATCH` and the
  actual number unless it matches, then deleting the discussions with the charge in one transaction.

- [#5652](https://github.com/Urigo/accounter-fullstack/pull/5652) [`af7fe12`](https://github.com/Urigo/accounter-fullstack/commit/af7fe1241915307011b573fba139adb12de281ee) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Keep discussions when a document is deleted: `deleteDocument` moves the document's discussions to
  its charge, labelled with the document they were on (`removed_item_label`), and the charge is then
  kept even if the document was its last item. A document with no charge takes its discussions with
  it only when `discussionsToDelete` matches their number; otherwise the delete is refused with
  `DISCUSSIONS_TO_DELETE_MISMATCH` and the actual number. Either way it runs in one transaction, so a
  refused delete changes nothing.

- [#5650](https://github.com/Urigo/accounter-fullstack/pull/5650) [`44c44da`](https://github.com/Urigo/accounter-fullstack/commit/44c44dad4893cc8e0a57286a9338ce5aec15b9f2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add the `discussions` and `discussion_messages` tables (with row-level security) and unique `(owner_id, id)` indexes on charges, documents and transactions, for charge discussions.

- [#4848](https://github.com/Urigo/accounter-fullstack/pull/4848) [`ed47597`](https://github.com/Urigo/accounter-fullstack/commit/ed47597d0495b170b217b2f8e9772df5ad4a548c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Charge mutations now return the charge's new state, not just its id. `updateCharge`,
  `batchUpdateCharges`, `mergeCharges` and `batchUpdateChargesTags` select the charges table row's
  eagerly-loaded fields (the new `ChargeMutationResultFields` fragment), a prerequisite for the
  normalized client cache. `mergeCharges` also stops responding with the base charge as it was loaded
  before the update and merge, which showed the pre-merge description, approval and type whenever the
  approval wasn't degraded.

- [#4794](https://github.com/Urigo/accounter-fullstack/pull/4794) [`488cf25`](https://github.com/Urigo/accounter-fullstack/commit/488cf25e9fb536ffe527d377a8eaec0e16941840) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The charge security header now takes its "Foreign" badge from the security business, judged
  against the tenant's locality, instead of the bank's raw flag.
  `Security.isForeign` is deprecated in favor of `ChargeSecurity.securityBusiness.isForeign`.

- [#5412](https://github.com/Urigo/accounter-fullstack/pull/5412) [`12eab1f`](https://github.com/Urigo/accounter-fullstack/commit/12eab1fa04cdb2e046ba2c123159c99b60871677) Thanks [@Urigo](https://github.com/Urigo)! - Charges with a missing counterparty show the suggested one, when the suggestions for their
  transactions agree on a business. Accepting it sets that counterparty on the transactions. The
  suggestion is part of the row's deferred data, so the rows show before it is worked out. A suggested
  description now looks like a suggested tag: dashed, light yellow.
  
  The manual automations gain a step that merges each charge that holds only a SWIFT fee into the
  charge of its transfer: the one charge, within three days and in the same currency, with a Poalim
  transaction of the SWIFT's amount (before or after the fee), the payee's name settling a tie. A
  SWIFT fee with no single such transfer is left as it is.

- [#5394](https://github.com/Urigo/accounter-fullstack/pull/5394) [`a8042c0`](https://github.com/Urigo/accounter-fullstack/commit/a8042c02e8e6a50b1c1755594c2946f65126a792) Thanks [@Urigo](https://github.com/Urigo)! - The charges query skips charges with no date on or after the lower date bound before it adds up
  their transactions, documents and ledger, and the charge and transaction suggestions read only the
  suggestion data of businesses instead of every business.

- [#5118](https://github.com/Urigo/accounter-fullstack/pull/5118) [`7a96498`](https://github.com/Urigo/accounter-fullstack/commit/7a96498d75981365be5d679ead49fc83aaa8d9a9) Thanks [@Urigo](https://github.com/Urigo)! - Charges list loads faster: the documents-to-counterparty join in the filtered charges query is now
  an equality join instead of an `OR` condition, so Postgres no longer compares every document with
  every business. On a production-sized copy the list request went from about 920 ms to about 330 ms.

- [#5757](https://github.com/Urigo/accounter-fullstack/pull/5757) [`af24d55`](https://github.com/Urigo/accounter-fullstack/commit/af24d5556e6897a2e7fab3e41e3d690287f9dd76) Thanks [@Urigo](https://github.com/Urigo)! - The charges list (All Charges, and the Charges tab of the business and tax category pages) makes
  fewer database round trips. Each row's type, tags, misc-expense count and depreciation count now
  come from the list statement itself, the admin context loads in one statement instead of two, and
  the list statement no longer reads as a write to the request's database client, which used to
  commit and reopen the transaction after it.

- [#5519](https://github.com/Urigo/accounter-fullstack/pull/5519) [`a1f73b1`](https://github.com/Urigo/accounter-fullstack/commit/a1f73b1b6bbac94c265444a457955abbb1decb22) Thanks [@Urigo](https://github.com/Urigo)! - What a charge is missing (counterparty, documents, transactions, description, tags, VAT, tax
  category) is now defined once, in the `accounter_schema.charges_missing_info` Postgres function. The
  charge page (`validateCharge`) and the All Charges missing-info filter both read it, so they can no
  longer disagree, and a change to the rule is one migration.
  
  - `validateCharge` asks the function through `ChargesProvider.getMissingInfoByChargeIdLoader`: one
    query for all the charges of a request. A charges list filtered by missing info hands over what
    it already worked out.
  - Two places where the charge page could differ from the list now follow the list: it reads the
    admin context of the charge's owner, and an invoice with no exchange rate to convert it at counts
    as missing its allocation number instead of failing the validation.
  - A charge whose tax category comes from its counterparty uses the counterparty the rule settles on,
    also when securities that net to zero were dropped to find it.

- [#5121](https://github.com/Urigo/accounter-fullstack/pull/5121) [`6b99dd3`](https://github.com/Urigo/accounter-fullstack/commit/6b99dd34903780d801b2c2c284a7ada8f54a7b15) Thanks [@Urigo](https://github.com/Urigo)! - The charges list pages in SQL: `getChargesByFilters` takes an optional `limit` / `offset` and returns
  the total as `COUNT(*) OVER ()`, so All Charges and Missing Info Charges load one page of rows from
  the database instead of every matching charge. Callers that need every row pass no window and are
  unchanged; the concrete charge-type filter still pages in memory.

- [#5123](https://github.com/Urigo/accounter-fullstack/pull/5123) [`93b9370`](https://github.com/Urigo/accounter-fullstack/commit/93b937095ec425af96651de4aa88916560875b87) Thanks [@Urigo](https://github.com/Urigo)! - Charge suggestions look up tags only for the suggestion that matched: the phrase table is built once
  per request and keeps tag references, instead of resolving every business's tags one business at a
  time for every charge. Removes about 20 sequential tag queries from each charges page; suggestions
  are unchanged.

- [#5715](https://github.com/Urigo/accounter-fullstack/pull/5715) [`231bdf3`](https://github.com/Urigo/accounter-fullstack/commit/231bdf3553026d419f8e80a1d020c060d9ac3e46) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Classification screen can show only the businesses and tax categories used in a year, with the
  same "used in year" picker as the tax categories and businesses screens. An entity is used in a year
  when it appears in a ledger record (by invoice date), a transaction (by event date), a document (by
  its date) or a misc expense (by invoice date) of that year. The year is kept in the URL, and sort
  codes are listed whatever the year. `allFinancialEntities` takes the same filter as a `usedInYear`
  argument.

- [#5314](https://github.com/Urigo/accounter-fullstack/pull/5314) [`c0bb124`](https://github.com/Urigo/accounter-fullstack/commit/c0bb1240968686e16c49ccfcc9c109b7eace2d20) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Database migration: `clients.green_invoice_id` is now nullable, so a client can exist without a Green
  Invoice counterpart.

- [#5529](https://github.com/Urigo/accounter-fullstack/pull/5529) [`ded0f27`](https://github.com/Urigo/accounter-fullstack/commit/ded0f270964d426bf29cf7d738a8e829e9f23731) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Upload every new document file to Cloudinary under a folder named after the document's owner ID, so
  each owner's files are grouped together in the Cloudinary Media Library. This covers every upload
  path: documents uploaded in the app, email ingestion (legacy and v2 gateway), Green Invoice and Deel.
  Files uploaded before this change stay where they are, and stored URLs are unaffected.

- [#5441](https://github.com/Urigo/accounter-fullstack/pull/5441) [`965d74a`](https://github.com/Urigo/accounter-fullstack/commit/965d74a4ef1cdc1c4b3cd7d287d26266c0de5aae) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Internal refactor, no behaviour change: the company identity (name, file number, address, assessing
  office, the year's 1214 profile overrides) that forms 1214, 1342 and 901א each mapped on their own
  now comes from one place, `company-identity.helper` (`loadCompanyIdentity` and the pure
  `resolveCompanyIdentity`, which also exposes the incorporation date). `composeAddress` moved there
  from the form 1214 helper.

- [#5493](https://github.com/Urigo/accounter-fullstack/pull/5493) [`3c2a9b4`](https://github.com/Urigo/accounter-fullstack/commit/3c2a9b4aea773c19b0acef194aa6a54876640106) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Expanding a conversion charge whose transactions are not a valid base and quote pair (for example,
  fewer than two) no longer fails with a "Conversion charges must have at least two ledger records"
  pop-up. Its official and event rates come back empty, and the problem is listed among the charge's
  ledger errors, as before.

- [#5414](https://github.com/Urigo/accounter-fullstack/pull/5414) [`46f0136`](https://github.com/Urigo/accounter-fullstack/commit/46f01361e5dd762fc2747ba9e7634574f2556ea4) Thanks [@Urigo](https://github.com/Urigo)! - A conversion charge is suggested the business's `conversion` tag as well as its description, also
  when its currencies cannot be told and no description is suggested.

- [#5214](https://github.com/Urigo/accounter-fullstack/pull/5214) [`4f0bd96`](https://github.com/Urigo/accounter-fullstack/commit/4f0bd9695a3408a5edae9f49760738c540813903) Thanks [@Urigo](https://github.com/Urigo)! - `insertNewBusiness` no longer leaves a financial entity behind when the business row cannot be
  inserted, and says so when the cause is a country missing from the countries table instead of a
  bare "Failed to create business". `deleteFinancialEntityById` now waits for its final delete.

- [#5333](https://github.com/Urigo/accounter-fullstack/pull/5333) [`4170a31`](https://github.com/Urigo/accounter-fullstack/commit/4170a3146556edfd28ee8b1a4895d95df2b7d5f9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `insertNewBusiness` creates the financial entity, the business row and its tax category match in
  one database transaction. A failure in any of them rolls all of them back, instead of deleting the
  entity afterwards.

- [#5370](https://github.com/Urigo/accounter-fullstack/pull/5370) [`ecb08d3`](https://github.com/Urigo/accounter-fullstack/commit/ecb08d37d2a9f59053b66b563559935f90dd5590) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `createFinancialAccount` writes the account, its bank details and its tax categories in one
  transaction, so a failure no longer leaves a half-made account behind.

- [#4626](https://github.com/Urigo/accounter-fullstack/pull/4626) [`6a1a249`](https://github.com/Urigo/accounter-fullstack/commit/6a1a2490374ed2311fb211fde21524a4c2b5cd79) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Book the exchange-rate difference again when crypto legs land on the same day. Ledger generation
  only adds an `Exchange ledger record` when a charge's entries were priced at more than one point,
  and since dates became `TimelessDateString` it compared days, while crypto is still priced at its
  exact `debit_timestamp`. A same-day crypto internal transfer (e.g. wallet → exchange) was left
  unbalanced. Entries now carry the point they were priced at, keyed the way
  `ExchangeProvider.getExchangeRates` prices them: crypto by time, fiat and local currency by day.

- [#5144](https://github.com/Urigo/accounter-fullstack/pull/5144) [`89200c7`](https://github.com/Urigo/accounter-fullstack/commit/89200c74304a99df924c8d8849c2556219425e8b) Thanks [@Urigo](https://github.com/Urigo)! - A request's database reads no longer wait for each other: they share the request's connection in
  pg pipeline mode instead of queueing behind a per-request mutex. Writes, explicit transactions and
  session open/close still run alone. A read that fails only because another statement aborted the
  session is retried on a fresh one. With a 10 ms server-to-database round trip, the charges list
  request drops from about 1.4 s to about 0.4 s.

- [#4950](https://github.com/Urigo/accounter-fullstack/pull/4950) [`4fbb408`](https://github.com/Urigo/accounter-fullstack/commit/4fbb4084ca07dff72ee1bdd781aa484e1ad4dd82) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix request-scoped DB sessions leaking, and make the leak watchdog fire before Postgres does ([#4871](https://github.com/urigo/accounter-fullstack/issues/4871)).
  
  - Every watchdog ceiling must now be at most `POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS` minus two
    sweep intervals (240s with the defaults), and the server refuses to start otherwise.
    `POSTGRES_CLIENT_MAX_IDLE_MS` now defaults to 240s, and `POSTGRES_ACTIVE_CLIENT_MAX_IDLE_MS`
    defaults to it instead of 900s. Like the aborted ceiling, the active one is never below
    `POSTGRES_STATEMENT_TIMEOUT_MS + 30s`.
  - **Before deploying**, check the environment. Every effective ceiling (client, active, aborted)
    must be at most `POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS` minus two sweep intervals: 240s with the
    defaults (300s timeout, 30s sweeps).
    - A configured ceiling above that limit must be lowered or removed, or the idle-in-transaction
      timeout raised.
    - The active and aborted ceilings are floored at `POSTGRES_STATEMENT_TIMEOUT_MS + 30s`, so a
      statement timeout above the limit minus 30s (210s with the defaults) also needs a higher
      idle-in-transaction timeout.
  - The watchdog's reclaim line and the `[db] Error on checked-out client` line name the GraphQL
    operation and the request id. The error line is now a single line without the pg stack.
  - Request lifecycle state for DB clients now lives in one shared `context.dbRequest` object. The
    client used to read flags through graphql-modules' per-module copy of the context, so
    `executionInFlight` never turned false for it and a client built after its operation was
    destroyed registered on a list nothing drained. A `TenantAwareDBClient` constructed outside a
    live request now commits and releases after every query, so it can no longer hold a connection,
    and logs one line saying so.
  - Queries issued through the raw connection inside `transaction()` now count as activity, so the
    watchdog no longer takes a long transaction for a leak.
  - `getVatRecords`, the corporate-tax-ruling compliance report and monthly VAT ledger generation now
    wait for every branch of their per-record fan-outs before failing. A failed branch no longer
    leaves its siblings to hit `TenantAwareDBClient is already disposed`.

- [#5430](https://github.com/Urigo/accounter-fullstack/pull/5430) [`4446773`](https://github.com/Urigo/accounter-fullstack/commit/4446773595d536fb136e93d51f508948f6e1133e) Thanks [@Urigo](https://github.com/Urigo)! - Deel sync: stop failing on valid data and stop dropping receipts and invoices.
  
  - Payment receipts are read to the last page. Only the first page of `GET /payments` was read
    before.
  - Invoices are read until Deel's `total_rows` is reached. Reading stopped after 10 pages of 50
    before, so invoices past the first 500 of the year were never synced. Paging that does not end
    within 1000 pages now fails the sync instead of returning a partial list.
  - A receipt paid with a payment method the schema did not list (such as `early_invoice_credits` or
    `wallet_balance`), or a receipt still processing, no longer fails the sync. Only paid receipts are
    synced; the invoices of one still processing stay unmatched until a later sync finds it paid.
  - Invoice and payment breakdown fields that only accepted one account's values now take the
    documented types: the Deel fee, the VAT total, the recipient legal entity, and the breakdown's
    adjustment, bonus, commissions, deductions, overtime, contract and avatar fields. A missing fee is
    stored as 0.00. The recipient legal entity was pinned to a single UUID, which also kept out
    invoices billed to any other legal entity of the Deel account; those are now synced too.
  - Every request to the payments and invoices endpoints sends an `X-Version` header pinning the
    newest stable Deel API version of that endpoint (2026-07-06 for payment receipts, 2026-01-01 for
    the rest). Payment receipts no longer list their invoices and workers in that version, so a new
    receipt's charge is described by the workers of the invoices it paid.
  - New fields Deel adds to invoices, receipts and breakdowns are ignored instead of failing the sync.
    An account with no invoices in the period no longer fails it either.

- [#5513](https://github.com/Urigo/accounter-fullstack/pull/5513) [`1ac0b91`](https://github.com/Urigo/accounter-fullstack/commit/1ac0b91ee95664f03698659b1a9acb3f44c1e28b) Thanks [@Urigo](https://github.com/Urigo)! - Deel sync: book the credits of a receipt paid from prepaid credits alone. Deel reports such a
  receipt's amount due as its full total, and its invoices as fee invoices of 0, so the sync reported
  those credits, and each fee invoice of 0, to be booked by hand. Their invoices are now recognised
  as net of the credits (they total the receipt's total less the credits used), the credits are booked
  from the credits account to the fees account, and the fee invoices of 0 on such a receipt are no
  longer reported.

- [#5319](https://github.com/Urigo/accounter-fullstack/pull/5319) [`524e65b`](https://github.com/Urigo/accounter-fullstack/commit/524e65ba5703658e72dc0c6125e76ec94a08f00f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Deel sync no longer fails with "Inconsistent contract info" when a Deel fee row shares a worker's
  contract ID and comes before the worker's own row. Fee rows, and rows without a contractor
  identifier, are now skipped wherever they appear, and only the contract details that get stored
  (contractor ID, name and start date) are compared. Deel's new `ic_contract_fees` rows are treated as
  fees, so they are no longer linked to the worker's contract. When the details do disagree, the error
  shows both versions field by field, marks the fields that differ, and names the invoice each came
  from. Manual automation step errors now keep their line breaks.

- [#4746](https://github.com/Urigo/accounter-fullstack/pull/4746) [`efd373c`](https://github.com/Urigo/accounter-fullstack/commit/efd373c85dfadd860c50a5276e1122f75d2c8cdf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Deel invoices with the placeholder contract ID `-261` (independent contractor) are now normalized to
  a null contract ID.

- [#5486](https://github.com/Urigo/accounter-fullstack/pull/5486) [`8d4cfe5`](https://github.com/Urigo/accounter-fullstack/commit/8d4cfe5c5f14ef5a00e774f90e5724838e7c5695) Thanks [@Urigo](https://github.com/Urigo)! - Book Deel's fee invoices to Deel instead of a worker. Deel bills some of its fees (mobility and
  immigration services, such as a worker's visa) on the worker's contract, so the ledger used to route
  them through that worker to the worker's tax category. An invoice whose Deel billing type is `FEE`
  or `PREPAID_BILLING` is no longer routed to a worker; a deposit (`RESERVE`) still is. The sync now
  stores the billing type of invoices recorded before it was stored, and a new
  `backfillDeelBillingTypes(issuedFrom)` mutation stores it for older invoices and returns the charges
  whose ledger needs regenerating.
  
  Deel sync: book prepaid credits as fees paid in advance.
  
  - A prepaid credits purchase is a tax invoice, recorded as an `INVOICE` document that books its
    total as a Deel fee. It is no longer recorded as an `OTHER` document. When it is paid, its entry
    moves the total from the fees category to the prepaid credits category. It is told apart by its
    billing type (`PREPAID_BILLING`) as well as its payment row, and needs both categories set.
  - The credits a new payment receipt used come out of the prepaid credits category, Deel-granted
    credits included (they were booked to the fees category). The account they are debited to depends
    on what the receipt's payment rows total:
    - its total before credits: the invoices carry the fees, so the credits pay Deel;
    - its total after credits: the invoices are net, so the credits used are booked back to fees;
    - neither: the credits are reported instead.
  - A new fee invoice of 0, which Deel issues when it pays fees from prepaid credits without
    reporting the credits taken, is reported, to be booked by hand from the PDF.

- [#4998](https://github.com/Urigo/accounter-fullstack/pull/4998) [`c977e13`](https://github.com/Urigo/accounter-fullstack/commit/c977e130f3b4232434d01902b5eb14d53bd920bc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Move the Deel document sync out of the `fetchDeelDocuments` resolver into a
  `syncDeelDocuments` helper. It also reports, per charge, whether the run created it and how many
  Deel invoices it recorded on it, so other flows can reuse the sync and describe its changes. The
  mutation's behaviour is unchanged.

- [#5433](https://github.com/Urigo/accounter-fullstack/pull/5433) [`22f54c2`](https://github.com/Urigo/accounter-fullstack/commit/22f54c29f7a7f1ac7ef63e8eb48b9102a23354e6) Thanks [@Urigo](https://github.com/Urigo)! - Deel sync: record each invoice once and completely, keep recorded invoices up to date, and clean up
  after itself.
  
  - An invoice's document, its invoice record and, when it needs one, its new charge are written in
    one transaction, after the file is uploaded. A failed write leaves none of them behind. An
    invoice that already has a document is not given a second one: its record links the existing
    document (the oldest, if there are several).
  - When a payment moves a recorded invoice's document to the payment's charge, the charge it left is
    deleted if nothing else is on it. Existing charges whose documents changed are re-flagged for
    accountant review.
  - A new payment's charge is described as
    `Deel <month> <currency> payroll — <worker first names> · <receipt label>`, with EOR workers
    included and Deel's fee rows left out, or as `Deel <month> <currency> fees · <receipt label>`
    when the payment covers only fees.
  - Deel documents, new Deel contracts and the Deel charge check in ledger generation use the
    business set on the tenant's Deel integration. A tenant that has none set keeps the former
    default.
  - Recorded invoices whose status, amounts, fee, payment date or overdue flag changed in Deel are
    updated. A refunded invoice's document becomes a credit invoice, and its VAT (and, before the
    invoice is paid, its amount) follows Deel's. Only the document fields Deel changed are written.
  - Issue and due dates are stored as the instants Deel sends, no longer shifted by 7 hours, and a
    Deel document is dated on the calendar day of the issue instant in Asia/Jerusalem. Documents
    recorded before still find their invoice records in ledger generation.

- [#5036](https://github.com/Urigo/accounter-fullstack/pull/5036) [`a41713b`](https://github.com/Urigo/accounter-fullstack/commit/a41713bda1ee305502af1f899eb31e3edac42fc4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the Deel step of the cron jobs, which failed on recent Deel payment data. Receipts paid with
  the new `dbc_credits` payment method, and workers without an ID, now pass validation. A zero-amount
  invoice whose payment breakdown has no currency is saved in the invoice's own currency instead of
  failing the database insert, and a non-zero invoice in that state fails with an error naming it.
  Validation errors from the Deel API now log the value that was received.

- [#5649](https://github.com/Urigo/accounter-fullstack/pull/5649) [`73324ba`](https://github.com/Urigo/accounter-fullstack/commit/73324ba4bef3cec594600829d5a4d253a9882ffa) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Delete a charge in one transaction. `deleteCharge`, `mergeCharges` and the cleanup of a charge a
  move left empty now clear the charge's tags, business trip link, ledger records, spread, unbalanced
  businesses, balance cancellations and bank deposit link, and delete the charge itself, inside one
  database transaction. When any step fails (for example, a row elsewhere still references the
  charge), the charge and all its records stay exactly as they were. `mergeCharges` also re-points
  the merged charges' records and applies the base charge's field changes in that same transaction.

- [#5150](https://github.com/Urigo/accounter-fullstack/pull/5150) [`1d23196`](https://github.com/Urigo/accounter-fullstack/commit/1d231965b2172b9a17e8a9acb35267303e68737e) Thanks [@Urigo](https://github.com/Urigo)! - Close what a test run and the demo seed could still reach after the first database guards.
  
  - **Collection.** Vitest no longer collects anything under `.claude/`, and the `unit` project's
    excludes now match at any depth. A git worktree is a second copy of the repo inside the repo
    folder, and a plain `yarn test` in the main checkout collected its test files and ran them against
    that checkout's database. A copy from a branch that predates the guards still carries a demo seed
    test that opts itself in. The server package's own `vitest.config.ts`, which a run started inside
    `packages/server` uses, no longer collects the demo seed test either.
  - **The demo seed** (`yarn seed:staging-demo`) now also refuses a database that is not a demo
    database, by its name, on a local host as well as a remote one. `ALLOW_DEMO_SEED=1` and
    `ALLOW_REMOTE_DB=1` say that the seed may run and may leave the machine. Neither says which
    database it is, and a staging build command carries both. A name carrying `prod`, `production`,
    `prd` or `live` is refused and nothing overrides it. A name carrying `staging`, `stage`, `demo`,
    `test`, `testing`, `preview`, `sandbox`, `e2e` or `local` is accepted, and so is the dev
    container's `accounter` on a local host. Any other database, a local copy of production included,
    has to be confirmed with the new `ALLOW_DEMO_SEED_DATABASE=<exact database name>`, which is
    refused in a `.env` file like the other two opt-ins. The rule is checked before connecting and
    again against the name the server reports, right before the `TRUNCATE`.
  - **The demo seed test** (`yarn test:demo-seed`) checks its target itself before it starts the seed,
    and refuses any database that is not local with no override, instead of relying on the seed script
    to refuse.
  - **A refusal from the demo seed** is printed once, as a message. It used to be printed three times,
    two of them with a stack trace, under "Fatal seed error".
  
  Staging deploys are unaffected: `ALLOW_REMOTE_DB=1 ALLOW_DEMO_SEED=1 yarn seed:staging-demo` against
  `accounter_staging_db` (or the guide's `accounter_staging`) passes on the name. A demo environment
  whose database name carries none of the accepted words will fail its seed step until it is renamed
  or `ALLOW_DEMO_SEED_DATABASE` is added to its build command.
  
  The root `README.md` and `.env.template` now say outright that the root `.env` must never hold
  production credentials, and list every guard in one place.

- [#5152](https://github.com/Urigo/accounter-fullstack/pull/5152) [`0249dfb`](https://github.com/Urigo/accounter-fullstack/commit/0249dfb20a6a953ab1b10caefe5e0c72b5ffffb1) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The demo seed refuses to run against a non-local host unless `ALLOW_REMOTE_DB=1` is set. The
  demo-seed E2E test no longer grants itself `ALLOW_DEMO_SEED=1`, and the vitest global setup checks
  the database host after loading `.env` rather than before. A `.env` pointing at a remote host now
  aborts every vitest run, `--project unit` included.
  
  The non-local database guard also:
  
  - resolves a blank or unset `POSTGRES_HOST` through `PGHOST`, as `pg` does, instead of treating it
    as local
  - refuses to run tests or seeds when `ALLOW_REMOTE_DB` or `ALLOW_DEMO_SEED` is set in a `.env` file;
    both are per-command opt-ins
  
  The demo-seed E2E strips `ALLOW_REMOTE_DB` from the seed's environment, so it can never reach a
  remote database, and in CI it fails instead of being skipped when `ALLOW_DEMO_SEED` is missing.

- [#5458](https://github.com/Urigo/accounter-fullstack/pull/5458) [`132d8be`](https://github.com/Urigo/accounter-fullstack/commit/132d8beae6fdb8aeff1c908fb88eb4fe5a0ce009) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The suggested name of a new deposit created from a charge now dates the deposit from the earliest
  money put into a deposit (a negative amount) on the same account and currency whose charge is not
  assigned to any deposit yet, when that is earlier than the charge itself. A deposit is often opened
  before the charge it is created from, e.g. when that charge is a top-up or the withdrawal.
  `RelevantDepositsResult` gains `suggestedOpenDate`.

- [#5176](https://github.com/Urigo/accounter-fullstack/pull/5176) [`b2eeff0`](https://github.com/Urigo/accounter-fullstack/commit/b2eeff0825083bf1031e071608f62fbe934accc4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Test the acquisition cost-refund case end to end: a DB-backed scenario that generates the ledger of
  the acquisition, refund and yearly depreciation charges and reads the depreciation report, asserted
  against the updated spec. The test fixtures can now insert misc expenses, exchange rates and
  depreciation categories, records and disposals, and a transaction-scoped pool runs the ledger test
  context inside a rolled-back test transaction.

- [#5129](https://github.com/Urigo/accounter-fullstack/pull/5129) [`1adc26a`](https://github.com/Urigo/accounter-fullstack/commit/1adc26a0402b38e835a42ce77cc4ccd1a5ae4b74) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Record disposals of depreciated assets (sale, write-off) and supplier cost refunds: new
  `depreciation_disposals` table, GraphQL CRUD with validation, a disposal preview query, disposal
  gain/loss and depreciation-correction tax-category settings, and charge merge / empty-charge
  handling. A cost refund is a correction to the asset's cost, not a sale: it has no proceeds and no
  gain or loss, takes a refund mode (`FROM_ACTIVATION` by default, or `FROM_REFUND_DATE`), and
  reports its cost reduction and depreciation correction. Depreciation categories accept rates from
  0% (not depreciated) to 100%.

- [#5127](https://github.com/Urigo/accounter-fullstack/pull/5127) [`41df7f9`](https://github.com/Urigo/accounter-fullstack/commit/41df7f9f277c23cb1bf6937752df64e874af6ca0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a depreciation engine that models asset disposals (sale, cost refund, write-off): disposal-year
  depreciation is pro-rated to the disposal date, and each disposal gets its slice of accumulated
  depreciation, net book value and gain or loss. Assets without disposals compute exactly as before.

- [#5131](https://github.com/Urigo/accounter-fullstack/pull/5131) [`c3020bb`](https://github.com/Urigo/accounter-fullstack/commit/c3020bbeaf4818e7e75375cd13cf538bbb932dd6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Book disposals and cost refunds of depreciated assets. A sale charge gets the derecognition entries
  (released accumulated depreciation, gain or loss); write-offs without a charge are booked by the
  yearly depreciation charge, and yearly depreciation is pro-rated to each disposal date. A cost
  refund charge reduces the asset's cost and books the depreciation the refund reverses as ordinary
  income, to the depreciation correction category, with no gain or loss. A sale or refund charge whose
  own entries don't credit its tax category with the proceeds and cost reductions gets a ledger error.

- [#5132](https://github.com/Urigo/accounter-fullstack/pull/5132) [`9d29ddc`](https://github.com/Urigo/accounter-fullstack/commit/9d29ddc9dba8d34100aed2efc874f04fa255e540) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Depreciation report: disposal columns (disposed cost and depreciation, proceeds, gain/loss) and a
  "Disposals During the Year" table for sales and write-offs; cost refunds shown as a cost correction,
  with refunded-cost and depreciation-correction columns and a "Cost Refunds During the Year" table;
  closing figures net of both; fully depreciated assets stay on the report until they are disposed of,
  and assets in categories that are not depreciated (0%) are left out.

- [#5174](https://github.com/Urigo/accounter-fullstack/pull/5174) [`597e114`](https://github.com/Urigo/accounter-fullstack/commit/597e11476fc8c0c657e275802dedfd7f44b24523) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Depreciation engine: cost refunds are now cost corrections, not partial sales. A refund from activation (the default) reduces the cost from activation, keeps earlier years as filed and recaptures the depreciation booked on the refunded part in the refund year; a refund from the refund date lowers the book value, with income only above it. Sales and write-offs are unchanged. Depreciation now ends on activation + 100/rate years − 1 day, computed in TypeScript instead of SQL (fractional lives add the remaining fraction of 365 days), and 0% categories are supported as assets that are never depreciated.

- [#5136](https://github.com/Urigo/accounter-fullstack/pull/5136) [`7c381d7`](https://github.com/Urigo/accounter-fullstack/commit/7c381d7807632ed634e24b8b92bdfcc12179b163) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Depreciation engine: after the end year an asset now stays fully depreciated (so writing it off books no loss), the end-year rule also applies when a disposal falls on or after the end date, and disposed costs are rounded to whole shekels cumulatively in date order, so the slices add up to the rounded total and a full disposal lands on the rounded cost (proceeds are kept as given).

- [#5149](https://github.com/Urigo/accounter-fullstack/pull/5149) [`127f64e`](https://github.com/Urigo/accounter-fullstack/commit/127f64e495ed2101462f8b1d8c1154e5568bb2d7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Foreign-currency depreciation records**: an asset paid for in a foreign currency (e.g. USD) is
    now depreciated, reported and disposed of at its cost in the local currency: the amount converted
    at the Bank of Israel rate of the record's activation date (cost basis at the activation date's
    rate). Known gap: the purchase charge books the asset account at its own rate, so when the
    activation date differs, the asset account and the cost basis differ by amount × (activation rate
    − booked rate), which nothing books; a local cost override aligns them (tracked in
    Urigo/accounter-fullstack#5196). A new
    optional `localAmount` on depreciation records overrides the converted cost; on update, `null`
    clears it and leaving it out keeps it.
  - `DepreciationRecord` exposes `localAmount`, `localAmountOverride`, `exchangeRate` and
    `exchangeRateDate`; `remainingCost` is always in the local currency.
  - **Cost refunds of a foreign-currency asset are entered in the asset's currency**
    (`originalAmount`, stored in the new `depreciation_disposals.original_amount` /
    `original_currency`, with no local `disposed_cost`). A refund from activation converts at the
    asset's cost-basis rate (local cost ÷ amount, so an override carries through), allocated
    cumulatively in whole shekels so that refunds of the whole amount, however split, add up to
    exactly the asset's cost; a refund from the refund date converts at the refund charge's rate. `DepreciationDisposal` exposes `originalAmount`
    and `exchangeRate`, and the preview the rate.
  - **Ledger**: on a charge carrying such refunds, the refunded amounts are reconciled in the asset's
    currency against what the charge credits to its tax category (a mismatch is a ledger error), and
    the local-currency gap left there is booked as an exchange-rate difference, instead of failing
    the local-currency proceeds check. Such refunds must be invoiced in the asset's currency, and
    their charge may carry no other asset events (both are ledger errors).
  - **Payment exchange difference**: the ledger of a charge that bought an asset recorded in a
    foreign currency now books its invoice-to-payment exchange difference to the exchange-rates
    account instead of the charge's tax category (the asset account), including an acquisition
    entered as misc expenses without documents (which used to fail to find a tax category), so the
    asset account matches the depreciation report's cost. Charges of assets recorded in the local
    currency are unchanged.
  - **Per-record asset account**: a new optional `depreciation.asset_tax_category_id`
    (`assetTaxCategoryId` on the record inputs, `assetTaxCategory` on `DepreciationRecord`) names the
    asset's cost account. Disposal and refund rows take it, falling back to the tax category of the
    charge that bought the asset, so one charge can buy several assets (e.g. an acquisition booked
    through misc expenses).
  - The depreciation record row and form show the converted local cost and take an optional local
    cost override and an asset account; the disposal modal takes a foreign-currency asset's refund in
    the asset's currency.

- [#5194](https://github.com/Urigo/accounter-fullstack/pull/5194) [`4d2db52`](https://github.com/Urigo/accounter-fullstack/commit/4d2db52191a78357cea92518fab1f361d1d76dbd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Two ways to book a cost refund.** A charge's disposal rows are now generated after its own
    entries, which tell, per refund currency, how the refund was booked:
    - **by a credit-note document** to the charge's tax category (a credit invoice crediting the tax
      category in the refund's currency, local for a local refund): as before, the cost reduction is moved from the
      tax category to the asset account, and checked by the proceeds check, or for a foreign-currency
      refund by the in-currency check and its exchange entry;
    - **by the refund record itself**, without such a document: the cost reduction is booked
      against the charge's counterparty (its main business), Dr counterparty / Cr asset account, in
      the refund's currency (the refunded amount itself for a foreign-currency refund), next to the
      depreciation correction. It settles against the money the charge receives from the
      counterparty: the charge's business balance checks it, and books the counterparty's
      exchange-rate difference (the refund converts at the asset's cost-basis rate) to the
      exchange-rates account. A refund with neither a credit note nor a counterparty is a ledger
      error.
  - Only documents count as a credit note: misc expenses, transactions and fees crediting the tax
    category don't stand in for one, whatever the tax category is (the asset account included, which
    carries the charge's other movements).
  - A credit note to the asset account itself is checked against the charge's documents only: the
    asset account's other movements (such as the refund of an asset that is not depreciated) are meant
    to leave a balance there. A clearing tax category keeps every entry counted.
  - Booking both (a credit note crediting the asset account, and the refund record) counts the refund
    twice; the counterparty is left unbalanced, which the business balance reports.
  - Sales always take the charge's tax category; the yearly depreciation charge is unchanged.
  - The proceeds and in-currency checks name the account, and suggest booking the refund with a
    credit-note document to the charge's tax category, or leaving it to the refund record.

- [#5197](https://github.com/Urigo/accounter-fullstack/pull/5197) [`03ad775`](https://github.com/Urigo/accounter-fullstack/commit/03ad7755fe5678e396feb250482c665c36aaf7c6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Remove the unused `depreciatesOnOrAfter` depreciation helper.

- [#5525](https://github.com/Urigo/accounter-fullstack/pull/5525) [`3b50c9e`](https://github.com/Urigo/accounter-fullstack/commit/3b50c9e5ad49036867271a5a1c39063abd22b904) Thanks [@Urigo](https://github.com/Urigo)! - The rule for when an invoice needs an allocation number now lives in one place, the database
  function `accounter_schema.documents_allocation_status`. Ledger generation and the document
  `validation` field read it through `DocumentsProvider.getAllocationStatusByDocumentIdLoader`, and
  `charges_missing_info` calls it instead of holding its own copy, so a change to the thresholds is
  made once.
  
  Ledger generation and document validation change in three edge cases:
  
  - An invoice dated before 2025, or one that already has an allocation number, no longer needs an
    exchange rate to pass.
  - A crypto-currency invoice with VAT from 2025 on, without an allocation number, now fails with a
    "no exchange rate" error instead of being converted at the crypto rate, as the charges' missing
    info already treated it.
  - A missing exchange rate now reports which currency and date it lacked.

- [#5711](https://github.com/Urigo/accounter-fullstack/pull/5711) [`2a97cb3`](https://github.com/Urigo/accounter-fullstack/commit/2a97cb3346b52d395371624864f1aed2a4233b35) Thanks [@Urigo](https://github.com/Urigo)! - Replace `node-cache` with a small expiring map. The countries, VAT, depreciation-category and company-registry caches keep their expiry times, and no longer deep-copy a value on every read.

- [#5432](https://github.com/Urigo/accounter-fullstack/pull/5432) [`4e92805`](https://github.com/Urigo/accounter-fullstack/commit/4e92805437b677697bbc9e8c1b32b5e3ca2e6536) Thanks [@Urigo](https://github.com/Urigo)! - A charge whose bank transaction mentions Deel no longer gets a fixed, outdated description
  suggestion. Its suggestions now come from the counterparty's suggestion data and phrases, as for any
  other business.

- [#5534](https://github.com/Urigo/accounter-fullstack/pull/5534) [`3faecb7`](https://github.com/Urigo/accounter-fullstack/commit/3faecb76520d8cbe7e19d74c193a80ffde52f640) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `user_context` is dropped. The admin context has lived on `businesses_admin` since the previous
  migration, and nothing reads or writes the old table. The migration first checks that every
  `user_context` row has its context on `businesses_admin`, and fails instead of losing one that does
  not.

- [#5567](https://github.com/Urigo/accounter-fullstack/pull/5567) [`2e26424`](https://github.com/Urigo/accounter-fullstack/commit/2e26424a7f296ed4fdd333d5a927ca57b22f153d) Thanks [@Urigo](https://github.com/Urigo)! - The business's email log now says when an email could not be read (malformed, or too large) instead
  of reporting it as an email with no attachments, names the attachments skipped for not being a PDF
  or an image (a spreadsheet, a Word file), and shows which supplier the email was recognised as.

- [#4766](https://github.com/Urigo/accounter-fullstack/pull/4766) [`b750274`](https://github.com/Urigo/accounter-fullstack/commit/b75027462b0b8b4036e4200295bf0d06b7a04516) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Empty-charge cleanup follow-ups:
  
  - A charge holding salary records, business trip employee payments or depreciation records is no
    longer treated as empty, so the cleanup never tries (and fails) to delete it.
  - `deleteCharges` now also deletes the charge's balance cancellations, which used to block the
    delete through their foreign key.
  - `deleteCharge` now refuses a charge that still holds misc expenses or any of the records above,
    not only transactions and documents.
  - `chargeSpreadDocuments` deletes the original charge when spreading leaves it empty, and leaves it
    out of the returned charges.

- [#5275](https://github.com/Urigo/accounter-fullstack/pull/5275) [`9bc672d`](https://github.com/Urigo/accounter-fullstack/commit/9bc672d9b93284713bdb6007d4a2c868b8bbb025) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a Charges tab to the tax category page, listing the charges whose transactions, documents,
  ledger records or misc expenses reference the category, with an "Open in All Charges" link. The
  business page's Charges tab shares the same section, and both pages now reset their tab state when
  you move to another entity. The `byBusinesses` charge filter description now says it matches any
  financial entity on the charge (description only, no schema change).

- [#5485](https://github.com/Urigo/accounter-fullstack/pull/5485) [`6191a94`](https://github.com/Urigo/accounter-fullstack/commit/6191a940512570f0fe8b1213df00e07c7d4bf659) Thanks [@Urigo](https://github.com/Urigo)! - Flag a charge with the "Invoice-Payment currency difference" switch on whose main transactions paid
  its main documents at a rate more than 2% away from the official exchange rate of the payment's
  date. `Ledger.exchangeRateGaps` returns that rate against the official one and the gap in percent,
  from the same documents and transactions metadata the currency-difference check uses, and the
  charge's errors card lists it when it is over the threshold. Charges with the switch off have none.
  The conversion charge drawer also shows how far the bank's rate is from the official one, in
  percent, and opens by default.

- [#5330](https://github.com/Urigo/accounter-fullstack/pull/5330) [`c6fe8c1`](https://github.com/Urigo/accounter-fullstack/commit/c6fe8c11c488fba74a232cdf0fd7262dee7498e4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Exchange rates on a business with no rates loaded yet:
  
  - The server no longer crashes when no exchange rates are stored on or before a date. A conversion
    that needs one now fails with an error that says so.
  - A date found without rates is no longer cached for 24 hours, and uploading rates clears the cached
    lookups, so newly loaded rates are used at once.
  - A lookup whose earliest date is older than every stored rate no longer reports the other dates of
    the same batch as having no rates.

- [#4742](https://github.com/Urigo/accounter-fullstack/pull/4742) [`562837a`](https://github.com/Urigo/accounter-fullstack/commit/562837a0f24fd941cde38a8c26412b8b2cf6ad6d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Match more Poalim securities executions to the cash movement behind them. The matcher required the
  transaction's debit date to equal the execution's value date, but the two feeds disagree on dates:
  foreign-currency rows are debited around the trade date and executed on the settlement day, a
  back-dated correction is executed when posted, and a new issue can settle days late. A pair is now
  identified by account, security key, exact amount and direction. The date only ranks candidates: an
  exact debit-date or event-date match first, then the closest date within a settlement window.
  
  Also:
  
  - Domestic trades and securities fees carry the security key in their reference, not their
    description, and are now recognized by it.
  - An amount column the feed leaves at `0` gives way to the next column in the same currency. This
    fixes shekel trades, whose cash is reported in the NIS column, and their FIFO purchase cost. The
    NIS column is only read for executions traded or settled in shekels; on a foreign-currency
    execution it holds the commission.
  - Within the window, closeness is measured to the execution's whole trade-to-value span, so a
    later trade's cash is not taken by an earlier neighbour. A pass re-seats pairs when that lets
    more executions pair, and a transaction that names no security only pairs on an exact date.
  - A cancelled execution's direction is read from the sign of the value it reports. The bank books a
    cancellation either under the original trade type with values negated, or as the opposite action
    with positive values. Before, a cancellation could take the original payment's transaction.
  - Fee transactions no longer compete with main transactions for an execution.
  - The foreign-securities ledger reports a dividend or interest commission that has no matching fee
    transaction in the charge, and a cancelled income payment it cannot book as a reversal yet.

- [#4732](https://github.com/Urigo/accounter-fullstack/pull/4732) [`f57374d`](https://github.com/Urigo/accounter-fullstack/commit/f57374da57d22ce501ea1825025f936f4bd9c4d7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop duplicating Poalim securities executions that are scraped before they settle. The bank
  restates an execution's price, net value and value/settlement dates as it settles, and those fields
  were part of the dedup key, so each restated scrape added a second row. The key now leaves them out
  (plus a per-scrape `occurrence` ordinal to keep genuine same-day, same-size executions apart), and a
  re-scrape updates the existing row in place. A migration removes the superseded rows already
  stored, keeping the most recent version of each execution.

- [#5320](https://github.com/Urigo/accounter-fullstack/pull/5320) [`fb5cf16`](https://github.com/Urigo/accounter-fullstack/commit/fb5cf161af9cc91d713d5bc27338590234fa9108) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Foreign securities: the rate PnL of a foreign-currency sale or redemption is now measured from each
  lot's purchase rate, so the charge shows the whole exchange-rate result from purchase to sale. It
  used to be measured from the last year-end revaluation the lot was held over. What that revaluation
  booked is left on the securities account in shekels, and the next year-end revaluation reverses it.
  Ledgers already generated change only when regenerated.

- [#5580](https://github.com/Urigo/accounter-fullstack/pull/5580) [`dd91ac4`](https://github.com/Urigo/accounter-fullstack/commit/dd91ac4357588a542f0b354af736d648528ad40f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 901א knows the populations of the Cayman Islands and other small and offshore jurisdictions
  (British Virgin Islands, Bermuda, Jersey, Guernsey, Isle of Man, Gibraltar, Liechtenstein, Monaco,
  Malta, Cyprus, Luxembourg, Panama, Seychelles). A market there is now ticked as below the population
  threshold instead of raising `MARKET_POPULATION_UNKNOWN`, and the competitiveness test can be
  decided instead of being left undetermined.

- [#5591](https://github.com/Urigo/accounter-fullstack/pull/5591) [`ea2b50d`](https://github.com/Urigo/accounter-fullstack/commit/ea2b50d2b7b108c9835884e99c47017ed2ba2732) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 973 Part E: rows 31 and 33 count only workers of kind Israeli employee. The salary query joins
  the worker record (a salary row without one is still read and counted as an Israeli employee), is
  scoped to the owner, and no longer drops a `yyyy-12-dd` month. New rules
  `973.partE.workersExcluded` (warning: salary rows of other worker kinds were left out, or workers
  with no worker record were counted) and `973.partE.controllingShareholdersIncluded` (information).
  The `973.partE.partialYear` remedy now says to check that each month's payroll run is finalized or
  that its salary records were imported.

- [#5701](https://github.com/Urigo/accounter-fullstack/pull/5701) [`cda57c0`](https://github.com/Urigo/accounter-fullstack/commit/cda57c0ca033d92909d9f1d4f7fa75c016709899) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A charge made only of fee transactions (a fee charged and refunded, or a lone fee) whose type is not
  set now offers, in its expanded details, a one-click fix: book it as a common charge on the general
  fees tax category and regenerate its ledger, which clears its missing counterparty and documents.
  The server exposes the suggestion as `Charge.generalFeesSuggestion`.

- [#5638](https://github.com/Urigo/accounter-fullstack/pull/5638) [`0d8b8ca`](https://github.com/Urigo/accounter-fullstack/commit/0d8b8cabb6ff2995240a1dd5f6f661f0ff2616e3) Thanks [@Urigo](https://github.com/Urigo)! - Green Invoice document and client reads by id now go out a few at a time and are retried when Green
  Invoice answers HTTP 429, so the Documents page no longer fails with "Error fetching original
  document" when a page of issued documents is loaded. A read that still fails now fails only its own
  row instead of every row of the batch.

- [#4948](https://github.com/Urigo/accounter-fullstack/pull/4948) [`46dacae`](https://github.com/Urigo/accounter-fullstack/commit/46dacaedb5b1c3f47db731b88f207072ee1a2974) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Reuse Green Invoice access tokens across requests. The package adds `GreenInvoiceTokenCache`, which
  caches a token per API key ID until 5 minutes before it expires and shares one token request between
  concurrent callers, and `createGreenInvoiceSdk`, an SDK that takes its token from that cache on each
  call and, if the API answers 401, drops the token and retries once with a new one (a replacement that
  is rejected too is dropped as well). The cache keeps only a hash of each secret, and
  `invalidate(id)` evicts a removed key entirely. `obtainAccessToken` and `isUnauthorizedError` are
  exported too; `init` is unchanged. The server now keeps one app-wide token cache instead of
  requesting a new token for every GraphQL operation that calls Green Invoice, and clears it when
  Green Invoice credentials are replaced or deleted. Each eviction (`invalidate(id)` or `clear()`)
  advances the cache's `epoch`; an SDK built from credentials read before an eviction
  (`createGreenInvoiceSdk`'s `epoch` option) gets uncached tokens, so a removed key can't put its token
  back.

- [#5639](https://github.com/Urigo/accounter-fullstack/pull/5639) [`e042737`](https://github.com/Urigo/accounter-fullstack/commit/e04273717b133ed63bbc48c40e5feffe4713dce6) Thanks [@Urigo](https://github.com/Urigo)! - The header shows the business scope (and switches it), the number of charges to fix, how recently
  each account's transactions were imported (`FinancialAccount.lastImportedAt`), the next filing
  deadline, a ⌘K command palette and an environment badge outside production.

- [#5512](https://github.com/Urigo/accounter-fullstack/pull/5512) [`07b1ab3`](https://github.com/Urigo/accounter-fullstack/commit/07b1ab39a6b9f73ab92d12dcd6ed8a93a3b727c3) Thanks [@Urigo](https://github.com/Urigo)! - Manual automations: a bank address proposed for a business can now be ignored, so it is not offered again for that business. The business address review table now wraps its text instead of scrolling sideways.

- [#4858](https://github.com/Urigo/accounter-fullstack/pull/4858) [`0c9a9e5`](https://github.com/Urigo/accounter-fullstack/commit/0c9a9e5ba46b1cd7e2ba17fd50d1d9b9b0d7d11d) Thanks [@Urigo](https://github.com/Urigo)! - `insertClient` now returns the client as it stands after its Green Invoice customer is created, so
  `integrations.greenInvoiceInfo` carries the new id instead of `null`.

- [#4659](https://github.com/Urigo/accounter-fullstack/pull/4659) [`183a13c`](https://github.com/Urigo/accounter-fullstack/commit/183a13ce58a50b327181e385d9eadb0a9deb0dfb) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Track whether an invitation's Auth0 user was created by the invitation. `createBlockedUser` reuses
  an existing Auth0 user for the email, but invitations always recorded `auth0_user_created = true`.
  It now returns `{ userId, created }` (choosing deterministically when several users share an
  email), and the real value is stored. The expired-invitation cleanup job, the `createInvitation`
  rollback and invitation acceptance only delete an Auth0 user that is an unused invitation
  placeholder (provisioned by Accounter, never logged in) and that no other invitation or membership
  references; acceptance unblocks only the invitation's own or a reused unused placeholder. When an
  existing member accepts, the invitation now points at their user and the pending placeholder
  membership is removed.

- [#5553](https://github.com/Urigo/accounter-fullstack/pull/5553) [`e73a104`](https://github.com/Urigo/accounter-fullstack/commit/e73a1040a981e7440528f0acc0e39d6266b18635) Thanks [@Urigo](https://github.com/Urigo)! - The Issue Document page sets the document's VAT type from the client you pick, the same way drafts
  do: EXEMPT for a client abroad, MIXED for a local client that charges VAT. It used to stay on
  DEFAULT, so an invoice to a client abroad got local VAT added. New field
  `Client.defaultDocumentVatType`.

- [#5263](https://github.com/Urigo/accounter-fullstack/pull/5263) [`9b4c060`](https://github.com/Urigo/accounter-fullstack/commit/9b4c060fe0c373fea0fc99da2944f6f1cb5b5133) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `updateTaxCategory` no longer reactivates an inactive tax category when the update omits `isActive`; the stored flag is kept.

- [#5416](https://github.com/Urigo/accounter-fullstack/pull/5416) [`a5f9af5`](https://github.com/Urigo/accounter-fullstack/commit/a5f9af5547125650cff37b0b92a904af1f438479) Thanks [@Urigo](https://github.com/Urigo)! - `Ledger.balance` no longer fails for bank-deposit, foreign-securities, credit-card-bank and
  financial charges. A stored ledger (`Charge.ledger`) has no balance of its own, and the field used
  to work one out with a separate, older set of per-charge-type rules that threw "not supported yet"
  for those four types and failed the whole query. It now generates the charge's ledger and answers
  the balance its charge-type generator computes, the same one ledger generation reports everywhere
  else; the older rules are removed. Generated ledgers now always carry their balance, so the
  regenerate mutation answers it too. This also fixes the MCP tool `accounter_regenerate_ledger`,
  which reads that balance back after regenerating.

- [#5299](https://github.com/Urigo/accounter-fullstack/pull/5299) [`58f9095`](https://github.com/Urigo/accounter-fullstack/commit/58f9095fdede7647f56add6d048d77f572dde8ea) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Ledger records looked up by financial entity now match the entity in all four account slots (`credit_entity2` was never checked) and are limited to the owner in every slot, not only the last one. This feeds the recovery-reserve, vacation-reserve and foreign-securities ledger generation and the deprecated `ledgerRecordsByFinancialEntity` query. The reserve amounts are unchanged, since they only weigh the first slots, but a regenerated foreign-securities ledger can now see revaluation records that hold the securities account in `credit_entity2`.

- [#5098](https://github.com/Urigo/accounter-fullstack/pull/5098) [`011ed57`](https://github.com/Urigo/accounter-fullstack/commit/011ed57ca8e829c1362813b981096920850bca28) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Ledger lock now works as a close control. It has two parts:
  
  - **Lock date** (`ledger_lock`): `LedgerProvider` refuses to insert, update or delete ledger
    records dated (invoice or value date) on or before their owner's lock date.
  - **Per-record lock** (`ledger_records.locked`): locking flags the business's records dated up to
    the lock date. Flagged records can't be updated or deleted, even after the lock date is moved
    back. The flagging `UPDATE` is now scoped to the business.
  
  Also:
  
  - The tax-expense, depreciation, recovery-reserve and vacation-reserve generators refuse to generate
    a charge for a locked year (the year-end comparison was broken). Each generator has its own error
    message.
  - New `unlockLedger(date, reason)` mutation moves the lock date back to an earlier date, which
    allows new entries (such as audit adjustments) in the reopened period. Records already locked stay
    locked. Locking and reopening are written to the audit log (who, when, from, to, reason) in the
    same transaction as the lock change. `lockLedgerRecords` can only move the lock forward (locking
    to the current date is a no-op), and `updateAdminContext` no longer accepts `ledgerLock`
    (deprecated).
  - Annual audit step 8 reads the lock date from a fresh query, refreshes the user context after
    locking, and offers a "Reopen Ledger" dialog.
  - `accounter_update_admin_context` (MCP) no longer takes `ledgerLock`, which `updateAdminContext`
    now refuses. `unlockLedger` is not open to agents; `lockLedgerRecords` stays
    `@agent(destructive: true)`.

- [#5328](https://github.com/Urigo/accounter-fullstack/pull/5328) [`e29a551`](https://github.com/Urigo/accounter-fullstack/commit/e29a55191d3be6108dc03e6c9c4b772ad6097033) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Ledger validation (`chargesWithLedgerChanges`) no longer leaves out year-end financial charges
  (revaluation, tax expenses, depreciation, reserves, bank deposits) when a ledger lock is set. The
  lock used to be applied as a `fromDate` filter, which reads only document, transaction and
  securities dates, so a charge dated only by its ledger records never reached the check. It now
  bounds `fromAnyDate`, which counts ledger dates, and charges that reach back past the lock are still
  skipped by the per-charge lock check.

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

- [#3852](https://github.com/Urigo/accounter-fullstack/pull/3852) [`c5b26c0`](https://github.com/Urigo/accounter-fullstack/commit/c5b26c0cd268032c12d0c8cee110c9313c4981ce) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Reject duplicate and overlapping entries in a business' list inputs.
  
  Email lists — general contacts, billing emails, auto-match recognition emails, and the emails in the
  client dialog — no longer accept the same address twice, compared case-insensitively. Internal email
  links reject an exact repeat, which would otherwise fetch the same documents twice. Auto-match
  phrases reject a phrase that repeats or contains / is contained in another: adding `GOOGLE` when
  `GOOGL` exists says it is already covered, and adding `GOOGL` when `GOOGLE` exists asks to remove
  `GOOGLE` first. Conflicts are blocked when the entry is added, with an inline message, and again by
  the form schemas on submit.
  
  Phrases and links are compared case-sensitively, because that is how they are used: transaction and
  charge suggestions match with a case-sensitive `description.includes(phrase)`, so `GOOGLE` and
  `Google` match different descriptions and both may be needed.
  
  On the server, every write of a business' suggestion data (insert, update, batch update, merge) and
  every client email write drops entries that are redundant without changing what matches: exact
  repeats of phrases and internal links, and case-insensitive repeats of emails. Overlapping phrases
  are deliberately left alone there. The configuration tab re-sends the full phrase list on every
  save, so pruning `["GOOGL", "GOOGLE"]` down to one would silently change matching for businesses
  that already hold both.

- [#5219](https://github.com/Urigo/accounter-fullstack/pull/5219) [`8d6eb7b`](https://github.com/Urigo/accounter-fullstack/commit/8d6eb7bdf03a5dd59b85f10871cdc4dfda9ff08b) Thanks [@Urigo](https://github.com/Urigo)! - `seedAdminCore` (the `yarn seed:admin-context` seeder) takes an optional business name, used by the
  new root `yarn local:tenant` script. The default, `Admin Business`, is unchanged.

- [#5588](https://github.com/Urigo/accounter-fullstack/pull/5588) [`71a52f6`](https://github.com/Urigo/accounter-fullstack/commit/71a52f6c718cab7756c69a3f5ff6a1a3e1dbc295) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Salary records of a month whose payroll run is finalized are now locked. `updateSalaryRecord`,
  `insertSalaryRecords`, `insertOrUpdateSalaryRecords` and the deprecated `insertSalaryRecordsFromFile`
  refuse a change to such a month with an error that names the month and says the payroll run is
  finalized (code `SALARY_MONTH_FINALIZED`), so the ledger can no longer drift from the payslips and
  Forms 106 and 126. The file import refuses the whole file. Months with no run, or a run that is not
  finalized yet, are edited as before, and finalizing a run still writes its records.

- [#4947](https://github.com/Urigo/accounter-fullstack/pull/4947) [`6acbc70`](https://github.com/Urigo/accounter-fullstack/commit/6acbc70c0c9a955a7547cbcb2ee6d2ae21d9cfbc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop logging credentials and personal data:
  
  - The Green Invoice Mesh client sets its transport log level from a new `GREEN_INVOICE_LOG_LEVEL`
    env var (`trace` | `debug` | `info` | `warn` | `error`, default `info`; an unknown value warns
    and falls back to `info`). The generic `DEBUG` / `LOG_LEVEL` no longer turn on the REST
    transport's request dumps (`Authorization: Bearer …` headers and response bodies). Adds
    `@graphql-hive/logger` as a dependency.
  - The server's log level comes from a new, validated `SERVER_LOG_LEVEL` (`debug` | `info` | `warn` |
    `error`, default `info`; an unknown value fails startup). It is one setting for Yoga and Hive,
    which forwards its logs to Yoga's logger, and `DEBUG=1` no longer adds per-request debug lines.
  - Recovery-reserve calculation no longer prints employee first names or reserve amounts.
  - A rejected JWT logs only its jose `code` and `message`, never the claims; an expired one isn't
    logged.
  - A failed document upload from a URL logs only the URL's host and the error class, and `Not a valid
    URL` no longer echoes the value.
  - `formatFinancialIntAmount` rounds without warning, and the VAT report rounds its pre-VAT amounts
    before formatting them.
  - Removed per-render `no image url` / `no file url` logs, and the `console.error`s ahead of
    accommodation `BusinessTripError`s. Updating a business that isn't a Green Invoice client no
    longer warns.
  - `business(id)` for a missing business is a `NOT_FOUND` `GraphQLError`, instead of a masked
    `Unexpected error.`

- [#5473](https://github.com/Urigo/accounter-fullstack/pull/5473) [`a0bd766`](https://github.com/Urigo/accounter-fullstack/commit/a0bd76647d0e41c87913fe936fde0eebc293b02e) Thanks [@Urigo](https://github.com/Urigo)! - Two MCP tools for the saved beneficiaries of foreign bank transfers:
  `accounter_list_transfer_beneficiaries` lists them with the business each one is (filter by name,
  or to those without a business), and `accounter_set_transfer_beneficiary_business` sets or clears
  that business, which later transfers to the beneficiary take as their counterparty. On the server,
  `bankTransferBeneficiaries` now returns every beneficiary in the request's business scope (it read
  only the admin context's business), and `BankTransferBeneficiary` gains `ownerId`.

- [#5716](https://github.com/Urigo/accounter-fullstack/pull/5716) [`7d72da6`](https://github.com/Urigo/accounter-fullstack/commit/7d72da6cae5a15d3345aa236e18e257a5c82760f) Thanks [@Urigo](https://github.com/Urigo)! - Manual automations merge a Bank Hapoalim transfer fee that came with a reference of its own into the
  charge of the same-day transfer it was charged for. The transfer is picked by its kind (to another
  account, to another bank): the step learns what each kind costs from the fees already matched, and
  merges a day only when its fees and transfers pair up one to one. Voucher payments are left out:
  the bank charges them no transfer fee.

- [#5503](https://github.com/Urigo/accounter-fullstack/pull/5503) [`8ebfc17`](https://github.com/Urigo/accounter-fullstack/commit/8ebfc17109306c17e4a8df130ba2a4bde91e974a) Thanks [@Urigo](https://github.com/Urigo)! - A charge settled by its misc expenses, such as invoices paid from a prepaid balance, is no longer
  reported as missing transactions. A charge with no transactions now needs none when it has a misc
  expense and its counterparty nets to zero in the charge's ledger. An unpaid or partly paid invoice
  still leaves the charge missing its transaction.

- [#5262](https://github.com/Urigo/accounter-fullstack/pull/5262) [`ae4e2c6`](https://github.com/Urigo/accounter-fullstack/commit/ae4e2c64bdfcb871309392de97eb54d2fdafd5ef) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `taxCategory(id)` and `financialEntity(id)` now report a missing id as a `NOT_FOUND` error, and a failed load as a masked server error, as `business(id)` does.

- [#4744](https://github.com/Urigo/accounter-fullstack/pull/4744) [`f013521`](https://github.com/Urigo/accounter-fullstack/commit/f013521d60eee5b64a92dfe5d212aa50d6d87a98) Thanks [@gilgardosh](https://github.com/gilgardosh)! - OCR now reads the allocation number (מספר הקצאה) correctly when it is printed as the last 9 digits
  of a longer "Tax Authorities Code". The model copies the code verbatim and the server takes the last
  9 digits, instead of asking the model to slice them (it often returned a window shifted by a digit).

- [#4903](https://github.com/Urigo/accounter-fullstack/pull/4903) [`af61d4d`](https://github.com/Urigo/accounter-fullstack/commit/af61d4d2983a598c5e8bad7ac3113946699f3bf9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Otsar Hahayal credit-card uploads no longer duplicate deals the bank restates after the monthly
  charge. Visa deals are reported provisionally until then (merchant name truncated and upper-cased,
  no notes) and rewritten about a day later (date one day back, full name, notes filled in). Since
  date, name and notes are part of the dedup key, each restated deal used to be inserted as a second
  transaction. The upload now pairs a restated deal with the stored row it replaces — only rows that
  dropped out of the latest scrape of their own statement, with the same card, amounts and currencies,
  a matching name prefix and a date within three days — and holds it back instead of inserting it.
  The upload returns these pairs as `pendingRestatements`, and nothing changes until
  `applyOtsarHahayalCreditCardRestatements` approves them: it re-checks each pair and updates the
  stored row in place. A new trigger carries the new date and description over to the existing
  transaction, so it keeps its charge, business and edits; the charge's accountant approval is
  re-flagged for review. Stored rows that vanish from a scraped statement without a matching
  restatement are logged and left unchanged.

- [#5558](https://github.com/Urigo/accounter-fullstack/pull/5558) [`e79366b`](https://github.com/Urigo/accounter-fullstack/commit/e79366b40ec19f00946d64d81c61188bf528a232) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Securities resolve accounts within their own owner when the read scope spans several businesses.
  Two businesses in one scope can each have a bank account with the same bank, branch and number, and
  the lookups matched by those three alone:
  
  - `securityAccounts` and a security's history `accounts` could list another business's account. The
    reverse lookup is now keyed by owner as well.
  - Narrowing `securityHoldings` or `securityBusinessHistory` to one account counted another
    business's securities traded under the same numbers. Only the account's own owner's securities
    are counted now.
  - `securityBusinessHistory` and `securityExecutions(includeCharges: true)` paired a security's
    executions with the transactions of the request's write target instead of the security's owner,
    so another business's security came back unpaired or paired with the wrong charge.
    `getSecurityBusinessHistory` now takes the security business and reads its owner's transactions.
  
  Bank accounts with their owner come from `FinancialBankAccountsProvider.getAllOwnedBankAccounts`
  and `getOwnedBankAccountByIdLoader`.

- [#5141](https://github.com/Urigo/accounter-fullstack/pull/5141) [`2f83562`](https://github.com/Urigo/accounter-fullstack/commit/2f8356264732010ca50c4383b20910f663753feb) Thanks [@Urigo](https://github.com/Urigo)! - Payoneer as an account source: a `payoneer_transactions` table whose insert trigger books each
  activity item as its main movement (gross payment / amount sent) plus a Payoneer fee transaction on
  the same charge, an `uploadPayoneerTransactions` scraper mutation, and a `payoneerBusinessId` admin
  context setting that joins the internal wallets (so Payoneer fees are booked against the Payoneer
  account) and drives fee counterparty suggestions and a "Payoneer to Poalim transfer" charge
  suggestion. `yarn payoneer:import` uploads activity captured from a signed-in Payoneer session,
  since Payoneer has no API for account holders.

- [#5722](https://github.com/Urigo/accounter-fullstack/pull/5722) [`7fbdab2`](https://github.com/Urigo/accounter-fullstack/commit/7fbdab248b99992956497c4fc9ece4755000f1d7) Thanks [@Urigo](https://github.com/Urigo)! - Form 102 reports additional payments (convalescence pay, bonuses, wage differences) on their own,
  under report code 03, as payroll software files them: the regular report (code 01) has the month's
  pay without them. `buildForm102` returns them as `additionalPayments`, `renderForm102Reports`
  prints a month's reports in one PDF, and a code 03 report has no income-tax section.
  
  The Bituach Leumi reduced band now applies in full in a partial month (a joiner or a leaver), as
  payroll software reports it. `prorateReducedBandInPartialMonth: true` keeps prorating it by
  calendar days.

- [#5575](https://github.com/Urigo/accounter-fullstack/pull/5575) [`fb42152`](https://github.com/Urigo/accounter-fullstack/commit/fb4215265c920a907a889d2be416faa8b02ca292) Thanks [@Urigo](https://github.com/Urigo)! - The payroll audit also re-checks months that were paid outside Accounter: a month with no finalized
  payroll run is audited from its salary records (imported or entered by hand), so the whole salary
  history can be checked against the rules, not only the months Accounter calculated.

- [#5593](https://github.com/Urigo/accounter-fullstack/pull/5593) [`aa8a445`](https://github.com/Urigo/accounter-fullstack/commit/aa8a44516d8ae81638d6bc3f173a99972aee0873) Thanks [@Urigo](https://github.com/Urigo)! - A salary charge with no salary records gets its month's payroll automatically when that payroll
  pays exactly what the charge paid: generating the charge's ledger finalizes the month's approved
  run onto it, or a run Accounter calculates for it. When they differ, nothing is written and the
  charge page shows the calculated payroll against the payments. The payroll check now matches
  salary and funds batch transfers, leaves bank fees out, allows a shekel of rounding per employee
  on totals, and understands income tax paid every two months, in the check and in the salary
  ledger.

- [#5631](https://github.com/Urigo/accounter-fullstack/pull/5631) [`976c114`](https://github.com/Urigo/accounter-fullstack/commit/976c114d5a353b781ad73b5ec02ee3bb621a9344) Thanks [@Urigo](https://github.com/Urigo)! - The payroll month screen and the payroll audit link to the month's salary charge
  (`payrollMonthSalaryCharges`, `PayrollAuditFinding.salaryCharge`).

- [#5589](https://github.com/Urigo/accounter-fullstack/pull/5589) [`62d3c6d`](https://github.com/Urigo/accounter-fullstack/commit/62d3c6d44950818e7ace05d3118a4220cdbf9780) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Forms 106 and 126 now warn when a worker has salary records in months with no finalized payroll
  run (a transition year, with early months imported or entered as salary records): the warning names
  the worker and the months, and says the form covers only the payroll-run months. The warning is the
  new `warnings` field of `PayrollFormFile`.

- [#5573](https://github.com/Urigo/accounter-fullstack/pull/5573) [`027118c`](https://github.com/Urigo/accounter-fullstack/commit/027118c6a2dabe43855d441e63f9627a60d5995b) Thanks [@Urigo](https://github.com/Urigo)! - Fixes the payroll migration `employees-worker-kinds`, which failed on databases where the migrator
  is not a superuser: adding the new foreign keys on `employees` checks existing rows through their
  row level security policies, which need a tenant session. A new migration runs it first with FORCE
  lifted from `employees` and `deel_workers`, restores FORCE in the same transaction, and records the
  original as applied.

- [#5620](https://github.com/Urigo/accounter-fullstack/pull/5620) [`bc35730`](https://github.com/Urigo/accounter-fullstack/commit/bc357305ae8d4e0a44dc00a74336e8066906aeff) Thanks [@Urigo](https://github.com/Urigo)! - Payroll cases found reviewing a year of payslips against salary records:
  
  - Salary records hold reserve duty pay (תגמולי מילואים), part of the gross and the salary expense,
    and voluntary deductions (ניכויי רשות, e.g. an advance repaid), which the payroll check subtracts
    from the expected transfer. Finalized payroll runs fill both instead of folding reserve duty into
    the base salary or warning about the deductions.
  - The payroll audit flags a month whose salary records repeat the previous month's field for field.
  - A salary charge suggests only the expenses it can have refunded: of employees it paid beyond their
    net, no larger than that extra, and from the year before the salary's month.

- [#5590](https://github.com/Urigo/accounter-fullstack/pull/5590) [`9cb8eaf`](https://github.com/Urigo/accounter-fullstack/commit/9cb8eaf54cb12575ac39fb3053e68fe782230fb6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Payroll: salary records are read with an explicit owner filter on top of RLS, and the payroll audit
  no longer reports a month as checked when none of its payslips or salary records belonged to the
  business's workers. The audit result lists those months in the new `uncheckedMonths` field.

- [#5555](https://github.com/Urigo/accounter-fullstack/pull/5555) [`66d66ec`](https://github.com/Urigo/accounter-fullstack/commit/66d66ec4d24208c8f8244ba47bba18b01233061f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Pin `@graphql-hive/yoga` back to 0.51.0. 0.52.0 requires Yoga 6 and logs through `yoga.log`, which
  Yoga 5 lacks, so any Hive log that passes its level crashes the server with an unhandled rejection.

- [#5479](https://github.com/Urigo/accounter-fullstack/pull/5479) [`72571e9`](https://github.com/Urigo/accounter-fullstack/commit/72571e9c21e939740f393c6ef4f5bcee7683b7a5) Thanks [@Urigo](https://github.com/Urigo)! - Re-scraped Poalim SWIFT transfers now follow the bank's status, document type and data origin codes
  instead of only reporting them as changed, and the bank's current beneficiary address is saved next
  to the address the transfer was sent to (new `latest_beneficiary_english_*` columns, added by a
  migration), which is kept.
  Re-scraped Poalim securities take the bank's current name, symbol and type attributes.

- [#4687](https://github.com/Urigo/accounter-fullstack/pull/4687) [`36a4755`](https://github.com/Urigo/accounter-fullstack/commit/36a47555bc9264bd2ff27e345b531810d9ad3aee) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Poalim securities transactions with the `איחוד/הפחתת הון` (consolidation / capital reduction)
  payment type no longer fail schema validation. The value is accepted by the scraper schemas and
  exposed in GraphQL as the new `SecurityPaymentType.CONSOLIDATION_OR_CAPITAL_REDUCTION` member.

- [#4757](https://github.com/Urigo/accounter-fullstack/pull/4757) [`c59c74a`](https://github.com/Urigo/accounter-fullstack/commit/c59c74a6b54cd20fefc10735d800bdef878601ea) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop reporting Poalim SWIFT transactions as changed when an optional field (e.g.
  `swift_remittance_information_70`) is stored as `null` and the scraper sends a blank placeholder for
  it. Blank and `null` values are now treated as equal when diffing.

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

- [#5536](https://github.com/Urigo/accounter-fullstack/pull/5536) [`ec4684c`](https://github.com/Urigo/accounter-fullstack/commit/ec4684c91986b14860b37c7c16f9b2a478ba7c72) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Local copies of production (`yarn db:fetch-prod`) now enforce tenant isolation, as production does.
  A copy used to be owned by, and served as, `postgres`, a superuser that row-level security does not
  apply to, so the server showed every business whatever business was in scope. The script now hands
  every object in the copy to a new local role, `accounter_local_app`, checks that the policies hold
  for it, and prints a run command that connects as it. `yarn db:fetch-prod lockdown <name>` does the
  same for an existing copy, and `yarn db:fetch-prod migrate <name>` applies new migrations to a copy
  (as `postgres`, since RLS stops the app role from changing tenant rows) and then locks it down again.
  
  The server logs `db-role-bypasses-rls` at startup when it connects as a superuser or `BYPASSRLS`
  role.

- [#5356](https://github.com/Urigo/accounter-fullstack/pull/5356) [`d814fb4`](https://github.com/Urigo/accounter-fullstack/commit/d814fb41f3b85dc639b091e7db5ee2d48cffbfe4) Thanks [@Urigo](https://github.com/Urigo)! - What generating a charge's ledger again would change now comes as `LedgerValidation.proposedRecords`,
  a list of `ProposedLedgerRecord`. A proposed record has no `id`; `replacesRecordId` names the stored
  record it would take the place of, and is null for a record that would be added.
  `LedgerValidation.differences` still works and is deprecated: its records carry the ids of the
  stored records, not ids of their own. The ledger table reads the new field.

- [#5756](https://github.com/Urigo/accounter-fullstack/pull/5756) [`efc8793`](https://github.com/Urigo/accounter-fullstack/commit/efc8793068a87e1e06f05e338547fddf5171949e) Thanks [@Urigo](https://github.com/Urigo)! - Receipts to Issue: income with no receipt yet, oldest payment first, on a page of its own under
  Documents and as a "to issue" badge in the header. The badge opens the oldest payment's receipt
  preview directly, and each business's next payment is marked, since receipts are numbered in the
  order they are issued. The date sort of charges now goes by the debit date of their main
  transactions, not of a fee line: a SWIFT fee is booked on the day the transfer started, which put
  some payments ahead of earlier ones. A receipt drafted from a charge is dated by its overridden
  debit date where there is one, the date the list sorts by.

- [#5456](https://github.com/Urigo/accounter-fullstack/pull/5456) [`6ac1393`](https://github.com/Urigo/accounter-fullstack/commit/6ac13930f852b55ff9f5bbad7e9ef84da7f8a8fa) Thanks [@Urigo](https://github.com/Urigo)! - The "Merge charges by reference" automation no longer merges two conversions that share a bank
  reference when the merged charge could not book as one conversion, such as a USD to EUR conversion
  and an EUR to ILS conversion on the same day. Such a merge left the charge with an invalid ledger,
  and splitting it by hand did not last past the next run. The legs of one conversion booked as
  separate charges still merge.

- [#5339](https://github.com/Urigo/accounter-fullstack/pull/5339) [`5e7b823`](https://github.com/Urigo/accounter-fullstack/commit/5e7b82383c5e9b23026a55d8557b08ca223dc21a) Thanks [@Urigo](https://github.com/Urigo)! - The GraphQL schema gains what a Relay client needs to read charges: a `Node` interface with
  `Query.node` and `Query.nodes`, and `Query.charges`, the charges list as a cursor connection
  (`first` / `after`). Charges implement `Node`, so `Charge.id` is now an `ID!` instead of a `UUID!`;
  the value is the same UUID string. `@defer` and `@stream` now accept the standard `if` and `label`
  arguments. `allCharges` and every other field are unchanged.

- [#4932](https://github.com/Urigo/accounter-fullstack/pull/4932) [`16ee89d`](https://github.com/Urigo/accounter-fullstack/commit/16ee89df883394d428230042fbfeae7ab4e6a29c) Thanks [@Urigo](https://github.com/Urigo)! - Remote document upload (`batchUploadDocumentsFromUrls`) now accepts files served with a generic
  content type (`application/octet-stream`, `binary/octet-stream`, or none) when their leading bytes
  identify a PDF or a supported image — e.g. Stripe's hosted invoice and receipt PDF links. A declared
  non-generic type outside the allowlist (such as `text/html`) is still refused without sniffing.
  
  Because a generic type no longer stops an internal service's answer, every host is now resolved
  before it is fetched, both the submitted URL and each redirect target. A name that resolves to a
  private or loopback address, or doesn't resolve within the fetch's 30-second deadline, is refused.
  An IPv6 literal that embeds an IPv4 address is judged by the address it embeds, whichever way it is
  written. The request's `Accept` header also lists `application/octet-stream`, at low priority, and a file
  typed from its bytes gets the matching extension (`/invoice.bin` holding a PDF is `invoice.pdf`).
  
  A declared allowlisted type that the bytes contradict is corrected (a JPEG served as `image/png` is
  stored as `image/jpeg`), and a URL whose last segment holds a stray `%` no longer fails after the
  download succeeded.

- [#5326](https://github.com/Urigo/accounter-fullstack/pull/5326) [`4ee51fc`](https://github.com/Urigo/accounter-fullstack/commit/4ee51fc54439ff0ca32e51b78db5efc2ee203b0f) Thanks [@Urigo](https://github.com/Urigo)! - URL document uploads now stream the response body and stop at the 25 MB cap, so a chunked
  response with no `Content-Length` no longer grows in memory until the fetch times out. Refused
  responses and redirect hops now cancel their unread bodies, and every fetch aborts its request when
  it finishes, so their connections are released at once instead of at garbage collection.

- [#5001](https://github.com/Urigo/accounter-fullstack/pull/5001) [`3568934`](https://github.com/Urigo/accounter-fullstack/commit/3568934a9b396292336726ee3a89ebb7d8be6eda) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Remove the "Pull Deel Documents" item from the user menu. Deel documents are now pulled as a step
  of Manual Automations, which shows each charge the pull created or updated.
  
  This narrows who can pull Deel documents from the app: Manual Automations runs `runCronJobs`, which
  is limited to business owners, so accountants no longer have a way to trigger the pull from the UI.
  `fetchDeelDocuments`, which still accepts accountants, is deprecated in favour of `runCronJobs`.

- [#5183](https://github.com/Urigo/accounter-fullstack/pull/5183) [`e520df9`](https://github.com/Urigo/accounter-fullstack/commit/e520df924421b520bf962f007ea65f9d35b2db0f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 1214: new `report_1214_profiles` and `shareholders` tables, both with tenant RLS. A profile
  holds one owner's form 1214 data for one tax year (company overrides, declarations, preparer, bank
  account, related companies, R&D investments, hand-entered amounts), as JSONB in the shapes of
  `@accounter/opcn1214-generator`'s input types. Shareholders are stored one row per shareholder per
  year, so other reports can reuse them. No API uses the tables yet.

- [#4967](https://github.com/Urigo/accounter-fullstack/pull/4967) [`42f9adb`](https://github.com/Urigo/accounter-fullstack/commit/42f9adb0c17ae9429a2edeba7b7e316c784b49a3) Thanks [@Urigo](https://github.com/Urigo)! - Read the Otsar Hahayal and Bank Leumi raw transaction tables through the request's
  multi-business scope, as every other tenant table already is. They still read through the single
  write-target business, so a request spanning several businesses silently saw these rows for one of
  them only. Updates and deletes stay limited to the write target. The Otsar Hahayal ingestion's
  duplicate lookups now also filter on the uploading business, and a catalog test fails when a new
  `tenant_isolation` policy reads through the single business without being listed as
  single-business by design.

- [#5438](https://github.com/Urigo/accounter-fullstack/pull/5438) [`5bfda08`](https://github.com/Urigo/accounter-fullstack/commit/5bfda08ae2664a20d318a6233d0758ba614e664c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Internal refactor, no behaviour change: the employer cost of a salary record (gross salary plus the
  employer's national insurance, pension, compensations and training fund) moved out of the salary
  ledger helper into a pure `salaries/helpers/employer-cost.helper`, which the ledger now uses, so
  the ledger and form 973 share one definition. The same helper adds the weighted annual headcount
  (`weightedHeadcount`, which skips settlement-only payslips), `employerCostTotal` (both return `null`
  for a year with no salary rows) and a per-year grouping (`byYear`) over salary rows, and
  `SalariesProvider.getSalaryRecordsByEmployerAndYears` loads one employer's salary rows for a set of
  years. `monthsWithSalaryRecords` counts the distinct months of a year that have a salary record,
  for the partial-year check of form 973 Part E. Nothing in the GraphQL schema or the generated
  ledger changes.

- [#5587](https://github.com/Urigo/accounter-fullstack/pull/5587) [`0bc7aa5`](https://github.com/Urigo/accounter-fullstack/commit/0bc7aa5d132ba8dca6979d54ccc43ca196d35c03) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Test that the salary-record employer cost matches payroll's employer cost apart from expense
  reimbursements, and name the payroll counterpart in the helper's documentation.

- [#5616](https://github.com/Urigo/accounter-fullstack/pull/5616) [`773e985`](https://github.com/Urigo/accounter-fullstack/commit/773e9856cd1c293406d674736145121cac5ccc50) Thanks [@Urigo](https://github.com/Urigo)! - Expenses refunded to an employee with a salary (החזר הוצאות): a salary charge can record which
  expense charges its transfers refunded, per employee. The salary charge page lists each employee's
  expenses still owed by other charges and records one as refunded there. With the link, the payroll
  check expects the net salary plus the refund, the salary ledger splits the batch by it and lets the
  employee stay open by exactly the refund, and the expense charge lets the employee stay open. A
  payroll run's refund lines are linked automatically when the employee's open expenses come to them.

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

- [#5410](https://github.com/Urigo/accounter-fullstack/pull/5410) [`0104078`](https://github.com/Urigo/accounter-fullstack/commit/0104078e6727781a69415c26a8b206f7e8c6b910) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Isracard and Amex upload check treats a card fee as zero the way the insert trigger does: after
  rounding it to the two places `payment_sum` stores, so a `0.004` fee needs no card set up. Also
  note, from the account check added for every upload: a Leumi bank account now needs its bank
  details (bank 10) too, and is refused with `NO_BANK_DETAILS` without them.

- [#5353](https://github.com/Urigo/accounter-fullstack/pull/5353) [`9a9be7a`](https://github.com/Urigo/accounter-fullstack/commit/9a9be7a4d12f7e595397b4e3b58821939e4809ea) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Every scraper upload now checks that the accounts and cards it names are set up for the business
  before storing anything, as Leumi uploads already did. It refuses with `ACCOUNT_NOT_SET_UP`, naming
  the missing ones in the message and in `extensions.accountNumbers`, instead of the insert trigger's
  "a database trigger or function rejected the data". This covers Poalim (ILS, foreign, SWIFT),
  Isracard, Amex, Cal, Discount, Max, Otsar HaHayal (ILS, foreign, credit card), Leumi and Payoneer.
  
  Each check looks the account up the way that source's insert trigger does: the same field, account
  type and owner conditions. It skips the rows the trigger books no transaction for: Isracard and
  Amex summary rows, and SWIFT transfers with a negative or missing fee. Poalim securities, securities
  transactions and deposit tax events have no insert trigger and are not checked.
  
  Bank accounts are also matched on their bank and branch numbers (`financial_bank_accounts`), which
  the triggers do not check. The bank number comes from the upload where it has one (Poalim);
  otherwise it is the bank's code (Leumi 10, Discount 11, Otsar HaHayal 14). The branch is compared
  where the upload has one (Poalim, Otsar HaHayal). A bank account with no bank details, or set up
  under another bank or branch, is refused too, and the message says which. `extensions.accounts`
  lists each refused account with its bank, branch and reason (`NOT_SET_UP`, `NO_BANK_DETAILS` or
  `BANK_BRANCH_MISMATCH`).

- [#5625](https://github.com/Urigo/accounter-fullstack/pull/5625) [`ed652ae`](https://github.com/Urigo/accounter-fullstack/commit/ed652ae58bff53288c2e630c0c6cec6034a14d61) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The check of a securities sale or redemption against the bank's own profit/loss report no longer
  marks a correct ledger invalid in two cases:
  
  - A bond with a purchase commission: the bank adds that commission to the cost, so it is part of
    the linkage, and the real profit/loss is the commissions. The check now accepts that reading,
    besides the ones it accepted before.
  - A sale out of lots bought both above and below the sale rate: the bank works out the linkage and
    the real profit/loss lot by lot and adds them up. The check now accepts that too.
  
  The ledger entries do not change. When a figure still disagrees, the error shows our figure both
  with and without the commissions.

- [#5703](https://github.com/Urigo/accounter-fullstack/pull/5703) [`7ed0914`](https://github.com/Urigo/accounter-fullstack/commit/7ed0914808fca0b34c31bc210c8ee1dd4639f51e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - When the real profit/loss of a securities disposal still disagrees with the bank's, the error now
  shows the reading with the commissions in the cost that comes nearest the bank's figure. Before, on
  a bond whose rate rose, it could show 0 where the reading that nearly matched was the commissions.

- [#5624](https://github.com/Urigo/accounter-fullstack/pull/5624) [`165f249`](https://github.com/Urigo/accounter-fullstack/commit/165f249d79b264a44b8b8ee29a10be5761d28a07) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Document and test that the securities bank check accepts no linkage on a single lot whose exchange-rate
  profit/loss goes the other way from its nominal one, as the bank's per-lot rule predicts.

- [#4831](https://github.com/Urigo/accounter-fullstack/pull/4831) [`a940d69`](https://github.com/Urigo/accounter-fullstack/commit/a940d69c3c984c526a6122dcbe0270e63af4d84b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Cross-check a securities sale's or redemption's profit/loss with the bank's. Its PnL is recomputed
  from its FIFO lots at the bank's own rates and compared with the bank's `nominal_profit_loss_nis`,
  `nominal_profit_loss_linkage` and `real_profit_loss_nis`, within ₪2 or a millionth of the proceeds.
  The bank reports linkage on the cost side (the negated rate PnL), and its real PnL is the
  individual's "lower of the two" result. A mismatch is a ledger error; the disposal is still booked
  from its lots.

- [#4861](https://github.com/Urigo/accounter-fullstack/pull/4861) [`14490a5`](https://github.com/Urigo/accounter-fullstack/commit/14490a5414d3d2df114ddb8645148af1221a876e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Pair a cancelled securities buy that the bank reports as a sale. The bank reports a cancellation
  either under the original's trade type with its values negated, or as the opposite trade with
  positive values (a cancelled buy as a sale that brings the money back); the sign of the net amount
  tells which (`cancelledTradeType`). Pairing only knew the first form, so such a cancelled buy:
  
  - stayed in FIFO as a lot that was never bought, skewing the cost of later sales of the security;
  - showed in the semi-annual securities report as a cancelled sale with no sale to cancel. The
    report now reads the half's buys too, and warns only about a cancelled sale or redemption it
    cannot find;
  - failed ledger generation as "a cancelled sale". The ledger now books it like the buy: the base
    entry alone, with the cash coming back.

- [#4793](https://github.com/Urigo/accounter-fullstack/pull/4793) [`8e5d177`](https://github.com/Urigo/accounter-fullstack/commit/8e5d177c7ba0e84d03de02719f003a3210d76f6f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Book a cancelled foreign-securities dividend or bond interest payment as the reversal of its income
  entry. The cancellation's cash leg used to stay on the securities account, with a "booking the
  reversal is not supported yet" ledger error, so the cancelled payment's income and withheld tax were
  never reversed. It now debits the income with the gross, credits the bank with the net paid back,
  and credits the withholding-tax category with the tax the bank reverses.
  
  The reversal is priced at the rate of the payment it cancels, found among the charge's matched
  executions by security, trade type and gross, so its income and withheld tax net out in shekels too.
  When that payment is not in the charge, the reversal is priced at the cancellation day's rate and a
  ledger error says so. The withheld-tax consistency check reads a cancellation's negated tax against
  its reversed cash. A cancelled redemption is still reported as not supported.

- [#4811](https://github.com/Urigo/accounter-fullstack/pull/4811) [`5079978`](https://github.com/Urigo/accounter-fullstack/commit/50799780ac5c18af3fe0d0df6365fd0584e8cc6d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Count Poalim's securities commission refund (`ביטול עמלה ני"ע CANC SEC FEE`) in the foreign-securities
  commission check. The row carries its security only in its reference, which was read for the
  `FSEC` fee phrase but not for the refund's, so a cancelled payment's refunded commission was left
  out and the charge reported a mismatch between its fee transactions and the bank's commission.

- [#4835](https://github.com/Urigo/accounter-fullstack/pull/4835) [`2a381ad`](https://github.com/Urigo/accounter-fullstack/commit/2a381ad9e23617e5357a98b90ee6e3ce80c9e417) Thanks [@gilgardosh](https://github.com/gilgardosh)! - FIFO drops a cancelled securities execution together with the execution it cancels. The bank
  reports a cancellation as a row of its own and leaves the original as it was; dropping only the
  cancellation let a cancelled sale still use up lots (and a cancelled buy add one), skewing the cost
  — and the booked gain — of every later sale of the security. The original is the latest execution
  at or before the cancellation of the same security, account, trade type, amount and number of
  units. A cancelled sale's `capitalGain` is now null, as the cancellation row's already was.

- [#4824](https://github.com/Urigo/accounter-fullstack/pull/4824) [`3b9b211`](https://github.com/Urigo/accounter-fullstack/commit/3b9b2113fa0ee786c82288fececd3d07ed3e0688) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Cost a security disposal from the FIFO lots of its own account, carrying lots across transfers
  between the owner's accounts.
  
  - **FIFO per account.** A disposal draws only on the lots of the account it was made in, as the
    bank computes and withholds its tax. The owner's whole history is replayed: a transfer out of one
    of the owner's accounts carries the lots' cost and purchase-order place into the account that
    receives the same units within 10 days; any other transfer in still has no known cost. Within a
    day, units come in before they go out.
  - **Lots.** The FIFO cost basis now reports the lots it drew on, with their acquisitions.
  - **Redemptions** read the new owner-wide history, so a redeemed bond moved from another account
    keeps its cost, and their cost-basis errors name the account.

- [#5547](https://github.com/Urigo/accounter-fullstack/pull/5547) [`7063859`](https://github.com/Urigo/accounter-fullstack/commit/70638595d2e2a91cba9446cc8d85d02a143a1f9f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A foreign-currency securities sale or redemption where the exchange rate fell no longer gets a false
  ledger error about the bank's linkage. The bank reports the linkage without a sign, positive whether
  the rate rose or fell, so the check now compares its size with the size of the exchange-rate
  profit/loss.

- [#5453](https://github.com/Urigo/accounter-fullstack/pull/5453) [`cf217fb`](https://github.com/Urigo/accounter-fullstack/commit/cf217fbd94782e5febe3fc241f0ccefb6cd4d5cb) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A foreign-currency securities sale or redemption no longer gets a false ledger error saying the
  bank's linkage disagrees with its FIFO lots. The bank reports its linkage with the same sign as the
  exchange-rate profit/loss (its real profit/loss is its nominal one less the linkage), and the check
  now compares it that way.

- [#4849](https://github.com/Urigo/accounter-fullstack/pull/4849) [`f231d57`](https://github.com/Urigo/accounter-fullstack/commit/f231d57b151adc28485e476ed8c61414b3b237fa) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Securities sale ledger: find the year-end revaluation a sold lot was held over by the dates the revaluation counts records on (the purchase's event date or a dividend in kind's trade date, and the sale's event date) rather than by their debit dates, so a trade debited across a year-end no longer leaves a local-currency balance in the securities account

- [#5545](https://github.com/Urigo/accounter-fullstack/pull/5545) [`faf48d9`](https://github.com/Urigo/accounter-fullstack/commit/faf48d9849cee5e8c37c4ac6cc26f69c1ef3ad3f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A forward split that Bank Hapoalim books as an unpaired transfer in of the new units, at price 0
  under corporate events, now spreads the cost of the existing lots over the new units instead of
  adding units of unknown cost. Each lot keeps its purchase, its acquisition date and its place in
  FIFO order, so a sale after a split is costed at the post-split unit cost. A consolidation debit
  that leaves a whole fraction of the holding is treated as a reverse split, the same way. A transfer
  in that does not meet every condition is still taken for units of unknown cost.

- [#4749](https://github.com/Urigo/accounter-fullstack/pull/4749) [`e004303`](https://github.com/Urigo/accounter-fullstack/commit/e004303293857a4b29153199902aef9a09b1eb6a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop double counting Israeli withheld tax on securities executions. The bank reports the Israeli tax
  withheld from a dividend or interest payment in both `israel_tax_value_by_payments_settlement_currency`
  and `capital_tax_value_settlement_currency`, and the foreign-securities ledger added the two, so it
  booked twice the tax (and an inflated gross income) and flagged every such charge with "withheld tax
  … does not match gross minus net". The capital tax column now only stands in when the Israeli column
  is empty. The executions table no longer lists a capital tax line that repeats the Israeli one, and
  the `capitalTaxValue` schema description and MCP securities tool say it is not additive. Regenerate the
  ledger of affected charges.

- [#4730](https://github.com/Urigo/accounter-fullstack/pull/4730) [`d273736`](https://github.com/Urigo/accounter-fullstack/commit/d2737367ed4d589ba936db665c261a261d9c1c14) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Show the tax withheld from a security execution in its own currency. `SecurityExecution` gains
  `foreignTaxValue`, `israelTaxValueByPayments` and `capitalTaxValue` — the bank's per-kind withheld
  tax, in the settlement currency, which the ledger already books. Until now only `israelTaxValue`
  was exposed, so a foreign dividend's tax withheld abroad never showed. `israelTaxValue` itself is now
  formatted in the trade currency: the bank's `israe_tax_value` is not in ILS, so it was mislabelled ₪. The
  executions table's Tax column lists each non-zero kind, with the Israeli tax figure under them, and the MCP
  securities and charge-details tools return the new fields.

- [#4752](https://github.com/Urigo/accounter-fullstack/pull/4752) [`e7cab4a`](https://github.com/Urigo/accounter-fullstack/commit/e7cab4ad1eac21cc6f18f7d8db9b4e5505d9750d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop marking every security business as foreign. Poalim securities ingestion hardcoded
  `businesses_securities.is_foreign` to `true`, so Israeli funds and bonds (including dollar-denominated
  ones) showed a "Foreign" badge. The flag is now derived from the issuer country the feed reports,
  falling back to the ISIN's country prefix, and left null when neither is readable. A re-scrape now
  corrects the flag on an existing security business, and a migration re-derives it for rows already
  stored by tenants whose locality is Israel.
  
  "Local" now means the tenant's own `locality` rather than a hardcoded Israel, for both the
  security-business flag and the securities ledger's local/foreign income and withholding-tax
  categories, which now share one `getSecurityLocality` helper. The ISO alpha-3 to alpha-2 country
  map moved out of the Green Invoice helper into a shared `countryCodeToAlpha2`.

- [#5622](https://github.com/Urigo/accounter-fullstack/pull/5622) [`3f34525`](https://github.com/Urigo/accounter-fullstack/commit/3f345254a1a2f4fbca3147179d5ddb4da6ae6982) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Day-end prices of foreign securities from EODHD. A daily job (and the super-admin
  `syncSecurityEodPrices` mutation) fetches the closes of every security a tenant holds, only for
  the days some tenant held it, into new global tables (`security_eod_listings`,
  `security_eod_prices`, `security_eod_fetched_ranges`). `SecurityBusiness.eodPrice(date)` reads the
  store first and, for a held date not stored yet, asks EODHD and keeps the answer. Set
  `EODHD_API_TOKEN` to turn it on; `EODHD_SYNC_ENABLED` and `EODHD_SYNC_MAX_REQUESTS` tune the job.

- [#4976](https://github.com/Urigo/accounter-fullstack/pull/4976) [`b0f5a80`](https://github.com/Urigo/accounter-fullstack/commit/b0f5a807ef181133e136b87179b09978b38979c7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A `@defer` request whose `Accept` header names no streaming type no longer holds a DB connection
  after its 406. Yoga dropped the stream unread, so the end of execution never came and nothing
  aborted the request: the request's client kept its connection, transaction open, until the watchdog
  reclaimed it as a leak. `dbCleanupPlugin` now cancels the refused stream, which ends execution and
  releases the client.

- [#4962](https://github.com/Urigo/accounter-fullstack/pull/4962) [`af2e18c`](https://github.com/Urigo/accounter-fullstack/commit/af2e18c2b99001f86800780cc892ba105eb1ab13) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Structured DB-client lines and a quieter pool heartbeat (part of [#4872](https://github.com/urigo/accounter-fullstack/issues/4872)).
  
  - The DB-client lines (`db-leaked-connection-reclaimed`, `db-checked-out-client-error`,
    `db-client-outside-live-request`, disposal failures) are JSON records with `operationName` and
    `requestId` fields instead of `[db] …` text. So are email ingestion's connection retries
    (`db-pool-read-retry`, `db-tenant-transaction-retry`). Log queries that match the old text need updating.
  - `db-pool-heartbeat` is written every 5 minutes while the pool is idle, instead of on every tick.
    It still reports on every tick while anything is checked out, waiting or held.

- [#4809](https://github.com/Urigo/accounter-fullstack/pull/4809) [`f6e1430`](https://github.com/Urigo/accounter-fullstack/commit/f6e14305a5334488ae3c4d061f6c70bad670d84d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Keep `yarn server:dev` running when a rebuild fails while `yarn generate:watch` regenerates types.
  
  `tsc` exits with code 2 on type errors, which nodemon reserves for a malformed `--exec` command when
  it happens within 500 ms of the last watched file event. Codegen writing `__generated__` files
  mid-build hit that window, so nodemon stopped instead of waiting for the next change. The `--exec`
  command now ends in `|| exit 1`, turning such failures into an ordinary crash that the pending
  restart recovers from.

- [#4986](https://github.com/Urigo/accounter-fullstack/pull/4986) [`5efe0f8`](https://github.com/Urigo/accounter-fullstack/commit/5efe0f8a11ca3efc076b9c7e866c86e3d58b0fd6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `ALLOW_DEV_AUTH` is now validated at startup: it must be `1` or `0` (or unset), and any other value
  stops the server with an error instead of silently leaving the dev-auth bypass off. The unused
  `EMAIL_INGESTION_V2_ENABLED` / `EMAIL_INGESTION_SHADOW_MODE` server settings are gone (the
  email-ingestion gateway reads its own). `packages/server/.env.template` now lists every variable the
  server reads, and a unit test keeps it in sync with the schema.

- [#4954](https://github.com/Urigo/accounter-fullstack/pull/4954) [`5d1f6b4`](https://github.com/Urigo/accounter-fullstack/commit/5d1f6b4d7d897cbe44eebbd7e2cb5db8f269a3c1) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Green Invoice and VAT-report failures logged once, with the reason (closes [#4872](https://github.com/urigo/accounter-fullstack/issues/4872)).
  
  - A failed Green Invoice call logs one `green-invoice-call-failed` line with the SDK call
    (`greenInvoiceCall`), the upstream HTTP status, Green Invoice's own error code and message (never
    the response body) and the operation's request ID. The thrown error includes that message, so a
    failed client update tells the user why. The message has digit runs and emails masked and is
    capped at 200 characters.
  - A failed Green Invoice document import no longer puts the whole document (client details,
    amounts) in its error message; it names the document ID.
  - The VAT report logs a VAT amount that doesn't match the VAT rate at `info`, as a data-quality
    finding, and no longer logs and rethrows every record error. A failed VAT report logs one
    `vat-report-records-failed` line (`warn`) listing every failing document, instead of a multi-line
    `console.error` with only the first.

- [#4960](https://github.com/Urigo/accounter-fullstack/pull/4960) [`5239b2a`](https://github.com/Urigo/accounter-fullstack/commit/5239b2af56ce8c367363de793294c21b1cf0bd7c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Server logs are single-line JSON records on stdout (part of [#4872](https://github.com/urigo/accounter-fullstack/issues/4872)). See
  `docs/operations/logging.md`.
  
  - New `observability/log.ts`: `log(level, msg, fields)` writes `{"msg", "level", "time", …}` on one
    line, honouring `SERVER_LOG_LEVEL`, plus a `fatal` level that is always written. Every record has
    credential-named keys redacted, JWTs, `Bearer`/`Basic` credentials, Slack webhook URLs and emails
    scrubbed from its strings, strings capped at 2000 characters and error messages at 500.
    `serializeError` keeps an allowlist of fields (a `GraphQLError`'s `extensions` never get past
    `code`). A failed stdout write (`EPIPE`) is swallowed, as with `console.*`. `setLogWriter` and
    `setLogContextProvider` are seams for another sink and for ambient request context.
  - Yoga and Hive log through it (`createYogaLogger`), so their lines are JSON too.
  - The startup, shutdown and pool idle-error lines and the scheduled-job logger use it:
    `server-shutting-down` is `fatal` after a crash.

- [#4982](https://github.com/Urigo/accounter-fullstack/pull/4982) [`9584b00`](https://github.com/Urigo/accounter-fullstack/commit/9584b008a52687c8eb1b4f5ab70b46c8d4d0bfd2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Server log lines now say where they came from: `module` (the `src/modules/<dir>`, or the top-level
  `src` directory; `startup` for `index.ts`; `db` and `shutdown` for the infra scopes) and `component`
  (the file name), from a new `getLogger(import.meta.url)`, plus `service`, `env` and `release` on
  every line. `release` comes from a new, optional `RELEASE` env var, else Render's
  `RENDER_GIT_COMMIT`. The files that already use the structured logger adopt it; `console.*` call
  sites are unchanged.
  
  New `SERVER_LOG_LEVEL_OVERRIDES` (e.g. `deel=debug,db=warn`) sets a level per module, and
  `SERVER_LOG_LEVEL` accepts `silent` (`fatal` is still always written).

- [#5013](https://github.com/Urigo/accounter-fullstack/pull/5013) [`a140a07`](https://github.com/Urigo/accounter-fullstack/commit/a140a07a2c7cc31bbe10cc92aa092edd0666156e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Every server log line written while handling a request now carries that request's `requestId`,
  `correlationId`, `operationName`, `userId` and `businessId` (when known), from an
  `AsyncLocalStorage` store opened per HTTP request. No call-site changes.

- [#5182](https://github.com/Urigo/accounter-fullstack/pull/5182) [`545e7e9`](https://github.com/Urigo/accounter-fullstack/commit/545e7e929b95bfcb8efedbaee31a3596ba85d7ee) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The server now depends on `@accounter/opcn1214-generator` (form 1214) and builds it with the other
  workspace generators: in `server:build:prod`, the `yarn dev` watch, the vitest alias, the server CI
  workflow and the email ingestion gateway Docker image. Nothing uses it yet.

- [#5665](https://github.com/Urigo/accounter-fullstack/pull/5665) [`2f68ef3`](https://github.com/Urigo/accounter-fullstack/commit/2f68ef38a96fe46af8a99db9df10b3c4c4558a18) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The server's port is a setting: `SERVER_PORT` (default 4000). Deployments that leave it unset keep
  listening on 4000. It lets several local servers run side by side.

- [#4961](https://github.com/Urigo/accounter-fullstack/pull/4961) [`13fbca7`](https://github.com/Urigo/accounter-fullstack/commit/13fbca71fad9db08cbad3041dbb1406b91b16de0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - One request id per request, validated (part of [#4872](https://github.com/urigo/accounter-fullstack/issues/4872)).
  
  - `requestIdOf(request)`: the OTel trace id, else a valid `X-Request-Id`, else a random UUID, memoized
    per request. The DB log lines use it.
  - `X-Request-Id` and `X-Correlation-Id` are used only if they match `^[A-Za-z0-9._:-]{8,64}$`. A
    malformed correlation id is no longer set as the OTel span attribute.
  - `X-Correlation-Id` is never used as the request id: the MCP server sends the same one on every
    call of a tool run, retries included.

- [#4963](https://github.com/Urigo/accounter-fullstack/pull/4963) [`3a88103`](https://github.com/Urigo/accounter-fullstack/commit/3a88103cf5ef949857bf29c53aa901b6cc2b7565) Thanks [@gilgardosh](https://github.com/gilgardosh)! - One structured line per GraphQL operation, and its errors logged once
  (part of [#4872](https://github.com/urigo/accounter-fullstack/issues/4872)).
  
  - Every GraphQL operation writes one `graphql-operation` line: operation name and type, duration,
    error count and codes, whether the caller aborted, the internal user and business IDs, the
    request ID and the correlation ID. Operations rejected before execution (parse, validation,
    context errors) are included, and a `@defer` operation is logged when its stream ends.
  - Errors an execution returns are logged as `graphql-error` lines before Yoga masks them, with the
    operation name, code and path. An unexpected error (one Yoga masks, or one thrown on purpose with
    `INTERNAL_SERVER_ERROR`; `isUnexpectedGraphQLError`) is logged at `error` with its stack and
    `cause` chain, the rest at `warn`. Identical errors are logged once per operation with a count,
    and Yoga no longer logs an unexpected error a second time.
  - `AuthContextProvider` records the internal user ID and the business the operation runs as.

- [#4942](https://github.com/Urigo/accounter-fullstack/pull/4942) [`4d12533`](https://github.com/Urigo/accounter-fullstack/commit/4d125337a1469d1568403b3322f335d3d0bc8a43) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Raise the GraphQL request body limit to 50 MB: yoga's 25 MB default rejected gateway ingests
    carrying close to the 20 MB attachment cap (base64-inlined, ~27 MB).
  - Build scraper-upload errors with `new GraphQLError` instead of yoga's `createGraphQLError`
    (removed in yoga 6), and pin vitest to `graphql`'s CJS entry so tests see the single `graphql`
    copy production does. This also corrects the email-ingestion control test and comments, which
    assumed yoga masks that resolver's `GraphQLError` — it never did in production. Since that error
    does reach the gateway, it no longer carries the underlying database error (`extensions.cause`),
    whose `detail`/`where` can hold row values and SQL; it stays in the server log.
  - Import the auth plugin's `Plugin` type from `graphql-yoga` rather than the undeclared
    `@envelop/types`.
  - Remove the unused `@envelop/generic-auth` dependency.

- [#5031](https://github.com/Urigo/accounter-fullstack/pull/5031) [`b981b0a`](https://github.com/Urigo/accounter-fullstack/commit/b981b0a4acbdd249b6642489d6989472d578d4dc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - SHAAM 6111 report: read the requested business's ledger (it read the session owner's), fall back
  to the sort code's default IRS code for entities without one, report a company as a company, and
  take the withholding file number from the business admin settings. `validation` also lists
  balances of entities with no IRS code, IRS codes that are not 6111 lines, a mismatch between 6666
  and the books, and a missing withholding file number.

- [#5030](https://github.com/Urigo/accounter-fullstack/pull/5030) [`c18cc4b`](https://github.com/Urigo/accounter-fullstack/commit/c18cc4b93d8da425db152eb4f4cd8f41a23c9b80) Thanks [@gilgardosh](https://github.com/gilgardosh)! - SHAAM 6111 report: the file can be produced. It holds only the non-zero lines and the mandatory
  totals (a section takes 150 lines; the report used to emit every code and always failed
  validation), framed and Windows-1255 encoded (`Shaam6111File.encodedContent`, file name
  `DKASPI.DAT`). New `Shaam6111Report.validation` runs the SHAAM rules; `file` fails with a clear
  error while there are blocking issues.

- [#5029](https://github.com/Urigo/accounter-fullstack/pull/5029) [`7c53214`](https://github.com/Urigo/accounter-fullstack/commit/7c532148bf5e471d48e1566fef93fe22ca7d954b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - SHAAM 6111 report: correct the sections. Other expenses (5300), taxes on income (5600) and
  dividends (5700) are presented as expenses, and closing inventory and fuel excise refunds as
  credits, so 6666 is right. Tax adjustment lines: 110 for fines, non-deductible gifts and excess
  travel and salary expenses; the net section 20A R&D difference in 190 or 200; 400 = 100 + 370;
  510 only with a preferred tax rate; 500 matches the tax report. Balance sheet contra accounts keep
  their sign instead of `Math.abs` hiding misclassified balances, and retained earnings (9980) add the
  cumulative after-tax profit to balances mapped to 9980.

- [#5626](https://github.com/Urigo/accounter-fullstack/pull/5626) [`961f76a`](https://github.com/Urigo/accounter-fullstack/commit/961f76ae9d057dd84d1740caabd62e358f1e87c4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - SHAAM 6111 report, closer to how the accountant prepares it:
  
  - Balance sheet: an account whose balance falls on the other side of its line moves to the paired
    line (an overdrawn bank to 9110, a supplier paid ahead to 7410, a net tax liability to 9340, and
    so on), per account before summing, so lines no longer net across sides or go negative.
  - Tax adjustment: items are reported gross, every addition in 190 (R&D expenses of the books,
    excess expenses) and every deduction in 200 (the section 20A R&D deduction, linkage, securities
    gains). 110 stays empty; 370, 400 and 500 are unchanged.
  - Line 585 (dividends distributed) is filled from the admin context's dividend category, which
    counts as retained earnings (9980) when it has no IRS code of its own.
  - The header's business description comes from the year's form 1214 profile instead of a fixed
    text, with a warning when it is missing.

- [#5095](https://github.com/Urigo/accounter-fullstack/pull/5095) [`3b6e611`](https://github.com/Urigo/accounter-fullstack/commit/3b6e611c855fe7680055ca8c33395eae806c53b8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - From tax year 2025, reserve expenses (sort code 931) are adjusted for tax exactly once: added back in
  the year they are recognised (6111 line 150) and kept out of the section 20A R&D add-back and
  three-year spread. Earlier years keep the treatment they were filed with, including their share of
  the spread. The tax report, the tax-expense charge and the annual tax data behind 6111, 1214 and 973
  now share one computation (`calculateYearTax`). The P&L still presents 931 under R&D.

- [#5477](https://github.com/Urigo/accounter-fullstack/pull/5477) [`048f634`](https://github.com/Urigo/accounter-fullstack/commit/048f634a99532b96187b1c7755535afbdb7a3bc1) Thanks [@Urigo](https://github.com/Urigo)! - The manual automations step that fills business details from bank transfer orders now replaces the
  placeholder country (GAB) with the bank's, also on businesses that already have an address. A typed
  address or a real country that differs from the bank's is no longer skipped silently: the run shows
  the business's details next to the bank's, with a Replace button that applies the bank's. Building
  numbers lose the zeros the bank pads them with.

- [#5480](https://github.com/Urigo/accounter-fullstack/pull/5480) [`61c89c1`](https://github.com/Urigo/accounter-fullstack/commit/61c89c12a249cadd133fadb7b11274842bb591a4) Thanks [@Urigo](https://github.com/Urigo)! - The manual automations step that fills business details from bank transfer orders now reads the
  bank's country names the way banks write them ("UNITED STATES", "U.S.A.", "UNITED KINGDOM",
  "KOREA, REPUBLIC OF"), so the placeholder country (GAB) is replaced for them too; before, only names
  matching the ISO list exactly resolved. An address line an earlier run wrote with the bank's
  zero-padded building number is cleaned without asking, and zero padding alone no longer shows a
  business for review.

- [#4767](https://github.com/Urigo/accounter-fullstack/pull/4767) [`728b8bb`](https://github.com/Urigo/accounter-fullstack/commit/728b8bbcb1235ec29c5a87c3946ca05e441dc72f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `updateTransaction` / `updateTransactions` with `chargeId: EMPTY_UUID` on transactions that are not
  linked to any charge no longer fail: the charge is left untouched (there is nothing to unlink) and
  the other fields are still updated. The sentinel used to reach the SQL as-is, which tried to write
  the nil UUID as the charge ID and failed on its foreign key.

- [#5614](https://github.com/Urigo/accounter-fullstack/pull/5614) [`17da792`](https://github.com/Urigo/accounter-fullstack/commit/17da792968249da87dcf4243ebbf23b270df0d31) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The tax categories and businesses screens can be narrowed to what one year's ledger uses: a debit or
  credit entity of a ledger record whose invoice date falls in that year, as the yearly reports count
  it. The server takes it as `taxCategories(usedInYear:)` and `BusinessFilter.usedInYear`, and
  `accounter_list_businesses` as `usedInYear`. The tax categories screen has a "Used in" year select,
  the businesses filter dialog a "Used in year" field, both kept in the URL, and the annual audit's
  step 5a links to both, filtered to the audited year.

- [#5726](https://github.com/Urigo/accounter-fullstack/pull/5726) [`eee739e`](https://github.com/Urigo/accounter-fullstack/commit/eee739ef3cfe4a752701b56fe367b07a12bf1208) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The vacation reserve ledger entry now books by the sign of the change, like the recovery reserve:
  an increase is Dr expense / Cr reserve, a decrease is Dr reserve / Cr expense, and an unchanged
  reserve books no entry. Before, a decrease was booked as an increase of the same size.

- [#4980](https://github.com/Urigo/accounter-fullstack/pull/4980) [`155a97a`](https://github.com/Urigo/accounter-fullstack/commit/155a97ad841b44e29ff5409af541d9cacceee9ed) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Vacation-reserve calculation no longer prints employee first names or reserve amounts, and its
  errors name an employee by ID instead of first name.

- [#5660](https://github.com/Urigo/accounter-fullstack/pull/5660) [`a92793d`](https://github.com/Urigo/accounter-fullstack/commit/a92793db26519d6c26a9bf0f0e062fa45383282b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The year-end vacation reserve no longer drops an employee whose seniority falls between 5 and 6
  years, or between 8 and 9. Seniority is counted in fractions of a year, but the vacation-days bands
  were 0–5, 6–8 and 9+, so those employees earned 0 vacation days by seniority. The bands are now
  continuous, with the same rates (12 days a year for the first 5 years, 17 for years 6 to 8, 23 from
  the 9th) and a part year counted at its band's rate.

- [#5329](https://github.com/Urigo/accounter-fullstack/pull/5329) [`493d65e`](https://github.com/Urigo/accounter-fullstack/commit/493d65e42f57686d85598ee187321c289962314e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - VAT report and monthly VAT ledger: read only the report issuer's documents. A user who belongs to
  several businesses failed with "no charge found for document" whenever another business they can
  read had a VAT document in the same month. A document whose charge involves a VAT-excluded business
  is now left out of the report instead of failing it the same way.

- [#5797](https://github.com/Urigo/accounter-fullstack/pull/5797) [`da38369`](https://github.com/Urigo/accounter-fullstack/commit/da383697529ca3d15b9533221fbe1e6b320b66b9) Thanks [@Urigo](https://github.com/Urigo)! - The PCN874 file and the VAT report list a day's documents in a fixed order, so the same documents
  always give the same file; a saved PCN874 file that differs only in line order no longer reads as
  changed. `pcnFile` saves the month's first file again (its validation check was inverted). New
  database tests cover each kind of VAT report record.

- [#4953](https://github.com/Urigo/accounter-fullstack/pull/4953) [`ac780b3`](https://github.com/Urigo/accounter-fullstack/commit/ac780b3f7968d9b94a5ca878e392483e00f39ed1) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The VAT report no longer fails entirely when one document is missing an amount, currency or date
  ([#4946](https://github.com/urigo/accounter-fullstack/issues/4946)).
  
  - Such documents are left out of income/expenses, and their charges are listed under
    `missingInfo`, so the rest of the month still renders.
  - Generating the PCN874 file for that month fails with an error that names those documents, rather
    than filing a month that leaves them out.
  - Monthly VAT ledger generation reports an error that names them, and doesn't store that ledger.
    A stored ledger isn't replaced later, so it would stay wrong after the documents are fixed.
  - Monthly VAT charge suggestions skip such a month, as they did when the report failed.
  - A failed tax adjustment is logged once, not twice.

- [#5763](https://github.com/Urigo/accounter-fullstack/pull/5763) [`72d7908`](https://github.com/Urigo/accounter-fullstack/commit/72d7908c4d5f3c06776af012689366de7ab11163) Thanks [@Urigo](https://github.com/Urigo)! - The VAT monthly report reads and saves through Relay alone: one page query with a co-located fragment
  per part, the All Charges rows for its charge lists, and Relay mutations for every edit its rows,
  header and batch actions make. The route loader starts the report's query beside the screen's code.
  `VatReportRecord` gains `id` and `charge`, so its records have a store identity of their own and an
  accountant status edit shows on every row of the charge without a request.

- [#5628](https://github.com/Urigo/accounter-fullstack/pull/5628) [`19cde9b`](https://github.com/Urigo/accounter-fullstack/commit/19cde9b30599298e1714e7aafedc371e8bfa694c) Thanks [@Urigo](https://github.com/Urigo)! - Invitations show their link to copy and send, since nothing emails them. Inviting a payroll worker
  whose email already signs in to the business links the worker to that login instead of creating an
  invitation it could not accept.

- [#5465](https://github.com/Urigo/accounter-fullstack/pull/5465) [`65ee95a`](https://github.com/Urigo/accounter-fullstack/commit/65ee95a9d402e5b4cd66b224483d96ab3c680fb4) Thanks [@Urigo](https://github.com/Urigo)! - New package `@accounter/yoga-plugin-agent-api`: the server half of the agent API as GraphQL Yoga
  plugins that know nothing about Accounter. `useAgentApi` wires schema search over HTTP, the `@agent`
  rule, `@dryRun` / `@atomic` and preview-then-confirm for destructive mutations; `useOperationLimits`
  bounds every operation. An application supplies its catalog, the queries closed to agents, how to
  open a transaction and who the caller is.
  
  The server now uses the package instead of its own copies of that code (`src/agent/schema-search`,
  `src/agent/confirmation.ts` and four plugins moved out). Its behaviour is the same. It is a sixth
  sibling package the server resolves through `dist`, so it is part of `build:tools` and
  `server:build:prod`.
  
  The package is `private` for now, so it is not published to npm.

- [#5476](https://github.com/Urigo/accounter-fullstack/pull/5476) [`370397a`](https://github.com/Urigo/accounter-fullstack/commit/370397a96a40331a1a38205a443f93c4a3796c7d) Thanks [@Urigo](https://github.com/Urigo)! - Upgrade to graphql-yoga 6 (with `@envelop/core` 6, `@envelop/graphql-modules` 10 and
  `@graphql-yoga/plugin-defer-stream` 4):
  
  - Yoga's logger is now a `@graphql-hive/logger` `Logger`, still written as single-line JSON records.
  - Yoga's request id is the one the server already logs, and Yoga now sends it back as an
    `x-request-id` response header.
  - Yoga 6 logs a `Request processed` summary for every request, which repeats the server's own
    `graphql-operation` line. It is written at `debug`, so the log volume at the default level does
    not change.
- Updated dependencies [[`9c833a1`](https://github.com/Urigo/accounter-fullstack/commit/9c833a1af7a27d9aa0677e8db3648f061ea98439), [`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d), [`6a5f5b6`](https://github.com/Urigo/accounter-fullstack/commit/6a5f5b68ac675498cc3164ffc960d20c5524623c), [`b13ce9c`](https://github.com/Urigo/accounter-fullstack/commit/b13ce9c11b690909367418625e2307421bae54f2), [`593ec81`](https://github.com/Urigo/accounter-fullstack/commit/593ec810870358bee0d9d0b5806e03bd32ee735b), [`f92ab61`](https://github.com/Urigo/accounter-fullstack/commit/f92ab612b56409ed71d733e888b62838b5300fbf), [`66464f8`](https://github.com/Urigo/accounter-fullstack/commit/66464f894b95cc5abb558c3a73bdb1ddc243ff14), [`1dec193`](https://github.com/Urigo/accounter-fullstack/commit/1dec19379335c45fe21a7d4bd7667921783ac8da), [`aceaaf6`](https://github.com/Urigo/accounter-fullstack/commit/aceaaf6e20b5f77623489edd58ce5dc10cde0969), [`22fa0ec`](https://github.com/Urigo/accounter-fullstack/commit/22fa0ec02054f9286449c18253315fdad8394650), [`c1a9d43`](https://github.com/Urigo/accounter-fullstack/commit/c1a9d43cc77faa4b88ab8a9b0322d8dfe39c1a97), [`e02265e`](https://github.com/Urigo/accounter-fullstack/commit/e02265e2e2d4f6dd1a1139aa786cdb14a3304b36), [`0331df4`](https://github.com/Urigo/accounter-fullstack/commit/0331df4e3289bbce5a5dc236b09732d5ed35a892), [`89ae7a9`](https://github.com/Urigo/accounter-fullstack/commit/89ae7a990e6c9bc2c24843b7c26b7eeb3fdbd404), [`40572a6`](https://github.com/Urigo/accounter-fullstack/commit/40572a61467039821782104d41c45ed10faa2448), [`6acbc70`](https://github.com/Urigo/accounter-fullstack/commit/6acbc70c0c9a955a7547cbcb2ee6d2ae21d9cfbc), [`2d25547`](https://github.com/Urigo/accounter-fullstack/commit/2d2554794b59f3e252bdf0b7f3d7c2de3c779b17), [`94dc10f`](https://github.com/Urigo/accounter-fullstack/commit/94dc10f32833c2d3f406c890c57e5e40a57b0005), [`f8d5f8c`](https://github.com/Urigo/accounter-fullstack/commit/f8d5f8c22452c685f97b3e267642625cca5d4147), [`eae42de`](https://github.com/Urigo/accounter-fullstack/commit/eae42de930fa83503321b4249e3de71e9ef7824f), [`3430297`](https://github.com/Urigo/accounter-fullstack/commit/343029747ec96ba642aeba28c7ed89ef99680d6e), [`19f2757`](https://github.com/Urigo/accounter-fullstack/commit/19f27572836c7636c0203f9466acd60f7ceae9a1), [`abd0493`](https://github.com/Urigo/accounter-fullstack/commit/abd0493a80c7da683ac67ac268a45abec9e8f936), [`712acd2`](https://github.com/Urigo/accounter-fullstack/commit/712acd22b34698e470330d68df587b0051e7fd07), [`2f28e2e`](https://github.com/Urigo/accounter-fullstack/commit/2f28e2e0ff970ab437f67f0aaf76f7de7e72a5ae), [`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d), [`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d), [`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d), [`0aecf53`](https://github.com/Urigo/accounter-fullstack/commit/0aecf535d624a3f4c233075e8fde6faac67f4053), [`66402a5`](https://github.com/Urigo/accounter-fullstack/commit/66402a500987c81b2d3fc530694b0f996430983c), [`abd0493`](https://github.com/Urigo/accounter-fullstack/commit/abd0493a80c7da683ac67ac268a45abec9e8f936), [`712acd2`](https://github.com/Urigo/accounter-fullstack/commit/712acd22b34698e470330d68df587b0051e7fd07), [`46dacae`](https://github.com/Urigo/accounter-fullstack/commit/46dacaedb5b1c3f47db731b88f207072ee1a2974), [`863fe76`](https://github.com/Urigo/accounter-fullstack/commit/863fe76f2184490b9c2e84b2985763741f0af37b), [`863fe76`](https://github.com/Urigo/accounter-fullstack/commit/863fe76f2184490b9c2e84b2985763741f0af37b), [`6acbc70`](https://github.com/Urigo/accounter-fullstack/commit/6acbc70c0c9a955a7547cbcb2ee6d2ae21d9cfbc), [`451bb64`](https://github.com/Urigo/accounter-fullstack/commit/451bb64679c05975ad618897c71609381d382e22), [`62e60f7`](https://github.com/Urigo/accounter-fullstack/commit/62e60f7a15fe1ae0f3c1a41b626e7375e74d1f94), [`c74729f`](https://github.com/Urigo/accounter-fullstack/commit/c74729f60ba556926deb5b68a601cf61cb52142f), [`7994d33`](https://github.com/Urigo/accounter-fullstack/commit/7994d338b83d59677512c33613da25a4aeef3e80), [`a5b530e`](https://github.com/Urigo/accounter-fullstack/commit/a5b530e1776d453d70edf0c6c7ceb773bb7bdabd), [`7fbdab2`](https://github.com/Urigo/accounter-fullstack/commit/7fbdab248b99992956497c4fc9ece4755000f1d7), [`23b3a0d`](https://github.com/Urigo/accounter-fullstack/commit/23b3a0d0bcd9a7e7054eb09e0b47c7b5e805b593), [`3c736db`](https://github.com/Urigo/accounter-fullstack/commit/3c736dbc6df52c1098d9f2bb352cc281ccca4b33), [`d3caade`](https://github.com/Urigo/accounter-fullstack/commit/d3caade0f214d9379bc453fabffe614a5a3e175b), [`aaedde4`](https://github.com/Urigo/accounter-fullstack/commit/aaedde4f33c006636c52536359ecc43f16ef8ae4), [`7c85ab4`](https://github.com/Urigo/accounter-fullstack/commit/7c85ab4a473223d6df6d61051f45283e4090dd2e), [`7cae75a`](https://github.com/Urigo/accounter-fullstack/commit/7cae75ad5d9ba36413cda04fdce88e327c61aab5), [`65ee95a`](https://github.com/Urigo/accounter-fullstack/commit/65ee95a9d402e5b4cd66b224483d96ab3c680fb4)]:
  - @accounter/green-invoice-graphql@0.9.0
  - @accounter/opcn1214-generator@0.2.0
  - @accounter/pcn874-generator@0.6.9
  - @accounter/shaam-uniform-format-generator@0.2.8
  - @accounter/shaam6111-generator@0.2.0
  - @accounter/israeli-payroll-forms@0.1.0
  - @accounter/israeli-payroll@0.1.0
  - @accounter/masav-generator@0.1.0
  - @accounter/yoga-plugin-agent-api@0.1.0

## 0.2.0

### Minor Changes

- [#4139](https://github.com/Urigo/accounter-fullstack/pull/4139) [`73fa00a`](https://github.com/Urigo/accounter-fullstack/commit/73fa00a411451695ca0d1e2f5b56762d5f685e4b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Batch add/remove tags across selected charges from the charges table.
  
  Server: new `batchUpdateChargesTags(chargeIds: [UUID!]!, addTagIds: [UUID!], removeTagIds: [UUID!])`
  mutation. It adds and/or removes the given tags on every listed charge while leaving each charge's
  other tags untouched (additive/subtractive — unlike `batchUpdateCharges(fields.tags)`, which
  replaces a charge's whole tag set). Inserts are idempotent and processing is bounded-concurrency.
  Consistent with the existing convention, a tag-only change does **not** degrade accountant approval.
  
  Client: the charges table's selection-column bulk-actions menu gains a "Change tags" action opening
  a dialog with Add/Remove modes and a tag multi-select, applied to all selected charges in one
  request.

- [#4121](https://github.com/Urigo/accounter-fullstack/pull/4121) [`b28d745`](https://github.com/Urigo/accounter-fullstack/commit/b28d745456f135d952437ca5ad7056f6188aae33) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Support batch ledger-record regeneration from the charges table.
  
  The `regenerateLedgerRecords` mutation now accepts a list of charge ids
  (`chargeIds: [UUID!]!`) and returns a `GeneratedLedgerRecords` result per charge, in order. Each
  charge is regenerated independently, so a single failure surfaces as a per-charge `CommonError`
  instead of aborting the whole batch.
  
  On the client, the charges table's selection-column header now exposes a bulk-actions menu with a
  "Regenerate ledger" option that regenerates the ledger for all selected charges (with the same
  confirmation modal as the per-charge button). The existing per-charge regenerate button calls the
  same mutation with a single-element array.

- [#4288](https://github.com/Urigo/accounter-fullstack/pull/4288) [`64ec8b9`](https://github.com/Urigo/accounter-fullstack/commit/64ec8b96d223d316bb6388b929442d7f01be8cd1) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Filter charges that carry no tags at all.
  
  Server: `ChargeFilter` gains a `withoutTags: Boolean` predicate, honored by `allCharges` and
  `chargesWithMissingRequiredInfo` (both go through the shared charge listing helper). It narrows to
  charges with an empty tag set, and is independent of `byTags`, which narrows to charges carrying
  specific tags.
  
  Client: the charges filters modal gains a "Without Tags" toggle in the Missing Information section.
  
  MCP: `accounter_search_charges` and `accounter_get_charges` expose the new `withoutTags` filter.

- [#3851](https://github.com/Urigo/accounter-fullstack/pull/3851) [`a91e4a0`](https://github.com/Urigo/accounter-fullstack/commit/a91e4a0726fed53dda22dfb57b6919411bbeaba3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add the Charge Matching Review Screen: a guided side-by-side UI for pairing document-based and
  transaction-based charges and merging them one by one.
  
  - Server: new `chargesAwaitingMatchQueue` GraphQL query that returns a paginated queue of unmatched
    base charges with on-the-fly match suggestions, filterable by business, date range and mode
    (`DOC_BASE`/`TRANSACTION_BASE`) and sortable `BY_DATE` or `BY_SCORE` (score evaluation capped at
    the 100 most recent unmatched charges).
  - Client: new `/charges/matching` screen with a filter/sort header, collapsible queue sidebar with
    per-item pending/matched/skipped status, side-by-side base-vs-suggestion comparison cards,
    alternative-suggestion switching, and accept (merge) / skip actions.

- [#4570](https://github.com/Urigo/accounter-fullstack/pull/4570) [`9f35dc3`](https://github.com/Urigo/accounter-fullstack/commit/9f35dc3cca3f9a35ad9eb0f8a1f9e85f78f23238) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Cron jobs now run from a dedicated screen (`/charges/cron-jobs`, linked from the user menu) that
  lists what each job changed, as it happens: transactions flagged as fees, charges merged by
  transaction reference (with links to the kept charge), and credit card debit dates filled.
  
  Server: new `runCronJobs` mutation that runs the three jobs in order and streams an event per
  change (`runCronJobs { events @stream }`). `mergeChargesByTransactionReference`,
  `flagForeignFeeTransactions` and `calculateCreditcardTransactionsDebitDate` are deprecated in its
  favor.

- [#3761](https://github.com/Urigo/accounter-fullstack/pull/3761) [`837d95c`](https://github.com/Urigo/accounter-fullstack/commit/837d95c0985ade04cf31cc7f956d409a1a7463e5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Deprecate the legacy gmail-listener email path now that the v2 multi-tenant
  `@accounter/email-ingestion-gateway` pipeline (Cloudflare → Gateway → Server) covers it.
  
  - The server GraphQL fields `businessEmailConfig` (query) and `insertEmailDocuments` (mutation) are
    marked `@deprecated` (non-breaking — the legacy listener keeps working for rollback) and scheduled
    for removal after cutover. Their resolvers carry matching `@deprecated` JSDoc.
  - `@accounter/gmail-listener` is marked deprecated (README banner + package description) and
    superseded by the gateway. It is kept only for rollback during the cutover.
  - Docs updated to acknowledge the migration (root `CLAUDE.md`, `packages/server/CLAUDE.md`).
  
  The `gmail_listener` auth role and the package itself are intentionally retained for rollback; hard
  removal (and `npm deprecate` of the published package) is a follow-up once the cutover is complete.

- [#4110](https://github.com/Urigo/accounter-fullstack/pull/4110) [`156c8b1`](https://github.com/Urigo/accounter-fullstack/commit/156c8b11844b4fada6f649a55ec00cc0ef68f92e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Enrich the `documentsByFilters` query and expose per-document validation info.
  
  Added a `validation: DocumentValidationInfo` field to the `FinancialDocument` interface (and its
  concrete implementers). Its resolver runs all three document validations — basic required-fields,
  VAT and allocation — and combines them into a single informative response with per-check results
  (`basicValidation`, `vatValidation`, `allocationValidation`), an aggregated `issues` list and an
  overall `isValid` flag.
  
  Added new optional filters to `documentsByFilters`:
  
  - `type`: include only documents of the given document types.
  - `missingCounterparty`: include only documents missing a creditor or debtor.
  - `missingInfo`: include only documents that fail basic information validation.
  - `freeText`: free text search across serial number, total amount (raw and normalized),
    description, remarks and creditor/debtor (counterparty) business names.

- [#4362](https://github.com/Urigo/accounter-fullstack/pull/4362) [`c2d37c0`](https://github.com/Urigo/accounter-fullstack/commit/c2d37c0d7963829ed8033757ed6e2c8ceccf7bd6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Track what changed in a dynamic report since the draft was last saved.
  
  Every save now records a baseline — the tree and the figures exactly as they stood — and a later
  visit renders the difference inline: a signed delta beside each changed row, a subtle accent on the
  row, and a tooltip saying what it was. Branches carry the rolled-up delta of their subtree, entities
  that entered or left the report are marked, and one that left leaves a ghost row showing what it
  used to contribute. A "Compare to" picker selects an older baseline.
  
  A draft also owns the period it was built for, so its figures cannot silently drift onto a range it
  was never built for. The diff is suspended, with the reason shown, whenever the baseline is not
  comparable — no save yet, or a period or owner other than the one it was computed over.
  
  Also fixes a latent data-loss path this uncovered: a template leaf whose entity had no ledger
  activity in the selected period was dropped on load and therefore deleted from the template on the
  next save. Such leaves are now preserved.

- [#4576](https://github.com/Urigo/accounter-fullstack/pull/4576) [`eecb7d2`](https://github.com/Urigo/accounter-fullstack/commit/eecb7d25d6fc4a4c012128cb33d68b9d451e6c33) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add comment threads to dynamic report nodes: new RLS-isolated `dynamic_report_threads` /
  `dynamic_report_comments` tables, a `dynamicReportThreads` query, and mutations to add, edit, delete
  (soft, author only) and resolve/reopen. One thread per template node, shared across periods; writes
  apply immediately (locked templates included), never touch snapshots, and follow the template
  through rename and delete.

- [#4196](https://github.com/Urigo/accounter-fullstack/pull/4196) [`e89ac13`](https://github.com/Urigo/accounter-fullstack/commit/e89ac136787926cb76db2ab4731a5d2a7201405f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Show the traded security's details on foreign-securities charges.
  
  `accounter_schema.poalim_securities` has held Poalim's static securities reference list since the
  ingestion work landed, but nothing read it. Expanding a `FOREIGN_SECURITIES` charge showed
  transactions with opaque descriptions like `ניע"ז מכירה 0004900001` and nothing about _which_ paper
  was traded. This adds the first read path out of that table: a "Foreign Securities" accordion item
  under charge extended info, peer to Bank Deposit and CreditCard Transactions.
  
  `server` gains a `foreign-securities` module exposing `ForeignSecuritiesCharge.securities`, a list of
  `ChargeSecurity` — the security key each of the charge's transactions references, the matching
  `Security` reference details, and the transactions that resolved to that key. The key is parsed out
  of `transactions.source_description`, where Poalim embeds it zero-padded (`0004900001` → security key
  `4900001`). The padding is what makes the key distinguishable from the other digit runs descriptions
  carry, so a leading zero is required rather than incidental; the normalization rule is now shared
  with the `cron-jobs` reference-merge helper that already relied on it.
  
  Two details of the lookup worth knowing:
  
  - The query carries no `owner_id` predicate. The table is `FORCE ROW LEVEL SECURITY` with a
    `tenant_isolation` policy, so going through `TenantAwareDBClient` is what scopes it — which also
    means the provider must never be handed a raw `DBProvider`.
  - The dedup key is `(owner_id, bank_number, branch_number, account_number, security_key)`, so one
    tenant holding the same paper in two accounts has two rows for one key. The lookup collapses them
    to the most recently scraped row rather than picking arbitrarily.
  
  Keys with no matching row are returned as unresolved entries — rendered with their key and a "not
  found in the ingested securities list" note — instead of being dropped, so a stale or missing scrape
  is visible rather than silently hiding a transaction's instrument.
  
  `client` renders each security with its English and Hebrew names, symbol, and exchange / currency /
  instrument-type badges, above that key's transactions. The section rides on the existing deferred
  charge-expansion fragment, so non-securities charges are unaffected and pay nothing for it.

- [#4204](https://github.com/Urigo/accounter-fullstack/pull/4204) [`6f837fe`](https://github.com/Urigo/accounter-fullstack/commit/6f837fea7c2e079f7b0ecda6c32e00fadba41607) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Show the ingested Poalim portfolio executions alongside a foreign-securities charge's bank
  transactions.
  
  `accounter_schema.poalim_securities_transactions` was written by the scraper ingestion but never
  read back, so a foreign-securities charge showed only the security's static reference details and
  the cash movement — not the trade behind it. The securities section of the charge now renders a
  "Portfolio activity" table under the existing (now labelled) "Bank transactions" table, with the
  trade/value dates, direction, quantity, price, net value, commission and tax of each matched
  execution.
  
  The executions table carries no link to `accounter_schema.transactions`, so the pairing is derived
  at query time by the new `matchSecurityExecutions` helper: same security key, same Poalim account
  tuple (bank/branch/account, resolved from the transaction's `account_id`), an execution date within
  a few days of the transaction's event or debit date, **and** a matching amount. The amount is what
  makes it safe — a security can be executed several times on the same day, so date alone would
  attach all of them to every cash movement; a candidate in the window that matches no amount is
  dropped rather than shown as a maybe.
  
  Schema: `ChargeSecurity.executions: [SecurityExecution!]!` and a new `SecurityExecution` type
  exposing a curated subset of the ~100 source columns, normalized to the codebase's own vocabulary
  rather than the bank's:
  
  - dates are `TimelessDate` (the columns are `DATE`), quantities and prices are `Float`;
  - every amount is a `FinancialAmount` built with `formatFinancialAmount` — trade-currency values
    carry the execution's own currency, the bank's NIS-suffixed columns carry `Currency.Ils`;
  - `formatCurrency` now recognizes the securities feed's Hebrew currency labels (`שקל חדש`,
    `דולר ארה"ב`);
  - `tradeType`, `transactionType` and `paymentType` are GraphQL enums mirroring the closed
    vocabularies the scraper already validates against (`TRADE_TYPES`, `TRANSACTION_TYPES`,
    `PAYMENT_TYPES` in `hapoalim-securities-transactions-schema.ts`). A value the scraper accepts but
    the translation map does not know about raises a named error pointing at both definitions, rather
    than being silently dropped.

- [#4165](https://github.com/Urigo/accounter-fullstack/pull/4165) [`0af7271`](https://github.com/Urigo/accounter-fullstack/commit/0af7271b93affd33a48dfdaada9b41b7ee71a91b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add filterable ledger-record and contract queries, and expose them as dedicated MCP tools.
  
  Server:
  
  - `ledgerRecordsByFilters(filters: LedgerRecordsFilters)` filters ledger records by invoice date,
    value date or either, by the financial entity in any of the four debit/credit account slots, by
    owner and by charge.
  - `LedgerRecord` now exposes `ownerId` and `chargeId`.
  - `contractsByFilters(filters: ContractsFilters)` filters contracts by owning (admin) business,
    client, contract id and active state.
  - `Contract` now exposes `ownerId` (matching the platform-wide row-owner field name).
  
  MCP server: new read-only `accounter_get_ledger_records` and `accounter_get_contracts` tools built
  on those queries, following the existing business-scoping and output-shaping conventions.

- [#4281](https://github.com/Urigo/accounter-fullstack/pull/4281) [`dc98359`](https://github.com/Urigo/accounter-fullstack/commit/dc983594b000a8af7eede4866c8b4aa818e3af4c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Expose clients over the MCP connector.
  
  Some businesses are also clients — they carry a `clients` row that adds contact emails, a default
  document type, and a map of external-system ids. None of that reached the connector. The business
  directory came back with no signal about which rows were clients, so an assistant could not tell a
  supplier from a customer; and `accounter_get_contracts` had filtered by `clientIds` all along with
  nothing on the connector able to enumerate them.
  
  **A flag on the directory.** `accounter_list_businesses` rows now carry `isClient`, and the tool
  takes an `isClient` filter. The filter is a real upstream predicate rather than a pass over the
  returned page — `Query.allBusinesses` gained an `isClient` argument, applied ahead of the count and
  the slice, so `pagination` and `totalCount` describe the filtered directory and no page comes back
  short. That distinction matters more here than for `activeOnly`: clients are a small slice of the
  directory, so filtering an already-sliced page would answer "the clients on page 1" while reading as
  "the clients".
  
  **A tool for the detail.** `accounter_list_clients` returns emails, the client-level default
  document type, and the configured integrations, filtered by name or by `clientBusinessIds`. It is
  separate from the directory rather than more fields on it because the directory is thousands of rows
  against a hard payload cap, and hanging six integration ids off every row would spend that budget on
  the majority that have none. It is also where any future client data belongs. Unconfigured
  integrations are omitted rather than returned as `null`, and only `greenInvoiceInfo { greenInvoiceId }`
  is selected — every other field on that type is fetched from the external Green Invoice API, one
  request per client.
  
  Client ids need no translation anywhere: a client's id **is** its business id, so the directory's
  `id`, this tool's `businessId`, and the contracts filter's `clientIds` are one value.
  
  **Four server-side fixes underneath.** All pre-existing, all in the path of reading a client:
  
  - `ClientIntegrations` field resolvers parsed stored jsonb with a strict schema that threw on `NULL`
    and on any unknown key. Those resolvers run once per client, and the connector discards partial
    data whenever a response carries an `errors` entry — so one malformed row would have emptied an
    entire `allClients` call rather than degrading one record. Reading now goes through a lenient
    parser that treats `NULL` as unconfigured, strips unknown keys, and degrades a wrong-typed field to
    `null` without costing its siblings. Every one of the thirteen call sites was reading stored data,
    so all of them moved; the strict schema stays exported for a write path that wants it.
  - `Client.generatedDocumentType` was declared non-null with no resolver — the column is
    `document_type`, so the default resolver returned `undefined` and any query selecting it errored.
    Nothing selected it, which is why the break was invisible.
  - The same field was accepted by `insertClient`/`updateClient` and never written: neither statement
    touched `document_type`. It now persists.
  - `Client` gained `ownerId`, which every connector row is required to carry.
  
  Note that `generatedDocumentType` is the client-level default only. What actually gets issued is the
  contract's own `documentType`, which `accounter_get_contracts` already returns.

- [#4163](https://github.com/Urigo/accounter-fullstack/pull/4163) [`2b407d4`](https://github.com/Urigo/accounter-fullstack/commit/2b407d43b48dfa1cc3dc17cc634bdb22e663a320) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Complete the MCP tools' input surface, rename the scope field to membership terminology, and put an
  owner on every row.
  
  **Full filter coverage.** The tools wrapped only part of each upstream filter input, and the gap was
  silent — a predicate the schema supports was simply unreachable through MCP.
  
  - `accounter_search_charges` exposed 5 of 23 `ChargeFilter` fields; it now takes every predicate
    upstream honors (charge types, accountant status, counterparty and business trips, ordering, the
    `without*`/`with*` document/transaction/ledger flags), flat alongside its existing arguments. Both
    charge tools build their filter from one shared definition (`tools/charge-filters.ts`).
  - Date semantics are now separable and documented: `fromDate`/`toDate` remain the *overlap* pair
    (upstream `fromAnyDate`/`toAnyDate`), and `fromMainDate`/`toMainDate` expose the narrower
    *containment* pair. `sortBy` is caller-overridable, still defaulting to newest-first.
  - Pagination reaches results that were previously unreachable: `accounter_get_charges` takes
    `page`/`pageSize` (it was pinned to the first page of `allCharges`), and
    `accounter_list_businesses` takes `page` and forwards `limit`/`page` to `allBusinesses`. Both echo
    `pagination`.
  - `businessTrip`, `byFinancialAccounts` and `unbalanced` are deliberately **not** accepted: upstream
    takes them and never passes them to the SQL, and a filter that silently matches everything is worse
    for a model than an absent one.
  - New contract tests compare each tool's input keys against `input ChargeFilter` / `DocumentsFilters`
    / `TransactionsFilters` in the generated schema, so a field added upstream fails the suite instead
    of quietly becoming unreachable.
  
  **Membership terminology (breaking tool-input change).** The scope field was `businessIds`, one
  letter from the charge filter `byBusinesses` and the documents filter `businessIds` — both
  *counterparty* predicates, a confusion that previously caused a real scoping bug. Every tool now
  takes `memberBusinessIds` (`memberBusinessId`, singular and required, on `accounter_balance_report`),
  responses echo `scope.memberBusinessIds`, and `accounter_list_business_memberships` emits
  `memberBusinessId` rows. Internals follow (`AuthorizedReadScope`, `BusinessMembership`, the policy and
  executor parameters). The `x-business-scope` header and the upstream payload keys are unchanged — they
  are contracts with the GraphQL server, not MCP vocabulary. **Callers passing `businessIds` now get a
  `VALIDATION_ERROR` rather than silently unscoped results.**
  
  **Owner on every row.** A caller with several memberships got a merged list it could not attribute:
  transactions carried no owner at all, and documents dropped theirs.
  
  - Server: `Charge`, `Document` and `Transaction` expose `ownerId: UUID!`, served off the row each
    type's shared DataLoader already fetches, so no query is added per row.
  - MCP: charges, transactions, documents, balance rows and the charge-nested `transactions` /
    `documents` all carry `ownerId`. `accounter_get_transactions` can now apply the same
    defense-in-depth owner filter as the charge and document tools, which previously relied on RLS
    alone.
  
  **Server, also:** `allCharges` now forwards `fromDate`/`toDate` to the provider. The SQL always had
  the containment predicate, but only the `*AnyDate` pair was wired up, so a caller passing
  `fromDate`/`toDate` got an unfiltered result instead of a narrower one.

- [#4277](https://github.com/Urigo/accounter-fullstack/pull/4277) [`997938f`](https://github.com/Urigo/accounter-fullstack/commit/997938f393c1f5536dd497d9acb41398f551c644) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Expose securities over the MCP connector.
  
  The securities domain was reachable only through the web UI. An assistant connected over MCP knew
  securities as a charge *type* and nothing more: it could not say what the tenant holds, what it paid,
  what it traded, or which security is behind a charge.
  
  **Two new tools.** `accounter_list_security_holdings` is the portfolio — one row per security with
  units held, weighted average cost per unit bought, totals bought and sold, and the span of the
  ingested history, with a closed-position toggle and free-text search over name, symbol, ISIN,
  exchange, currency and every source identifier. Search, ordering (biggest live position first) and
  the row cap happen in the tool: upstream takes no search argument, a portfolio is tens to low
  hundreds of rows, and matching the `/securities` screen's own rules is what stops the two drifting.
  
  `accounter_get_security_executions` is the trade history behind it — buys, sales, dividends,
  interest, redemptions and transfers, newest first and really paginated, narrowed by security, trade
  date and kind. The three identity filters union with each other, since ids, ISINs and symbols are
  three ways of naming one axis; asking for one ISIN and one symbol means both securities, not the
  empty overlap.
  
  **The numbers carry their own caveats.** A position is arithmetic over a scraped trade history: the
  bank reports no holding, there are no market prices anywhere in the system, pre-history holdings and
  splits are invisible, a negative quantity means a history that starts mid-life, and a null amount
  means nothing was ingested rather than zero. Amounts are each security's own trade currency and are
  never converted. Asked what a portfolio is worth, a model will otherwise add a shekel column to a
  dollar one — so the holdings tool computes the sums that *are* valid, per currency, and emits a
  machine-readable `caveats` array alongside them. Quantities and average costs are never summed at
  all.
  
  **`includeSecurities` on `accounter_get_charges`**, following the existing `includeTransactions` /
  `includeDocuments` idiom. A foreign-securities charge is the one place where what happened is not in
  the charge: the cash leg is a bank row and the trade lives in a separate feed. Each security reports
  the `securityBusinessId` the other two tools are addressed by, so a charge answer can be followed
  into the portfolio. Three states stay distinct — not asked for, no key the feed knows, and a traded
  key whose reference scrape is stale.
  
  **Server:** a new `Query.securityExecutions(filters, page, limit, includeCharges)` with SQL pushdown,
  reusing the existing execution and page-info types. It has two paths, because charge links and
  pagination do not compose: `matchExecutionsToTransactions` is greedy and one-to-one over the sets it
  is handed, so pairing a page's slice would let an execution on page 2 claim the cash movement
  belonging to one on page 1 — the same execution reporting a different charge at a different page
  size. Requesting links therefore switches to an unpaginated match per security, capped at ten of
  them, and both paths order identically so they cannot disagree about what page 1 is. Also adds
  `SecurityBusiness.ownerId`, `SecurityHistoryExecution.securityBusiness` and
  `ChargeSecurity.securityBusiness`, so rows are owner-tagged, a flat cross-security list can be
  grouped, and a charge reaches the security's own identity through the key-to-ISIN bridge.
  
  **Migration:** the four securities tables' read predicates were still pinned to the singular
  `get_current_business_id()`. They were all created after `rls-multi-business-scope`, whose 45-table
  list they were never in, and no later migration broadened them. The consequence was a silent
  narrowing rather than a leak: a request whose scope spanned several businesses saw securities for one
  of them, with nothing in the response saying so. That broke the web client's business switcher, and
  it would have broken the connector harder — it forwards its resolved scope upstream and echoes that
  scope back, so the caller was told it had seen more than it had. Reads now follow
  `get_current_business_scope()` while **writes stay single-tenant**: `USING` is what selects the rows
  a statement may act on, and Postgres consults it for DELETE and UPDATE as well as SELECT, so
  widening it alone would authorize deleting another in-scope business's row — or updating one into
  the write target's ownership, moving it between businesses. Two restrictive per-command policies
  pin both back to the explicit target, and the scraper ingestion path is unaffected.
  
  Widening the read scope also changed what "unique" means underneath it. A Poalim security key is
  unique only *within* an owner, so two businesses that both trade one security carry it under the
  same key — ordinary for a multi-business tenant. While reads were pinned to one business a key-only
  lookup could not go wrong; spanning owners, it files one business's trades under the other's
  security. The execution queries now resolve the relation in SQL by joining the identifier bridge on
  `(owner_id, identifier_value)` and returning the security business per row, and the two lookups that
  remain in memory take an owner-qualified key.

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

- [#4257](https://github.com/Urigo/accounter-fullstack/pull/4257) [`e813ec1`](https://github.com/Urigo/accounter-fullstack/commit/e813ec1f01171a9bc3dee6b0af6b374f1d431a79) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Give each security a page: its holding and its full execution history.
  
  A security business had no view of its own — its trades were visible one charge at a time, and the
  only way to see what is held was to add the executions up by hand. The business page now grows a
  **Security** tab, shown for any business carrying a `businesses_securities` row, with:
  
  - **a position summary** — units held, weighted average cost per unit bought, totals bought and sold,
    alongside the security's ISIN, symbol, exchange, currency, type and ETF/foreign badges;
  - **the full execution history** across every Poalim key the security is known by, oldest first, each
    row linking to the charge behind its cash movement (and reading as `—` when no movement matched).
  
  A security with no ingested executions reports null amounts rather than zeroes: there is no
  currency to state them in, and `formatFinancialAmount` would fall back to the local one and turn
  "nothing is known" into a confident ILS 0. The card renders those as an em dash.
  
  The position is **derived, and says so**: holdings are not scraped, so the card states the date the
  ingested history starts from and that anything held before it is not counted. Corporate actions that
  change the unit count without an execution row are invisible for the same reason. Cash-only actions
  (dividends, interest) leave the count alone; buys, distributions and transfers in add; sales,
  redemptions and transfers out subtract.
  
  Schema: `Query.securityBusinessHistory(businessId: UUID!)` returning `SecurityBusinessHistory`
  (`SecurityPosition` + `SecurityHistoryExecution`, an execution with the transaction and charge behind
  it). The pairing is the same one the charge view shows, read from the other end — the security
  business's own transactions matched against its executions by
  `matchExecutionsToTransactions`. The tab runs its own query, like the Charges/Transactions/Ledger
  tabs, so a business page does not pay for execution history it never shows.
  
  The charge panel's "Portfolio activity" table and the new one are now the same component
  (`components/securities/security-executions-table.tsx`) over one fragment, so the two always read
  alike; the charge panel gains nothing else.

- [#4255](https://github.com/Urigo/accounter-fullstack/pull/4255) [`d9732e1`](https://github.com/Urigo/accounter-fullstack/commit/d9732e10cc4221f3ca7ddfd1ec4551e7d3c55e21) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Create a security's business when its executions arrive, and suggest it as the trade's counterparty.
  
  **Ingestion.** `uploadPoalimSecuritiesTransactions` now gives every security in the payload a business
  of its own and records the Poalim key it is known by, through `ensureSecurityBusiness` /
  `linkIdentifier`. Driven off the whole validated payload rather than only the newly inserted rows: a
  re-scrape inserts nothing, but a security whose business was never created — ingested before this
  existed, or created while an earlier scrape failed here — still needs one. Both steps are idempotent, and the whole payload is settled through
  the new `SecurityBusinessesProvider.ensureSecurityBusinesses` batch API — one lookup for the lot,
  rather than a bulk pre-check followed by a per-ISIN re-check inside `ensureSecurityBusiness`. Two Poalim
  keys reporting the same ISIN collapse onto one business, which is the point of keying on the ISIN.
  
  Rows with no ISIN are skipped: the ISIN is the identity and one cannot be invented from the Poalim
  key alone, so those securities stay unlinked and are assigned by hand. Failures are logged rather
  than thrown — the executions are already stored, and reporting the upload as failed would be a lie;
  the next scrape repairs the gap.
  
  **Suggestion.** A securities trade names the security it traded in its description, and that key now
  resolves to a business: `Transaction.missingInfoSuggestions` returns the security rather than falling
  through to the POALIM description heuristics, which would otherwise claim it for the bank. Only when
  the description names exactly one key, and only for the main transaction — a fee row returns Poalim
  before this point, unchanged, which is what keeps the fee ledger entry as it is. A key with no
  security business behind it (no ISIN reported, or not ingested yet) falls through to the old
  behavior rather than inventing a suggestion.
  
  Also drops an unreachable `transaction.business_id` branch in the suggestion resolver: the function
  returns null for any transaction that already has a counterparty, several lines above it.

- [#4265](https://github.com/Urigo/accounter-fullstack/pull/4265) [`6f3710e`](https://github.com/Urigo/accounter-fullstack/commit/6f3710ed43f340792ba846e94d4005e97b805313) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Recognize a per-security business as the foreign-securities side, everywhere the general business
  was the only answer.
  
  `foreignSecuritiesBusinessId` was doing three jobs on its own: typing a charge as
  `ForeignSecurities`, resolving a securities transaction to the `FOREIGN_SECURITIES` account, and —
  via `internalWalletsIds` — telling the ledger and the balance report that a securities movement is
  internal. All three assumed the securities side is exactly one business. Once a trade's counterparty
  is the security it traded, that assumption breaks: the charge would type as `Common`, the transaction
  would resolve to its raw account, and the ledger's counterparty override would stop firing.
  
  So the question those call sites ask is now "is this *a* foreign-securities business" rather than "is
  this *the* foreign-securities business", answered by the new
  `getForeignSecuritiesBusinessIds(injector)` — the general business plus every business carrying a
  `businesses_securities` row, both request-cached.
  
  - `charges/helpers/charge-type.ts` types a charge as `ForeignSecurities` when any of its businesses
    is in that set. (Stored charge types are untouched — derivation only runs for NULL-typed charges.)
  - `financial-accounts/helpers/account-by-transaction.helper.ts` resolves the same
    `FOREIGN_SECURITIES` account whichever of them the transaction points at: the portfolio is one
    account regardless of which security was traded.
  - `AdminContextProvider` appends the tenant's security businesses to `internalWalletsIds`. **This is
    what keeps the ledger byte-identical**: the main entry's counterparty does not come from
    `transaction.business_id` at all — `ledgerEntryFromMainTransaction` replaces it with the tax
    category of the account whose `account_number` is `foreign_securities`, and that override is gated
    on the counterparty being an internal wallet. It also keeps fee classification
    (`isSupplementalFeeTransaction`) and the balance report's internal-transfer filter behaving exactly
    as before. `normalizeContext` stays synchronous and pure; the enrichment happens on the async paths
    that hit the DB anyway, with raw SQL rather than `SecurityBusinessesProvider` — that provider takes
    its owner id from the admin context, so injecting it back would close a DI cycle. Loading a context
    is now two queries instead of one, and the DataLoader path batches both over the whole key set
    rather than enriching per owner, which would have been an N+1 behind a loader. The ids are merged
    as a set, so the general foreign-securities business is not listed twice.
  
  `UserContext.foreignSecuritiesBusinessId` is exposed to the client, which needs it as the fallback
  counterparty option when no security could be resolved for a trade.

- [#4252](https://github.com/Urigo/accounter-fullstack/pull/4252) [`eabeed9`](https://github.com/Urigo/accounter-fullstack/commit/eabeed9e21b06ea385f9b715b8569160fe3722aa) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Give every traded security a business of its own.
  
  A foreign security has so far had no identity in the system: its executions live only in
  `accounter_schema.poalim_securities_transactions`, and the cash leg points at the single general
  "Foreign Securities" business. This adds the record a security needs to be a counterparty and to own
  a page — nothing reads or writes it yet beyond the new GraphQL surface.
  
  Identity is the **ISIN**, which forces an indirection: the rest of the codebase addresses a security
  by Poalim's proprietary security key (parsed out of the transaction description by
  `extractSecurityKeys`), and `accounter_schema.poalim_securities` — the reference feed that key joins
  to — carries no ISIN at all. The ISIN appears only on execution rows. So two tables, not one:
  
  - `accounter_schema.businesses_securities` — a 1:1 extension of `businesses`, in the shape of
    `businesses_admin` / `clients`: the presence of a row is what makes a business a security. Holds
    the ISIN (unique per owner) plus descriptors cached off the ingested row that introduced it
    (symbol, names, exchange, currency, item/stock type, ETF/foreign flags, issuer country), so a
    business list renders without joining the securities feeds. `currency_code` is
    `accounter_schema.currency` rather than free text — unlike `poalim_securities.currency_code`,
    which stays TEXT for source fidelity, this one is a resolved attribute of the business. The
    feeds are not that tidy (Poalim spells its currencies out in Hebrew), so writes go through
    `formatCurrency`: an unrecognized label leaves the column empty rather than failing the insert,
    and a *missing* one is not silently read as the local currency.
  - `accounter_schema.security_identifiers` — how each source names the security, as
    `(identifier_type, identifier_value) → business`. `POALIM_SECURITY_KEY` and `ISIN` to start; a
    second broker is one `ALTER TYPE ... ADD VALUE`, not a new column. Several identifiers may point
    at one security business — that is how two Poalim keys collapse onto a single ISIN — while the
    unique index on `(owner_id, identifier_type, identifier_value)` keeps the reverse lookup
    single-valued.
  
  Both are owner-scoped with FORCE RLS and a `tenant_isolation` policy, like the `poalim_*` tables.
  
  `SecurityBusinessesProvider` (in the `foreign-securities` module, which owns securities knowledge)
  exposes the loaders those lookups need plus `ensureSecurityBusiness`, which is idempotent by ISIN:
  the financial entity, the business and the securities row are created in one transaction whose last
  statement is the one the `(owner_id, isin)` unique index arbitrates, so two concurrent ingests can
  never leave a half-built business behind — the loser rolls back and re-reads the winner. New
  businesses are named `ENGNAME (SYMBOL)` (falling back through the descriptors to the ISIN, so a name
  is never empty) and inherit sort code, IRS code, country and tax category from the tenant's general
  foreign-securities business, so they behave like it wherever those fields drive reporting. They
  carry no suggestion phrases: a security must never win a description-based business match.
  
  Schema: `LtdFinancialEntity.securityInfo: SecurityBusiness`, the `SecurityBusiness` /
  `SecurityIdentifier` types, the `SecurityIdentifierType` enum, and
  `Query.allSecurityBusinesses` for pickers that should offer securities only.
  
  `BusinessesProvider.replaceBusiness` now rewires `security_identifiers` when businesses are merged,
  but only onto a target that is itself a security business — the FK points at
  `businesses_securities`, and anything left behind is cascaded away with the merged security row.

- [#4253](https://github.com/Urigo/accounter-fullstack/pull/4253) [`223a6f6`](https://github.com/Urigo/accounter-fullstack/commit/223a6f6ee9c10ff5fd1bd514d0bed0fb5d3a78c5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Rewrite the securities execution↔transaction matcher around what both sources actually report.
  
  `accounter_schema.poalim_securities_transactions` carries no link to `accounter_schema.transactions`
  — the scrape has no per-execution id — so the pairing is derived. The first cut derived it loosely: a
  ±5 day window over four candidate dates on each side, and a ±0.01 tolerance over three candidate
  amounts, with signs ignored. That accepted more than it should: any of twelve date pairs and three
  amount columns could carry a match, so an execution could attach to a cash movement it had nothing to
  do with, in the wrong direction.
  
  The rule is now the two facts both sides report about the same event, and both are exact:
  
  - **`value_date` = the transaction's effective debit date** (`debit_date_override ?? debit_date`).
    The execution settles on the day the account moves; either side missing that date cannot pair.
  - **Net value in the transaction's own currency = the amount**, with the sign the trade type
    implies. The comparable column is picked by currency (`trade_currency` → `net_value_trade_currency`,
    `settlement_currency` → `net_value_settlement_currency`, ILS → `net_value_nis`) rather than trying
    all three: the others are the same value through an exchange rate. Both sides come out of Postgres
    `numeric` as decimal strings reporting the same figure, so there is nothing for a tolerance to
    absorb — a near miss is a different event. The comparison is on the canonicalized decimal
    strings rather than through `Number`: the two sources spell one value differently (`1000` against
    `1000.00`), and reconciling that through a binary float is a strange thing to do in a comparison
    documented as exact — past 2^53, or with enough fraction digits, two different values land on one
    double. A buy debits and a sale, redemption, dividend or interest
    payment credits; actions the bank files with no cash direction of their own (stock distributions,
    deposit transfers) are matched on date, amount and account alone rather than being force-fitted to a
    sign the source never implies. A trade type the translation has never seen is treated the same way
    instead of throwing: one unknown word in the table would otherwise take down every charge that
    looks at the same account, including those the row has nothing to do with. Rows that actually get
    served still go through the throwing translation in the resolver, so the drift stays loud where it
    matters.
  
  The Poalim account tuple is still required on top, so the same security trading in two of a tenant's
  portfolios cannot cross-match. Pairing is now explicitly **one-to-one and greedy**, oldest execution
  first: a security can be executed several times in a day for the same amount, and each execution
  belongs to exactly one cash movement.
  
  The matcher is also usable from both ends. `matchSecurityExecutions` keeps its charge-side signature
  (matched executions grouped by security key), and the new `matchExecutionsToTransactions` returns the
  cash movement behind each execution — the direction a per-security history needs to link a trade back
  to its charge.
  
  Because the date rule is exact, the provider's prefilter is now `value_date = ANY(<the charge's debit
  dates>)` instead of a padded range over four date columns, and it selects `settlement_currency` for
  the currency pick.

- [#3941](https://github.com/Urigo/accounter-fullstack/pull/3941) [`b828023`](https://github.com/Urigo/accounter-fullstack/commit/b82802376c5f1f4acc5de274b58348d87fcbe553) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a `myMemberships` query that returns the authenticated caller's own business memberships
  (`MyBusinessMembership`: composite `id`, `businessId`, `roleId`, `businessName`), gated by
  `@requiresAnyRole(["business_owner", "accountant"])`.
  
  The memberships are resolved per request from `accounter_schema.business_users` (the same
  DB-resolved auth context used everywhere else), so callers get an accurate, up-to-date scope without
  relying on token claims. This backs the MCP server's server-side membership resolution: an
  authenticated caller receives their businesses, and a caller with none receives an empty list rather
  than an error.

- [#4111](https://github.com/Urigo/accounter-fullstack/pull/4111) [`cd1c480`](https://github.com/Urigo/accounter-fullstack/commit/cd1c480b782f9091e163badd7e872b997dc74a97) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a `transactionsByFilters` query to the transactions module. It fetches transactions filtered by
  transaction ids, charge ids, owners (scoped to the authorized read scope), counterparty ids, date
  ranges (event date, debit date, or any date), missing counterparty, missing info (fails transaction
  validation), and free text (source description / reference, amount, counter account, origin key, and
  counterparty name).

- [#4190](https://github.com/Urigo/accounter-fullstack/pull/4190) [`798c141`](https://github.com/Urigo/accounter-fullstack/commit/798c141d7ae9fc874b9a22a53f5b7b96f9571907) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Route authenticated users who are not linked to any business to a dedicated `/welcome` screen,
  instead of an empty dashboard behind failing queries.
  
  An Auth0 identity with no row in `business_users` resolves to a `null` auth context, so every
  `@requiresAuth` field threw `UNAUTHENTICATED`. The client read that as a token failure and ran
  `refreshAuth` — which succeeds, because the token was never bad — optionally prompting an
  interactive re-login, while every failed operation raised its own error toast.
  
  Server: `@requiresAuth` now distinguishes the two cases, throwing `ONBOARDING_REQUIRED` for a
  verified JWT identity that maps to no membership and keeping `UNAUTHENTICATED` for missing or
  invalid credentials. A new `viewer` query — deliberately unauthenticated-safe, like
  `acceptInvitation` — reports the caller's own provisioning state (`ACTIVE`, `EMAIL_UNVERIFIED` or
  `NO_WORKSPACE`) from its own token claims, and nothing more. Membership takes precedence over email
  verification, so a linked caller stays `ACTIVE` even with an unverified address. `getJwtIdentity()`
  is now memoized per operation, since the directive calls it on every guarded field that fails to
  resolve a context.
  
  Client: a new `OnboardingGuard` inside `ProtectedRoute` sends a non-`ACTIVE` viewer to `/welcome`,
  which explains the invitation-only model (or asks for email verification) and offers *Check again*
  and *Sign out*. It fails open on a query error, rendering the app rather than trapping the user, and
  says the check failed rather than asserting "No workspace yet" when the viewer state is unknown.
  `ONBOARDING_REQUIRED` no longer raises an error toast per failed operation.

### Patch Changes

- [#3763](https://github.com/Urigo/accounter-fullstack/pull/3763) [`606c8d7`](https://github.com/Urigo/accounter-fullstack/commit/606c8d7ba94f272659341b4baadd03593d363d5e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@5.13.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.13.0) (from `5.12.0`, in `dependencies`)

- [#3768](https://github.com/Urigo/accounter-fullstack/pull/3768) [`7a7dc71`](https://github.com/Urigo/accounter-fullstack/commit/7a7dc71ba2dc9a660f150340f2352704d571f367) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@3.0.86` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.86) (from `3.0.85`, in `dependencies`)
    - Updated dependency [`ai@6.0.209` ↗︎](https://www.npmjs.com/package/ai/v/6.0.209) (from `6.0.208`, in `dependencies`)
    - Updated dependency [`playwright@1.61.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.61.1) (from `1.61.0`, in `dependencies`)

- [#3776](https://github.com/Urigo/accounter-fullstack/pull/3776) [`b3761d9`](https://github.com/Urigo/accounter-fullstack/commit/b3761d9fa853bd7bb26b41796fdff96af5f45863) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@3.0.87` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.87) (from `3.0.86`, in `dependencies`)
    - Updated dependency [`ai@6.0.210` ↗︎](https://www.npmjs.com/package/ai/v/6.0.210) (from `6.0.209`, in `dependencies`)

- [#3778](https://github.com/Urigo/accounter-fullstack/pull/3778) [`02dc27e`](https://github.com/Urigo/accounter-fullstack/commit/02dc27e172538c66f4f9af228ea2d419d0e81141) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.1` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.1) (from `3.0.86`, in `dependencies`)
    - Updated dependency [`ai@7.0.2` ↗︎](https://www.npmjs.com/package/ai/v/7.0.2) (from `6.0.209`, in `dependencies`)

- [#3789](https://github.com/Urigo/accounter-fullstack/pull/3789) [`e26256c`](https://github.com/Urigo/accounter-fullstack/commit/e26256c2e4cd3ba51042446a4617b996d49a9e0c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.4` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.4) (from `4.0.1`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@11.1.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/11.1.1) (from `11.1.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.9` ↗︎](https://www.npmjs.com/package/ai/v/7.0.9) (from `7.0.2`, in `dependencies`)

- [#3790](https://github.com/Urigo/accounter-fullstack/pull/3790) [`1f016b8`](https://github.com/Urigo/accounter-fullstack/commit/1f016b8739573311dc0d56ee4fe1a3570ba65428) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.1` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.1) (from `3.0.87`, in `dependencies`)
    - Updated dependency [`ai@7.0.2` ↗︎](https://www.npmjs.com/package/ai/v/7.0.2) (from `6.0.210`, in `dependencies`)

- [#3825](https://github.com/Urigo/accounter-fullstack/pull/3825) [`cc16f94`](https://github.com/Urigo/accounter-fullstack/commit/cc16f9472b79c3991d1b8fd186a1a75d2b9e26e1) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.220.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.220.0) (from `0.219.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/resources@2.9.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/2.9.0) (from `2.8.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.220.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.220.0) (from `0.219.0`, in `dependencies`)

- [#3832](https://github.com/Urigo/accounter-fullstack/pull/3832) [`bf8ed3b`](https://github.com/Urigo/accounter-fullstack/commit/bf8ed3b88f5e2abdb045361b7d33ead0a10c352f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.78.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.78.0) (from `0.77.0`, in `dependencies`)

- [#3834](https://github.com/Urigo/accounter-fullstack/pull/3834) [`77222b7`](https://github.com/Urigo/accounter-fullstack/commit/77222b7052ffb094db5df5c9065ed93e9dc21bf2) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.7` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.7) (from `4.0.4`, in `dependencies`)
    - Updated dependency [`ai@7.0.14` ↗︎](https://www.npmjs.com/package/ai/v/7.0.14) (from `7.0.9`, in `dependencies`)

- [#3836](https://github.com/Urigo/accounter-fullstack/pull/3836) [`059b638`](https://github.com/Urigo/accounter-fullstack/commit/059b638702116701a5a0062a7ac3a58a28eeb004) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.7` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.7) (from `4.0.4`, in `dependencies`)
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.78.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.78.0) (from `0.77.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.14` ↗︎](https://www.npmjs.com/package/ai/v/7.0.14) (from `7.0.9`, in `dependencies`)

- [#3837](https://github.com/Urigo/accounter-fullstack/pull/3837) [`465eefe`](https://github.com/Urigo/accounter-fullstack/commit/465eefe4062076ecdf9f0a447637ddc797039572) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.220.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.220.0) (from `0.219.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/resources@2.9.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/2.9.0) (from `2.8.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.220.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.220.0) (from `0.219.0`, in `dependencies`)

- [#3846](https://github.com/Urigo/accounter-fullstack/pull/3846) [`d382eb2`](https://github.com/Urigo/accounter-fullstack/commit/d382eb20cf27b76ef80d235080bead1ba66b1e77) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.8` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.8) (from `4.0.7`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.48.2` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.48.2) (from `0.48.1`, in `dependencies`)
    - Updated dependency [`ai@7.0.16` ↗︎](https://www.npmjs.com/package/ai/v/7.0.16) (from `7.0.14`, in `dependencies`)
    - Updated dependency [`iconv-lite@0.7.3` ↗︎](https://www.npmjs.com/package/iconv-lite/v/0.7.3) (from `0.7.2`, in `dependencies`)

- [#3853](https://github.com/Urigo/accounter-fullstack/pull/3853) [`a17149a`](https://github.com/Urigo/accounter-fullstack/commit/a17149a90ce064eae93bb88143732174e5875c4c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-tools/utils@11.2.0` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/11.2.0) (from `11.1.1`, in `dependencies`)

- [#3866](https://github.com/Urigo/accounter-fullstack/pull/3866) [`dd31186`](https://github.com/Urigo/accounter-fullstack/commit/dd311865528c83422d9c5805ebe75005260b765c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/semantic-conventions@1.42.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.42.0) (from `1.41.1`, in `dependencies`)

- [#3872](https://github.com/Urigo/accounter-fullstack/pull/3872) [`a809750`](https://github.com/Urigo/accounter-fullstack/commit/a809750d9028f7a3305d4e5fccc1be247341fac3) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.9` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.9) (from `4.0.8`, in `dependencies`)
    - Updated dependency [`ai@7.0.17` ↗︎](https://www.npmjs.com/package/ai/v/7.0.17) (from `7.0.16`, in `dependencies`)

- [#3873](https://github.com/Urigo/accounter-fullstack/pull/3873) [`246b1e4`](https://github.com/Urigo/accounter-fullstack/commit/246b1e4d41a6424c4b9f251ff0b8cf36c774ab30) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.10` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.10) (from `4.0.8`, in `dependencies`)
    - Updated dependency [`@opentelemetry/semantic-conventions@1.43.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.43.0) (from `1.42.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.18` ↗︎](https://www.npmjs.com/package/ai/v/7.0.18) (from `7.0.16`, in `dependencies`)
    - Updated dependency [`auth0@5.14.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.14.0) (from `5.13.0`, in `dependencies`)

- [#3885](https://github.com/Urigo/accounter-fullstack/pull/3885) [`41b8dc2`](https://github.com/Urigo/accounter-fullstack/commit/41b8dc269929e2e7132ea1d043a6eb227de916ba) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.10` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.10) (from `4.0.9`, in `dependencies`)
    - Updated dependency [`ai@7.0.18` ↗︎](https://www.npmjs.com/package/ai/v/7.0.18) (from `7.0.17`, in `dependencies`)

- [#3906](https://github.com/Urigo/accounter-fullstack/pull/3906) [`8f87877`](https://github.com/Urigo/accounter-fullstack/commit/8f87877fc2aec3a37d1b61836d2454803626ef58) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/semantic-conventions@1.43.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.43.0) (from `1.42.0`, in `dependencies`)

- [#3909](https://github.com/Urigo/accounter-fullstack/pull/3909) [`8458c4a`](https://github.com/Urigo/accounter-fullstack/commit/8458c4aa5b7b6a3733360553fc056882a77e6e7b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@5.14.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.14.0) (from `5.13.0`, in `dependencies`)

- [#3913](https://github.com/Urigo/accounter-fullstack/pull/3913) [`6d29a1e`](https://github.com/Urigo/accounter-fullstack/commit/6d29a1ecfc84e1519165e7775aaa90ed3cb4071f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.12` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.12) (from `4.0.10`, in `dependencies`)
    - Updated dependency [`ai@7.0.22` ↗︎](https://www.npmjs.com/package/ai/v/7.0.22) (from `7.0.18`, in `dependencies`)

- [#3928](https://github.com/Urigo/accounter-fullstack/pull/3928) [`ee7df50`](https://github.com/Urigo/accounter-fullstack/commit/ee7df5089190a89094aa36013ab9d1d02828c096) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.14` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.14) (from `4.0.12`, in `dependencies`)
    - Updated dependency [`ai@7.0.26` ↗︎](https://www.npmjs.com/package/ai/v/7.0.26) (from `7.0.22`, in `dependencies`)

- [#3936](https://github.com/Urigo/accounter-fullstack/pull/3936) [`5b2ffbb`](https://github.com/Urigo/accounter-fullstack/commit/5b2ffbbec76719fb0b6cd17dbe535755a830287d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.15` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.15) (from `4.0.14`, in `dependencies`)
    - Updated dependency [`ai@7.0.28` ↗︎](https://www.npmjs.com/package/ai/v/7.0.28) (from `7.0.26`, in `dependencies`)

- [#3943](https://github.com/Urigo/accounter-fullstack/pull/3943) [`e61ed55`](https://github.com/Urigo/accounter-fullstack/commit/e61ed5561353766e72c180a0da5cd6c8b0a25d99) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@6.0.0` ↗︎](https://www.npmjs.com/package/auth0/v/6.0.0) (from `5.14.0`, in `dependencies`)

- [#3955](https://github.com/Urigo/accounter-fullstack/pull/3955) [`bdcc700`](https://github.com/Urigo/accounter-fullstack/commit/bdcc7001ddaa78524310952919ebf30d331447eb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`ai@7.0.29` ↗︎](https://www.npmjs.com/package/ai/v/7.0.29) (from `7.0.28`, in `dependencies`)

- [#3961](https://github.com/Urigo/accounter-fullstack/pull/3961) [`a77d758`](https://github.com/Urigo/accounter-fullstack/commit/a77d758d5e9e98491b5759a7cc421b28af54d61f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.16` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.16) (from `4.0.15`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@11.2.2` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/11.2.2) (from `11.2.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.31` ↗︎](https://www.npmjs.com/package/ai/v/7.0.31) (from `7.0.29`, in `dependencies`)

- [#3964](https://github.com/Urigo/accounter-fullstack/pull/3964) [`49cd281`](https://github.com/Urigo/accounter-fullstack/commit/49cd281e9aa63832cd1eda409472d6074ad83ba4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`ai@7.0.29` ↗︎](https://www.npmjs.com/package/ai/v/7.0.29) (from `7.0.28`, in `dependencies`)
    - Updated dependency [`auth0@6.0.0` ↗︎](https://www.npmjs.com/package/auth0/v/6.0.0) (from `5.14.0`, in `dependencies`)

- [#3965](https://github.com/Urigo/accounter-fullstack/pull/3965) [`24cb271`](https://github.com/Urigo/accounter-fullstack/commit/24cb271b6c7a62d1e97e6e591fdf0c9bf4863e95) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.16` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.16) (from `4.0.15`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@11.2.2` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/11.2.2) (from `11.2.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.31` ↗︎](https://www.npmjs.com/package/ai/v/7.0.31) (from `7.0.29`, in `dependencies`)

- [#4007](https://github.com/Urigo/accounter-fullstack/pull/4007) [`a549838`](https://github.com/Urigo/accounter-fullstack/commit/a549838ec8d2b909dadb73115171949065b6e842) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.17` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.17) (from `4.0.16`, in `dependencies`)
    - Updated dependency [`ai@7.0.33` ↗︎](https://www.npmjs.com/package/ai/v/7.0.33) (from `7.0.31`, in `dependencies`)

- [#4018](https://github.com/Urigo/accounter-fullstack/pull/4018) [`078e11a`](https://github.com/Urigo/accounter-fullstack/commit/078e11aa265af271c7d9b75de3464f1027144105) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/resources@2.10.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/2.10.0) (from `2.9.0`, in `dependencies`)

- [#4029](https://github.com/Urigo/accounter-fullstack/pull/4029) [`9337ae5`](https://github.com/Urigo/accounter-fullstack/commit/9337ae5bc529ccb6b761e0083f1264fe8f9d077c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@6.1.0` ↗︎](https://www.npmjs.com/package/auth0/v/6.1.0) (from `6.0.0`, in `dependencies`)

- [#4035](https://github.com/Urigo/accounter-fullstack/pull/4035) [`dc246b3`](https://github.com/Urigo/accounter-fullstack/commit/dc246b37cb08aa58f02ccea01795b167fe101659) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.79.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.79.0) (from `0.78.0`, in `dependencies`)

- [#4037](https://github.com/Urigo/accounter-fullstack/pull/4037) [`e3f2337`](https://github.com/Urigo/accounter-fullstack/commit/e3f233710a581a48dee6e45e956170dc3c2799c3) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.62.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.62.0) (from `1.61.1`, in `dependencies`)

- [#4042](https://github.com/Urigo/accounter-fullstack/pull/4042) [`a71f169`](https://github.com/Urigo/accounter-fullstack/commit/a71f16930752deda421e7a8cd280e2ba1c42a79f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.23` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.23) (from `4.0.17`, in `dependencies`)
    - Updated dependency [`ai@7.0.41` ↗︎](https://www.npmjs.com/package/ai/v/7.0.41) (from `7.0.33`, in `dependencies`)
    - Updated dependency [`jose@6.2.4` ↗︎](https://www.npmjs.com/package/jose/v/6.2.4) (from `6.2.3`, in `dependencies`)

- [#4043](https://github.com/Urigo/accounter-fullstack/pull/4043) [`244f33b`](https://github.com/Urigo/accounter-fullstack/commit/244f33bbfc2d334ef03ea5d8b94d937da1e1badd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.79.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.79.0) (from `0.78.0`, in `dependencies`)
    - Updated dependency [`auth0@6.1.0` ↗︎](https://www.npmjs.com/package/auth0/v/6.1.0) (from `6.0.0`, in `dependencies`)

- [#4047](https://github.com/Urigo/accounter-fullstack/pull/4047) [`4226dd7`](https://github.com/Urigo/accounter-fullstack/commit/4226dd7d9691a539643d7b39991caf849ed26e40) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.221.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.221.0) (from `0.220.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.221.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.221.0) (from `0.220.0`, in `dependencies`)

- [#4057](https://github.com/Urigo/accounter-fullstack/pull/4057) [`9d7b4ff`](https://github.com/Urigo/accounter-fullstack/commit/9d7b4ff93bcbd19146aca8a6957625632ad1a53d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-hive/yoga@0.49.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.0) (from `0.48.2`, in `dependencies`)

- [#4066](https://github.com/Urigo/accounter-fullstack/pull/4066) [`3910f54`](https://github.com/Urigo/accounter-fullstack/commit/3910f548f6da8ec4130878766853ec326df37b94) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.27` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.27) (from `4.0.23`, in `dependencies`)
    - Updated dependency [`ai@7.0.48` ↗︎](https://www.npmjs.com/package/ai/v/7.0.48) (from `7.0.41`, in `dependencies`)
    - Updated dependency [`jose@6.2.7` ↗︎](https://www.npmjs.com/package/jose/v/6.2.7) (from `6.2.4`, in `dependencies`)
    - Updated dependency [`playwright@1.62.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.62.1) (from `1.62.0`, in `dependencies`)

- [#4075](https://github.com/Urigo/accounter-fullstack/pull/4075) [`93cafae`](https://github.com/Urigo/accounter-fullstack/commit/93cafaec6c761736c6a38e460807776ba785a879) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-hive/yoga@0.49.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.0) (from `0.48.2`, in `dependencies`)

- [#4081](https://github.com/Urigo/accounter-fullstack/pull/4081) [`f899b37`](https://github.com/Urigo/accounter-fullstack/commit/f899b37a1561ef168398d122f214d9802178707d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.27` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.27) (from `4.0.23`, in `dependencies`)
    - Updated dependency [`ai@7.0.48` ↗︎](https://www.npmjs.com/package/ai/v/7.0.48) (from `7.0.41`, in `dependencies`)
    - Updated dependency [`jose@6.2.7` ↗︎](https://www.npmjs.com/package/jose/v/6.2.7) (from `6.2.4`, in `dependencies`)
    - Updated dependency [`playwright@1.62.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.62.1) (from `1.62.0`, in `dependencies`)

- [#4101](https://github.com/Urigo/accounter-fullstack/pull/4101) [`0e724c3`](https://github.com/Urigo/accounter-fullstack/commit/0e724c318b801b9ec616732cc1391da8915946c6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`jose@6.2.8` ↗︎](https://www.npmjs.com/package/jose/v/6.2.8) (from `6.2.7`, in `dependencies`)

- [#4113](https://github.com/Urigo/accounter-fullstack/pull/4113) [`2d738fe`](https://github.com/Urigo/accounter-fullstack/commit/2d738fe60312d39215227cff0e545d6c5ca45007) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@174.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/174.0.0) (from `173.0.0`, in `dependencies`)

- [#4118](https://github.com/Urigo/accounter-fullstack/pull/4118) [`6215b22`](https://github.com/Urigo/accounter-fullstack/commit/6215b223e860e2aa6d9c0a5c56f4f44037f6eaab) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`basic-auth@3.0.0` ↗︎](https://www.npmjs.com/package/basic-auth/v/3.0.0) (from `2.0.1`, in `dependencies`)

- [#4120](https://github.com/Urigo/accounter-fullstack/pull/4120) [`73316d3`](https://github.com/Urigo/accounter-fullstack/commit/73316d3a7704b22a493d5357097a283baf3567ea) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.34` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.34) (from `4.0.27`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.1) (from `0.49.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.56` ↗︎](https://www.npmjs.com/package/ai/v/7.0.56) (from `7.0.48`, in `dependencies`)
    - Updated dependency [`auth0@6.2.0` ↗︎](https://www.npmjs.com/package/auth0/v/6.2.0) (from `6.1.0`, in `dependencies`)
    - Updated dependency [`googleapis@174.0.1` ↗︎](https://www.npmjs.com/package/googleapis/v/174.0.1) (from `174.0.0`, in `dependencies`)

- [#4121](https://github.com/Urigo/accounter-fullstack/pull/4121) [`b28d745`](https://github.com/Urigo/accounter-fullstack/commit/b28d745456f135d952437ca5ad7056f6188aae33) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`jose@6.2.8` ↗︎](https://www.npmjs.com/package/jose/v/6.2.8) (from `6.2.7`, in `dependencies`)

- [#4128](https://github.com/Urigo/accounter-fullstack/pull/4128) [`d9d3145`](https://github.com/Urigo/accounter-fullstack/commit/d9d3145793b2ea883fbeda26b659bbeb69f3cb5a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@google-cloud/pubsub@6.0.0` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.0.0) (from `5.3.1`, in `dependencies`)

- [#4131](https://github.com/Urigo/accounter-fullstack/pull/4131) [`4cdb553`](https://github.com/Urigo/accounter-fullstack/commit/4cdb553058e07928815b9fedfd1ff7fb86e6e702) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.30` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.30) (from `4.0.27`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.1) (from `0.49.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.52` ↗︎](https://www.npmjs.com/package/ai/v/7.0.52) (from `7.0.48`, in `dependencies`)

- [#4141](https://github.com/Urigo/accounter-fullstack/pull/4141) [`16b88ca`](https://github.com/Urigo/accounter-fullstack/commit/16b88ca48ee1006f9d969bf7168455bfbe641eb5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@6.2.0` ↗︎](https://www.npmjs.com/package/auth0/v/6.2.0) (from `6.1.0`, in `dependencies`)

- [#4145](https://github.com/Urigo/accounter-fullstack/pull/4145) [`e8120c7`](https://github.com/Urigo/accounter-fullstack/commit/e8120c7d3a92dd0dd1a22926b6e3f5d66e70e4c7) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@6.2.0` ↗︎](https://www.npmjs.com/package/auth0/v/6.2.0) (from `6.1.0`, in `dependencies`)

- [#4146](https://github.com/Urigo/accounter-fullstack/pull/4146) [`4b3cddc`](https://github.com/Urigo/accounter-fullstack/commit/4b3cddc633e8bcd1e4bf352623b8d59ecf0971e5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.34` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.34) (from `4.0.30`, in `dependencies`)
    - Updated dependency [`ai@7.0.56` ↗︎](https://www.npmjs.com/package/ai/v/7.0.56) (from `7.0.52`, in `dependencies`)
    - Updated dependency [`googleapis@174.0.1` ↗︎](https://www.npmjs.com/package/googleapis/v/174.0.1) (from `174.0.0`, in `dependencies`)

- [#4149](https://github.com/Urigo/accounter-fullstack/pull/4149) [`40e131e`](https://github.com/Urigo/accounter-fullstack/commit/40e131ea47520879f220c4c7bec2f0b58a52d729) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.36` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.36) (from `4.0.34`, in `dependencies`)
    - Updated dependency [`ai@7.0.58` ↗︎](https://www.npmjs.com/package/ai/v/7.0.58) (from `7.0.56`, in `dependencies`)

- [#4151](https://github.com/Urigo/accounter-fullstack/pull/4151) [`eb09479`](https://github.com/Urigo/accounter-fullstack/commit/eb09479067ea9d968f43b210e52252e11cd384c6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`pg@8.23.0` ↗︎](https://www.npmjs.com/package/pg/v/8.23.0) (from `8.22.0`, in `dependencies`)

- [#4157](https://github.com/Urigo/accounter-fullstack/pull/4157) [`6f33e4e`](https://github.com/Urigo/accounter-fullstack/commit/6f33e4e51df1eefc5d4efe9f3a649066007b16de) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`ai@7.0.59` ↗︎](https://www.npmjs.com/package/ai/v/7.0.59) (from `7.0.58`, in `dependencies`)

- [#4187](https://github.com/Urigo/accounter-fullstack/pull/4187) [`b56c9b4`](https://github.com/Urigo/accounter-fullstack/commit/b56c9b42f69eb2a01c90ea096ffc99bdce281a5b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`graphql-scalars@1.26.0` ↗︎](https://www.npmjs.com/package/graphql-scalars/v/1.26.0) (from `1.25.0`, in `dependencies`)

- [#4197](https://github.com/Urigo/accounter-fullstack/pull/4197) [`2fd175a`](https://github.com/Urigo/accounter-fullstack/commit/2fd175a9a1d62fb0341a6194a1297da7cd64a6a4) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-tools/utils@12.0.0` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/12.0.0) (from `11.2.2`, in `dependencies`)

- [#4199](https://github.com/Urigo/accounter-fullstack/pull/4199) [`0b4702f`](https://github.com/Urigo/accounter-fullstack/commit/0b4702fc3ef6fd9729ef5f13b8242868d18584e1) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.21.3` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.21.3) (from `3.21.2`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.21.3` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.21.3) (from `5.21.2`, in `dependencies`)

- [#4200](https://github.com/Urigo/accounter-fullstack/pull/4200) [`d6e2cfb`](https://github.com/Urigo/accounter-fullstack/commit/d6e2cfbecb411a7a57e72e6f68236bf4546e32b0) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.38` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.38) (from `4.0.36`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@11.2.2` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/11.2.2) (from `12.0.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.64` ↗︎](https://www.npmjs.com/package/ai/v/7.0.64) (from `7.0.59`, in `dependencies`)

- [#4209](https://github.com/Urigo/accounter-fullstack/pull/4209) [`34d4c12`](https://github.com/Urigo/accounter-fullstack/commit/34d4c126f017b92d02b56de4b473f3075baa1996) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.38` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.38) (from `4.0.36`, in `dependencies`)
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.21.3` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.21.3) (from `3.21.2`, in `dependencies`)
    - Updated dependency [`ai@7.0.64` ↗︎](https://www.npmjs.com/package/ai/v/7.0.64) (from `7.0.59`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.21.3` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.21.3) (from `5.21.2`, in `dependencies`)

- [#4224](https://github.com/Urigo/accounter-fullstack/pull/4224) [`5566b76`](https://github.com/Urigo/accounter-fullstack/commit/5566b76657adf61b6306a24708d9fead83618ccd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.42` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.42) (from `4.0.38`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.0.1` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.0.1) (from `6.0.0`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.4` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.4) (from `0.49.1`, in `dependencies`)
    - Updated dependency [`ai@7.0.79` ↗︎](https://www.npmjs.com/package/ai/v/7.0.79) (from `7.0.64`, in `dependencies`)
    - Updated dependency [`cloudinary@2.10.1` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.10.1) (from `2.10.0`, in `dependencies`)
    - Updated dependency [`jose@6.2.10` ↗︎](https://www.npmjs.com/package/jose/v/6.2.10) (from `6.2.8`, in `dependencies`)

- [#4225](https://github.com/Urigo/accounter-fullstack/pull/4225) [`6299076`](https://github.com/Urigo/accounter-fullstack/commit/6299076c1f06d9c822eb77bcb097983029ff9491) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-tools/utils@12.0.0` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/12.0.0) (from `11.2.2`, in `dependencies`)

- [#4245](https://github.com/Urigo/accounter-fullstack/pull/4245) [`840b9ca`](https://github.com/Urigo/accounter-fullstack/commit/840b9ca496f56e497ea7370e7515f60335cf90cd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@176.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/176.0.0) (from `174.0.1`, in `dependencies`)

- [#4247](https://github.com/Urigo/accounter-fullstack/pull/4247) [`58a0a50`](https://github.com/Urigo/accounter-fullstack/commit/58a0a50e59e71346be25568bff92a522bb7a536c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@envelop/core@5.6.0` ↗︎](https://www.npmjs.com/package/@envelop/core/v/5.6.0) (from `5.5.1`, in `dependencies`)
    - Updated dependency [`@envelop/generic-auth@11.2.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/11.2.0) (from `11.1.1`, in `dependencies`)
    - Updated dependency [`@envelop/graphql-modules@9.2.0` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/9.2.0) (from `9.1.1`, in `dependencies`)
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.22.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.22.0) (from `3.21.3`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.22.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.22.0) (from `5.21.3`, in `dependencies`)

- [#4250](https://github.com/Urigo/accounter-fullstack/pull/4250) [`8b611be`](https://github.com/Urigo/accounter-fullstack/commit/8b611be37fbc0d59da42915adf500f61f3ce110d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@6.3.0` ↗︎](https://www.npmjs.com/package/auth0/v/6.3.0) (from `6.2.0`, in `dependencies`)

- [#4253](https://github.com/Urigo/accounter-fullstack/pull/4253) [`223a6f6`](https://github.com/Urigo/accounter-fullstack/commit/223a6f6ee9c10ff5fd1bd514d0bed0fb5d3a78c5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@envelop/core@5.6.0` ↗︎](https://www.npmjs.com/package/@envelop/core/v/5.6.0) (from `5.5.1`, in `dependencies`)
    - Updated dependency [`@envelop/generic-auth@11.2.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/11.2.0) (from `11.1.1`, in `dependencies`)
    - Updated dependency [`@envelop/graphql-modules@9.2.0` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/9.2.0) (from `9.1.1`, in `dependencies`)
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.22.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.22.0) (from `3.21.3`, in `dependencies`)
    - Updated dependency [`googleapis@176.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/176.0.0) (from `174.0.1`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.22.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.22.0) (from `5.21.3`, in `dependencies`)

- [#4262](https://github.com/Urigo/accounter-fullstack/pull/4262) [`a61b4b2`](https://github.com/Urigo/accounter-fullstack/commit/a61b4b222a5d2f2b643a3ba74ec23f33cc14c618) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`graphql-scalars@2.0.0` ↗︎](https://www.npmjs.com/package/graphql-scalars/v/2.0.0) (from `1.26.0`, in `dependencies`)

- [#4289](https://github.com/Urigo/accounter-fullstack/pull/4289) [`4e0a883`](https://github.com/Urigo/accounter-fullstack/commit/4e0a88388b7a4cec23636473010dcb4a54672800) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.42` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.42) (from `4.0.38`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.0.1` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.0.1) (from `6.0.0`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.4` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.4) (from `0.49.1`, in `dependencies`)
    - Updated dependency [`ai@7.0.79` ↗︎](https://www.npmjs.com/package/ai/v/7.0.79) (from `7.0.64`, in `dependencies`)
    - Updated dependency [`cloudinary@2.10.1` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.10.1) (from `2.10.0`, in `dependencies`)
    - Updated dependency [`jose@6.2.10` ↗︎](https://www.npmjs.com/package/jose/v/6.2.10) (from `6.2.8`, in `dependencies`)

- [#4307](https://github.com/Urigo/accounter-fullstack/pull/4307) [`b7cc3b1`](https://github.com/Urigo/accounter-fullstack/commit/b7cc3b1bc9892fc3048984354d1d6060c8f209f1) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`cloudinary@2.11.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.11.0) (from `2.10.1`, in `dependencies`)

- [#4314](https://github.com/Urigo/accounter-fullstack/pull/4314) [`af3d19b`](https://github.com/Urigo/accounter-fullstack/commit/af3d19b71a9a3ef20c5753738ec16871223b74a9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.5.1` ↗︎](https://www.npmjs.com/package/zod/v/4.5.1) (from `4.4.3`, in `dependencies`)

- [#4324](https://github.com/Urigo/accounter-fullstack/pull/4324) [`03ad844`](https://github.com/Urigo/accounter-fullstack/commit/03ad844f400281551dda48dc8ff563083b00cceb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.46` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.46) (from `4.0.42`, in `dependencies`)
    - Updated dependency [`ai@7.0.85` ↗︎](https://www.npmjs.com/package/ai/v/7.0.85) (from `7.0.79`, in `dependencies`)
    - Updated dependency [`zod@4.5.4` ↗︎](https://www.npmjs.com/package/zod/v/4.5.4) (from `4.5.1`, in `dependencies`)

- [#4337](https://github.com/Urigo/accounter-fullstack/pull/4337) [`ccee658`](https://github.com/Urigo/accounter-fullstack/commit/ccee65845b769ab682e1367653ec4b10a095af35) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/exporter-trace-otlp-http@0.222.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.222.0) (from `0.221.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/resources@2.11.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/2.11.0) (from `2.10.0`, in `dependencies`)
    - Updated dependency [`@opentelemetry/sdk-node@0.222.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.222.0) (from `0.221.0`, in `dependencies`)

- [#4338](https://github.com/Urigo/accounter-fullstack/pull/4338) [`d9e7597`](https://github.com/Urigo/accounter-fullstack/commit/d9e7597238941635a0ba922683b1b859c27a6572) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@opentelemetry/auto-instrumentations-node@0.80.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.80.0) (from `0.79.0`, in `dependencies`)

- [#4339](https://github.com/Urigo/accounter-fullstack/pull/4339) [`aa38a59`](https://github.com/Urigo/accounter-fullstack/commit/aa38a5950587f08edcbc1a3b24c1a9e4b255eac4) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@178.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/178.0.0) (from `176.0.0`, in `dependencies`)

- [#4375](https://github.com/Urigo/accounter-fullstack/pull/4375) [`3650111`](https://github.com/Urigo/accounter-fullstack/commit/36501110521467d9485214011a9cfa53aad6e6fd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.49` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.49) (from `4.0.46`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.5` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.5) (from `0.49.4`, in `dependencies`)
    - Updated dependency [`ai@7.0.93` ↗︎](https://www.npmjs.com/package/ai/v/7.0.93) (from `7.0.85`, in `dependencies`)
    - Updated dependency [`jose@6.2.12` ↗︎](https://www.npmjs.com/package/jose/v/6.2.12) (from `6.2.10`, in `dependencies`)

- [#4386](https://github.com/Urigo/accounter-fullstack/pull/4386) [`98f3179`](https://github.com/Urigo/accounter-fullstack/commit/98f317961b93370162a96f75f37b1f708a37f85e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@6.4.0` ↗︎](https://www.npmjs.com/package/auth0/v/6.4.0) (from `6.3.0`, in `dependencies`)

- [#4388](https://github.com/Urigo/accounter-fullstack/pull/4388) [`c7932d8`](https://github.com/Urigo/accounter-fullstack/commit/c7932d82771f47f94a854a45ee2c7901babf839b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`playwright@1.63.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.63.0) (from `1.62.1`, in `dependencies`)

- [#4402](https://github.com/Urigo/accounter-fullstack/pull/4402) [`5e347b8`](https://github.com/Urigo/accounter-fullstack/commit/5e347b8d7d99b093f68e76610d0464aec7ea3b74) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.50` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.50) (from `4.0.49`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@12.0.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/12.0.1) (from `12.0.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.95` ↗︎](https://www.npmjs.com/package/ai/v/7.0.95) (from `7.0.93`, in `dependencies`)

- [#4411](https://github.com/Urigo/accounter-fullstack/pull/4411) [`728c185`](https://github.com/Urigo/accounter-fullstack/commit/728c185f4dac8345387763bb79c97af25d59759b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@178.1.1` ↗︎](https://www.npmjs.com/package/googleapis/v/178.1.1) (from `178.0.0`, in `dependencies`)

- [#4420](https://github.com/Urigo/accounter-fullstack/pull/4420) [`4afbdb9`](https://github.com/Urigo/accounter-fullstack/commit/4afbdb9617b5cb93baa3006c82e9cfad538e8541) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.49` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.49) (from `4.0.46`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.5` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.5) (from `0.49.4`, in `dependencies`)
    - Updated dependency [`ai@7.0.93` ↗︎](https://www.npmjs.com/package/ai/v/7.0.93) (from `7.0.85`, in `dependencies`)
    - Updated dependency [`jose@6.2.12` ↗︎](https://www.npmjs.com/package/jose/v/6.2.12) (from `6.2.10`, in `dependencies`)

- [#4421](https://github.com/Urigo/accounter-fullstack/pull/4421) [`8b7519e`](https://github.com/Urigo/accounter-fullstack/commit/8b7519eca16736264e3be2fa65333b2d5544cea6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.0.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.0.0) (from `6.4.0`, in `dependencies`)
    - Added dependency [`uuid@14.0.2` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.2) (to `dependencies`)

- [#4423](https://github.com/Urigo/accounter-fullstack/pull/4423) [`9ff43b2`](https://github.com/Urigo/accounter-fullstack/commit/9ff43b22aced3631119ee2d1e1af514412353c59) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.50` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.50) (from `4.0.49`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@12.0.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/12.0.1) (from `12.0.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.95` ↗︎](https://www.npmjs.com/package/ai/v/7.0.95) (from `7.0.93`, in `dependencies`)
    - Updated dependency [`googleapis@178.1.1` ↗︎](https://www.npmjs.com/package/googleapis/v/178.1.1) (from `178.0.0`, in `dependencies`)

- [#4425](https://github.com/Urigo/accounter-fullstack/pull/4425) [`c9cc7ce`](https://github.com/Urigo/accounter-fullstack/commit/c9cc7ce19a86a853e0b5229dc843d92409c8cf64) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.50` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.50) (from `4.0.49`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@12.0.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/12.0.1) (from `12.0.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.95` ↗︎](https://www.npmjs.com/package/ai/v/7.0.95) (from `7.0.93`, in `dependencies`)
    - Updated dependency [`googleapis@178.1.1` ↗︎](https://www.npmjs.com/package/googleapis/v/178.1.1) (from `178.0.0`, in `dependencies`)

- [#4426](https://github.com/Urigo/accounter-fullstack/pull/4426) [`00b059f`](https://github.com/Urigo/accounter-fullstack/commit/00b059f5f06bc2b0e07cf18b7954b9c04b417f19) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4430](https://github.com/Urigo/accounter-fullstack/pull/4430) [`f23589c`](https://github.com/Urigo/accounter-fullstack/commit/f23589c9056d367bfe289d9627af2e8ddbb060c2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.50` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.50) (from `4.0.49`, in `dependencies`)
    - Updated dependency [`@graphql-tools/utils@12.0.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/12.0.1) (from `12.0.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.95` ↗︎](https://www.npmjs.com/package/ai/v/7.0.95) (from `7.0.93`, in `dependencies`)
    - Updated dependency [`googleapis@178.1.1` ↗︎](https://www.npmjs.com/package/googleapis/v/178.1.1) (from `178.0.0`, in `dependencies`)

- [#4431](https://github.com/Urigo/accounter-fullstack/pull/4431) [`3f06bd1`](https://github.com/Urigo/accounter-fullstack/commit/3f06bd1bc8aa75a1b9dc2074477a39f8c82249f4) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.52` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.52) (from `4.0.50`, in `dependencies`)
    - Updated dependency [`ai@7.0.97` ↗︎](https://www.npmjs.com/package/ai/v/7.0.97) (from `7.0.95`, in `dependencies`)

- [#4439](https://github.com/Urigo/accounter-fullstack/pull/4439) [`c515d1f`](https://github.com/Urigo/accounter-fullstack/commit/c515d1fb3ea5e8ce2da20160887543bdcd92c97d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`auth0@7.0.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.0.0) (from `6.4.0`, in `dependencies`)
    - Added dependency [`uuid@14.0.2` ↗︎](https://www.npmjs.com/package/uuid/v/14.0.2) (to `dependencies`)

- [#4451](https://github.com/Urigo/accounter-fullstack/pull/4451) [`f4a10a8`](https://github.com/Urigo/accounter-fullstack/commit/f4a10a8ec3ff8058c2d02ed77d0f5b853a45c0ae) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@180.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/180.0.0) (from `178.1.1`, in `dependencies`)

- [#4452](https://github.com/Urigo/accounter-fullstack/pull/4452) [`fba5a3a`](https://github.com/Urigo/accounter-fullstack/commit/fba5a3a783b7eb75b6ea2fc50ba1108b7e243fcb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.1.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.1.0) (from `7.0.0`, in `dependencies`)

- [#4453](https://github.com/Urigo/accounter-fullstack/pull/4453) [`fee82ef`](https://github.com/Urigo/accounter-fullstack/commit/fee82efbd2b6bb05fcc2c894dc5160956b3560b5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.23.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.23.0) (from `3.22.0`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.23.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.23.0) (from `5.22.0`, in `dependencies`)

- [#4455](https://github.com/Urigo/accounter-fullstack/pull/4455) [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.52` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.52) (from `4.0.50`, in `dependencies`)
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.23.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.23.0) (from `3.22.0`, in `dependencies`)
    - Updated dependency [`ai@7.0.97` ↗︎](https://www.npmjs.com/package/ai/v/7.0.97) (from `7.0.95`, in `dependencies`)
    - Updated dependency [`auth0@7.1.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.1.0) (from `7.0.0`, in `dependencies`)
    - Updated dependency [`googleapis@180.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/180.0.0) (from `178.1.1`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.23.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.23.0) (from `5.22.0`, in `dependencies`)
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4464](https://github.com/Urigo/accounter-fullstack/pull/4464) [`c3de6f7`](https://github.com/Urigo/accounter-fullstack/commit/c3de6f768605d7b69b8e2ea84b170d7f726ce3de) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.53` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.53) (from `4.0.52`, in `dependencies`)
    - Updated dependency [`@graphql-hive/yoga@0.49.6` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.49.6) (from `0.49.5`, in `dependencies`)
    - Updated dependency [`ai@7.0.99` ↗︎](https://www.npmjs.com/package/ai/v/7.0.99) (from `7.0.97`, in `dependencies`)

- [#4467](https://github.com/Urigo/accounter-fullstack/pull/4467) [`95a88a5`](https://github.com/Urigo/accounter-fullstack/commit/95a88a5ca3c1d3f0ecf5d5662baed90a3a0a3306) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.23.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.23.0) (from `3.22.0`, in `dependencies`)
    - Updated dependency [`auth0@7.1.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.1.0) (from `7.0.0`, in `dependencies`)
    - Updated dependency [`googleapis@180.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/180.0.0) (from `178.1.1`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.23.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.23.0) (from `5.22.0`, in `dependencies`)
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4470](https://github.com/Urigo/accounter-fullstack/pull/4470) [`0790e5c`](https://github.com/Urigo/accounter-fullstack/commit/0790e5cf945afc3cb71a954b17196c0f6cc77807) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.2.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.2.0) (from `7.1.0`, in `dependencies`)

- [#4473](https://github.com/Urigo/accounter-fullstack/pull/4473) [`fba6fa1`](https://github.com/Urigo/accounter-fullstack/commit/fba6fa14a73fb3e7c27cdc31d91284d8fb241869) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@181.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/181.0.0) (from `180.0.0`, in `dependencies`)

- [#4498](https://github.com/Urigo/accounter-fullstack/pull/4498) [`7ac62bc`](https://github.com/Urigo/accounter-fullstack/commit/7ac62bc9d0aece8c6cf240282a4ad914007cedd7) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@envelop/core@5.6.1` ↗︎](https://www.npmjs.com/package/@envelop/core/v/5.6.1) (from `5.6.0`, in `dependencies`)
    - Updated dependency [`@envelop/generic-auth@11.2.1` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/11.2.1) (from `11.2.0`, in `dependencies`)
    - Updated dependency [`@envelop/graphql-modules@9.2.1` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/9.2.1) (from `9.2.0`, in `dependencies`)
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.24.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.24.1) (from `3.23.0`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.24.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.24.1) (from `5.23.0`, in `dependencies`)

- [#4499](https://github.com/Urigo/accounter-fullstack/pull/4499) [`224b7e9`](https://github.com/Urigo/accounter-fullstack/commit/224b7e9290849a9f1e3bfa41587f4d19432ce971) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@google-cloud/pubsub@6.1.0` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.1.0) (from `6.0.1`, in `dependencies`)

- [#4501](https://github.com/Urigo/accounter-fullstack/pull/4501) [`5ab04cd`](https://github.com/Urigo/accounter-fullstack/commit/5ab04cdee818642367b8104c5dacdc193434aad4) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`auth0@7.2.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.2.0) (from `7.1.0`, in `dependencies`)

- [#4503](https://github.com/Urigo/accounter-fullstack/pull/4503) [`6dc346b`](https://github.com/Urigo/accounter-fullstack/commit/6dc346bee5790ba18dd5e3fe295f59a7a3435874) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@envelop/core@5.6.1` ↗︎](https://www.npmjs.com/package/@envelop/core/v/5.6.1) (from `5.6.0`, in `dependencies`)
    - Updated dependency [`@envelop/generic-auth@11.2.1` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/11.2.1) (from `11.2.0`, in `dependencies`)
    - Updated dependency [`@envelop/graphql-modules@9.2.1` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/9.2.1) (from `9.2.0`, in `dependencies`)
    - Updated dependency [`@google-cloud/pubsub@6.1.0` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/6.1.0) (from `6.0.1`, in `dependencies`)
    - Updated dependency [`@graphql-yoga/plugin-defer-stream@3.24.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.24.1) (from `3.23.0`, in `dependencies`)
    - Updated dependency [`auth0@7.2.0` ↗︎](https://www.npmjs.com/package/auth0/v/7.2.0) (from `7.1.0`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.2` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.2) (from `17.4.2`, in `dependencies`)
    - Updated dependency [`graphql-yoga@5.24.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.24.1) (from `5.23.0`, in `dependencies`)
    - Removed dependency [`dotenv-cli@11.0.0` ↗︎](https://www.npmjs.com/package/dotenv-cli/v/11.0.0) (from `dependencies`)

- [#4510](https://github.com/Urigo/accounter-fullstack/pull/4510) [`8c28b4a`](https://github.com/Urigo/accounter-fullstack/commit/8c28b4ad18b029adfe18a7660ab8f7926a028c3b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@whatwg-node/fetch@0.12.0` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.12.0) (from `0.10.13`, in `dependencies`)

- [#4511](https://github.com/Urigo/accounter-fullstack/pull/4511) [`9652252`](https://github.com/Urigo/accounter-fullstack/commit/9652252f58fb02b15f61591c75052f26e23a7b0f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.62` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.62) (from `4.0.53`, in `dependencies`)
    - Updated dependency [`ai@7.0.113` ↗︎](https://www.npmjs.com/package/ai/v/7.0.113) (from `7.0.99`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.3` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.3) (from `18.0.2`, in `dependencies`)

- [#4543](https://github.com/Urigo/accounter-fullstack/pull/4543) [`0c0e083`](https://github.com/Urigo/accounter-fullstack/commit/0c0e0833261c9097d965a629a9609ea7da93ac00) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`googleapis@182.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/182.0.0) (from `181.0.0`, in `dependencies`)

- [#4546](https://github.com/Urigo/accounter-fullstack/pull/4546) [`1d14be2`](https://github.com/Urigo/accounter-fullstack/commit/1d14be24e6db0e7b0023d582234729f7b176eb77) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.65` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.65) (from `4.0.62`, in `dependencies`)
    - Updated dependency [`ai@7.0.118` ↗︎](https://www.npmjs.com/package/ai/v/7.0.118) (from `7.0.113`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.4` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.4) (from `18.0.3`, in `dependencies`)

- [#4567](https://github.com/Urigo/accounter-fullstack/pull/4567) [`178871a`](https://github.com/Urigo/accounter-fullstack/commit/178871a5d6c78306057b5eb77fdf5e88176f16ae) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@ai-sdk/anthropic@4.0.65` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/4.0.65) (from `4.0.62`, in `dependencies`)
    - Updated dependency [`ai@7.0.118` ↗︎](https://www.npmjs.com/package/ai/v/7.0.118) (from `7.0.113`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.4` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.4) (from `18.0.3`, in `dependencies`)

- [#4508](https://github.com/Urigo/accounter-fullstack/pull/4508) [`da5171d`](https://github.com/Urigo/accounter-fullstack/commit/da5171dde6ef4bbabfc1b654d72525a6180a7403) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the balance report dropping transactions that have no `debit_date`. Both `debit_date_override`
  and `debit_date` are nullable, so a transaction carrying only a `debit_timestamp` or an `event_date`
  got a NULL `month`/`year` and was then filtered out by the outer `debit_date BETWEEN` — missing from
  every period bucket rather than landing in the wrong one. The date now falls back through
  `debit_timestamp` and `event_date`, and the exchange-rate lateral join uses that same coalesced date
  instead of the raw `t.debit_date`, which had been ignoring `debit_date_override` (converting
  overridden transactions at the pre-override day's rate) and leaving `amount_usd` NULL for date-less
  ones. On the client, the screen drops a stray `console.log` and the grouping memo now depends on the
  `filter` object itself rather than a hand-enumerated list of its fields.

- [#4519](https://github.com/Urigo/accounter-fullstack/pull/4519) [`438330c`](https://github.com/Urigo/accounter-fullstack/commit/438330c69b013629748cd35546448719b4510800) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add `ledgerFingerprint: String!` to `BusinessTransactionSum`, the first step of accountant approval
  on the dynamic report.
  
  The fingerprint is a sha256 hex digest over the ledger records behind a business sum. It is built in
  the same loop of `businessTransactionsSumFromLedgerRecords` that computes the sums, so it covers
  exactly the records the sum does. Each entity slot a record touches adds one tuple: charge id, side,
  slot, local and foreign amounts (normalised to 2 decimals), currency, invoice and value dates, and
  the sorted entity ids on the other side. The tuples are sorted before hashing, so record order does
  not matter. Record ids, `description` and `reference1` are left out, so regenerating a ledger with
  the same content keeps the same fingerprint.

- [#4564](https://github.com/Urigo/accounter-fullstack/pull/4564) [`10e54a2`](https://github.com/Urigo/accounter-fullstack/commit/10e54a2a5d4b28773023d07cbdf4912110607564) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Surface a charge's depreciation records outside the actions menu. `ChargeMetadata` gains a
  `depreciationRecordsCount` field (batched through the existing depreciation-by-charge DataLoader).
  The charge extended info shows an optional "Depreciation" section, open by default, when the charge
  has depreciation records, and the charges table "More Info" cell shows a `Depreciation: {count}`
  tag next to the misc expenses one. The `Depreciation` component now refetches its records after an
  add, edit or delete, since the urql client has no cache to invalidate them.

- [#4049](https://github.com/Urigo/accounter-fullstack/pull/4049) [`9c3a01b`](https://github.com/Urigo/accounter-fullstack/commit/9c3a01bf8d6124baa92778888c4c45cb9e665f1a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Notify when a charge's main document and main transaction settle in different currencies. The ledger
  `validate` resolver now surfaces an error (shown by the client's `ChargeErrors` component) when a
  charge's main financial document currency differs from its main transaction currency while the
  `invoice_payment_currency_diff` flag is off, prompting the user to turn on the "Invoice-Payment
  currency difference" switch. The check is display-only — it does not alter ledger record generation
  or storage, only fires when each side resolves to a single differing currency, and falls back to no
  extra errors if the underlying meta lookups fail.

- [#3979](https://github.com/Urigo/accounter-fullstack/pull/3979) [`e3c844b`](https://github.com/Urigo/accounter-fullstack/commit/e3c844b49da2a7bec4094c7ed8f5052fe71504dc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Exclude charge types that never require document matching from the
  awaiting-match queue. Only COMMON, BUSINESS_TRIP and untyped charges (which
  resolve to one of those) are expected to hold both documents and transactions;
  BANK_DEPOSIT, CREDITCARD_BANK, DIVIDEND, FOREIGN_SECURITIES, INTERNAL, VAT,
  PAYROLL, CONVERSION and FINANCIAL charges are now skipped.

- [#3983](https://github.com/Urigo/accounter-fullstack/pull/3983) [`8ce1562`](https://github.com/Urigo/accounter-fullstack/commit/8ce1562f19af6cf35ec36a9a9c1be85d8e62f9f0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Score charge-match candidates in parallel. `findMatches` previously scored candidates in a
  sequential `await` loop, which serialized the per-candidate client and issued-document-status
  DataLoader lookups inside `scoreMatch` into an N+1. Scoring now runs with `Promise.all` so those
  loads batch. Ordering is unaffected (results are sorted afterwards), so match output is unchanged.

- [#3982](https://github.com/Urigo/accounter-fullstack/pull/3982) [`b97de0e`](https://github.com/Urigo/accounter-fullstack/commit/b97de0e153fcfa35ef598c9a99a908a934afc0ec) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Speed up the `chargesAwaitingMatchQueue` query by building the match candidate pool once per
  request instead of once per queued charge. `ChargesMatcherProvider` now exposes a batch
  `findMatchesForCharges`, which loads and classifies the shared candidate pool a single time and
  scores every source charge against it in memory (the per-source ±12-month window is still applied
  in-memory, so results are unchanged). This removes the previous per-charge re-query and
  re-hydration of the candidate pool — the dominant cost, especially for `BY_SCORE` which evaluated
  up to 100 charges.
  
  Candidate charges are also filtered by `chargeRequiresMatch` before hydration, so charge types that
  never require a document match (e.g. `BANK_DEPOSIT`, `CREDITCARD_BANK`, `VAT`) are no longer loaded
  or offered as suggestions — mirroring the same filter already applied to the queue's source charges.

- [#4161](https://github.com/Urigo/accounter-fullstack/pull/4161) [`c6ba7c2`](https://github.com/Urigo/accounter-fullstack/commit/c6ba7c23d64fa3cc4c173817d0eff68ad44ec94e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix `allCharges` sorting by `AMOUNT` / `ABS_AMOUNT` for receipt-only and proforma-only charges.
  
  The sort key (`event_amount` in `getChargesByFilters`) took the receipts sum only when the
  counterparty business had `can_settle_with_receipt = true`, and never considered proforma
  documents. Charges backed solely by such documents got a `NULL` amount, so they collapsed onto the
  `id` tiebreak and were emitted in an arbitrary block at the head/tail of the result — while the
  client still displayed their receipt amount, making the list look unsorted.
  
  The documents amount now follows the same precedence the client displays
  (`getChargeDocumentsMeta`): invoices (incl. invoice-receipts and credit invoices) when any exist,
  else receipts, else proforma, else fall back to the transactions sum.

- [#4289](https://github.com/Urigo/accounter-fullstack/pull/4289) [`4e0a883`](https://github.com/Urigo/accounter-fullstack/commit/4e0a88388b7a4cec23636473010dcb4a54672800) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Implement the `ChargeFilter` exclusion predicates, and expose them through the MCP charge tools.
  
  `excludedBusinesses`, `excludedFinancialAccounts`, `excludedTags` and `excludedFreeText` were added
  to the schema alongside the charges filter redesign so the client could send them, with the SQL
  deliberately deferred. Until now `allCharges` accepted all four and silently ignored them — picking
  "exclude" in the filter modal returned an unfiltered result with no indication the constraint had
  been dropped. They now have real predicates.
  
  `getChargesByFilters` already aggregates each charge's businesses, tags and accounts into arrays
  before its closing `WHERE`, so the three entity exclusions are array **non**-overlap rather than the
  `NOT EXISTS` the follow-up doc originally called for — a charge is dropped when any of its
  businesses / tags / accounts appears in the exclusion list. Each is wrapped in `COALESCE`, because
  those arrays come from `LEFT JOIN`s and `NULL && array` is `NULL`: without it, a tag exclusion would
  have dropped every charge that has no tags at all.
  
  `excludedFreeText` is a set-membership test. A new `excluded_matches` CTE mirrors the existing
  `search_matches` across the same eight sources — charge description, transaction
  description/reference, document description/remarks/serial, transaction and document amounts, and
  counterparty names via transactions, creditor and debtor — and `filtered_charges` requires the charge
  not to appear in it. Every branch requires the parameter to be non-null, the inverse of
  `search_matches`, whose first branch deliberately passes everything through when `$freeText` is null.
  A charge with no text never enters the set, so "does not mention X" keeps charges with no
  description — the NULL-safety concern the follow-up doc raised does not arise, because nothing
  negates an `ILIKE`. Thousands separators are stripped as they are for `freeText`, so excluding
  `1,234.56` also excludes `1234.56`.
  
  Include and exclude are separate predicates, `AND`ed, so a value named in both lists is excluded —
  exclude wins. The client's tri-state cannot produce that, but the API allows it.
  
  All four are removed from the MCP server's `UNSUPPORTED_UPSTREAM_CHARGE_FILTER_FIELDS` and exposed on
  `accounter_get_charges` and `accounter_search_charges`, which makes "mentions X but not Y" and
  "everything except these accounts" expressible by a model for the first time. `unbalanced` and
  `businessTrip` stay on that list — they remain accepted-but-ignored.
  
  Both text predicates are now normalized at the provider: a value that is empty once trimmed becomes
  `NULL` rather than reaching SQL as an empty string, which would degrade to `ILIKE '%%'`. As an
  exclusion that would have dropped nearly every charge — reachable through the MCP tools, whose
  `.min(2)` accepted two spaces — and the same latent bug existed on the pre-existing `freeText` path,
  where it instead drops the charges whose description is `NULL`. The mapping layer and the MCP input
  schema now reject whitespace-only text as well, so it fails at the edge. The numeric variants are
  only set when the term contains a digit, since those branches compare against `amount::TEXT` and a
  digit-free term can never match one.
  
  One editing hazard found and documented: **pgTyped silently truncates the generated parameter list at
  the first `--` comment inside the closing `WHERE` clause.** An explanatory comment placed there cut
  `IGetChargesByFiltersParams` from 30-odd entries to ten, taking `tags`, `accountIds` and `sortColumn`
  with it. Comments inside CTEs are unaffected. There is now a note above the `sql` template, and
  `docs/charges-filters/backend-followup.md` records it.

- [#4289](https://github.com/Urigo/accounter-fullstack/pull/4289) [`4e0a883`](https://github.com/Urigo/accounter-fullstack/commit/4e0a88388b7a4cec23636473010dcb4a54672800) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Redesign the charges filter as a shadcn-native modal, and add per-option include/exclude to the
  entity pickers.
  
  `charges-filters.tsx` was the largest remaining pocket of Mantine in the client: seven Mantine
  `MultiSelect`s and a `Select` inside a Mantine `SimpleGrid`, wrapped in shadcn `FormField`s, inside a
  Mantine `Modal` (`PopUpModal`), opened by a Mantine `Indicator`, with a footer of three raw
  `<button>` elements in indigo/orange/rose. Twenty-one controls sat in one flat two-column grid. It is
  now a shadcn `Dialog` at `components/charges/charges-filters/`, with free text always visible and the
  rest grouped into five accordion sections — Date Range, Entities, Classification, Completeness,
  Sorting — each showing a live count of its active filters. The header carries a removable chip per
  active filter plus "Clear all"; the footer is Reset / Clear all / Cancel / Apply. The trigger keeps
  its place in the footer bar and swaps the Mantine `Indicator` dot for a shadcn count badge. Date
  Range gains preset pills (Last 30 days, This quarter, This year, Last year, No range), and Financial
  Accounts is grouped by account type — `AllFinancialAccounts` now selects `type`, which was already
  resolved server-side and simply unused.
  
  Include/exclude arrives as a new shared input, `common/inputs/negatable-multi-select.tsx`. Clicking
  an option cycles unselected → included → excluded → unselected, and a `+`/`−` button on each selected
  chip and dropdown row flips it between included and excluded without dropping the selection. The
  existing `common/inputs/multi-select.tsx` and its call sites are untouched.
  
  Four fixes fell out of the rewrite. All nine completeness switches are now controlled — eight were
  `defaultChecked` with no `checked`, so they would not have moved when the new Reset and Clear-all
  buttons call `form.reset()`. The `withOpenDocuments` and `withMissingCounterparty` tooltips no longer
  wrap their `Switch` in a `TooltipTrigger` without `asChild`, which nested a `<button>` inside a
  `<button>`; they hang off an `Info` icon beside the label instead. The active-filter indicator is
  derived from the applied filter rather than held in `useState` and updated only on submit, so it no
  longer goes stale on browser back/forward. And sort direction moved into the form: it was local state
  merged in at submit time, which meant Reset could not restore it. Validation moved from inline
  `rules` to a zod schema, which adds a from-date-after-to-date check and guards against a malformed
  `?chargesFilters=` payload.
  
  The Owners field now lists admin businesses (`useGetAdminBusinesses`) instead of every financial
  entity. `allFinancialEntities` returns every counterparty in the system — none of which can own a
  charge — and the field's own default already came from the admin-business set. A value that is no
  longer offered by the picker stays in the filter and remains removable from the header chips, which
  fall back to rendering the raw id.
  
  Server-side this is a typeDefs-only change: `ChargeFilter` gains `excludedBusinesses`,
  `excludedFinancialAccounts`, `excludedTags` and `excludedFreeText`. **The resolver ignores all four
  today** — they are added so the client can send them, with the SQL work deferred to
  `docs/charges-filters/backend-followup.md`. They are listed in the MCP server's
  `UNSUPPORTED_UPSTREAM_CHARGE_FILTER_FIELDS` so the charge tools do not advertise a filter that
  matches everything.

- [#4282](https://github.com/Urigo/accounter-fullstack/pull/4282) [`1aa63fb`](https://github.com/Urigo/accounter-fullstack/commit/1aa63fba04165f5feb393d7316bd0da820aa403e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Filter charges by financial account.
  
  `ChargeFilter.byFinancialAccounts` has been in the schema for a while but was never implemented:
  `allCharges` accepted it and then dropped it on the way to the provider, so it silently matched
  everything. It now filters.
  
  - **Server:** the `transactions_by_charge` CTE in `ChargesProvider.getChargesByFilters` aggregates
    `transactions.account_id` into an `account_array`, surfaced through `enriched_charges` and tested
    with an array-overlap predicate — so a charge matches when *any* of its transactions belongs to
    one of the selected accounts, the same shape already used for businesses and tags. The CTE
    already scans `transactions`, so no extra pass is added. The mapping lives in the shared
    `fetchFilteredCharges` helper, which means both All Charges and Missing Info Charges get the
    filter.
  - **Client:** a "Financial Accounts" multi-select on the charges filters modal, backed by the
    existing `useGetFinancialAccounts` query. Like every other field it round-trips through the
    `chargesFilters` URL param.
  - **MCP:** `byFinancialAccounts` is no longer listed as accepted-but-ignored. Both charge tools
    (`accounter_get_charges`, `accounter_search_charges`) now expose it and pass it upstream.

- [#3816](https://github.com/Urigo/accounter-fullstack/pull/3816) [`6963a16`](https://github.com/Urigo/accounter-fullstack/commit/6963a166897f794d86fad9bed173a31879e3e0db) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Enrich the charges `freeText` filter (`allCharges` query) so it matches more than just text
  descriptions. In addition to the existing `user_description` / transaction / document description
  matches, the `search_matches` CTE in `ChargesProvider.getChargesByFilters` now also matches:
  
  - **Amounts** — transaction `amount` and document `total_amount` / `vat_amount`. Both the raw and
    `ABS()` values are compared so signed and unsigned inputs match. Thousands separators are stripped
    from the search term (via a resolver-computed `freeTextNumeric` param) so both `1,234.56` and
    `1234.56` match the plain value stored in the DB.
  - **Counterparty business names** — by joining `financial_entities` on the business ids referenced
    by the charge's transactions (`business_id`) and documents (`creditor_id`, `debtor_id`). The
    document match is split into separate creditor/debtor `UNION` branches so the planner can use the
    foreign-key indexes.

- [#4396](https://github.com/Urigo/accounter-fullstack/pull/4396) [`f799c8c`](https://github.com/Urigo/accounter-fullstack/commit/f799c8c92d87cf96df7a8debefccfa12bee144fd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Expose origin account on foreign security transactions

- [#3794](https://github.com/Urigo/accounter-fullstack/pull/3794) [`ffcbb95`](https://github.com/Urigo/accounter-fullstack/commit/ffcbb9576241d6c31f4db2461b1ec12ca85b8b94) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Contract-generated document descriptions now reflect the billing cycle: monthly contracts keep the
  billed-month label (`… - May 2026`), while annual contracts use the contract's start & end dates
  (`… January 15th, 2025 → January 14th, 2026`). Also parse `issueMonth` as local midnight to avoid an
  off-by-one-month shift in timezones west of UTC.

- [#3850](https://github.com/Urigo/accounter-fullstack/pull/3850) [`8d765c8`](https://github.com/Urigo/accounter-fullstack/commit/8d765c883a4457b2f22de5be0f95d0bd457d24f7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - **Conversion charges with multiple transactions per side**: conversion ledger generation no longer
  requires exactly two main transactions. A single conversion can now be split across two or more
  transactions on the base or quote side (for example two ILS credits against one USD debit).
  
  - Main transactions are grouped by sign; each side is validated to be single-currency and the two
    sides to differ in currency, with failures recorded as ledger errors instead of aborting
    generation.
  - Each side is aggregated into one representative entry (`aggregateConversionSideEntries`) that feeds
    the existing fee and exchange-revaluation calculations, so the classic two-transaction case is
    unchanged.

- [#3863](https://github.com/Urigo/accounter-fullstack/pull/3863) [`35b1125`](https://github.com/Urigo/accounter-fullstack/commit/35b112532514b1447d615826943d192ed8a0d19f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a "Pull Deel Documents" button to the user nav menu, next to "Add Balance Charge", that triggers
  the `fetchDeelDocuments` mutation on demand.
  
  Also improves the underlying Deel invoice fetch/matching logic:
  
  - Distinguishes newly-seen invoices from previously-fetched invoices that are still unmatched, so a
    later run can pick up a payment match for an invoice it already recorded (via a new
    `updateDeelInvoiceRecords` update path) instead of only ever inserting.
  - Reuses an already-matched charge for a given receipt when creating charges from payment
    breakdowns, avoiding duplicate charges for invoices that share a receipt.
  - Extends the Deel invoice schema/table with `billing_type` and `document_type`, and refines several
    payment-receipt and payment-breakdown Zod schemas to match the Deel API more closely.

- [#3873](https://github.com/Urigo/accounter-fullstack/pull/3873) [`246b1e4`](https://github.com/Urigo/accounter-fullstack/commit/246b1e4d41a6424c4b9f251ff0b8cf36c774ab30) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New helper function `isSelfIssuedSenderEvidence()`** in `email-ingestion-issuer.helper.ts`:
    Detects when an email's only determinable issuer is a known provider (Morning, Sumit) or the
    tenant's own forwarding address, indicating no external counterparty. Reuses existing
    `selectIssuerEmail()` logic to ensure consistency with issuer resolution.
  
  - **Self-issued binding in control resolver** (`email-ingestion-control.resolver.ts`): When
    `isSelfIssuedSenderEvidence()` returns true, the grant's `businessId` is set to the tenant's own
    ID instead of the recognized business. This signals to the ingest step that the issuer is the
    tenant itself. Also returns `null` for `businessEmailConfig` to spare the gateway needless
    document work (link-fetch, body→PDF conversion).
  
  - **Early short-circuit in ingest provider** (`email-ingestion-ingest.provider.ts`): After grant
    validation, checks if `grant.businessId === tenantId`. If true, returns `DUPLICATE` outcome with
    new `SELF_ISSUED` reason code, skipping all document processing (Cloudinary upload, OCR, dedup
    queries, insert queries). Runs before `prepareDocuments()` to avoid unnecessary work.
  
  - **New `IngestReasonCode.SELF_ISSUED`** constant in both `contracts.ts` files (server and gateway):
    Distinguishes self-issued skips from content re-deliveries in duplicate outcomes.
  
  - **Comprehensive test coverage**: Added test suites for the new helper function and ingest
    behavior, verifying that self-issued emails are detected correctly, grants are consumed, and no
    document work or database writes occur.

- [#3938](https://github.com/Urigo/accounter-fullstack/pull/3938) [`2a0c041`](https://github.com/Urigo/accounter-fullstack/commit/2a0c041b0dc6104039304598f932e7990e84c2c0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Automatically degrade a charge's accountant approval (`APPROVED` → `PENDING`) whenever its underlying
  data changes, so an already-approved charge is re-flagged for accountant review.
  
  A shared `degradeChargesAccountantApproval` helper (built on
  `AccountantApprovalProvider.degradeChargeAccountantApproval`) is now invoked from every
  charge-mutating operation:
  
  - **Documents** — upload / batch-upload / Google-Drive batch-upload / insert / update (former and
    new charge) / delete / charge-spread.
  - **Transactions** — `updateTransaction` and `updateTransactions`, degrading both the former and the
    new charge.
  - **Misc expenses** — insert / bulk-insert / update (former and new charge) / delete.
  - **Charges** — `updateCharge`, `batchUpdateCharges` and `mergeCharges`. Tag-only changes and
    explicit accountant-approval changes are intentionally excluded.
  - **Ledger** — `regenerateLedgerRecords`.
  - **Cron** — `mergeChargesByTransactionReference`.
  
  The helper de-duplicates ids and ignores empty / `EMPTY_UUID` values (degrading a non-approved
  charge is a no-op), and returns the freshly-degraded charges so mutations respond with the up-to-date
  `PENDING` status rather than a stale one.

- [#4377](https://github.com/Urigo/accounter-fullstack/pull/4377) [`48cd7a5`](https://github.com/Urigo/accounter-fullstack/commit/48cd7a53d08f028052072ac8af169198f93c2cc0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop the demo seed from pointing the RLS write target at a transaction's counterparty.
  
  The staging deploy failed on `yarn seed:staging-demo` with
  `new row violates row-level security policy for table "transactions"`, aborting the build on the
  first use-case. The fixture loader re-set `app.current_business_id` from `transaction.business_id`
  before each transaction insert, but `business_id` is the counterparty on the other side of the money
  movement (`us-supplier-acme-llc` in the fixture that failed), not the tenant that owns the row.
  `tenant_isolation` is `WITH CHECK (owner_id = get_current_business_id())`, so the context named one
  business while the row named another and every transaction whose counterparty is not its owner —
  which is every realistic transaction — was rejected. The sections before it (businesses, tax
  categories, accounts, charges) set the context from `owner_id` and so were unaffected.
  
  The transactions loop now pins the context to `transaction.owner_id || adminBusinessId`, and a
  failure to set it propagates instead of being swallowed by a `console.warn` — a broken context
  otherwise turns into a cascade of policy violations downstream that say nothing about the real
  cause. The documents loop, which set no context at all and inherited whatever the previous section
  left behind, pins its own owner the same way; it would have been the next section to fail. Both
  loops now treat a resolvable owner as a precondition and throw naming the offending row, rather than
  skipping the `set_config` and letting the row fail several statements later against the RLS or
  `NOT NULL` constraint on `owner_id`.
  
  This never reproduced locally or in CI because both connect as the `postgres` superuser, which
  bypasses RLS even under `FORCE ROW LEVEL SECURITY`. Deployed runs connect as a non-superuser and do
  not, so the seed path stays untested against the policies it has to satisfy.

- [#4209](https://github.com/Urigo/accounter-fullstack/pull/4209) [`34d4c12`](https://github.com/Urigo/accounter-fullstack/commit/34d4c126f017b92d02b56de4b473f3075baa1996) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Drop the charge row when deleting or unlinking its last document empties it. The server already
  deletes a charge that is left with no documents and no transactions, but it never told the client,
  which then refetched a charge that no longer exists and kept rendering a stale "shadow charge".
  `deleteDocument` now returns a `DeleteDocumentResult` (`success`, `chargeId`, `deletedChargeId`)
  instead of a bare `Boolean`, and `UpdateDocumentSuccessfulResult` carries a `deletedChargeId` for
  the unlink path. The charge expansion forwards that signal up to the charges table, which removes
  the charge instead of refetching it, and the edit-document drawer now closes after a successful
  delete or unlink.
  
  Also fixes a hang on that unlink path: the deferred `postUpdateActions` closure in `updateDocument`
  ended by calling itself, so unlinking a charge's last document never resolved and re-ran the charge
  deletion in a loop.

- [#3948](https://github.com/Urigo/accounter-fullstack/pull/3948) [`f933c8c`](https://github.com/Urigo/accounter-fullstack/commit/f933c8cdc8a9dc5378ebb24d332af11079835c1b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Pre-fill financial fields when switching an "other"/"unprocessed" document to a financial type in
  the edit-document modal.
  
  A document can be inserted carrying full financial data (date, amount, VAT, serial number,
  debtor/creditor, etc.) while still categorized as `OTHER`/`UNPROCESSED`. Previously, editing such a
  document and switching its type to a financial one (e.g. invoice) showed all extended attribute
  fields empty — the stored values only appeared after saving and reopening the modal, once the
  document re-resolved as a `FinancialDocument`.
  
  The financial fields were only exposed on the `FinancialDocument` GraphQL types, so the edit query
  could never fetch the already-stored values for `Unprocessed`/`OtherDocument`. These fields (`vat`,
  `serialNumber`, `date`, `amount`, `vatReportDateOverride`, `noVatAmount`, `allocationNumber`,
  `exchangeRateOverride`, `debtor`, `creditor`) are now exposed on the `Unprocessed` and
  `OtherDocument` types and fetched by the client, and the edit form reads its financial defaults from
  the document regardless of its current type — so switching to a financial type immediately
  pre-fills the stored values.

- [#4327](https://github.com/Urigo/accounter-fullstack/pull/4327) [`1245293`](https://github.com/Urigo/accounter-fullstack/commit/12452938a8578f27eb1c49cbe2da0150cd572c7f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the documents `unmatched` filter losing its outer correlation. In
  `getDocumentsByExtendedFilters`, the `NOT EXISTS` subquery compared `t.charge_id = charge_id`, where
  the unqualified column resolved to the subquery's own `transactions.charge_id` instead of the outer
  `documents.charge_id`. The predicate therefore collapsed to "no transaction anywhere has a non-null
  charge_id", so the filter returned no documents as soon as any transaction was matched to a charge.
  The comparison is now qualified as `t.charge_id = documents.charge_id`.

- [#4417](https://github.com/Urigo/accounter-fullstack/pull/4417) [`9cc40eb`](https://github.com/Urigo/accounter-fullstack/commit/9cc40eb6a247fd0d19bf17e22bb89439efba41b0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Resolve the server's remaining tsconfig path aliases natively and drop `tsc-alias`.
  
  `build` is now a single `tsc -p tsconfig.build.json` pass with no post-processing step. The four
  `@accounter/*` generator packages resolve through the workspace `node_modules` symlinks and their
  own `exports` instead of being co-compiled from source, so the server's tsc program no longer
  includes four already-built sibling packages.
  
  The emitted tree is now flat, mirroring `src`: the entry points move from
  `dist/server/src/index.js` and `dist/server/src/bootstrap-telemetry.js` to `dist/index.js` and
  `dist/bootstrap-telemetry.js`. Anything referencing the old layout (the package `main`, `start`,
  deploy or debug configuration) needs updating.
  
  Both `yarn workspace @accounter/server build` and the new `yarn workspace @accounter/server
  typecheck` now require the four generator packages to be built first, since they share the same
  module resolution. Every pipeline already orders this correctly; a hand-run build or typecheck in a
  fresh clone needs `yarn build:tools` first.
  
  `yarn dev` now also watches the four generators' `dist` directories, so rebuilding a generator
  restarts the server without touching a server file.

- [#4524](https://github.com/Urigo/accounter-fullstack/pull/4524) [`2a6438d`](https://github.com/Urigo/accounter-fullstack/commit/2a6438d5a6f1c4454900ee62d089409e188de91a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a pure `stampApprovals` helper that applies the dynamic report accountant-approval audit rules
  (carry an unchanged stamp forward, system-stamp an `APPROVED` leaf that returns to `PENDING` after
  its ledger fingerprint changed, user-stamp every other change, omit untouched `UNAPPROVED` leaves
  and drop entities that are not leaves of the submitted tree), plus `parseLeafApprovals` for reading
  stored `leaf_approvals` and the `LeafApprovals` type.

- [#4524](https://github.com/Urigo/accounter-fullstack/pull/4524) [`2a6438d`](https://github.com/Urigo/accounter-fullstack/commit/2a6438d5a6f1c4454900ee62d089409e188de91a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report snapshots now record accountant approvals and who saved them. `updateDynamicReportTemplate` and `captureDynamicReportBaseline` accept an optional `approvals` list on `DynamicReportSnapshotInput`, stamp each leaf against the previous comparable snapshot (same template, period and scope) inside the write transaction, and fill `created_by`. A save that omits `approvals` carries the previous snapshot's statuses forward (an `APPROVED` leaf whose fingerprint changed becomes a system-stamped `PENDING`), so a client that predates approvals cannot erase them. `insertDynamicReportTemplate` stores no approvals.

- [#4524](https://github.com/Urigo/accounter-fullstack/pull/4524) [`2a6438d`](https://github.com/Urigo/accounter-fullstack/commit/2a6438d5a6f1c4454900ee62d089409e188de91a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report snapshots now expose their leaf approvals: `DynamicReportSnapshot.approvals` returns
  each stamped status with its time, whether the system set it, and the display name of the user who
  set it (Auth0 name, else email, else invitation email; null for system stamps and for users who
  are no longer members of the business). Legacy snapshots return an empty list. Display names are
  resolved through a new batched `BusinessUsersProvider.getUserDisplayNamesLoader`.

- [#4534](https://github.com/Urigo/accounter-fullstack/pull/4534) [`c60f59a`](https://github.com/Urigo/accounter-fullstack/commit/c60f59a621f3ab39304a20ddd36778d91d5243e7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report approvals: final verification and cleanup. Types that were exported but used only
  inside their own module are now module-private: `IncomingLeafApproval` and `StampApprovalsParams`
  in the server's approval stamping helper, `ApprovalSnapshotLike` in the client's approval utils,
  and `BaselineScope` in the client's baseline utils. Behaviour is unchanged.

- [#4523](https://github.com/Urigo/accounter-fullstack/pull/4523) [`fd1c8bb`](https://github.com/Urigo/accounter-fullstack/commit/fd1c8bb51e0b326c4758e3f7ffb7ff3884b18a5a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The dynamic report's default diff baseline is now the newest snapshot saved for the period and owner
  on screen, not simply the newest snapshot. `DynamicReportSnapshotMeta` exposes `scopeOwnerId` so the
  client can make that match, and the baseline picker's "Last save" label marks the chosen snapshot
  instead of the first item in the list. When no snapshot matches, the newest one is still used and
  the diff stays suspended, as before.

- [#4520](https://github.com/Urigo/accounter-fullstack/pull/4520) [`97e373c`](https://github.com/Urigo/accounter-fullstack/commit/97e373c7af6508f6ff85d8a819456ab247ae5f4d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report snapshots get two new nullable jsonb columns, `leaf_fingerprints` and
  `leaf_approvals`, plus an index for finding the newest snapshot with the same template, period and
  scope. The server's snapshot insert now writes both columns. Every save passes `NULL` for now, so
  nothing changes yet for users.

- [#4521](https://github.com/Urigo/accounter-fullstack/pull/4521) [`cf8efc3`](https://github.com/Urigo/accounter-fullstack/commit/cf8efc30d3ddf3de3ff9ebec4bfd0545ef8176c5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report snapshots now store a ledger fingerprint next to every value they store: one per
  entity with ledger activity in the period, whether or not that entity is placed in the report.
  `DynamicReportSnapshotValueInput` now requires a `fingerprint`, which the client copies from each
  business sum's `ledgerFingerprint`; this is a breaking input change, and this client is its only
  caller. `DynamicReportSnapshotValue.fingerprint` returns the stored value, or null for snapshots
  saved before fingerprints existed.

- [#3836](https://github.com/Urigo/accounter-fullstack/pull/3836) [`059b638`](https://github.com/Urigo/accounter-fullstack/commit/059b638702116701a5a0062a7ac3a58a28eeb004) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Add `exemptDealer`, `optionalVAT`, `isReceiptEnough`, `isDocumentsOptional` and `isActive` to
    `BatchUpdateBusinessInput` in `financial-entities/typeDefs/businesses.graphql.ts`.
  - No resolver change is needed: these fields are already handled by the shared
    `updateSingleBusiness` helper (`helpers/update-business.helper.ts`), and
    `BatchUpdateBusinessInput` remains a strict structural subset of `UpdateBusinessInput`, so it is
    still passed straight through. `isActive` flows to the core financial-entity update via
    `hasFinancialEntitiesCoreProperties`; the rest map to the business row update. Tags and
    description were already supported through the existing `suggestions` input.

- [#4127](https://github.com/Urigo/accounter-fullstack/pull/4127) [`5bdeb5c`](https://github.com/Urigo/accounter-fullstack/commit/5bdeb5c61ef2ffc46d93e786cbd1afff0113c68d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix email-ingestion falsely marking forwarded supplier invoices as self-issued (SELF_ISSUED
  DUPLICATE) and silently dropping them.
  
  When a supplier (e.g. Aiven) emails a tenant's Accounts-Payable Google Group, the mailing list
  rewrites the quoted `From:` to the group's own forwarding address (`'Aiven Billing' via Account
  Payables <ap@…>`). The real issuer's address survived only as a body contact/footer `mailto:` link,
  which the issuer-candidate extractor did not harvest — so the only recognized address was the
  forwarder, hard-coded as a self-issuing provider. The email was bound to the tenant's own business
  and skipped at ingest as a `DUPLICATE` (`SELF_ISSUED`), inserting nothing.
  
  - **Gateway `mime-extractor.ts`**: harvest any body `mailto:` link (not only header-anchored
    `From:`/`Reply-To:`/`Sender:` addresses) as lower-priority issuer candidates, so a real issuer
    reachable only through a contact/footer link is still recovered for server-side recognition.
  - **Server `email-ingestion-control.resolver.ts`**: a positive *external* business recognition now
    wins over the single-address self-issued heuristic. When recognition identifies a real
    counterparty (any business other than the tenant), the documents are attributed to it and the
    self-issued check is skipped, so a supplier invoice routed through the tenant's own forwarding
    group is no longer misclassified.
  - **Server `email-ingestion-ingest.provider.ts`**: the self-issued / tenant-matched path now
    **QUARANTINEs** (recorded, visible, reprocessable) instead of silently returning `DUPLICATE` with
    nothing written, so a misclassification is never silent data loss. The `SELF_ISSUED` reason code
    now pairs with the `QUARANTINED` outcome.

- [#4428](https://github.com/Urigo/accounter-fullstack/pull/4428) [`c9119cc`](https://github.com/Urigo/accounter-fullstack/commit/c9119cc06488ae651c8098dabfdb8d57351ff071) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Survive a dead pooled DB connection in the email-ingestion control path, and report it as a 503 so
  the gateway retries.
  
  Two gaps left over from the [#4344](https://github.com/urigo/accounter-fullstack/issues/4344) remediation, both in the window between "the connection died" and
  "the inbound email is lost".
  
  **The alias lookup had no retry.** The module's tenant-scoped DB calls run through
  `withTenantContext`, which retries once on a connection-level failure. `resolveAlias` does not: it
  runs on the raw pool, deliberately, since it resolves an alias *to* a tenant and so cannot pin a
  tenant context it does not yet have. It was the one query in the module with no protection, and
  being the first call in the control path, the one most likely to meet a connection that died while
  idle. A new `withPoolReadRetry` now wraps it.
  
  This is narrower than it was in the original incident: the pool's `idleTimeoutMillis` is 10 s, so
  after a quiet period the pool is empty and the next request opens a fresh connection rather than
  inheriting a corpse. What remains is a connection dying *inside* its sub-10 s idle window — a
  database restart, a failover, an administrative kill — plus any deployment whose middlebox cutoff
  sits below the configured `POSTGRES_IDLE_TIMEOUT_MS`. Those fail fast (`57P01`, `ECONNRESET`), which
  is precisely when a retry helps; a connection dropped silently with no RST is not detected until TCP
  keepalive notices, long past the gateway's 3 s control timeout, and no retry here can help that.
  
  **A dead connection reported itself as a non-retryable HTTP 200.** Yoga answers a GraphQL error with
  200, and the gateway's `isRetryable` declines a `ClientError` whose status is 200 — neither `>= 500`
  nor one of 408/425/429. So control failed after a single attempt and the widened
  `CONTROL_MAX_RETRIES` budget never engaged, for exactly the transient failure it was widened for.
  The control resolver now sets `extensions.http.status = 503` when the cause is connection-level,
  which yoga translates into a 503 and the gateway retries across its full budget. Retrying control is
  safe: it has no side effect before `issueGrant`, which is the last step and is not reached when this
  throws.
  
  A rejected statement (constraint, RLS, syntax) is deliberately excluded from both mechanisms. It is
  a real answer that will fail identically on every attempt, so it is neither retried locally nor
  escalated to a 503 for the gateway to spend its budget on.

- [#4124](https://github.com/Urigo/accounter-fullstack/pull/4124) [`3f3c0bd`](https://github.com/Urigo/accounter-fullstack/commit/3f3c0bd2b29e6e7beaf370a41eb54cd87e5f10c0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix v2 email ingestion stranding emails on a failed document upload. The server consumed the
  single-use grant in its own committed transaction before the fallible, non-transactional document
  preparation (Cloudinary upload, OCR), so any failure there left the grant burned with **nothing**
  persisted — no document, no charge, no quarantine, no idempotency record — and every retry then hit
  the already-consumed grant (`GRANT_INVALID` → `REJECTED`). The underlying error was also swallowed
  by the ingest resolver, making the failure invisible server-side.
  
  Now the server validates the grant read-only up front, prepares documents while the grant is still
  intact, and consumes the grant **atomically inside the write transaction**, so a failure rolls the
  consume back and the email stays retryable. A Cloudinary/prep failure is turned into a new
  `UPLOAD_FAILED` quarantine (recorded and reprocessable) instead of throwing raw, while unexpected
  errors still surface with the grant unconsumed. The ingest resolver now logs the real cause (keyed
  by `correlationId`) rather than returning a bare `CommonError`.

- [#4184](https://github.com/Urigo/accounter-fullstack/pull/4184) [`d6fa2d0`](https://github.com/Urigo/accounter-fullstack/commit/d6fa2d002226930e0bbd20fd3fced9543c03455a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Classify incoming email as `DIRECT` / `RELAYED` / `FORWARDED` / `SELF_ISSUED` before recognizing an
  issuer, so **manually forwarded** supplier invoices stop being withheld as self-issued and
  **self-issued** copies are detected for every tenant rather than one hard-coded one.
  
  Issuer recognition was sound for mail sent straight to the tenant, but collapsed on two shapes that
  dominate real inboxes. A hand forward rewrites `From` to the forwarder, drops the original
  `Reply-To`, and sets no `X-Original-*`; when the quoted headers are themselves a mailing-list rewrite
  (`'No Reply - Mailchimp' via Account Payables <ap@…>`), *every* recoverable address belongs to the
  tenant — so recognition matched the tenant's own business and ingest withheld the document. A
  forwarded Mailchimp invoice was indistinguishable from a genuine self-issued one. Separately,
  self-issued detection fired only because `INVOICE_ISSUING_PROVIDER_EMAILS` hard-coded one specific
  tenant's forwarding group (`ap@the-guild.dev`); no other tenant had any detection at all.
  
  - **Server `email-ingestion-classify.helper.ts`** (new, replaces `email-ingestion-issuer.helper.ts`):
    a single `classifyEmail(evidence, tenantContext)` returning `{ kind, issuerCandidates, forwarder,
    issuerNameHint }`, absorbing `selectIssuerEmail` / `selectIssuerCandidates` /
    `isSelfIssuedSenderEvidence` and the branching that lived in the control resolver. Kind is decided
    first-match-wins, with "a quoted forward block exists" outranking "arrived via an invoice
    platform": a person deliberately forwarding into the ingest alias signals intent to ingest, whereas
    self-issued confirmations always arrive by automatic relay, never by hand. Issuer candidates are
    tiered (innermost quoted `From` → `Reply-To` → `X-Original-From` → `From` → body `mailto:`, with
    invoice-platform addresses held back to last), and the tenant's own addresses, its mailing-list
    addresses and the forwarder are excluded at every tier. `issuerNameHint` carries the sender's
    display name for the case where a list rewrite leaves no usable address at all — the only signal
    the name-based matcher and OCR can work from.
  - **Server `EmailIngestionControlProvider.loadTenantMailContext`** (60 s TTL cache): derives the
    tenant's own addresses from its active ingest aliases plus the emails on its **own** business row —
    deliberately `b.id = tenant`, not `b.owner_id = tenant`, since the latter is every counterparty in
    the workspace and would exclude every supplier from recognition. Colleagues registered nowhere are
    covered by new optional `suggestion_data.emailIngestion` config (`ownDomains`,
    `extraPlatformSenders`), a schema-only addition with no DDL.
  - **Server: self-issued mail is now `IngestOutcome.IGNORED`, not `QUARANTINED`.** It is still
    recorded and reprocessable, but routine self-issued copies no longer fill the operator triage
    queue. The signal is the new `email_ingestion_grants.classification` column bound at control time,
    replacing the `business_id = owner_id` inference that conflated the two cases in the first place;
    grants issued before the column fall back to that comparison.
  - **Gateway `forwarded.ts`** (new): structural parsing of quoted `---------- Forwarded message
    ---------` blocks across both the text and HTML parts. Forwards nest, and the block nearest the
    original sender is the innermost one — ordering the previous flat address scrape could not express.
    The extractor now ships `fromDisplayName`, `originalSender`, `listId`, `listAddresses` and
    `forwardedBlocks` as additive sender evidence; the gateway still holds no tenant knowledge.
  - **Gateway `treatment.ts`**: a `SELF_ISSUED` email produces no documents at all, skipping a Chromium
    render per message and — more importantly — never fetching whatever sits behind its links.
  - Two parsing defects fixed along the way: `addressParser` strips `(via Paddle.com)` as an RFC 5322
    comment, so quoted display names are now sliced rather than parsed; and `headerValue` returned the
    first match, letting `X-Original-From` shadow `X-Original-Sender` — the most reliable "arrived via
    an invoice platform" signal. They are separate evidence fields now.
  
  **Deploy the server before the gateway.** GraphQL rejects unknown fields on input objects at
  validation, so a gateway sending the new `SenderEvidenceInput` fields to an un-upgraded server gets
  an error that `server-client` maps to `TRANSIENT_UPSTREAM` and retries — stalling all inbound mail.
  The reverse is safe: an upgraded server receiving old evidence degrades to header-only
  classification. `ap@the-guild.dev` remains in the global invoice-platform list so behavior is
  unchanged until that tenant's `emailIngestion.ownDomains` config is populated and verified in
  production; remove it then.
  
  Forward-only: emails already quarantined as `SELF_ISSUED` are not reclassified.

- [#4129](https://github.com/Urigo/accounter-fullstack/pull/4129) [`d140951`](https://github.com/Urigo/accounter-fullstack/commit/d140951209c69661324fb0e5ddcc7f6aac847680) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix `UPLOAD_FAILED` quarantine (`Missing businessId in AuthContext`) when ingesting a recognized
  foreign supplier invoice through the email-ingestion gateway.
  
  The gateway ingest runs under a `gateway_control_plane` context with no auth session, so it
  deliberately uses `withTenantContext` (raw pool + pinned RLS) instead of `TenantAwareDBClient`. But
  the shared `getDocumentFromUrlsAndOcrData` helper's foreign-counterparty VAT-0 fallback reached into
  the auth-coupled `BusinessesProvider` / `AdminContextProvider` loaders, whose `TenantAwareDBClient`
  throws `Missing businessId in AuthContext` in that context. The throw became a
  `DocumentPreparationError` → `UPLOAD_FAILED` quarantine, so any recognized **foreign** supplier
  invoice (VAT null) forwarded through the gateway was quarantined instead of inserted.
  
  - `getDocumentFromUrlsAndOcrData` now accepts an optional `vatFallbackContext`
    (`{ counterpartyCountry, adminLocality }`); when provided it drives the VAT-0 fallback instead of
    the auth-coupled loaders. The legacy path (no argument) is unchanged.
  - `EmailIngestionIngestProvider.prepareDocuments` resolves the counterparty country and the tenant's
    admin locality via the raw pool under the tenant's RLS context (alongside the existing hash-dedup
    read) and passes them in — so the control-plane ingest never touches the auth-coupled providers.

- [#4354](https://github.com/Urigo/accounter-fullstack/pull/4354) [`351c8c1`](https://github.com/Urigo/accounter-fullstack/commit/351c8c1455ad7307e02ebf10fe3aef219ae02653) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Survive a pooled DB connection that died while idle, instead of failing the first request after a
  quiet period.
  
  Over two days the email-ingestion gateway's `requestIngestControl` call failed five times, and every
  failure was the first request a freshly started gateway process made — roughly 1 in 3 cold starts,
  never twice in a row. The gateway's own timings prove the server *answered* rather than refusing the
  connection, and DB queries confirmed the resolver threw between `resolveAlias` and `issueGrant`.
  Every step in that window goes through `withTenantContext`.
  
  That is the signature of a pooled connection killed by the database or a network middlebox while it
  sat idle: it stays in the pool, the next checkout hands it out, the first query fails immediately
  (`Connection terminated unexpectedly` / `ECONNRESET`), `pg` discards it, and everything afterwards
  works.
  
  Two mitigations:
  
  - The pool's `idleTimeoutMillis` is now set explicitly and configurable via
    `POSTGRES_IDLE_TIMEOUT_MS` (default 10 s, which is pg's own default — now pinned so it cannot
    drift above a DB or middlebox idle cutoff).
  - `withTenantContext` retries once on a fresh connection when it is handed a dead one. The retry is
    narrow by construction: only a connection-level failure (a statement error such as a constraint
    violation is never replayed), never once `COMMIT` is in flight (the transaction's outcome is
    unknown there, so it is re-thrown as `UnknownCommitOutcomeError`), and only once. A broken
    connection is now released *with* its error so the pool destroys it rather than handing it to the
    next caller.
  
  Independently, the control resolver's catch-all now logs before rethrowing. A server-side exception
  there previously produced no server-side log line at all and only a generic message on the wire,
  which is why this had to be inferred from client-side timing in the first place. This matches what
  the ingest resolver already does.
  
  This is not specific to email ingestion — the same stale connection would fail the first
  user-facing request after any idle period, just less visibly.

- [#4175](https://github.com/Urigo/accounter-fullstack/pull/4175) [`3014b9c`](https://github.com/Urigo/accounter-fullstack/commit/3014b9cbc95f22e7e88bf818f93abfe38d65ba9f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Recognize the issuing business from the **document itself** when ingesting email documents, so
  invoices that arrive through an aggregator/forwarder no longer land with an empty creditor/debtor.
  
  Recognition on the ingest path was sender-address-only: `recognizeBusinessFromEvidence` looks the
  sender up in `businesses.suggestion_data->'emails'` and pins the result into the grant. When mail
  arrives via an aggregator (e.g. `sync@wellybox.com`) nothing matches, and the OCR name/VAT matcher
  that should have covered it was silently inert — `getOcrData` loads its business list through the
  auth-coupled `BusinessesProvider` / `AdminContextProvider`, whose `TenantAwareDBClient` throws
  `Missing businessId in AuthContext` under the gateway control-plane context, and both fetchers
  swallowed the error into an empty list. With no businesses, `matchBusiness` bails immediately and the
  LLM match fallback is gated off, so `suggestedIssuer` was always null. `resolveOwnerSideFromUuids` —
  which turns those matches into `counterpartyId` / `isOwnerIssuer` — was also only ever called from
  the manual-upload path. Net effect: the issuer's legal name was extracted correctly and stored in the
  document's `remarks`, then discarded, even when a business with exactly that name existed.
  
  - `getOcrData` accepts an optional `matchContext` (`{ businesses, owner }`) that bypasses the
    auth-coupled loaders, mirroring the existing `vatFallbackContext` escape hatch. Callers that omit
    it (manual upload) are unchanged.
  - `EmailIngestionIngestProvider.prepareDocuments` loads the tenant's businesses and locality via the
    raw pool under the tenant's RLS context (alongside the existing hash-dedup read), passes them to
    the matcher, then applies `resolveOwnerSideFromUuids`. The grant's email-matched business stays
    authoritative and the OCR match only fills the gap; a disagreement between the two is logged. The
    counterparty country for the VAT-0 fallback now comes off that same list against the final
    counterparty, replacing a separate query.
  - `isOwnerIssuer` can now be set on this path, so an OCR-identified owner-issued document gets
    `creditor = tenant, debtor = counterparty` instead of the previous unconditional orientation.
  - The failed business/owner loads are now logged instead of being swallowed silently.
  - `resolveOwnerSideFromUuids` no longer lets the owner become its own counterparty. An OCR result
    naming the owner on both sides used to be written into `counterpartyId`, collapsing both document
    sides onto the owner (`creditor === debtor`); such a contradictory match is now treated as carrying
    no side information, so it can't invert an already-resolved counterparty either. This also fixes
    the manual-upload path, which shared the helper.
  
  Forward-only: documents already inserted with a null creditor are not backfilled.

- [#4356](https://github.com/Urigo/accounter-fullstack/pull/4356) [`129a4cd`](https://github.com/Urigo/accounter-fullstack/commit/129a4cd229d3b39ad28ee21f27bcaf86ace3b480) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Split `UPSTREAM_ERROR` out of `TRANSIENT_UPSTREAM`, and widen the control retry budget.
  
  **The reason code was a catch-all.** `classifyFinalError` bucketed everything that was not a timeout
  into `TRANSIENT_UPSTREAM`, so one code covered connection refused, DNS failure, TLS failure, any
  5xx, any 4xx, every GraphQL error the server returned, and an empty response body. Two of those are
  not transient at all: an HTTP 200 carrying a GraphQL `errors[]` array (how a server-side exception
  surfaces through yoga) and a 4xx such as a misconfigured `GATEWAY_CP_TOKEN`. Both were reported as a
  passing cloud, and an operator reading `TRANSIENT_UPSTREAM` would reasonably assume they would fix
  themselves. In the incident behind [#4344](https://github.com/urigo/accounter-fullstack/issues/4344) the same signature recurred five times in two days and the
  label actively slowed diagnosis.
  
  `UPSTREAM_ERROR` now covers "the server answered and said no". `TRANSIENT_UPSTREAM` keeps the
  transport failures and 5xx — a 5xx is the server failing rather than refusing, and is expected to
  clear. `TIMEOUT` is unchanged. Added to both `contracts.ts` files with the parity tests updated
  together, per the package convention.
  
  `isRetryable` also stops keying purely on `status >= 500`: 408/425/429 are explicit "come back
  later" statuses and are now retried, while every other 4xx stays terminal.
  
  **The control retry budget was ~0.3 s.** `CONTROL_MAX_RETRIES = 2` with a 100 ms base gave backoff
  of 100 ms then 200 ms — a 300 ms total sleep sitting under a 3000 ms per-attempt timeout, orders of
  magnitude tighter than the timeout it guarded. Control is explicitly side-effect-free before
  `issueGrant`, so that headroom was going unused.
  
  Max retries is now 4 with a 250 ms base (250/500/1000/2000 ms), plus 25 % additive jitter so a burst
  of arrivals — the logs show 6 webhooks within 2 s — does not retry in lockstep. The jitter source is
  injectable, so backoff stays deterministic under test.
  
  Ingest is deliberately untouched: `INGEST_MAX_RETRIES = 1` with `retryOnTimeout = false` is correct,
  since the grant is single-use and a retry burns it.
  
  Also routes a null `data` (a 200 whose body does not match the contract) into `UPSTREAM_ERROR`
  rather than letting a `TypeError` fall through and be classified as a transport failure.

- [#3809](https://github.com/Urigo/accounter-fullstack/pull/3809) [`533a7ec`](https://github.com/Urigo/accounter-fullstack/commit/533a7ec00bcbb722759531b3b607ad5a5c109c47) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Recognize the issuing business for **manually forwarded** invoice emails. The real issuer address
  often survives only inside the quoted "Forwarded message" header block (e.g. the original
  `Reply-To`), which the gateway previously ignored. The gateway now also recovers
  `From`/`Reply-To`/`Sender` addresses from forwarded-header blocks, and the server tries every
  candidate (case-insensitively) until one matches a business — so a forwarded Cloudflare invoice is
  attributed to the right business and its email-processing config (e.g. "ignore the body") is applied
  instead of falling back to default treatment.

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

- [#4330](https://github.com/Urigo/accounter-fullstack/pull/4330) [`a00e480`](https://github.com/Urigo/accounter-fullstack/commit/a00e48011ad0221e6874984cad4109604ad00331) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a GIN trigram index on `accounter_schema.financial_entities.name`.
  
  The charge free-text filter matches counterparty names with a leading-wildcard `ILIKE '%…%'` in six
  branches of the `search_matches` / `excluded_matches` CTEs. The only index on that column was a
  plain btree (`financial_entities_name_index`), which cannot serve `'%…%'` patterns, so every one of
  those branches fell back to a sequential scan of `financial_entities` — the one hot search column
  the original `pg_trgm` work missed.
  
  The new `idx_financial_entities_name_trgm` is built with `CREATE INDEX CONCURRENTLY`, so it does not
  lock `financial_entities` against writes while it builds. The existing btree is kept: it still
  serves equality, prefix and ordering lookups. Query behaviour is unchanged — this is a pure index
  addition.

- [#3778](https://github.com/Urigo/accounter-fullstack/pull/3778) [`02dc27e`](https://github.com/Urigo/accounter-fullstack/commit/02dc27e172538c66f4f9af228ea2d419d0e81141) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix false `GRANT_INVALID` rejections in v2 email ingestion. A slow Cloudinary upload could make the
  gateway's ingest call time out and retry after the server had already consumed the single-use grant,
  so the retry was rejected even though the first attempt had succeeded. The server now performs an
  early idempotency check before consuming the grant (returning `DUPLICATE` on retry), the gateway no
  longer retries ingest on timeout, and the ingest timeout was raised from 10s to 30s.

- [#4548](https://github.com/Urigo/accounter-fullstack/pull/4548) [`4a7eef4`](https://github.com/Urigo/accounter-fullstack/commit/4a7eef40fc3b2f30660b605769fb981fee4f4ce9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix empty date, description and amount in the scraper app's "New transactions" list for inserted
  Isracard/Amex abroad transactions. The upload summary now falls back to the `*_outbound` columns
  (date, supplier name, payment sum) that abroad rows populate instead of the domestic ones.

- [#4326](https://github.com/Urigo/accounter-fullstack/pull/4326) [`ece25fc`](https://github.com/Urigo/accounter-fullstack/commit/ece25fc08af38aaa8318852ddcc57e74b0286cca) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix opening balances in the yearly ledger report missing every credit-side entity-2 amount.
  
  `getLedgerBalanceToDate` unions the four entity slots of a ledger record into one
  `(entity_id, amount, invoice_date)` stream and sums it. Two of the four branches were byte-identical
  — `credit_entity1, credit_local_amount1, invoice_date` appeared twice — so `credit_entity2` /
  `credit_local_amount2` was never read at all, while both debit slots were. Any record crediting a
  second entity (the common shape for a split credit) contributed nothing for that entity, and the
  opening balance `yearlyLedgerReport` carries into the year was silently wrong for it. The duplicated
  branch did not double-count, because `UNION` deduplicated it against its twin.
  
  The second branch now selects `credit_entity2, credit_local_amount2`, and all three set operations
  are `UNION ALL`. `UNION` deduplicates across the whole stream, not just the accidental duplicate:
  two genuine movements that happen to share an entity, a local amount and an invoice date — the same
  fee posted twice in a day, two identical monthly lines — collapsed into one, understating the
  balance. `UNION ALL` keeps every row, which is what a sum over ledger sides needs.

- [#3762](https://github.com/Urigo/accounter-fullstack/pull/3762) [`50ca939`](https://github.com/Urigo/accounter-fullstack/commit/50ca939661d9eb5b31e134c54d12015e524fac1c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Email ingestion: set a descriptive charge description matching the legacy gmail-listener —
  `Email documents: <subject> (from: <sender>, <date>)` — instead of the bare
  `email-ingestion: <messageId>`. The email subject, sender, and received date are threaded through
  `IngestEmailInput` (new optional `subject`/`sender`/`receivedAt` fields) → the `ingestEmail`
  resolver → `EmailIngestionIngestProvider`, with graceful fallback to the message id when any field
  is missing. The received date is formatted in UTC so the same email produces a stable description
  across dev/CI/prod.

- [#4334](https://github.com/Urigo/accounter-fullstack/pull/4334) [`143a1a7`](https://github.com/Urigo/accounter-fullstack/commit/143a1a7439c9ce938bae6042fa28e8828bb804ca) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the local-DB guard breaking deploys: check on connect, not on import.
  
  `test-db-config.ts` asserted at module scope, but it also exports `qualifyTable`, a pure
  string helper. `scripts/seed-demo-data.ts` reaches that helper transitively
  (seed-demo-data -> fixture-loader -> test-db-config), so importing a string function aborted
  a staging deploy with `Refusing to run the test harness against a non-local database` while
  seeding. Importing a utility is not evidence that anyone is about to run tests; connecting
  is.
  
  The assert is now an exported `assertTestDatabaseIsLocal()` called from the two places that
  actually open a connection — `connectTestDb()` and `runMigrationsIfNeeded()` — so protection
  for the test harness is unchanged while importing the module is always safe.
  
  Also switches `scripts/seed-demo-data.ts` from refuse to warn. That script runs inside the
  staging deploy's build command against a deployed database, so a deployed target is its
  intended use. Requiring an opt-in variable there means every new staging or preview
  environment fails its first deploy on a safety check. The protection against seeding the
  wrong database remains the `ALLOW_DEMO_SEED` gate plus a visible target in the build log.
  
  The principle: refuse where a deployed database is never legitimate (tests, `seed:production`);
  warn where it is (`migration:run`, `seed:staging-demo`, both of which run during deploys).

- [#4333](https://github.com/Urigo/accounter-fullstack/pull/4333) [`fccceaa`](https://github.com/Urigo/accounter-fullstack/commit/fccceaa59a0fcced200e6e2da379092d98b0dadf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Refuse to run dev tooling against a non-local database by default.
  
  The repo root `.env` is shared by codegen, migrations, seeds and every DB-backed test, so a
  command that looks local is only as local as that file currently is — and it has historically
  defaulted to a deployed host. `scripts/vitest-global-setup.ts` runs before *every* vitest
  project (`--project unit` included) and writes reference data, and
  `packages/migrations/src/__tests__/rls-all-tables.test.ts` issues `CREATE DATABASE` and runs
  every migration into it.
  
  New `packages/migrations/src/local-db-guard.ts` centralises the check. The test harness
  (`test-db-config.ts`, which every DB-backed helper builds its pool from), the vitest global
  setup, the RLS suite and both seed scripts now **refuse** a non-local host unless
  `ALLOW_REMOTE_DB=1` is set for that command. `migration:run` **warns** loudly instead of
  failing, because production deploys may apply migrations during the build and that path is
  unconfirmed; set `ENFORCE_LOCAL_DB=1` to make it strict locally.

- [#3896](https://github.com/Urigo/accounter-fullstack/pull/3896) [`36f8d49`](https://github.com/Urigo/accounter-fullstack/commit/36f8d49c1fff95afea466a23b33eba7c0db004a8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Server**: `recordsByFinancialEntityIdAndSortCodeValidations`
    (`packages/server/src/modules/reports/helpers/misc.helper.ts`) now collects the contributing
    ledger records (deduplicated by record ID) alongside the per-entity amount aggregation.
  - **GraphQL schema**: `ReportCommentarySubRecord` gains a `ledgerRecords: [LedgerRecord!]!` field,
    so the details are delegated to the client. This applies to both the Profit & Loss and Tax
    reports, which share these commentary types.

- [#3812](https://github.com/Urigo/accounter-fullstack/pull/3812) [`c8d5560`](https://github.com/Urigo/accounter-fullstack/commit/c8d5560b0210d4a0095a4254db406f9d402a8e4b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **A1 — `sortCode: Int`**: new field on `LtdFinancialEntity`. The value already rides on the joined
    `financial_entities` row (`sort_code`), so the resolver is a direct mapping.
  - **A2 — `taxCategory` returns `null` when unmatched**: the field is nullable, but the resolver
    previously threw a `GraphQLError` when a business had no tax category match. The management screen
    lists every business (including uncategorized, auto-generated ones), so one missing match would
    fail the whole query. Now returns `null`.
  - **A3 — `isClient: Boolean!` and `isAdmin: Boolean!`**: simple boolean columns for the client and
    admin/owner extension tags, reusing the loaders that already back `clientInfo`
    (`ClientsProvider.getClientByIdLoader`) and `adminInfo`
    (`AdminBusinessesProvider.getAdminBusinessByIdLoader`).
  
  - **B1 — `BusinessUsageProvider`**: new `@Injectable()` provider
    (`providers/businesses-usage.provider.ts`) exposing
    `getUsageByBusinessIds(ids): Map<id, { transactions, documents, miscExpenses, ledgerRecords }>`.
    One grouped count query per source. For sources where a business can appear in more than one
    column, each id-bearing column is projected into a common `business_id` via `UNION ALL` before
    grouping, so counts attribute to the correct id (a single `OR … GROUP BY business_id` would not):
    - `transactions` → `business_id`
    - `documents` → `debtor_id` ∪ `creditor_id`
    - `misc_expenses` → `debtor_id` ∪ `creditor_id`
    - `ledger_records` → `debit_entity1/2` ∪ `credit_entity1/2`
  
    Every requested id defaults to zero so unused businesses are represented. Column names confirmed
    against the `replaceBusiness` merge query and the misc-expenses provider.
  
  - **B2 — `businessesUsage` query**: new typeDef + resolver returning `[BusinessUsage!]!`, wired into
    the financial-entities module (typeDef, resolver, provider registration, pgtyped types re-export).
  
  ```graphql
  type BusinessUsage {
    businessId: UUID!
    totalTransactions: Int!
    totalDocuments: Int!
    totalMiscExpenses: Int!
    totalLedgerRecords: Int!
  }
  extend type Query {
    businessesUsage(ids: [UUID!]!): [BusinessUsage!]! @requiresAuth
  }
  ```
  
  - **C1 — `deleteBusiness` mutation**: exposes `deleteBusiness(businessId: UUID!): Boolean!`
    (`@requiresAuth`, `@requiresAnyRole(["business_owner", "accountant"])`) wrapping the existing
    `BusinessesOperationProvider.deleteBusinessById`. That provider already validates the business is
    not an employee / pension-or-training fund / business-trip attendee / dividends receiver (throwing
    per case) and cleans up its dependent rows (unbalanced-ledger businesses, balance-cancellation,
    green-invoice client, tax-category match) before deleting the `businesses` row.
  
    The resolver returns `true` on success; the provider's guard errors propagate as
    GraphQL errors with their original messages. No new guards are added — the provider
    is the hard backstop, and the screen disables delete when usage > 0 (Phase I).
  
  - **D1 — extract `updateSingleBusiness` helper** (refactor, no schema change): the per-business body
    of the `updateBusiness` mutation (core financial-entity fields, business fields, suggestions,
    tax-category match, green-invoice sync) moves into `helpers/update-business.helper.ts`. It returns
    the refreshed business and throws on failure. The `updateBusiness` resolver now wraps the helper
    and maps thrown errors to `CommonError`, preserving observable behavior (the success path is
    byte-for-byte the same; failures keep the `Failed to update business ID="…": …` format).
  
  - **D2 — `batchUpdateBusinesses` mutation**:
  
    ```graphql
    input BatchUpdateBusinessInput {
      country: CountryCode
      city: String
      zipCode: String
      sortCode: Int
      taxCategory: UUID
      irsCode: Int
      pcn874RecordType: Pcn874RecordType
      suggestions: SuggestionsInput
    }
    extend type Mutation {
      batchUpdateBusinesses(businessIds: [UUID!]!, fields: BatchUpdateBusinessInput!): [Business!]!
        @requiresAuth
        @requiresAnyRole(roles: ["business_owner", "accountant"])
    }
    ```
  
    The input is the subset of fields safe to apply to many businesses at once (locality,
    categorization, suggestions). The resolver resolves the owner from the admin context and applies
    `updateSingleBusiness` to each id, returning the updated businesses; a failure on any id rejects
    the whole mutation. `BatchUpdateBusinessInput` is a strict structural subset of
    `UpdateBusinessInput`, so it is passed straight to the shared helper.

- [#4081](https://github.com/Urigo/accounter-fullstack/pull/4081) [`f899b37`](https://github.com/Urigo/accounter-fullstack/commit/f899b37a1561ef168398d122f214d9802178707d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Coherent owner/business scoping for the MCP connector.
  
  The connector handled multi-business ownership three inconsistent ways and never forwarded the
  caller's business scope upstream, so scope-less queries could not be narrowed at all and results were
  not attributable to a business.
  
  **Server** — expose `Tag.ownerId` (`UUID!`), backed by a migration that appends `owner_id` to the
  `accounter_schema.extended_tags` view.
  
  **MCP server**
  
  - Forward the resolved read scope upstream as `x-business-scope` on every tool call, so RLS on the
    Accounter server is the enforcement point. The upstream context is built once where the scope is
    known, so a tool handler cannot omit it. The membership bootstrap (`myMemberships`) is deliberately
    never scoped — it is the query that discovers the scope.
  - Fix charges scoping: filter by `byOwners` (the owner predicate) instead of `byBusinesses` (the
    counterparty predicate, from which upstream removes the owner), which had been returning only
    inter-company charges. The balance report now uses the requested `businessId` rather than the first
    id in scope.
  - Add `accounter_list_businesses`, a read-only discovery tool listing the caller's businesses and
    role in each. Registered first so it leads `tools/list`; the internal `accounter_smoke_ping` is no
    longer advertised, though it remains dispatchable.
  - Uniform scoping contract: every business-scoped tool takes the same optional `businessIds`, rows
    carry `ownerId` (charges also `ownerName`), and responses echo the effective `scope.businessIds`.
    Out-of-scope ids are rejected rather than silently dropped.
  - Extend GraphQL codegen document discovery to `src/upstream/*.ts`, so the membership query is
    validated against the schema like the tool queries.

- [#4107](https://github.com/Urigo/accounter-fullstack/pull/4107) [`c8e336f`](https://github.com/Urigo/accounter-fullstack/commit/c8e336fa5f1d7e5b79c697983e9d772a135b40dc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Export MCP server traces to OpenTelemetry (Grafana Tempo) and link them with the backend.
  
  The MCP server's tracing was previously a dependency-free stub. It now emits real OpenTelemetry
  spans over OTLP/HTTP to the same Grafana Tempo backend as the main server, using the same `OTEL_*`
  configuration (disabled by default; enable with `OTEL_ENABLED=1` and an
  `OTEL_EXPORTER_OTLP_ENDPOINT`). Spans come from Node auto-instrumentation (incoming `POST /mcp`, and
  the outbound `fetch` to the upstream GraphQL API) plus the existing `withSpan` units of work
  (`auth:verify`, `tool:<name>`, `upstream:graphql`), each tagged with an `accounter.correlation_id`
  attribute.
  
  MCP and backend traces are linked two ways: the outbound `fetch` propagates the W3C `traceparent`
  header, so the Accounter server continues the same distributed trace; and a new `correlationIdPlugin`
  on the server records an inbound `X-Correlation-Id` as the `accounter.correlation_id` span
  attribute, so both services' traces are searchable by the same business-level id in Grafana.

- [#4236](https://github.com/Urigo/accounter-fullstack/pull/4236) [`e31e806`](https://github.com/Urigo/accounter-fullstack/commit/e31e8066144076c5cbc73cba757156ecbb3d1b22) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Upload documents by URL, so the bytes stop travelling through the model.
  
  Inline base64 made the *model* the transport for every uploaded document, and that is the wrong
  place for a financial record to pass through: base64 has no redundancy, so a single mis-emitted
  character corrupts the file, and a 277KB PDF costs on the order of 100k output tokens before any
  server-side limit is even consulted. In practice the tool could only carry files small enough to be
  uninteresting.
  
  **Server: `batchUploadDocumentsFromUrls(urls, chargeId, isSensitive)`.** The server fetches each URL
  and hands the result to the existing `getDocumentFromFile`, so Cloudinary upload, OCR, hashing, and
  charge attachment are unchanged. Results are positional — one entry per input URL — so a partial
  failure names the URL that failed instead of sinking the batch.
  
  A server that fetches caller-supplied URLs is an SSRF primitive unless it is guarded, so
  `fetch-remote-document.helper.ts` refuses loopback, private, link-local (including the cloud metadata
  address), and carrier-grade-NAT ranges, plus `localhost`/`.local` by name and any non-http scheme.
  Redirects are followed **manually** and re-validated at every hop: checking only the submitted URL is
  the classic way this guard is bypassed, since the redirect target is attacker-controlled too. Bytes,
  redirects, and wall-clock time are all capped. The content type is taken from the *response*, never
  from the URL's extension — a `.pdf` link that answers with `text/html` is a login page, and storing
  it would file a web page as a financial record.
  
  Google Drive share links are routed through `GoogleDriveProvider`, which gains `isFileUrl` and
  `fetchFileFromUrl`. This is not optional politeness: `/file/d/<id>/view` returns an HTML page rather
  than the file, so a plain fetch would store the page. Going through the Drive API also reads files
  shared to the account rather than only public ones.
  
  **MCP: `documentUrls` on `accounter_upload_documents`.** Exactly one of `documentUrls` or
  `documents` per call, enforced by a schema refinement so the model gets one clear message rather than
  a pair of "no variant matched" branches. The URL branch has no size cap — the inline caps exist
  solely because base64 rides in the model's output, which a URL does not. The tool description now
  names URLs as the preferred path and inline base64 as the small-content fallback, and the over-size
  error points at `documentUrls` instead of merely reporting a number, so the model's next move is a
  link rather than a re-encoded, degraded copy of the receipt. The audit line records only
  `documentUrlsCount`, never the URLs themselves, which can carry access tokens.

- [#4174](https://github.com/Urigo/accounter-fullstack/pull/4174) [`a83bc37`](https://github.com/Urigo/accounter-fullstack/commit/a83bc3762a592c9cddb2976598f9c4541a88c8d9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add filters to the Missing Info Charges screen.
  
  The screen previously listed every charge with missing required info and offered no way to narrow
  it. It now has the same `ChargeFilter` set as All Charges — owners, financial entities, tags,
  income/expense, charge types, business trips, sorting, accountant status, free text and the
  missing-information switches — with one exception: the date range is optional here, so the filter
  modal opens with empty From/To dates instead of the "last year" default, and old unresolved charges
  are not hidden.
  
  The merge-charges action was removed from this screen; merging stays available on All Charges.
  
  `chargesWithMissingRequiredInfo` now accepts `filters: ChargeFilter`. The `allCharges` filter,
  sort and pagination logic moved into a shared `fetchFilteredCharges` helper that the missing-info
  query reuses with the missing-info charge ids as an id restriction, so both screens filter, sort
  and paginate identically. The read scope is applied as the owner filter, so the pagination counts
  cover only the charges the request may see, and an unsorted request keeps the screen's
  newest-first order.
  
  Also fixes the `allCharges` `page` argument defaulting to `1` while the resolver paginates from
  `0`: a caller that omitted `page` (such as the charts screen) asked for the *second* page and got
  an empty result. Both queries now default to `page: 0`.

- [#4305](https://github.com/Urigo/accounter-fullstack/pull/4305) [`d8d5d61`](https://github.com/Urigo/accounter-fullstack/commit/d8d5d61e28203093f675d1ca31696462d0b53dd9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix document uploads failing at the final INSERT with "TenantAwareDBClient is already disposed"
  
  Uploading a document through the MCP connector timed out and left the charge untouched, every time.
  The mutation was running to completion server-side and dying on its last step: the caller's abort
  disposed the request's DB client while the resolver was still working, so `insertDocuments` — after
  a Drive download, a Cloudinary upload and an OCR pass — threw `TenantAwareDBClient is already
  disposed`, and the follow-up field resolvers threw the same. Nothing was ever written, and the
  connector reported the timeout as retryable, so each retry paid the full cost again.
  
  Fixed at every layer it goes through:
  
  - **Request lifecycle** — a caller hanging up no longer stops the operation this server is running.
    `dbCleanupPlugin` now *defers* disposal (`disposeWhenIdle`) while GraphQL execution is in flight,
    so the work finishes and writes, and the client is released at the end of execution.
  - **Leak watchdog** — gains separate idle ceilings for a client whose operation is still executing
    (`POSTGRES_ACTIVE_CLIENT_MAX_IDLE_MS`, 15 min) and one whose caller already hung up
    (`POSTGRES_ABORTED_CLIENT_MAX_IDLE_MS`, 2.5 min — this is what bounds the deferral above). A
    request that goes minutes without a query because it is waiting on OCR is no longer mistaken for a
    leak.
  - **Document ingestion** — `releaseIdleConnection` hands the pooled connection back before the
    download / Cloudinary / OCR stretch instead of holding it `idle in transaction` throughout, so
    those requests no longer sit in the pool (or in reach of `idle_in_transaction_session_timeout`)
    while they wait on an external API.
  - **Google Drive** — every Drive call now has a 60s timeout (`fetch` has none by default, so an
    unanswered call pinned the request indefinitely), and Drive failures keep their reason in the
    message instead of collapsing to "Failed fetching files from Google Drive".
  - **`batchUploadDocumentsFromUrls`** — a failing insert is reported per URL like every other failure
    in that resolver, rather than sinking the whole batch into one opaque GraphQL error.
  - **MCP connector** — document uploads get their own budget, `GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS`
    (default 5 min), instead of the 10s budget sized for a database read. A timed-out write is now
    reported as **not** retryable, with a message saying to check whether it took effect first —
    re-sending one that may still be in progress upstream risks duplicating it.

- [#3773](https://github.com/Urigo/accounter-fullstack/pull/3773) [`2f1e974`](https://github.com/Urigo/accounter-fullstack/commit/2f1e9746533d297cac8bd4d80c668c2c9d9fe823) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **VAT extraction**: adds `issuerVatNumber` / `recipientVatNumber` to the Claude extraction schema
    so VAT/registration numbers are pulled from the document in the same LLM call (near-zero extra
    cost).
  - **Server-side matching**: new pure helper `business-matcher.helper.ts` resolves extracted
    names/VAT numbers to business UUIDs in three priority tiers: (1) VAT exact match, (2)
    name/Hebrew-name substring, (3) `suggestion_data.phrases` sorted by priority.
  - **LLM fallback**: for financial document types (INVOICE, RECEIPT, INVOICE_RECEIPT, CREDIT_INVOICE,
    PROFORMA) where one or both sides remain unmatched after server-side matching, a second LLM call
    reuses the existing conversation context — no file re-send — and asks Claude to pick the closest
    business from the full businesses list.
  - **UUID-based side resolution**: `getDocumentFromFile` now resolves `isOwnerIssuer` and
    `counterpartyId` from the UUID matches, replacing the previous hardcoded `"the guild"` text check.
  - **Graceful fallback**: `fetchBusinessesForMatching` wraps the `BusinessesProvider` call in
    try/catch, so email-ingestion paths (gateway auth, no tenant context) continue to work unchanged.

- [#4296](https://github.com/Urigo/accounter-fullstack/pull/4296) [`ec73c4e`](https://github.com/Urigo/accounter-fullstack/commit/ec73c4efcc7def7ea2bf770f6c800feaf57835ca) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Owner inputs now offer only the businesses the user actually owns, and the business-scope switcher
  keeps its names.
  
  Every "Owner" input used to list all businesses or financial entities — including counterparties
  that can never be an owner. They now read `allAdminBusinesses` (as the charges filter already did):
  business-ledger and trial-balance filters, the documents filter, the depreciation report filter, the
  dynamic report toolbar, the PCN874 validation filter and the Shaam-6111 filter. Where there is only
  one option to pick, the input is disabled and shows it, rather than pretending to offer a choice;
  single-select owner fields also pre-select that value so the submitted filter matches what is
  displayed. The Green Invoice sync modal loses its hard-coded owner UUID default.
  
  Fixes the business-scope switcher in the user menu rendering out-of-scope memberships as bare
  UUIDs. Membership names resolve through `financial_entities`, which RLS narrows to the requested
  `X-Business-Scope`, so once a scope was picked the names of the user's *other* businesses — the very
  list needed to leave that scope — became unreadable. The switcher now reads a dedicated
  `myMemberships` query sent **without** the scope header, the same rule the MCP connector already
  documents for its membership bootstrap: scoping the query that discovers the scope is circular. A
  new `UNSCOPED_OPERATION_CONTEXT` marks that single operation; every other request still carries the
  header.
  
  `myMemberships.businessName` was previously always null — nothing on the server ever populated it —
  so this also gives the MCP `accounter_list_business_memberships` tool real names.

- [#4234](https://github.com/Urigo/accounter-fullstack/pull/4234) [`bb8cc37`](https://github.com/Urigo/accounter-fullstack/commit/bb8cc3743043d2bb11595ccc8f49e6e52eccedfc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Accept the Poalim securities feed's non-USD currencies, and page past its 150-execution response cap
  
  The executions schema only knew `שקל חדש` and `דולר ארה"ב`, so any non-US listing failed validation;
  `אירו`, `לירה שטרלינג` and `ין יפני` are now accepted and mapped to `Currency` on read. The endpoint
  also caps a response at 150 executions without saying it truncated, so a full page is re-requested
  with the window's ceiling pulled back to the oldest day that page reached, and the pages are merged
  and deduplicated.

- [#3847](https://github.com/Urigo/accounter-fullstack/pull/3847) [`3109f03`](https://github.com/Urigo/accounter-fullstack/commit/3109f03cb36df30f01ec76d2a7016e833d743fb5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Replace `new URL('.', import.meta.url).pathname` with
    `fileURLToPath(new URL('.', import.meta.url))` everywhere it's used to resolve `__dirname` in ESM.
  - `.pathname` breaks on Windows (prepends an extra leading slash before the drive letter, e.g.
    `/C:/...`) and doesn't decode URL-encoded characters (e.g. `%20` for spaces). `fileURLToPath` from
    the built-in `url` module is the standard, cross-platform way to do this.
  - Applied across all 34 GraphQL server modules' `index.ts` files, the root and server
    `vitest.config.ts`, and the `graphql-module` skill's scaffold template (so newly generated modules
    follow the same convention).

- [#4028](https://github.com/Urigo/accounter-fullstack/pull/4028) [`5fd5993`](https://github.com/Urigo/accounter-fullstack/commit/5fd5993d7213c1dc6b947f2e49dd8bf05f07467b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Update charge meta helpers to accept either a charge id or a loaded charge row (`ChargeRef`) and
    use an enriched fast path when available.
  - Short-circuit multiple GraphQL field resolvers to use precomputed aggregates already present on
    enriched charge rows.
  - Extend the filters SQL query to return additional precomputed aggregates and prime the
    charge-by-id DataLoader with enriched rows.

- [#4026](https://github.com/Urigo/accounter-fullstack/pull/4026) [`d7614eb`](https://github.com/Urigo/accounter-fullstack/commit/d7614eb90aea120846a51558767923a07218411c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Make `TenantAwareDBClient` hold one pooled connection and one open transaction per GraphQL request
  instead of per query.
  
  Previously every stand-alone query paid `BEGIN` → RLS `set_config` → query → `COMMIT` — four to five
  round trips for one logical read. The client now opens a session lazily on the first query, sets the
  RLS variables once, and reuses it for the rest of the request, collapsing that to roughly one round
  trip per query. On the AllCharges screen, which issues ~90 logical queries per request, this is the
  dominant cost. Queries are still serialized through the existing mutex (one connection per request),
  so the win is fewer round trips, not parallel execution.
  
  Semantics are preserved:
  
  - Data-modifying stand-alone queries and the outermost explicit `transaction()` scope commit
    immediately, so a mutation response always reflects durable state.
  - Nested `transaction()` scopes keep their SAVEPOINT isolation.
  - A failed statement rolls the session back, and the next query starts a fresh one.
  - `dbCleanupPlugin` disposes the client once the response — including any `@defer`/`@stream` tail —
    is fully sent, committing any open read session and releasing the connection.
  
  Clients constructed outside the GraphQL request lifecycle (no `CONTEXT` injection — test harnesses,
  scripts) default to the previous commit-and-release-per-operation behavior, since nothing would ever
  call `dispose()` and the held connection would otherwise leak from the pool.

- [#4340](https://github.com/Urigo/accounter-fullstack/pull/4340) [`51f5248`](https://github.com/Urigo/accounter-fullstack/commit/51f524852b890ec717cb6807c4c7f2f8d24dce72) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Re-assert row-level security on `accounter_schema.salaries`, and add the coverage that would have
  caught it missing.
  
  A production catalog snapshot reported `salaries` as the only `owner_id`-carrying table in
  `accounter_schema` with RLS off. The repo's migration history does not explain that: `salaries` is
  listed in all three migrations that built the current tenant isolation setup —
  `enable-rls-all-tables` (ENABLE + FORCE + policy), `rls-multi-business-scope` (the multi-business
  read predicate) and `rls-delete-write-target` (the restrictive DELETE policy) — and running the full
  migration set into an empty database produces a table that is enabled, forced and policied. Nothing
  in the repo turns it off: no migration issues `DISABLE`/`NO FORCE` against it, and no application,
  seed or script path does either. The remaining explanation is catalog drift on that server.
  `relrowsecurity` and `relforcerowsecurity` are per-table flags that a manual `ALTER TABLE`, or a
  restore that replayed DDL without them, can clear while leaving the policy objects intact — and a
  policy on a table with RLS disabled is inert, which matches the reported symptom exactly.
  
  `2026-08-31T12-00-00.rls-reassert-salaries.sql` is therefore a re-assertion rather than a first-time
  enable. Every statement is idempotent: a no-op against a database built from the migration history,
  corrective against a drifted one. The policy predicates are byte-identical to the migrations that own
  them, so tenant scoping cannot be silently redefined. `FORCE` is load-bearing, not decorative:
  `accounter_prod_user` inherits from `prod_group`, which owns these tables, and a table owner is exempt
  from its own policies unless the table is forced, so `ENABLE` alone would leave the application role
  reading every tenant's rows.
  
  The exposure was latent, not active. Production holds a single `owner_id` across 258 salary rows, so
  no cross-tenant read was possible and the vacation and recovery reserve calculations — which read
  salaries over a deliberately unbounded range in `ledger/helpers/vacation-reserve.helper.ts` and
  `recovery-reserve.helper.ts` — were not contaminated. It would have become both a leak and a source of
  wrong financial figures the moment a second business recorded salary data.
  
  Two tests close the gap that let this go unnoticed. `rls-all-tables.test.ts` previously asserted
  isolation only on `charges`; it now also checks a catalog invariant — every table in
  `accounter_schema` carrying an `owner_id` has RLS enabled *and* forced with a `tenant_isolation`
  policy — derived from the catalog rather than a hardcoded list, so new tenant tables are covered as
  they land. `rls-salaries-visibility.integration.test.ts` adds the two-tenant read-visibility assertion
  for `salaries`, run as a non-superuser role (the test pool connects as `postgres`, which has
  `BYPASSRLS`, so a test that does not drop privileges proves nothing). Verified to fail when RLS is
  disabled on the table and to pass once the migration restores it.
  
  No `NOT NULL` constraint is added: `salaries.owner_id` already carries one, so no row could be
  stranded by the policy. All access to the table goes through `SalariesProvider`, which uses
  `TenantAwareDBClient` exclusively; no cron job, batch or internal path reaches it without the tenant
  GUCs set.

- [#4331](https://github.com/Urigo/accounter-fullstack/pull/4331) [`678c81b`](https://github.com/Urigo/accounter-fullstack/commit/678c81b6ad7de610998e6b01ebb9f0ba824579ca) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Make the transaction, document and charge date-range filters sargable by dropping the `::TEXT::DATE`
  round-trip they compared through.
  
  Every date-range predicate in `transactions.provider.ts`, `documents.provider.ts`,
  `charges.provider.ts` and `accountant-approval.provider.ts` was written as
  `<expr>::TEXT::DATE >= date_trunc('day', $param ::DATE)` — 24 sites in all. Since `event_date`,
  `debit_date`, `debit_date_override`, `documents.date`, `vat_report_date_override` and the ledger
  dates are all already `date` columns, the cast was a pure round-trip that changed no value, but it
  cost three ways. The qual was an expression rather than a bare column, so
  `transactions_event_date_index`, `transactions_debit_date_index` and `documents_date_index` could
  not serve it. The planner also lost the column statistics and fell back to a default range guess,
  which propagated bad row estimates into join order downstream. And because `date_in`/`date_out` are
  `STABLE` rather than `IMMUTABLE` (they depend on `DateStyle`), there was no escape hatch either —
  PostgreSQL rejects an expression index over that form with `functions in index expression must be
  marked IMMUTABLE`.
  
  The predicates now compare the bare date expression against `$param ::DATE`. The `date_trunc('day', …)`
  wrapper on the parameter side goes too: the parameters are `TimelessDateString`, so truncation was a
  no-op that only widened the comparison to `timestamp`. The `$param ::TEXT IS NULL` guards are
  unchanged, and the generated pgtyped parameter and result types are byte-identical.
  
  A new migration adds four indexes covering the filters, built `CONCURRENTLY`. They are composite on
  `(owner_id, <date>)` rather than plain date indexes because every read is tenant-scoped through RLS,
  so one index serves both the tenant predicate and the range:
  `idx_transactions_owner_event_date`, `idx_transactions_owner_effective_debit_date`,
  `idx_documents_owner_date` and `idx_documents_owner_vat_report_date`. The two `COALESCE` variants
  match the "effective" date the filters actually compare against — `COALESCE` over two `date` columns
  is immutable, so unlike the old cast it is a legal index expression.
  
  On a 400k-row reproduction, a three-month range scoped to one owner went from a parallel bitmap heap
  scan discarding 26,067 rows over 3,885 buffers (estimate 394 against 1,800 actual) to a plain bitmap
  index scan over 186 buffers with no rows discarded and an estimate within 1% — roughly 75× faster.
  
  The predicates in `charges.provider.ts` and `accountant-approval.provider.ts` run over the
  post-aggregation `enriched_charges` CTE and `extended_charges` view, so no base-table index can serve
  them either way; they are cleaned up here for the per-row cost and the restored statistics, but
  pushing those date ranges down into the base-table CTEs remains open work under
  `docs/all-charges-performance-boost/enhancement-plan.md`.

- [#4241](https://github.com/Urigo/accounter-fullstack/pull/4241) [`4434da9`](https://github.com/Urigo/accounter-fullstack/commit/4434da97b8ba3c2c26e47b70ffde59bba8f20e75) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the IDE TypeScript server restart loop and the `yarn lint` out-of-memory crash, both caused by
  the root `tsconfig.json` having no `include`.
  
  Without `include`, and with `allowJs: true`, the root config globbed the entire monorepo into a
  single program — 9854 files, ~4.3 GB peak heap, 79s to check. VS Code launches `tsserver` with
  `--max-old-space-size=3072`, so the root project could never fit: it OOM'd and was respawned
  continuously, which is what left the editor stuck on `Initializing 'tsconfig.json'` and
  `Loading IntelliSense status`. The same whole-repo program made `yarn lint` die at 4.08 GB.
  
  - **Root `tsconfig.json`** now sets `include` to the root-level scripts and config files it is
    actually responsible for. It remains the `extends` base for every package. The root project drops
    to 2238 files, 0.56 GB, 2.6s.
  - **`green-invoice-graphql`, `hashavshevet-mesh`, `israeli-vat-scraper`, `payper-mesh` and
    `pcn874-generator`** gain an explicit `"include": ["src"]`. They had none and would otherwise
    inherit the root's, which is scoped to root paths. No emit change — these packages have no `.ts`
    outside `src/`, and each already pinned `rootDir: ./src`.
  - **`@accounter/server`**: the `declare global { namespace GraphQLModules }` augmentation moves out
    of `modules-app.ts` into `src/shared/types/graphql-modules.d.ts`. A global augmentation buried in a
    heavyweight entry file only applies when that file is in the program, so anything importing server
    sources without pulling in the whole module graph lost `GlobalContext` and failed on
    `dbClientsToDispose`. As a `.d.ts` it is cheap for other projects to include. Identical type
    surface; the now-unused `RawAuth` import is dropped.
  - **`.vscode/settings.json`** raises the `tsserver` memory ceiling (the client project alone needs
    ~1.9 GB), pins the workspace TypeScript version, and uses fsevents-based watching. Uses the current
    `js/ts.*` setting IDs, since the `typescript.*`-prefixed ones are deprecated.
  
  **Type-aware ESLint was broken independently** and is fixed here too, because scoping the root
  project exposed it. `parserOptions.project` listed `'*/tsconfig.json'`, which resolves to
  `packages/tsconfig.json` — a file that does not exist. No package tsconfig was ever in the project
  list; every file under `packages/` was typed solely via the root glob-everything project. Replaced
  with `projectService: true`, which resolves the nearest `tsconfig.json` per file and cannot silently
  miss a package. Files that no tsconfig includes (`**/tests/`, `**/.storybook/`, `vite.config.ts`,
  `vitest.config.ts`, `packages/*/scripts/`, `packages/*/tools/`) are added to `ignores`, matching the
  existing `**/__tests__/` and `**/tsup.config.ts` entries. The root `lint` script raises the Node heap
  to 8 GB — the client and server programs coexist in one process and exceed the ~4 GB default.
  
  `yarn lint` now exits 0 (852 pre-existing warnings, 837 of them the intentionally-`warn` `no-console`
  rule). Type resolution is verified working, not merely quiet: a floating-promise probe under
  `@typescript-eslint/no-floating-promises` errors as it should.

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

- [#4267](https://github.com/Urigo/accounter-fullstack/pull/4267) [`ab1d866`](https://github.com/Urigo/accounter-fullstack/commit/ab1d866fd475454d0113e4c4f51aade0f20ad1af) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a `/securities` screen listing every security currently held.
  
  Until now a security's numbers were only reachable one at a time: you had to already know the
  business, open `/businesses/{id}`, and click its security tab. The only query that computed a
  position, `securityBusinessHistory(businessId:)`, required a business id and always paid for the
  full execution list plus the transaction/charge match behind it.
  
  **Server.** New `securityHoldings(includeClosed: Boolean = false): [SecurityHolding!]!` query, where
  `SecurityHolding` is `{ id, security, position }` — the existing `SecurityBusiness` and
  `SecurityPosition` types, without the execution list. It is backed by a new
  `ForeignSecuritiesProvider.getExecutionsBySecurityBusiness()`, which reuses the existing
  `getSecurityExecutionsByKeys` statement unchanged: that SQL already filters on
  `security = ANY(...)` and returns the key on every row, so the union of every security business's
  Poalim keys is fetched in one round trip and split up in memory. It deliberately skips the
  transaction match, which exists only to draw charge links a holdings list does not show — so the
  whole portfolio costs one query instead of four per security. A security business with no
  `POALIM_SECURITY_KEY` identifier keeps an entry with no executions rather than disappearing.
  
  Closed positions are filtered with a new `isOpenPosition` helper rather than `quantity !== 0`:
  quantities are floats summed over fractional ETF and mutual-fund units, so a fully sold position
  lands on a floating-point residue, not on zero. `Math.abs` is deliberate — a negative quantity means
  the scraped history starts mid-life and is a data-quality signal worth surfacing, not a closed
  position.
  
  **Client.** A top-level "Securities" screen: one row per security with its current hold, average
  cost, total bought/sold, descriptor badges and history dates, searchable across name/symbol/ISIN/
  exchange/currency/Poalim key, sortable on every numeric and date column, with a "show closed
  positions" toggle that re-queries the server. Each row links to the security's own page for the full
  execution history. Money cells render each security's own `formatted` amount and there is no summed
  total — rows can be quoted in different trade currencies and nothing is converted.
  
  The descriptor badges are extracted into a shared `SecurityDescriptorBadges` component (behind a
  `SecurityDescriptorFields` fragment) so the table and the security page's header card cannot drift.
  
  Also corrects the derivation caveat on the security page, which read "Holdings are not scraped" —
  the executions *are* scraped; what the bank does not report is a holding. Both the page and the new
  screen now say the position is added up from the scraped trades rather than read from a reported
  balance.

- [#4335](https://github.com/Urigo/accounter-fullstack/pull/4335) [`133595e`](https://github.com/Urigo/accounter-fullstack/commit/133595e1282a1742b30885d4aedd0ae8ff9095e7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Set the RLS business context in the demo and production seed scripts.
  
  Every domain table is `FORCE ROW LEVEL SECURITY`, and `accounter_schema.get_current_business_id()`
  raises when `app.current_business_id` is unset, so the seeds aborted with
  `P0001: No business context set - authentication required` on their first write.
  `scripts/seed-demo-data.ts`, `scripts/seed.ts` and `validate-demo-data.ts` now pin the context to
  the deterministic admin business id (`makeUUID('business', 'Admin Business')`) before touching any
  domain table, and a new integration test covers the seed with and without it.
  
  The demo seed also verifies the context before its destructive `TRUNCATE`, which is autocommitted —
  failing after it left the database cleared rather than reseeded.

- [#3775](https://github.com/Urigo/accounter-fullstack/pull/3775) [`7e07190`](https://github.com/Urigo/accounter-fullstack/commit/7e07190447f277b1b744f1d83d19d0a78c8007da) Thanks [@gilgardosh](https://github.com/gilgardosh)! - automated business matching for extracted document data using local heuristics (VAT, name, and
  phrase matching) and an LLM fallback

- [#4031](https://github.com/Urigo/accounter-fullstack/pull/4031) [`83e9ca1`](https://github.com/Urigo/accounter-fullstack/commit/83e9ca1d43e57d899634c46cebf913f14b0291cd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Short-circuit `ChargeMetadata.invalidLedger` to `VALID` for empty common-type charges (no
    transactions, documents, ledger records or misc expenses), skipping full ledger generation. The
    emptiness probe reads counts only — from the enriched charge row when available, otherwise from
    the existing per-charge loaders.
  - Memoized derived charge types per request in `getChargeType`, so a null-typed charge resolves its
    type once instead of on every `__isTypeOf` probe, validation and suggestion call.
  - `isChargeLocked` now passes the charge row (rather than its id) to the meta helpers, letting
    enriched rows skip redundant child-table loads.

- [#4240](https://github.com/Urigo/accounter-fullstack/pull/4240) [`e7b92ad`](https://github.com/Urigo/accounter-fullstack/commit/e7b92adf922a1040edc71e255abc09c98a1f7227) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix Postgres connection leak that wedged the server on cancelled requests
  
  A request cancelled mid-execution never fired `onExecuteDone`, so its pooled connection was never
  released and its transaction never closed — Postgres kept the session `idle in transaction`
  indefinitely. Since urql aborts the in-flight query on every keystroke, each cancelled search leaked
  one connection permanently; once the leaks reached `POSTGRES_MAX_CLIENTS`, every request hung in
  `pool.connect()` until the process was restarted.
  
  Clients are now disposed on the request's `AbortSignal`, with three independent backstops: a
  watchdog that reclaims connections idle beyond a ceiling, pool-level timeouts
  (`connectionTimeoutMillis`, `statement_timeout`, `idle_in_transaction_session_timeout`, TCP
  keepalive) so exhaustion errors loudly instead of hanging, and an `'error'` listener on checked-out
  clients that returns a broken connection to the pool instead of losing the slot.
  
  Adds a `db-pool-heartbeat` log line reporting pool saturation, connection holders, and event-loop
  delay, plus `application_name` on connections so app sessions are identifiable in
  `pg_stat_activity`. New optional env vars: `POSTGRES_CONNECTION_TIMEOUT_MS`,
  `POSTGRES_STATEMENT_TIMEOUT_MS`, `POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS`,
  `POSTGRES_CLIENT_MAX_IDLE_MS`, `POSTGRES_WATCHDOG_INTERVAL_MS`, `POSTGRES_MONITOR_INTERVAL_MS` — all
  defaulted, see `docs/operations/db-connection-pool.md`.

- [#3903](https://github.com/Urigo/accounter-fullstack/pull/3903) [`fda1331`](https://github.com/Urigo/accounter-fullstack/commit/fda13312351a0edce6b531bbf52fa601d5c4ccc0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Refactored Merge Logic**: Extracted the complex merge planning logic for charges by transaction
    reference into a dedicated helper function, improving maintainability and testability.
  - **Added Dry Run Support**: Introduced a `dryRun` parameter to the
    `mergeChargesByTransactionReference` mutation, allowing users to preview merge plans before
    execution.
  - **Enhanced Transaction Data**: Updated the SQL query to include `origin_user_description` by
    joining additional transaction tables, providing more context for matching logic.
  - **Comprehensive Test Suite**: Added a new test file covering various scenarios, including
    recurring payments, foreign securities, and fee associations, to ensure robust merge planning.

- [#4455](https://github.com/Urigo/accounter-fullstack/pull/4455) [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax categories screen: expand a row to see the businesses that use it as their default tax category,
  each linking to its business page.
  
  The `business_tax_category_match` table was only ever queried business-first (`taxCategoryByBusinessId`).
  `TaxCategory.businesses` adds the reverse direction, batched through a DataLoader so the whole screen
  costs one extra query.

- [#4455](https://github.com/Urigo/accounter-fullstack/pull/4455) [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax categories screen: show the sort code key instead of its ID, and add IRS code and tax-excluded
  columns.
  
  The sort code cell rendered `name (id)`, but a sort code's ID is a composite of its key and its
  owner UUID — the owner half is noise on a screen that only ever lists one owner's categories. It now
  shows the key with the name underneath, matching the businesses table.
  
  `TaxCategory.taxExcluded` is new on the schema: the flag was already stored (and settable through
  `insertTaxCategory` / `updateTaxCategory`) but was never readable.

- [#4455](https://github.com/Urigo/accounter-fullstack/pull/4455) [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `TaxCategory.businesses` now fails loudly when the business batch fails.
  
  `loadMany` reports a rejected batch as per-key `Error` values instead of throwing, so filtering them
  out alongside the genuine misses would have made a database outage read as "no businesses use this
  default".

- [#4455](https://github.com/Urigo/accounter-fullstack/pull/4455) [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix `TaxCategory.irsCode`, `ownerId`, `createdAt` and `updatedAt` always resolving to `null`.
  
  The resolver map only covered `id`, `name` and `isActive`, so GraphQL's default resolver looked for
  camelCase keys on a snake_case database row and found nothing. `irsCode` and `ownerId` were already
  queried by the edit-tax-category modal; `createdAt`/`updatedAt` are non-null in the schema, so
  querying them errored.

- [#4178](https://github.com/Urigo/accounter-fullstack/pull/4178) [`ab60c6d`](https://github.com/Urigo/accounter-fullstack/commit/ab60c6dde41c49d4fceb8a861be7aeea08fd9139) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Import `TransactionDirection` in `transactions/resolvers/common.ts` from `shared/enums.js` instead
  of from `__generated__/types.js`.
  
  The generated module only re-exports the enum from `shared/enums.js`, but it is a build artifact —
  so a *value* import of it (unlike the `import type` used everywhere else) made this module, and
  every test that reaches it, fail to resolve whenever GraphQL codegen had not produced
  `packages/server/src/__generated__/types.ts`:
  
  ```
  Cannot find module '../../../__generated__/types.js' imported from
    packages/server/src/modules/transactions/resolvers/common.ts
  ```
  
  Behavior is unchanged — it is the same enum object — and this was the only runtime import of the
  generated types in the server package.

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

- [#3914](https://github.com/Urigo/accounter-fullstack/pull/3914) [`35a6c4d`](https://github.com/Urigo/accounter-fullstack/commit/35a6c4de58fbaea67d466b53403c232270328557) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Schema updates**: Added `sortCode: Int` field to the `DynamicReportNodeData` GraphQL type and Zod validation schema
  - **GraphQL query**: Updated the dynamic report query to fetch the `sortCode` field from template data
  - **Tests**: Added comprehensive test coverage for parsing and validating sort-code-branch nodes with sortCode fields, plus a test verifying sortCode is read from template data (not derived from UUID IDs)

- [#4425](https://github.com/Urigo/accounter-fullstack/pull/4425) [`c9cc7ce`](https://github.com/Urigo/accounter-fullstack/commit/c9cc7ce19a86a853e0b5229dc843d92409c8cf64) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Switch every `DEFAULT gen_random_uuid()` column in `accounter_schema` to PostgreSQL 18's `uuidv7()`.
  
  `gen_random_uuid()` produces v4 uuids — uniformly random, so consecutive inserts land in unrelated
  pages of the primary-key B-tree. Every insert is a candidate page split, the effective working set is
  the whole index rather than its right-hand edge, and the resulting page dirtying shows up as extra
  full-page images in WAL. `uuidv7()` puts a millisecond timestamp in the high 48 bits, so ids sort by
  creation time and inserts append instead of scattering. The tables where that matters are the
  append-heavy ones: `charges`, `transactions`, `documents`, `ledger_records`, and every scraper raw
  table.
  
  `2026-09-09T10-00-00.uuidv7-id-defaults.sql` is the whole change. Id generation for these tables is
  entirely a DB-side `DEFAULT` — no server code calls `gen_random_uuid()` — so altering the default is
  sufficient, and altering a default rewrites one `pg_attrdef` row per column without touching a single
  heap page. There is no backfill and no rewrite: existing v4 ids stay exactly as they are, and a
  column holding a mix of v4 and v7 values is well-formed, since both are 128-bit uuids compared and
  indexed byte-wise and nothing in the schema or the application reads a version nibble out of an id.
  
  The target columns — the `id` of each table, plus `business_users.user_id` — are discovered from
  `pg_attrdef` rather than listed in the migration, so it converts whatever the target database
  actually holds. An environment that is behind on migrations, or a table added between this being
  written and being deployed, converts the same way, and re-running finds nothing left to do. Running
  the full migration set into an empty database puts the count at 49 (the issue's audit says 50, which
  is why the exact number is deliberately not written into the migration). A guard raises a clear error
  on a server older than 18 instead of letting the first `ALTER` fail with a bare "function uuidv7()
  does not exist".
  
  Three sites are deliberately excluded. `shared/helpers/deterministic-uuid.ts` (uuid v5), used by
  `entity-ensure.provider.ts`, stays as it is: its determinism *is* the idempotency mechanism behind
  `ON CONFLICT (id) DO NOTHING` during ingestion, and a time-ordered id would re-insert every row on
  every run. The app-side `randomUUID()` callers in `auth/providers/invitations.provider.ts`,
  `email-ingestion-control.provider.ts` (`jti`) and `email-ingestion-ingest.provider.ts` are low volume
  and, being app-side, out of reach of a column default anyway. Neither category is affected by this
  migration even in principle.
  
  The trade-off, stated rather than assumed: a v7 id is no longer opaque about when its row was
  created — the leading 48 bits are a readable Unix millisecond timestamp — ids become roughly ordered,
  and a neighbouring id becomes guessable in a way a v4 id is not. That is acceptable here because none
  of these columns is a secret: every one of these tables already carries a `created_at`, access is
  gated by authentication and RLS rather than id unguessability, and the actual capability tokens are
  separate `TEXT` columns filled from `node:crypto` (`invitations.token`, `api_keys.key_hash`,
  `email_ingestion_replay_nonces.nonce`). A future column that needs an unguessable id should declare
  `DEFAULT gen_random_uuid()` explicitly and be added to the exemption set in the new test.
  
  `uuidv7-id-defaults.test.ts` runs the full migration set into a fresh database and asserts the
  catalog invariant — no uuid column in `accounter_schema` is left on `gen_random_uuid()` outside a
  named exemption set (empty today) — so a future table that ships with the v4 default is caught as it
  lands rather than by someone re-running the audit. It also names the four append-heavy tables and
  `business_users.user_id` explicitly, decodes the timestamp out of a freshly generated id to prove the
  default really is time-ordered, and inserts an explicit v4 id to pin down the coexistence the "no
  backfill" claim rests on.
  
  Verified locally by running the full migration set into an empty database and exercising the catalog
  loop against it: 49 columns converted, a second run converts 0, and the documented revert — the same
  loop with the two function names swapped — puts all 49 back. The version guard was confirmed to fire
  with its own message rather than a missing-function error. That run was on PostgreSQL 16 with a
  stand-in `uuidv7()`, so the v7-shaped assertions in the new test are exercised by CI, which runs
  `postgres:18-alpine`.
  
  The database is ~100 MB today and the benefit scales with insert volume and index size, so this is a
  "do it before it hurts" change rather than a fix for a measured regression.

- [#4043](https://github.com/Urigo/accounter-fullstack/pull/4043) [`244f33b`](https://github.com/Urigo/accounter-fullstack/commit/244f33bbfc2d334ef03ea5d8b94d937da1e1badd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Optimize the VAT monthly report and the flows backed by `getVatRecords` (monthly-VAT ledger
  validation, description suggestions, and PCN874 generation):
  
  - `getVatRecords` now accepts an `includeChargeBuckets` option (default `true`). The
    ledger-generation, monthly-VAT-suggestion and PCN874 callers read only `income`/`expenses`, so they
    pass `false` to skip the per-charge `validateCharge` + business-trip pass that builds the
    `missingInfo` / `differentMonthDoc` / `businessTrips` buckets those callers discard.
  - `adjustTaxRecord` passes the enriched charge row (instead of its id) to the transaction/document
    meta helpers, serving the precomputed aggregates from the fast path instead of firing extra
    DataLoader batches per record.
  - `validateCharge` is memoized per request (injector-keyed), so the VAT report's bucketing pass and
    the `Charge.validationData` field resolver share a single validation per charge rather than
    computing it twice.
  - The VAT report screen dedupes its query document once at module load, keeping a stable query
    reference across renders.

- [#4068](https://github.com/Urigo/accounter-fullstack/pull/4068) [`9b2bf97`](https://github.com/Urigo/accounter-fullstack/commit/9b2bf97dc82b4229e9c2fa8c5d315156ad31fed2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Exclude non-financial documents from the VAT report's by-date logic (issue [#3375](https://github.com/urigo/accounter-fullstack/issues/3375)).
  
  Documents of type `OTHER` (and other non-financial documents) carry a `date`, so they were returned
  by the VAT report's date-filtered document query and registered their linked `charge_id` before the
  financial-document type check ran. That pulled unrelated charges into the report's `missingInfo` /
  `differentMonthDoc` / `businessTrips` buckets whenever a charge's only in-month tie was a hidden
  `OTHER`-document date.
  
  The report now registers a document's charge only after confirming it is a financial (invoice)
  document linked to a charge carrying both counterparties, via the new `isVatReportRelevantDocument`
  type guard in the vat-report helper (built on the canonical `isInvoice` definition). All callers of
  `getVatRecords` — the VAT report screen, PCN874 generation, monthly-VAT ledger validation and
  description suggestions — benefit from the corrected filtering.

- [#3880](https://github.com/Urigo/accounter-fullstack/pull/3880) [`02362ec`](https://github.com/Urigo/accounter-fullstack/commit/02362ecad8f161285d98a238fbd4fef374cebfd3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - * **VAT Suggestion Logic**: Implemented a new suggestion resolver that identifies missing VAT charge descriptions by comparing transaction amounts against monthly VAT reports.
  * **Ledger Validation**: Added validation logic to the ledger generation process to ensure monthly VAT charges have valid descriptions and that the VAT amount matches the transaction sum.
  * **Helper Utilities**: Introduced helper functions to calculate monthly VAT totals and verify them against transaction amounts within a defined tolerance.

- [#3837](https://github.com/Urigo/accounter-fullstack/pull/3837) [`465eefe`](https://github.com/Urigo/accounter-fullstack/commit/465eefe4062076ecdf9f0a447637ddc797039572) Thanks [@gilgardosh](https://github.com/gilgardosh)! - **Wildcard business-recognition emails**: `suggestion_data.emails` now accepts wildcard patterns
  (e.g. `*@cloudflare.com`) alongside concrete addresses, so suppliers that send invoices from a
  unique address per invoice (such as `qr45uf@cloudflare.com`) can be recognized by a single entry.
  
  - The suggestion-data schema validates wildcard patterns (`*` allowed anywhere in an email-shaped
    entry) while still rejecting over-broad values like a bare `*`.
  - Both recognition lookups (`BusinessesProvider.getBusinessByEmail` and the email-ingestion control
    provider) translate `*` to a `LIKE` wildcard in SQL, escaping `_`, `%` and `\` so literal entries
    keep matching exactly. Matching stays case-insensitive.
  - New `email-pattern.helper.ts` is the source of truth for the pattern shape and provides an
    in-process matcher used by tests.

- [#3793](https://github.com/Urigo/accounter-fullstack/pull/3793) [`0ffbebd`](https://github.com/Urigo/accounter-fullstack/commit/0ffbebde245e8d1c12c76202bdaf1d889e0b4b40) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **sort-codes.provider.ts**: Modified `updateSortCode` to retrieve the verified admin context and
    pass the `ownerId` to the query via `reassureOwnerIdExists` helper
  - **sort-codes.provider.test.ts**: Added comprehensive test coverage for both `updateSortCode` and
    `addSortCode` methods, including:
    - Regression test verifying `owner_id` is included in update query values
    - Test confirming all parameters (key, name, defaultIrsCode, ownerId) are forwarded correctly
    - Test verifying cache is cleared after updates
    - Test for `addSortCode` ensuring `owner_id` is injected into insert queries
- Updated dependencies [[`a549838`](https://github.com/Urigo/accounter-fullstack/commit/a549838ec8d2b909dadb73115171949065b6e842), [`9d7b4ff`](https://github.com/Urigo/accounter-fullstack/commit/9d7b4ff93bcbd19146aca8a6957625632ad1a53d), [`3a2b7a9`](https://github.com/Urigo/accounter-fullstack/commit/3a2b7a94e595b68b11ae324da99ac833359df0c8), [`886c168`](https://github.com/Urigo/accounter-fullstack/commit/886c1689697d5f770d2bd043d2fd7cc1012c4f4a), [`f899b37`](https://github.com/Urigo/accounter-fullstack/commit/f899b37a1561ef168398d122f214d9802178707d), [`ea402d9`](https://github.com/Urigo/accounter-fullstack/commit/ea402d9b473152e6e6822dcf4366b291b5f0ddf6), [`9a2a475`](https://github.com/Urigo/accounter-fullstack/commit/9a2a475b70132c9934ed9b2294e581e3449750ca), [`2a8a770`](https://github.com/Urigo/accounter-fullstack/commit/2a8a770021e4f8da3ead4e0346f4f0e65ad569c2), [`233be0b`](https://github.com/Urigo/accounter-fullstack/commit/233be0b01cd0eded279573b42219112bc2083d3f), [`0be1ce2`](https://github.com/Urigo/accounter-fullstack/commit/0be1ce2377dad3e3585bf0d6fb703fc18d5c605d), [`0e724c3`](https://github.com/Urigo/accounter-fullstack/commit/0e724c318b801b9ec616732cc1391da8915946c6), [`b28d745`](https://github.com/Urigo/accounter-fullstack/commit/b28d745456f135d952437ca5ad7056f6188aae33), [`34d4c12`](https://github.com/Urigo/accounter-fullstack/commit/34d4c126f017b92d02b56de4b473f3075baa1996), [`b4555eb`](https://github.com/Urigo/accounter-fullstack/commit/b4555eb3a98e92681046c545669f961ee7eade7d), [`1e66aa0`](https://github.com/Urigo/accounter-fullstack/commit/1e66aa03f07f64656399d48ff76460200905fa65), [`99659b9`](https://github.com/Urigo/accounter-fullstack/commit/99659b96fee622f019e86d2c4d05a2ff34f6e89c), [`054e1c1`](https://github.com/Urigo/accounter-fullstack/commit/054e1c13515635c0f0c3666cdaacdf80cd9b5a8d), [`8293aa9`](https://github.com/Urigo/accounter-fullstack/commit/8293aa9eec6df08105b42b063d7f903bcd6f2b67), [`76eec71`](https://github.com/Urigo/accounter-fullstack/commit/76eec7195a0b05d3d0e020d36df5fe5bdc716ad3), [`29c8c4f`](https://github.com/Urigo/accounter-fullstack/commit/29c8c4f5e66493a8499e95b6188ec572a2585bd4), [`5566b76`](https://github.com/Urigo/accounter-fullstack/commit/5566b76657adf61b6306a24708d9fead83618ccd), [`4e0a883`](https://github.com/Urigo/accounter-fullstack/commit/4e0a88388b7a4cec23636473010dcb4a54672800), [`3650111`](https://github.com/Urigo/accounter-fullstack/commit/36501110521467d9485214011a9cfa53aad6e6fd), [`4afbdb9`](https://github.com/Urigo/accounter-fullstack/commit/4afbdb9617b5cb93baa3006c82e9cfad538e8541), [`af3d19b`](https://github.com/Urigo/accounter-fullstack/commit/af3d19b71a9a3ef20c5753738ec16871223b74a9), [`03ad844`](https://github.com/Urigo/accounter-fullstack/commit/03ad844f400281551dda48dc8ff563083b00cceb), [`00b059f`](https://github.com/Urigo/accounter-fullstack/commit/00b059f5f06bc2b0e07cf18b7954b9c04b417f19), [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463), [`95a88a5`](https://github.com/Urigo/accounter-fullstack/commit/95a88a5ca3c1d3f0ecf5d5662baed90a3a0a3306), [`d382eb2`](https://github.com/Urigo/accounter-fullstack/commit/d382eb20cf27b76ef80d235080bead1ba66b1e77), [`af3d19b`](https://github.com/Urigo/accounter-fullstack/commit/af3d19b71a9a3ef20c5753738ec16871223b74a9), [`03ad844`](https://github.com/Urigo/accounter-fullstack/commit/03ad844f400281551dda48dc8ff563083b00cceb), [`00b059f`](https://github.com/Urigo/accounter-fullstack/commit/00b059f5f06bc2b0e07cf18b7954b9c04b417f19), [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463), [`95a88a5`](https://github.com/Urigo/accounter-fullstack/commit/95a88a5ca3c1d3f0ecf5d5662baed90a3a0a3306), [`d382eb2`](https://github.com/Urigo/accounter-fullstack/commit/d382eb20cf27b76ef80d235080bead1ba66b1e77), [`af3d19b`](https://github.com/Urigo/accounter-fullstack/commit/af3d19b71a9a3ef20c5753738ec16871223b74a9), [`03ad844`](https://github.com/Urigo/accounter-fullstack/commit/03ad844f400281551dda48dc8ff563083b00cceb), [`00b059f`](https://github.com/Urigo/accounter-fullstack/commit/00b059f5f06bc2b0e07cf18b7954b9c04b417f19), [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463), [`95a88a5`](https://github.com/Urigo/accounter-fullstack/commit/95a88a5ca3c1d3f0ecf5d5662baed90a3a0a3306)]:
  - @accounter/green-invoice-graphql@0.8.7
  - @accounter/pcn874-generator@0.6.8
  - @accounter/shaam-uniform-format-generator@0.2.7
  - @accounter/shaam6111-generator@0.1.9

## 0.1.0

### Minor Changes

- [#3743](https://github.com/Urigo/accounter-fullstack/pull/3743)
  [`7cc5c7d`](https://github.com/Urigo/accounter-fullstack/commit/7cc5c7d10015fafec12c3c3fe1e8c6d4d04b19c9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Email ingestion v2 — document bytes
  transport & persistence (Workstream D).

  The gateway now inlines each treated document's bytes (base64, Option B) into the `ingestEmail`
  mutation, and the server ingest step persists them: under the grant tenant's RLS context it
  uploads each document to Cloudinary, creates a charge, and inserts the documents — attributed to
  the recognized issuing business (read back from the grant's `business_id`, never trusted from
  gateway input) as the document counterparty, with the legacy per-document hash dedup skip.
  Documents are stored as `UNPROCESSED` (classification/OCR happens later via the normal flow).

  Because the gateway control-plane caller has no auth session, persistence uses inline,
  tenant-pinned SQL rather than the auth-coupled `DocumentsProvider` / `ChargesProvider` /
  `getDocumentFromFile` (the same constraint behind the existing idempotency/dedup/quarantine
  writes). Metadata-only ingest calls (no inline bytes) remain a no-op for persistence.

### Patch Changes

- [#3276](https://github.com/Urigo/accounter-fullstack/pull/3276)
  [`6edc9b2`](https://github.com/Urigo/accounter-fullstack/commit/6edc9b27187a9b891b58ae08abdbddff9dcb1fde)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.21.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.21.0)
    (from `3.18.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.21.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.21.0) (from `5.18.1`,
    in `dependencies`)

- [#3277](https://github.com/Urigo/accounter-fullstack/pull/3277)
  [`a584921`](https://github.com/Urigo/accounter-fullstack/commit/a58492135ab1cac146b0a04885bc968b5c5579e8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv@17.4.1` ↗︎](https://www.npmjs.com/package/dotenv/v/17.4.1) (from
    `17.3.1`, in `dependencies`)

- [#3281](https://github.com/Urigo/accounter-fullstack/pull/3281)
  [`917f31e`](https://github.com/Urigo/accounter-fullstack/commit/917f31e956d267704f6d74fb7f3a22d366062135)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.66` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.66) (from
    `3.0.64`, in `dependencies`)
  - Updated dependency [`ai@6.0.146` ↗︎](https://www.npmjs.com/package/ai/v/6.0.146) (from `6.0.141`,
    in `dependencies`)
  - Updated dependency [`playwright@1.59.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.59.1)
    (from `1.59.0`, in `dependencies`)

- [`623ed2b`](https://github.com/Urigo/accounter-fullstack/commit/623ed2b39788764e206241a9c3a628dfec25889e)
  Thanks [@renovate[bot]](https://github.com/renovate%5Bbot%5D)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.68` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.68) (from
    `3.0.66`, in `dependencies`)
  - Updated dependency
    [`@graphql-tools/utils@11.0.1` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/11.0.1)
    (from `11.0.0`, in `dependencies`)
  - Updated dependency [`ai@6.0.154` ↗︎](https://www.npmjs.com/package/ai/v/6.0.154) (from `6.0.146`,
    in `dependencies`)

- [`82f07c2`](https://github.com/Urigo/accounter-fullstack/commit/82f07c25cd88fbcef8d29ef3d32230cfce168caa)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.21.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.21.0)
    (from `3.18.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.21.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.21.0) (from `5.18.1`,
    in `dependencies`)

- [`49651b7`](https://github.com/Urigo/accounter-fullstack/commit/49651b79e6b2cd8b1c01d4c10d12f3be43859d99)
  Thanks [@renovate[bot]](https://github.com/renovate%5Bbot%5D)! - dependencies updates:
  - Updated dependency [`auth0@5.6.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.6.0) (from `5.5.0`,
    in `dependencies`)

- [#3309](https://github.com/Urigo/accounter-fullstack/pull/3309)
  [`7b2c89c`](https://github.com/Urigo/accounter-fullstack/commit/7b2c89c6b655a4f8337d202aecefc688ec99af14)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.69` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.69) (from
    `3.0.68`, in `dependencies`)
  - Updated dependency [`ai@6.0.158` ↗︎](https://www.npmjs.com/package/ai/v/6.0.158) (from `6.0.154`,
    in `dependencies`)
  - Updated dependency [`dotenv@17.4.2` ↗︎](https://www.npmjs.com/package/dotenv/v/17.4.2) (from
    `17.4.1`, in `dependencies`)

- [#3331](https://github.com/Urigo/accounter-fullstack/pull/3331)
  [`28718a0`](https://github.com/Urigo/accounter-fullstack/commit/28718a0a0985ebb2a12c6c6dce8301285d420858)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.69` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.69) (from
    `3.0.68`, in `dependencies`)
  - Updated dependency [`ai@6.0.158` ↗︎](https://www.npmjs.com/package/ai/v/6.0.158) (from `6.0.154`,
    in `dependencies`)
  - Updated dependency [`dotenv@17.4.2` ↗︎](https://www.npmjs.com/package/dotenv/v/17.4.2) (from
    `17.4.1`, in `dependencies`)

- [#3333](https://github.com/Urigo/accounter-fullstack/pull/3333)
  [`a5e6d19`](https://github.com/Urigo/accounter-fullstack/commit/a5e6d19bf96173dde9097985a8df0065b9c3e499)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.71` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.71) (from
    `3.0.69`, in `dependencies`)
  - Updated dependency [`ai@6.0.168` ↗︎](https://www.npmjs.com/package/ai/v/6.0.168) (from `6.0.158`,
    in `dependencies`)

- [#3355](https://github.com/Urigo/accounter-fullstack/pull/3355)
  [`e4eaa04`](https://github.com/Urigo/accounter-fullstack/commit/e4eaa04de797962d545890b92a84bb9b76acf5bf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`auth0@5.7.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.7.0) (from `5.6.0`,
    in `dependencies`)

- [#3356](https://github.com/Urigo/accounter-fullstack/pull/3356)
  [`87afe7a`](https://github.com/Urigo/accounter-fullstack/commit/87afe7a48b76506079e792f492618d53bb6c36fa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@opentelemetry/exporter-trace-otlp-http@0.215.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.215.0)
    (from `0.214.0`, in `dependencies`)
  - Updated dependency
    [`@opentelemetry/resources@2.7.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/2.7.0)
    (from `2.6.1`, in `dependencies`)
  - Updated dependency
    [`@opentelemetry/sdk-node@0.215.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.215.0)
    (from `0.214.0`, in `dependencies`)

- [#3357](https://github.com/Urigo/accounter-fullstack/pull/3357)
  [`f1c33df`](https://github.com/Urigo/accounter-fullstack/commit/f1c33df3dee170eefa5f8b6c3c15f5ae0e1d1705)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@opentelemetry/auto-instrumentations-node@0.73.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.73.0)
    (from `0.72.0`, in `dependencies`)

- [#3387](https://github.com/Urigo/accounter-fullstack/pull/3387)
  [`46f9fc5`](https://github.com/Urigo/accounter-fullstack/commit/46f9fc5592590a765770592efab440a0374e9bde)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`auth0@5.8.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.8.0) (from `5.7.0`,
    in `dependencies`)

- [#3399](https://github.com/Urigo/accounter-fullstack/pull/3399)
  [`2310fd3`](https://github.com/Urigo/accounter-fullstack/commit/2310fd3f4737e939491b095457267389625b1d35)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-tools/utils@11.1.0` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/11.1.0)
    (from `11.0.1`, in `dependencies`)

- [#3406](https://github.com/Urigo/accounter-fullstack/pull/3406)
  [`40cbee3`](https://github.com/Urigo/accounter-fullstack/commit/40cbee3b08a16be72e526d3f001d1f2dee3d5dd0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.10.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.10.0)
    (from `2.9.0`, in `dependencies`)

- [#3421](https://github.com/Urigo/accounter-fullstack/pull/3421)
  [`85390ee`](https://github.com/Urigo/accounter-fullstack/commit/85390ee74f9f84247d572150236acdf95a378740)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`jose@6.2.3` ↗︎](https://www.npmjs.com/package/jose/v/6.2.3) (from `6.2.2`,
    in `dependencies`)

- [#3434](https://github.com/Urigo/accounter-fullstack/pull/3434)
  [`42e1646`](https://github.com/Urigo/accounter-fullstack/commit/42e1646407fd0c620d4558244770daeb920dc36c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.72` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.72) (from
    `3.0.71`, in `dependencies`)
  - Updated dependency [`ai@6.0.169` ↗︎](https://www.npmjs.com/package/ai/v/6.0.169) (from `6.0.168`,
    in `dependencies`)

- [#3437](https://github.com/Urigo/accounter-fullstack/pull/3437)
  [`7e7c2aa`](https://github.com/Urigo/accounter-fullstack/commit/7e7c2aa5d2154b06962a1efa984c3941fc621d66)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@opentelemetry/auto-instrumentations-node@0.74.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.74.0)
    (from `0.73.0`, in `dependencies`)

- [#3438](https://github.com/Urigo/accounter-fullstack/pull/3438)
  [`632c726`](https://github.com/Urigo/accounter-fullstack/commit/632c7265ef63af3a41fab9d96d2b256ba733aa9d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@opentelemetry/exporter-trace-otlp-http@0.216.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.216.0)
    (from `0.215.0`, in `dependencies`)
  - Updated dependency
    [`@opentelemetry/sdk-node@0.216.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.216.0)
    (from `0.215.0`, in `dependencies`)

- [#3440](https://github.com/Urigo/accounter-fullstack/pull/3440)
  [`1ad8a10`](https://github.com/Urigo/accounter-fullstack/commit/1ad8a10f3dd92b38c04ccea15b90cc7f9dc43887)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.4.2` ↗︎](https://www.npmjs.com/package/zod/v/4.4.2) (from `4.3.6`, in
    `dependencies`)

- [#3441](https://github.com/Urigo/accounter-fullstack/pull/3441)
  [`2f426cb`](https://github.com/Urigo/accounter-fullstack/commit/2f426cb804fc51c05a06a1e4b6a38bb11a71981f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`auth0@5.9.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.9.0) (from `5.8.0`,
    in `dependencies`)

- [#3454](https://github.com/Urigo/accounter-fullstack/pull/3454)
  [`0b654ef`](https://github.com/Urigo/accounter-fullstack/commit/0b654ef08495e1632ccc75942d6a1a3142924d9f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.75` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.75) (from
    `3.0.72`, in `dependencies`)
  - Updated dependency
    [`@opentelemetry/resources@2.7.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/2.7.1)
    (from `2.7.0`, in `dependencies`)
  - Updated dependency [`ai@6.0.175` ↗︎](https://www.npmjs.com/package/ai/v/6.0.175) (from `6.0.169`,
    in `dependencies`)
  - Updated dependency [`auth0@5.9.1` ↗︎](https://www.npmjs.com/package/auth0/v/5.9.1) (from `5.9.0`,
    in `dependencies`)
  - Updated dependency [`zod@4.4.3` ↗︎](https://www.npmjs.com/package/zod/v/4.4.3) (from `4.4.2`, in
    `dependencies`)

- [#3478](https://github.com/Urigo/accounter-fullstack/pull/3478)
  [`8425d70`](https://github.com/Urigo/accounter-fullstack/commit/8425d70751f1abbbd1195d45fc1ee86ee2f7a49a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@opentelemetry/auto-instrumentations-node@0.75.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.75.0)
    (from `0.74.0`, in `dependencies`)

- [#3479](https://github.com/Urigo/accounter-fullstack/pull/3479)
  [`1bf66e2`](https://github.com/Urigo/accounter-fullstack/commit/1bf66e264e8ea2d3c1b75cab8097dc583205cf67)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.14.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.14.0) (from
    `16.13.2`, in `dependencies`)

- [#3480](https://github.com/Urigo/accounter-fullstack/pull/3480)
  [`3c07e11`](https://github.com/Urigo/accounter-fullstack/commit/3c07e11ca246b78f66d23a9f588e38f4190d44ff)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@opentelemetry/exporter-trace-otlp-http@0.217.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.217.0)
    (from `0.216.0`, in `dependencies`)
  - Updated dependency
    [`@opentelemetry/sdk-node@0.217.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.217.0)
    (from `0.216.0`, in `dependencies`)

- [#3503](https://github.com/Urigo/accounter-fullstack/pull/3503)
  [`dab1752`](https://github.com/Urigo/accounter-fullstack/commit/dab17529ee68305203d59d8a195763191baea3d5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.76` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.76) (from
    `3.0.75`, in `dependencies`)
  - Updated dependency [`ai@6.0.177` ↗︎](https://www.npmjs.com/package/ai/v/6.0.177) (from `6.0.175`,
    in `dependencies`)

- [#3506](https://github.com/Urigo/accounter-fullstack/pull/3506)
  [`b68dc3a`](https://github.com/Urigo/accounter-fullstack/commit/b68dc3ab5b3653de616077734ffa6ae9401d4307)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.76` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.76) (from
    `3.0.75`, in `dependencies`)
  - Updated dependency [`ai@6.0.177` ↗︎](https://www.npmjs.com/package/ai/v/6.0.177) (from `6.0.175`,
    in `dependencies`)

- [#3523](https://github.com/Urigo/accounter-fullstack/pull/3523)
  [`0766292`](https://github.com/Urigo/accounter-fullstack/commit/076629232304ce0849cbe7ed482490f4fb7142d3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`playwright@1.60.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.60.0)
    (from `1.59.1`, in `dependencies`)

- [#3529](https://github.com/Urigo/accounter-fullstack/pull/3529)
  [`c5fa247`](https://github.com/Urigo/accounter-fullstack/commit/c5fa2473b65541be39353e33f981fb6421bb2067)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@opentelemetry/exporter-trace-otlp-http@0.218.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.218.0)
    (from `0.217.0`, in `dependencies`)
  - Updated dependency
    [`@opentelemetry/sdk-node@0.218.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.218.0)
    (from `0.217.0`, in `dependencies`)
  - Updated dependency
    [`@opentelemetry/semantic-conventions@1.41.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.41.1)
    (from `1.40.0`, in `dependencies`)

- [#3533](https://github.com/Urigo/accounter-fullstack/pull/3533)
  [`26e9fe8`](https://github.com/Urigo/accounter-fullstack/commit/26e9fe8afc31b5b2c01e7248a8cf665e4c541ef8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`auth0@5.10.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.10.0) (from
    `5.9.1`, in `dependencies`)

- [#3534](https://github.com/Urigo/accounter-fullstack/pull/3534)
  [`54c0e4b`](https://github.com/Urigo/accounter-fullstack/commit/54c0e4b840e1efea5744647745a1b031cfa0f5de)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.77` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.77) (from
    `3.0.76`, in `dependencies`)
  - Updated dependency [`ai@6.0.180` ↗︎](https://www.npmjs.com/package/ai/v/6.0.180) (from `6.0.177`,
    in `dependencies`)

- [#3535](https://github.com/Urigo/accounter-fullstack/pull/3535)
  [`e5bd5da`](https://github.com/Urigo/accounter-fullstack/commit/e5bd5da7521a7b114f383334433d61ea5b552d52)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@opentelemetry/auto-instrumentations-node@0.76.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.76.0)
    (from `0.75.0`, in `dependencies`)

- [#3536](https://github.com/Urigo/accounter-fullstack/pull/3536)
  [`c4ea865`](https://github.com/Urigo/accounter-fullstack/commit/c4ea865b58cf1d25c32aca53f71b69cff0252504)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.78` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.78) (from
    `3.0.77`, in `dependencies`)
  - Updated dependency [`ai@6.0.184` ↗︎](https://www.npmjs.com/package/ai/v/6.0.184) (from `6.0.180`,
    in `dependencies`)

- [#3548](https://github.com/Urigo/accounter-fullstack/pull/3548)
  [`c6555f5`](https://github.com/Urigo/accounter-fullstack/commit/c6555f5d6a731b05f26ae58a47c485a905e4ec55)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.2.1` ↗︎](https://www.npmjs.com/package/date-fns/v/4.2.1) (from
    `4.1.0`, in `dependencies`)

- [#3549](https://github.com/Urigo/accounter-fullstack/pull/3549)
  [`53a4629`](https://github.com/Urigo/accounter-fullstack/commit/53a4629c4cd2ce346f4a8740117994f3f0913981)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.21.0` ↗︎](https://www.npmjs.com/package/pg/v/8.21.0) (from `8.20.0`, in
    `dependencies`)

- [#3551](https://github.com/Urigo/accounter-fullstack/pull/3551)
  [`9d9ce57`](https://github.com/Urigo/accounter-fullstack/commit/9d9ce57f4058c0d66b8c1ea383030a57692fe607)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.2.1` ↗︎](https://www.npmjs.com/package/date-fns/v/4.2.1) (from
    `4.1.0`, in `dependencies`)
  - Updated dependency [`pg@8.21.0` ↗︎](https://www.npmjs.com/package/pg/v/8.21.0) (from `8.20.0`, in
    `dependencies`)

- [#3553](https://github.com/Urigo/accounter-fullstack/pull/3553)
  [`ae5aa31`](https://github.com/Urigo/accounter-fullstack/commit/ae5aa311e4beb3d5b9ded7a0c0fadaf00b796e2e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.79` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.79) (from
    `3.0.78`, in `dependencies`)
  - Updated dependency [`ai@6.0.191` ↗︎](https://www.npmjs.com/package/ai/v/6.0.191) (from `6.0.184`,
    in `dependencies`)

- [#3555](https://github.com/Urigo/accounter-fullstack/pull/3555)
  [`ab8788f`](https://github.com/Urigo/accounter-fullstack/commit/ab8788f53772712f092e2d0407db9e97ab7c8d93)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@172.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/172.0.0)
    (from `171.4.0`, in `dependencies`)

- [#3559](https://github.com/Urigo/accounter-fullstack/pull/3559)
  [`43b3575`](https://github.com/Urigo/accounter-fullstack/commit/43b3575f981c01e3caafc7170cb30358ed227c3b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.3.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.3.0) (from
    `4.2.1`, in `dependencies`)

- [#3597](https://github.com/Urigo/accounter-fullstack/pull/3597)
  [`6f771a1`](https://github.com/Urigo/accounter-fullstack/commit/6f771a1b9cb28b7ad9e7d474c7e8c3d8d11b4c76)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`graphql-modules@3.1.2` ↗︎](https://www.npmjs.com/package/graphql-modules/v/3.1.2) (from
    `3.1.1`, in `dependencies`)

- [#3599](https://github.com/Urigo/accounter-fullstack/pull/3599)
  [`4405b3a`](https://github.com/Urigo/accounter-fullstack/commit/4405b3abf883827c5580131abdeba32552d82196)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`iconv-lite@0.7.2` ↗︎](https://www.npmjs.com/package/iconv-lite/v/0.7.2) (to
    `dependencies`)

- [#3602](https://github.com/Urigo/accounter-fullstack/pull/3602)
  [`d7bf0d0`](https://github.com/Urigo/accounter-fullstack/commit/d7bf0d0ffcf090a9cddb0e72b8c341fc4481ba0a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`auth0@5.11.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.11.0) (from
    `5.10.0`, in `dependencies`)

- [#3603](https://github.com/Urigo/accounter-fullstack/pull/3603)
  [`cca7787`](https://github.com/Urigo/accounter-fullstack/commit/cca778797ff2252e52bf9dcf0777e2d385ac68d3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.4.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.4.0) (from
    `4.3.0`, in `dependencies`)

- [#3607](https://github.com/Urigo/accounter-fullstack/pull/3607)
  [`6da07f4`](https://github.com/Urigo/accounter-fullstack/commit/6da07f4608d42de0883cd868595db4f36ec9dcff)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@173.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/173.0.0)
    (from `172.0.0`, in `dependencies`)

- [#3613](https://github.com/Urigo/accounter-fullstack/pull/3613)
  [`7397aad`](https://github.com/Urigo/accounter-fullstack/commit/7397aad6a9bf7d120218e6a8274a539eb1e76160)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.81` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.81) (from
    `3.0.79`, in `dependencies`)
  - Updated dependency [`ai@6.0.196` ↗︎](https://www.npmjs.com/package/ai/v/6.0.196) (from `6.0.191`,
    in `dependencies`)
  - Updated dependency [`graphql@16.14.1` ↗︎](https://www.npmjs.com/package/graphql/v/16.14.1) (from
    `16.14.0`, in `dependencies`)

- [#3622](https://github.com/Urigo/accounter-fullstack/pull/3622)
  [`727b0c5`](https://github.com/Urigo/accounter-fullstack/commit/727b0c5ad0bdf367ded4679732e9e824eff29957)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.21.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.21.1)
    (from `3.21.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.21.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.21.1) (from `5.21.0`,
    in `dependencies`)

- [#3631](https://github.com/Urigo/accounter-fullstack/pull/3631)
  [`41dca35`](https://github.com/Urigo/accounter-fullstack/commit/41dca350ddec11ae86fa82735ca3d1de0387f119)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@google-cloud/pubsub@5.3.1` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/5.3.1)
    (from `5.3.0`, in `dependencies`)
  - Updated dependency [`ai@6.0.197` ↗︎](https://www.npmjs.com/package/ai/v/6.0.197) (from `6.0.196`,
    in `dependencies`)

- [#3652](https://github.com/Urigo/accounter-fullstack/pull/3652)
  [`73620a0`](https://github.com/Urigo/accounter-fullstack/commit/73620a012315439962fb2e161143b08db1d6dba0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.21.2` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.21.2)
    (from `3.21.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.21.2` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.21.2) (from `5.21.1`,
    in `dependencies`)

- [#3654](https://github.com/Urigo/accounter-fullstack/pull/3654)
  [`86b253d`](https://github.com/Urigo/accounter-fullstack/commit/86b253d5c2164b3c255cde626f8861fb5c5717b8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@6.0.198` ↗︎](https://www.npmjs.com/package/ai/v/6.0.198) (from `6.0.197`,
    in `dependencies`)

- [#3662](https://github.com/Urigo/accounter-fullstack/pull/3662)
  [`ba2ac1a`](https://github.com/Urigo/accounter-fullstack/commit/ba2ac1a6aae3bb17d8d28e37ef496367c8959481)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.82` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.82) (from
    `3.0.81`, in `dependencies`)
  - Updated dependency [`ai@6.0.199` ↗︎](https://www.npmjs.com/package/ai/v/6.0.199) (from `6.0.198`,
    in `dependencies`)
  - Updated dependency [`graphql@16.14.2` ↗︎](https://www.npmjs.com/package/graphql/v/16.14.2) (from
    `16.14.1`, in `dependencies`)

- [#3683](https://github.com/Urigo/accounter-fullstack/pull/3683)
  [`a19aa30`](https://github.com/Urigo/accounter-fullstack/commit/a19aa3051d2971210a0cc37af71d3db6e3904c0a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.84` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.84) (from
    `3.0.82`, in `dependencies`)
  - Updated dependency
    [`@graphql-hive/yoga@0.48.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.48.1) (from
    `0.48.0`, in `dependencies`)
  - Updated dependency [`ai@6.0.205` ↗︎](https://www.npmjs.com/package/ai/v/6.0.205) (from `6.0.199`,
    in `dependencies`)

- [#3686](https://github.com/Urigo/accounter-fullstack/pull/3686)
  [`d3ee089`](https://github.com/Urigo/accounter-fullstack/commit/d3ee089369df5ec84e858caedcfc218f2425fc05)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`auth0@5.12.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.12.0) (from
    `5.11.0`, in `dependencies`)

- [#3698](https://github.com/Urigo/accounter-fullstack/pull/3698)
  [`2df2d72`](https://github.com/Urigo/accounter-fullstack/commit/2df2d7242ec7d671ad7b90735caf1b1ff670631c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@opentelemetry/exporter-trace-otlp-http@0.219.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.219.0)
    (from `0.218.0`, in `dependencies`)
  - Updated dependency
    [`@opentelemetry/resources@2.8.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/2.8.0)
    (from `2.7.1`, in `dependencies`)
  - Updated dependency
    [`@opentelemetry/sdk-node@0.219.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.219.0)
    (from `0.218.0`, in `dependencies`)

- [#3699](https://github.com/Urigo/accounter-fullstack/pull/3699)
  [`fed5553`](https://github.com/Urigo/accounter-fullstack/commit/fed5553c11d9b2ba8cc2f2f54010589bf959a6dd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@opentelemetry/auto-instrumentations-node@0.77.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.77.0)
    (from `0.76.0`, in `dependencies`)

- [#3703](https://github.com/Urigo/accounter-fullstack/pull/3703)
  [`fb74946`](https://github.com/Urigo/accounter-fullstack/commit/fb7494648b7e0a73d72e802c4dbff791e3583767)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`playwright@1.61.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.61.0)
    (from `1.60.0`, in `dependencies`)

- [#3705](https://github.com/Urigo/accounter-fullstack/pull/3705)
  [`ede5450`](https://github.com/Urigo/accounter-fullstack/commit/ede5450e183c15b058af595030aeed0e2e7565bd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@6.0.206` ↗︎](https://www.npmjs.com/package/ai/v/6.0.206) (from `6.0.205`,
    in `dependencies`)

- [#3720](https://github.com/Urigo/accounter-fullstack/pull/3720)
  [`452d0ed`](https://github.com/Urigo/accounter-fullstack/commit/452d0ede302ac26f9aad5d76afc53e72d6d99977)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.85` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.85) (from
    `3.0.84`, in `dependencies`)
  - Updated dependency [`ai@6.0.208` ↗︎](https://www.npmjs.com/package/ai/v/6.0.208) (from `6.0.206`,
    in `dependencies`)

- [#3737](https://github.com/Urigo/accounter-fullstack/pull/3737)
  [`c1618a5`](https://github.com/Urigo/accounter-fullstack/commit/c1618a506e72e0dcffb01e6168d9eecd8c817bc7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.22.0` ↗︎](https://www.npmjs.com/package/pg/v/8.22.0) (from `8.21.0`, in
    `dependencies`)

- [#3599](https://github.com/Urigo/accounter-fullstack/pull/3599)
  [`4405b3a`](https://github.com/Urigo/accounter-fullstack/commit/4405b3abf883827c5580131abdeba32552d82196)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New SHAAM File Import Feature**:
  Introduced a new `importShaamFile` resolver and `ShaamImportProvider` to facilitate onboarding by
  importing SHAAM uniform-format files.
  - **Encoding Support**: Added `iconv-lite` to handle Windows-1255 encoding, ensuring correct
    processing of legacy SHAAM file formats.
  - **Database Enhancements**: Updated `BusinessesProvider`, `FinancialEntitiesProvider`, and
    `SortCodesProvider` to support transactional inserts with custom `PoolClient` instances.

- [#3616](https://github.com/Urigo/accounter-fullstack/pull/3616)
  [`1c90011`](https://github.com/Urigo/accounter-fullstack/commit/1c900116aecf46c79dd45c471ba1082d37fc5a15)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - tracking and displaying maximum dates
  (event, debit, and document dates) alongside minimum dates across charges, ledger records, and
  transactions. It updates the GraphQL schema, helper functions, and the frontend DateCell component
  to display date ranges when they differ.

- [#3608](https://github.com/Urigo/accounter-fullstack/pull/3608)
  [`0c07b61`](https://github.com/Urigo/accounter-fullstack/commit/0c07b61aa16ed7f69d578301f61e1183d12f5383)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Migrations and backend updates to support
  Otsar Hahayal bank accounts and credit cards within the user context

- [#3532](https://github.com/Urigo/accounter-fullstack/pull/3532)
  [`2aaf98f`](https://github.com/Urigo/accounter-fullstack/commit/2aaf98f3ae68b26f367e179d99447c5ce04fd67f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add per-tenant provider credentials system
  with encrypted storage. Includes a new `provider_credentials` database table, AES-256-GCM
  encryption helpers, payload schemas for credential types, a `ProviderCredentialsProvider` with
  full CRUD operations, and a GraphQL module exposing queries and mutations for managing provider
  credentials per tenant.

- [#3324](https://github.com/Urigo/accounter-fullstack/pull/3324)
  [`c83b2b8`](https://github.com/Urigo/accounter-fullstack/commit/c83b2b83326b8bedd10070ced91c2aa271ef4b0d)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Update**: Added an
  `is_locked` column to the `dynamic_report_templates` table to support template locking
  functionality.
  - **New Annual Audit Step**: Implemented Step 09 in the annual audit flow, allowing users to
    select and lock a final dynamic report template for a specific fiscal year.
  - **Template Management**: Added new mutations and provider methods to lock and unlock dynamic
    report templates, with logic to prevent modification of locked templates.
  - **Audit Status Tracking**: Enhanced the `annual_audit_step_status` table to include an
    `evidence_json` field for storing step-specific metadata, such as the locked template name.

- [#3691](https://github.com/Urigo/accounter-fullstack/pull/3691)
  [`cfe4575`](https://github.com/Urigo/accounter-fullstack/commit/cfe4575d249a35b8c9929b1976d1eb320d05658b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Backend Schema & Logic**: Extended the
  GraphQL schema to support `listBusinessUsers`, `listInvitations`, `removeBusinessUser`, and
  `revokeInvitation`. Implemented corresponding providers and resolvers with strict tenant-based
  scoping and RBAC enforcement.
  - **Security & Reliability**: Added comprehensive audit logging for sensitive actions, implemented
    tenant-isolation guards in database queries, and ensured robust error handling for API
    interactions.

- [#3743](https://github.com/Urigo/accounter-fullstack/pull/3743)
  [`7cc5c7d`](https://github.com/Urigo/accounter-fullstack/commit/7cc5c7d10015fafec12c3c3fe1e8c6d4d04b19c9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Recognize the issuing business in the v2
  email-ingestion control step: the `requestIngestControl` flow now resolves the provider business
  from gateway-supplied sender evidence under the tenant's RLS context, loads its email-listener
  config, and binds the recognized business into the ingest grant (new nullable
  `email_ingestion_grants.business_id` column) so downstream stages can attribute documents without
  trusting gateway input. Adds `IngestControlInput.senderEvidence` and
  `IngestControlDecision.businessEmailConfig` to the schema.

- [#3596](https://github.com/Urigo/accounter-fullstack/pull/3596)
  [`afcb4fb`](https://github.com/Urigo/accounter-fullstack/commit/afcb4fb58c9ffd614b3d442b40ac0aa5463027df)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Charge Type Filtering**: Added a new
  multi-select filter that allows users to filter charges by their specific concrete type (e.g.,
  SalaryCharge, ConversionCharge) instead of just income/expense.
  - **Business Trip Filtering**: Introduced a searchable multi-select filter to narrow down charges
    associated with specific business trips.
  - **Missing Counterparty Detection**: Added a toggle to identify charges with missing counterparty
    information, specifically targeting transactions without a business or documents missing
    creditor/debtor details.

- [#3765](https://github.com/Urigo/accounter-fullstack/pull/3765)
  [`9329f5e`](https://github.com/Urigo/accounter-fullstack/commit/9329f5e8255c74cbec3d425c7000bbf479ee8ac3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **OCR at ingest time**:
  `prepareDocuments` now calls `getOcrData` to classify documents via Anthropic, matching the legacy
  upload path.
  - **Remarks override**: Email ingestion documents now override the OCR-derived remarks with an
    email identifier (`email-ingestion: {messageId}`), consistent with the legacy resolver.
  - **Test coverage**: Updated tests to mock `AnthropicProvider.extractInvoiceDetails` and verify
    that documents are classified (INVOICE) rather than UNPROCESSED, and that the recognized
    business is attributed as the creditor.

- [#3599](https://github.com/Urigo/accounter-fullstack/pull/3599)
  [`4405b3a`](https://github.com/Urigo/accounter-fullstack/commit/4405b3abf883827c5580131abdeba32552d82196)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Encoding Support**: Added `iconv-lite`
  to handle Windows-1255 encoding, ensuring correct processing of legacy SHAAM file formats.

- [#3651](https://github.com/Urigo/accounter-fullstack/pull/3651)
  [`d4b5bb5`](https://github.com/Urigo/accounter-fullstack/commit/d4b5bb5a7c969c4112720b0e772dd988e46d8e98)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Multi-tenant Email Ingestion
  Architecture**: Implemented a new v2 email ingestion pipeline routing inbound mail through
  Cloudflare Email to a private Gateway, with authoritative tenant resolution and data persistence
  handled by the Server.
  - **Security and Authenticity**: Added cryptographic authenticity verification (HMAC-SHA256) for
    Cloudflare-to-Gateway requests, alongside nonce-based replay protection and IP allowlisting.
  - **Tenant Isolation and RLS**: Hardened server-side ingestion writes by pinning transactions to
    the grant-validated tenant's RLS context, ensuring that `tenant_isolation` policies are enforced
    as defense-in-depth.
  - **Greenfield Gateway Service**: Scaffolded a new, independent `packages/email-ingestion-gateway`
    service that avoids runtime coupling with the legacy `gmail-listener` package.
  - **Server Module Migration**: Renamed shared ingestion logic to the `email-ingestion` module and
    established a backward-compatible shim for the legacy listener.

- [#3330](https://github.com/Urigo/accounter-fullstack/pull/3330)
  [`6557915`](https://github.com/Urigo/accounter-fullstack/commit/6557915a9be166ab3959525adfcfe75c90ccf1b7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Annual Audit Steps**: Implemented
  Step 10 (Export Trial Balance) and Step 11 (Depreciation Report) into the annual audit workflow.
  - **Shared Logic Abstraction**: Introduced a reusable hook `useSetAnnualAuditStepStatus` to
    centralize status update logic and added utility functions for depreciation report filters.
  - **Enhanced Reporting**: Added PDF printing capabilities to the depreciation report and updated
    routing to support dynamic filter parameters.

- [#3591](https://github.com/Urigo/accounter-fullstack/pull/3591)
  [`c4fabc7`](https://github.com/Urigo/accounter-fullstack/commit/c4fabc77f760bb222fd560e05254a1b0dc1bd3a9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Multi-Business Tenancy Foundation**:
  Implemented a foundational shift from a single-business model to a request-level business scope
  model, enabling multi-business reads while maintaining strict single-business write targeting.
  - **Auth Context & Scope Resolution**: Updated authentication providers to resolve all user
    memberships and introduced a `ScopeProvider` to handle read-scope precedence (args ⊆ header ⊆
    memberships) and write-target validation.
  - **Database RLS Migration**: Added `app.current_business_scope` session variables and updated RLS
    policies to support multi-business reads via `ANY` predicates, while keeping write operations
    pinned to a single business.
  - **GraphQL Contract Hard-Cut**: Replaced the legacy `adminBusinessId` field in `userContext` with
    a robust `memberships` and `activeReadScope` structure, requiring a hard-cut migration of
    server-side consumers.
  - **Module Migrations & Guardrails**: Migrated high-traffic modules (charges, reports, ledger,
    salaries) to use the new scope helper and added a repository-wide lint guard to prevent future
    regressions to single-business admin context fallbacks.

- [#3527](https://github.com/Urigo/accounter-fullstack/pull/3527)
  [`0543dc3`](https://github.com/Urigo/accounter-fullstack/commit/0543dc39d252524120bfb70890e21fc0c191d317)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Super-Admin Infrastructure**:
  Introduced a `super_admins` database table and associated RLS policies to manage platform-level
  administrative privileges, preventing unauthorized self-promotion.
  - **Client Onboarding**: Implemented the `bootstrapNewClient` GraphQL mutation, enabling the
    automated, transactional provisioning of new client tenants, including business entities, tax
    categories, and user contexts.
  - **Security & RLS Enhancements**: Refined Row-Level Security (RLS) policies to support the
    bootstrap flow, including a root-level insert policy and read-only access for super-admin
    verification.
  - **Code Refactoring**: Moved deterministic UUID generation to a shared utility module and
    introduced `EntityEnsureProvider` to standardize the creation of financial entities across the
    system.

- [#3315](https://github.com/Urigo/accounter-fullstack/pull/3315)
  [`6147f4f`](https://github.com/Urigo/accounter-fullstack/commit/6147f4f271db1f76e54185c679a7ca65f0f59f06)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema**: Added a new table
  `annual_audit_step_status` to track the status of annual audit steps, including support for notes
  and evidence.
  - **GraphQL Module**: Introduced a new `annual_audit` GraphQL module to manage audit step
    statuses, including queries for fetching statuses and mutations for updating them.

- [#3595](https://github.com/Urigo/accounter-fullstack/pull/3595)
  [`ff84f71`](https://github.com/Urigo/accounter-fullstack/commit/ff84f71ad6e3c5e5f002f4d906154a423c0df70b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **Backend Context Resolution**: Updated
  the AdminContextProvider to dynamically resolve the owner ID based on the active read scope,
  improving support for multi-business environments.
  - **User Context Enrichment**: Enhanced the user context resolver to fetch and display business
    names for memberships by integrating with the FinancialEntitiesProvider.

- [#3462](https://github.com/Urigo/accounter-fullstack/pull/3462)
  [`37ab0a3`](https://github.com/Urigo/accounter-fullstack/commit/37ab0a37e8a8cbe600d19322470a360ea909659f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Scraper Ingestion Module**:
  Introduced a new server module to handle scraper data ingestion, including GraphQL resolvers,
  providers, and type definitions.
  - **Database Migrations**: Added new database migrations to implement unique constraints for
    various transaction tables to improve data deduplication.
  - **Validation Logic**: Implemented helper functions to validate and map incoming transaction data
    from various scrapers before database insertion.

- [#3327](https://github.com/Urigo/accounter-fullstack/pull/3327)
  [`9f8c7d3`](https://github.com/Urigo/accounter-fullstack/commit/9f8c7d3e03c40e33ed700ddfcc4536efa07dc895)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Refactoring**:
  Introduced a dedicated `bank_deposits` table to centralize deposit information, moving fields like
  `account_id` out of the `charges_bank_deposits` junction table.
  - **GraphQL API Updates**: Updated GraphQL queries and mutations to support the new
    `bank_deposits` structure, including new fields for deposit metadata and improved deposit
    creation flows.
  - **Enhanced Deposit Management**: Added new hooks and logic to better handle relevant deposits
    for charges, including conflict detection and improved assignment workflows.

- [#3317](https://github.com/Urigo/accounter-fullstack/pull/3317)
  [`9a2e63f`](https://github.com/Urigo/accounter-fullstack/commit/9a2e63feb0769e4ddc776ec8584031c5fbfcabea)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Opening Balance Step Activation**:
  Implemented the logic and UI for the 'Opening Balance' step in the annual audit flow, including
  user type classification (New, Migrating, Continuing).
  - **Backend Integration**: Added a new GraphQL query to fetch the opening balance status and a
    mutation to save accountant approvals for this step.
  - **UI Components**: Introduced new UI components, including an 'ApprovalControl' for status
    updates and an 'Alert' component for displaying configuration or status information.

- [#3600](https://github.com/Urigo/accounter-fullstack/pull/3600)
  [`498dbdd`](https://github.com/Urigo/accounter-fullstack/commit/498dbddfa7ed716da5d4f1e7fb1a980b92600c6d)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Write-Target Logic Update**: Updated
  the `TenantAwareDBClient` to prioritize a single business ID from the `X-Business-Scope` header as
  the write-target, falling back to the primary tenant business only when necessary.
  - **Enhanced Integration Testing**: Added a comprehensive integration test suite that validates
    RLS enforcement across various membership and scope combinations, ensuring data integrity during
    write operations.
  - **Test Coverage Improvements**: Expanded unit tests for `TenantAwareDBClient` to cover edge
    cases where the primary business ID is absent but a single scoped business is present.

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

- [#3545](https://github.com/Urigo/accounter-fullstack/pull/3545)
  [`89cd003`](https://github.com/Urigo/accounter-fullstack/commit/89cd003eb5fc0a59184bb9c3518dd81423217c70)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - adds
  `updateDeposit(id, name?, openDate?, closeDate?)` GraphQL mutation — merges provided fields with
  existing record so omitted fields are preserved. The provider's `updateBankDeposit` method was
  already in place; only the schema and resolver were missing.

- [`82f07c2`](https://github.com/Urigo/accounter-fullstack/commit/82f07c25cd88fbcef8d29ef3d32230cfce168caa)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Developer Authentication Bypass**:
  Introduced a new development-only authentication mechanism that allows bypassing Auth0. This
  enables developers to impersonate seeded demo users by setting specific environment variables and
  passing an `X-Dev-Auth` header.
  - **Client-Side Integration**: Modified the client application to conditionally use the new dev
    authentication flow, affecting how authentication tokens are provided to URQL and how user
    context and protected routes are handled. New environment variables (`VITE_DEV_AUTH`,
    `VITE_DEV_AUTH_USER_ID`) were added for client-side configuration.
  - **Server-Side Authentication Plugin**: Updated the server's authentication plugin to detect and
    prioritize the `X-Dev-Auth` header when the `ALLOW_DEV_AUTH` environment variable is enabled. A
    new `handleDevBypassAuth` function was implemented to resolve user context based on the provided
    user ID from the dev auth header.
  - **Enhanced Demo Data Seeding**: The demo data seeding script (`seed-demo-data.ts`) was updated
    to automatically seed deterministic demo users (admin and accountant) and print their IDs. This
    facilitates easy setup for local development using the new dev authentication bypass.
  - **Documentation Update**: The `demo-staging-guide.md` documentation was updated with clear
    instructions on how to set up and use the local development authentication bypass, including
    environment variable configuration and role switching.

- [#3598](https://github.com/Urigo/accounter-fullstack/pull/3598)
  [`df97c5a`](https://github.com/Urigo/accounter-fullstack/commit/df97c5a07c23befddb48404ffc592f68fc70b828)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **Database Schema Update**: Updated the
  `sort_codes` table to use a composite primary key of `(key, owner_id)` to prevent multi-tenant ID
  collisions.
  - **API and Data Loader Refactoring**: Refactored `SortCodesProvider` and associated GraphQL
    resolvers to support multi-tenant lookups by `ownerId`, replacing single-key lookups with
    composite key loaders.

- [#3629](https://github.com/Urigo/accounter-fullstack/pull/3629)
  [`4c184a9`](https://github.com/Urigo/accounter-fullstack/commit/4c184a98a938e1b3e6554a6c233b15863b27fd66)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bump Node.js runtime to v26.3.0; update
  @types/node to 25.9.2 and replace ts-node with tsx for Node 26 ESM loader compatibility.

- [#3554](https://github.com/Urigo/accounter-fullstack/pull/3554)
  [`5d1b2a3`](https://github.com/Urigo/accounter-fullstack/commit/5d1b2a373dd76f12186fff325d57d80bfd286fec)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Scraper Implementation**: Added a
  comprehensive scraper for Otsar Hahayal, supporting ILS, foreign currency, and credit card
  transactions.
  - **Database Schema & Migrations**: Introduced new database tables for Otsar Hahayal transactions
    and updated the ingestion pipeline with necessary triggers and constraints.
  - **Infrastructure Integration**: Integrated the new scraper into the existing system, including
    GraphQL mutation updates and UI configuration support.

- [#3693](https://github.com/Urigo/accounter-fullstack/pull/3693)
  [`4964253`](https://github.com/Urigo/accounter-fullstack/commit/49642538e56f3982382738aac792cba2803cc46f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Refactors Row-Level Security (RLS) testing
  infrastructure by extracting shared role-management utilities into a reusable helper module, and
  adds comprehensive integration tests for the read-side (USING clause) of the tenant_isolation
  policy.

- [#3311](https://github.com/Urigo/accounter-fullstack/pull/3311)
  [`b201e9e`](https://github.com/Urigo/accounter-fullstack/commit/b201e9eae9a6c8be4d3aba338448cffc40403956)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Update**: Added
  'date_established' and 'initial_accounter_year' columns to the 'user_context' table via a new
  migration.
  - **API and Type Updates**: Updated GraphQL type definitions, resolvers, and internal TypeScript
    types to include the new business context fields.
  - **Testing**: Updated integration tests and context builders to support and verify the new
    business date fields.

- [`1388d18`](https://github.com/Urigo/accounter-fullstack/commit/1388d1853c367ea777f79aa2f72970c05a46a2ba)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Claude Code Configuration**: Added
  comprehensive configuration for Claude Code, including root instructions, path-scoped rules, and
  team-shared settings to ensure consistent behavior across the monorepo.
  - **Domain-Specific Skills and Agents**: Implemented custom skills for issue fixing and GraphQL
    module management, along with specialized agents for code review and schema analysis to improve
    developer productivity.
  - **Package-Level Conventions**: Introduced package-specific CLAUDE.md files for server and client
    packages to provide targeted guidance on architecture, testing, and development workflows.
  - **Slash Commands**: Added slash commands for common tasks like scaffolding new GraphQL modules,
    running code generation, and executing module-specific tests.

- [#3385](https://github.com/Urigo/accounter-fullstack/pull/3385)
  [`ad314b8`](https://github.com/Urigo/accounter-fullstack/commit/ad314b85a198434e55aa302b09cb3581032e8b7e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Backend Schema Migration**: Updated the
  GraphQL schema and Zod validation to use an explicit-node format, replacing legacy hint arrays
  with a clear nodeType-based structure.
  - **Legacy Template Migration**: Implemented an in-memory migration helper to automatically
    convert legacy templates to the new explicit-leaf format upon loading.
  - **Tree Data Model**: Refactored the report tree to treat financial entities as explicit leaf
    nodes, ensuring consistent state management and single-presence enforcement.
- Updated dependencies
  [[`917f31e`](https://github.com/Urigo/accounter-fullstack/commit/917f31e956d267704f6d74fb7f3a22d366062135),
  [`623ed2b`](https://github.com/Urigo/accounter-fullstack/commit/623ed2b39788764e206241a9c3a628dfec25889e),
  [`a5e6d19`](https://github.com/Urigo/accounter-fullstack/commit/a5e6d19bf96173dde9097985a8df0065b9c3e499),
  [`bc2920d`](https://github.com/Urigo/accounter-fullstack/commit/bc2920d07ce3071c37ad8d3e2d733c9d8414e626),
  [`0b654ef`](https://github.com/Urigo/accounter-fullstack/commit/0b654ef08495e1632ccc75942d6a1a3142924d9f),
  [`1bf66e2`](https://github.com/Urigo/accounter-fullstack/commit/1bf66e264e8ea2d3c1b75cab8097dc583205cf67),
  [`7397aad`](https://github.com/Urigo/accounter-fullstack/commit/7397aad6a9bf7d120218e6a8274a539eb1e76160),
  [`ba2ac1a`](https://github.com/Urigo/accounter-fullstack/commit/ba2ac1a6aae3bb17d8d28e37ef496367c8959481),
  [`a19aa30`](https://github.com/Urigo/accounter-fullstack/commit/a19aa3051d2971210a0cc37af71d3db6e3904c0a),
  [`1ad8a10`](https://github.com/Urigo/accounter-fullstack/commit/1ad8a10f3dd92b38c04ccea15b90cc7f9dc43887),
  [`0b654ef`](https://github.com/Urigo/accounter-fullstack/commit/0b654ef08495e1632ccc75942d6a1a3142924d9f),
  [`1ad8a10`](https://github.com/Urigo/accounter-fullstack/commit/1ad8a10f3dd92b38c04ccea15b90cc7f9dc43887),
  [`0b654ef`](https://github.com/Urigo/accounter-fullstack/commit/0b654ef08495e1632ccc75942d6a1a3142924d9f),
  [`1ad8a10`](https://github.com/Urigo/accounter-fullstack/commit/1ad8a10f3dd92b38c04ccea15b90cc7f9dc43887),
  [`0b654ef`](https://github.com/Urigo/accounter-fullstack/commit/0b654ef08495e1632ccc75942d6a1a3142924d9f),
  [`161c8f9`](https://github.com/Urigo/accounter-fullstack/commit/161c8f9a5bc755a488b1a14125c2c14425765e59),
  [`4405b3a`](https://github.com/Urigo/accounter-fullstack/commit/4405b3abf883827c5580131abdeba32552d82196),
  [`a1b5a9a`](https://github.com/Urigo/accounter-fullstack/commit/a1b5a9ad9ddfab18cc747e1f6c25d8b599aaf56a)]:
  - @accounter/green-invoice-graphql@0.8.6
  - @accounter/pcn874-generator@0.6.7
  - @accounter/shaam-uniform-format-generator@0.2.6
  - @accounter/shaam6111-generator@0.1.8

## 0.0.11

### Patch Changes

- [#3034](https://github.com/Urigo/accounter-fullstack/pull/3034)
  [`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.12` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.12) (from
    `1.2.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-hive/yoga@0.42.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.42.1) (from
    `0.42.0`, in `dependencies`)
  - Updated dependency [`zod@3.25.28` ↗︎](https://www.npmjs.com/package/zod/v/3.25.28) (from
    `3.25.14`, in `dependencies`)

- [#2954](https://github.com/Urigo/accounter-fullstack/pull/2954)
  [`79fef66`](https://github.com/Urigo/accounter-fullstack/commit/79fef668ca7a7f2b2411ae5f5d4d0bdc5bb2fa2b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.23` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.23) (from
    `3.0.17`, in `dependencies`)
  - Updated dependency
    [`@graphql-hive/yoga@0.47.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.47.1) (from
    `0.47.0`, in `dependencies`)
  - Updated dependency [`ai@6.0.49` ↗︎](https://www.npmjs.com/package/ai/v/6.0.49) (from `6.0.42`, in
    `dependencies`)
  - Updated dependency [`zod@4.3.6` ↗︎](https://www.npmjs.com/package/zod/v/4.3.6) (from `4.3.5`, in
    `dependencies`)

- [#2962](https://github.com/Urigo/accounter-fullstack/pull/2962)
  [`8dca87f`](https://github.com/Urigo/accounter-fullstack/commit/8dca87f957b5cbb1ee3c4683a8e785fa442d44bb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`playwright@1.58.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.58.0)
    (from `1.57.0`, in `dependencies`)

- [#2978](https://github.com/Urigo/accounter-fullstack/pull/2978)
  [`8f6d661`](https://github.com/Urigo/accounter-fullstack/commit/8f6d66108bd088388673e7cd53d1c1016d03c762)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@6.0.50` ↗︎](https://www.npmjs.com/package/ai/v/6.0.50) (from `6.0.49`, in
    `dependencies`)

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.39` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.39) (from
    `3.0.36`, in `dependencies`)
  - Updated dependency [`ai@6.0.77` ↗︎](https://www.npmjs.com/package/ai/v/6.0.77) (from `6.0.70`, in
    `dependencies`)
  - Updated dependency [`dotenv@17.2.4` ↗︎](https://www.npmjs.com/package/dotenv/v/17.2.4) (from
    `17.2.3`, in `dependencies`)
  - Updated dependency [`googleapis@171.4.0` ↗︎](https://www.npmjs.com/package/googleapis/v/171.4.0)
    (from `171.3.0`, in `dependencies`)
  - Updated dependency [`playwright@1.58.2` ↗︎](https://www.npmjs.com/package/playwright/v/1.58.2)
    (from `1.58.1`, in `dependencies`)
  - Added dependency [`jose@6.1.3` ↗︎](https://www.npmjs.com/package/jose/v/6.1.3) (to
    `dependencies`)

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`jose@6.1.3` ↗︎](https://www.npmjs.com/package/jose/v/6.1.3) (to
    `dependencies`)

- [#2988](https://github.com/Urigo/accounter-fullstack/pull/2988)
  [`3c2df4f`](https://github.com/Urigo/accounter-fullstack/commit/3c2df4f4cb79ec90fc5cfe372f7cede5e56f27e7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.36` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.36) (from
    `3.0.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-hive/yoga@0.47.2` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.47.2) (from
    `0.47.1`, in `dependencies`)
  - Updated dependency [`ai@6.0.69` ↗︎](https://www.npmjs.com/package/ai/v/6.0.69) (from `6.0.50`, in
    `dependencies`)
  - Updated dependency [`playwright@1.58.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.58.1)
    (from `1.58.0`, in `dependencies`)

- [#2989](https://github.com/Urigo/accounter-fullstack/pull/2989)
  [`bb647ea`](https://github.com/Urigo/accounter-fullstack/commit/bb647eaa753e23431bc21994f4c4887002530b72)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@171.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/171.0.0)
    (from `170.1.0`, in `dependencies`)

- [#2990](https://github.com/Urigo/accounter-fullstack/pull/2990)
  [`357ab5a`](https://github.com/Urigo/accounter-fullstack/commit/357ab5ac83c0735c7a8dd1f6963b77cbba84ee29)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.18.0` ↗︎](https://www.npmjs.com/package/pg/v/8.18.0) (from `8.17.2`, in
    `dependencies`)

- [#2998](https://github.com/Urigo/accounter-fullstack/pull/2998)
  [`11736c9`](https://github.com/Urigo/accounter-fullstack/commit/11736c9dd2b065f4a78da3a31fa5bf3d37f2ad54)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@171.2.0` ↗︎](https://www.npmjs.com/package/googleapis/v/171.2.0)
    (from `171.0.0`, in `dependencies`)

- [#2999](https://github.com/Urigo/accounter-fullstack/pull/2999)
  [`1f9675e`](https://github.com/Urigo/accounter-fullstack/commit/1f9675e5ae7e516770b7a052a79bbcfcd758b748)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.36` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.36) (from
    `3.0.23`, in `dependencies`)
  - Updated dependency
    [`@graphql-hive/yoga@0.47.2` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.47.2) (from
    `0.47.1`, in `dependencies`)
  - Updated dependency [`ai@6.0.69` ↗︎](https://www.npmjs.com/package/ai/v/6.0.69) (from `6.0.50`, in
    `dependencies`)
  - Updated dependency [`googleapis@171.2.0` ↗︎](https://www.npmjs.com/package/googleapis/v/171.2.0)
    (from `171.0.0`, in `dependencies`)
  - Updated dependency [`playwright@1.58.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.58.1)
    (from `1.58.0`, in `dependencies`)

- [#3004](https://github.com/Urigo/accounter-fullstack/pull/3004)
  [`253c49d`](https://github.com/Urigo/accounter-fullstack/commit/253c49d03828a90426386cea5e1a58e080f759f9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@6.0.70` ↗︎](https://www.npmjs.com/package/ai/v/6.0.70) (from `6.0.69`, in
    `dependencies`)

- [#3007](https://github.com/Urigo/accounter-fullstack/pull/3007)
  [`0a8cfcb`](https://github.com/Urigo/accounter-fullstack/commit/0a8cfcb862c24bd0c4c450b8adbbaa0d0ca3582b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@171.3.0` ↗︎](https://www.npmjs.com/package/googleapis/v/171.3.0)
    (from `171.2.0`, in `dependencies`)

- [#3025](https://github.com/Urigo/accounter-fullstack/pull/3025)
  [`0b5b2ea`](https://github.com/Urigo/accounter-fullstack/commit/0b5b2ea65abe31286a97615a46cad149da72f235)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.39` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.39) (from
    `3.0.36`, in `dependencies`)
  - Updated dependency [`ai@6.0.77` ↗︎](https://www.npmjs.com/package/ai/v/6.0.77) (from `6.0.70`, in
    `dependencies`)
  - Updated dependency [`dotenv@17.2.4` ↗︎](https://www.npmjs.com/package/dotenv/v/17.2.4) (from
    `17.2.3`, in `dependencies`)
  - Updated dependency [`playwright@1.58.2` ↗︎](https://www.npmjs.com/package/playwright/v/1.58.2)
    (from `1.58.1`, in `dependencies`)

- [#3026](https://github.com/Urigo/accounter-fullstack/pull/3026)
  [`b07a629`](https://github.com/Urigo/accounter-fullstack/commit/b07a62943ed2a73355b62d740fe27deede7d0099)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@171.4.0` ↗︎](https://www.npmjs.com/package/googleapis/v/171.4.0)
    (from `171.3.0`, in `dependencies`)

- [#3029](https://github.com/Urigo/accounter-fullstack/pull/3029)
  [`80ecd47`](https://github.com/Urigo/accounter-fullstack/commit/80ecd47f6f2d7bceaa87c2e6fd33a5ca00a8c976)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@6.0.78` ↗︎](https://www.npmjs.com/package/ai/v/6.0.78) (from `6.0.77`, in
    `dependencies`)

- [#3031](https://github.com/Urigo/accounter-fullstack/pull/3031)
  [`211446a`](https://github.com/Urigo/accounter-fullstack/commit/211446a6757b501d71131f2b4689bcefcf46d580)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.40` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.40) (from
    `3.0.39`, in `dependencies`)

- [#3034](https://github.com/Urigo/accounter-fullstack/pull/3034)
  [`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.44` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.44) (from
    `3.0.40`, in `dependencies`)
  - Updated dependency
    [`@google-cloud/pubsub@5.2.3` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/5.2.3)
    (from `5.2.2`, in `dependencies`)
  - Updated dependency
    [`@graphql-hive/yoga@0.47.3` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.47.3) (from
    `0.47.2`, in `dependencies`)
  - Updated dependency [`ai@6.0.86` ↗︎](https://www.npmjs.com/package/ai/v/6.0.86) (from `6.0.78`, in
    `dependencies`)

- [#3039](https://github.com/Urigo/accounter-fullstack/pull/3039)
  [`6c5f52c`](https://github.com/Urigo/accounter-fullstack/commit/6c5f52ca44eefe53e301482f0781d0d2a3540357)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@11.1.1` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/11.1.1)
    (from `11.1.0`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@9.1.1` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/9.1.1)
    (from `9.1.0`, in `dependencies`)

- [#3057](https://github.com/Urigo/accounter-fullstack/pull/3057)
  [`cac79a9`](https://github.com/Urigo/accounter-fullstack/commit/cac79a983189c61e40d9e66a6a7a0da133aff31a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`async-mutex@0.5.0` ↗︎](https://www.npmjs.com/package/async-mutex/v/0.5.0) (to
    `dependencies`)

- [#3041](https://github.com/Urigo/accounter-fullstack/pull/3041)
  [`352ee1b`](https://github.com/Urigo/accounter-fullstack/commit/352ee1b16018745057219979280d49a86e645d4c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv@17.3.1` ↗︎](https://www.npmjs.com/package/dotenv/v/17.3.1) (from
    `17.2.4`, in `dependencies`)

- [#3057](https://github.com/Urigo/accounter-fullstack/pull/3057)
  [`cac79a9`](https://github.com/Urigo/accounter-fullstack/commit/cac79a983189c61e40d9e66a6a7a0da133aff31a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`async-mutex@0.5.0` ↗︎](https://www.npmjs.com/package/async-mutex/v/0.5.0) (to
    `dependencies`)

- [#3066](https://github.com/Urigo/accounter-fullstack/pull/3066)
  [`560aaa4`](https://github.com/Urigo/accounter-fullstack/commit/560aaa4e320f71cc9a721945d3ead070c4b5cfed)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.46` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.46) (from
    `3.0.44`, in `dependencies`)
  - Updated dependency [`ai@6.0.97` ↗︎](https://www.npmjs.com/package/ai/v/6.0.97) (from `6.0.86`, in
    `dependencies`)

- [#3093](https://github.com/Urigo/accounter-fullstack/pull/3093)
  [`db0d20c`](https://github.com/Urigo/accounter-fullstack/commit/db0d20c8859d5a625598d4a52da8960712b53bbd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@google-cloud/pubsub@5.3.0` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/5.3.0)
    (from `5.2.3`, in `dependencies`)

- [#3170](https://github.com/Urigo/accounter-fullstack/pull/3170)
  [`376a3a5`](https://github.com/Urigo/accounter-fullstack/commit/376a3a5a9fc8b3ff6b7ca28f3de04365109a9bb6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`auth0@5.3.1` ↗︎](https://www.npmjs.com/package/auth0/v/5.3.1) (to
    `dependencies`)

- [#3116](https://github.com/Urigo/accounter-fullstack/pull/3116)
  [`74e4338`](https://github.com/Urigo/accounter-fullstack/commit/74e4338e79ced57d492f2b677c73ffe23682bda6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@6.0.98` ↗︎](https://www.npmjs.com/package/ai/v/6.0.98) (from `6.0.97`, in
    `dependencies`)

- [#3121](https://github.com/Urigo/accounter-fullstack/pull/3121)
  [`992e2ed`](https://github.com/Urigo/accounter-fullstack/commit/992e2edb1507dcb64ccf07b24b7b850fe6fe815b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.13.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.13.0) (from
    `16.12.0`, in `dependencies`)

- [#3133](https://github.com/Urigo/accounter-fullstack/pull/3133)
  [`9dcc165`](https://github.com/Urigo/accounter-fullstack/commit/9dcc16590189d77113748dec7305b65e3466a372)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.47` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.47) (from
    `3.0.46`, in `dependencies`)
  - Updated dependency [`ai@6.0.99` ↗︎](https://www.npmjs.com/package/ai/v/6.0.99) (from `6.0.98`, in
    `dependencies`)

- [#3136](https://github.com/Urigo/accounter-fullstack/pull/3136)
  [`d4875ca`](https://github.com/Urigo/accounter-fullstack/commit/d4875cafe26e8311e0c12a189f5275f017ce5add)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.19.0` ↗︎](https://www.npmjs.com/package/pg/v/8.19.0) (from `8.18.0`, in
    `dependencies`)

- [#3148](https://github.com/Urigo/accounter-fullstack/pull/3148)
  [`2265bd3`](https://github.com/Urigo/accounter-fullstack/commit/2265bd35a651989d47f1e791c8638b82f4bdeaf0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.50` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.50) (from
    `3.0.47`, in `dependencies`)
  - Updated dependency [`ai@6.0.105` ↗︎](https://www.npmjs.com/package/ai/v/6.0.105) (from `6.0.99`,
    in `dependencies`)

- [#3149](https://github.com/Urigo/accounter-fullstack/pull/3149)
  [`e3f6af1`](https://github.com/Urigo/accounter-fullstack/commit/e3f6af1516a22eae8f9edb07f716c6dc9765654a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.51` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.51) (from
    `3.0.50`, in `dependencies`)
  - Updated dependency [`ai@6.0.106` ↗︎](https://www.npmjs.com/package/ai/v/6.0.106) (from `6.0.105`,
    in `dependencies`)

- [#3159](https://github.com/Urigo/accounter-fullstack/pull/3159)
  [`e47b428`](https://github.com/Urigo/accounter-fullstack/commit/e47b4287ec3060ed93f12281bcfc711322244cb7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.20.0` ↗︎](https://www.npmjs.com/package/pg/v/8.20.0) (from `8.19.0`, in
    `dependencies`)

- [#3161](https://github.com/Urigo/accounter-fullstack/pull/3161)
  [`c33e0a4`](https://github.com/Urigo/accounter-fullstack/commit/c33e0a4c859d6051c0f27c716e304d898e2388b2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`jose@6.2.0` ↗︎](https://www.npmjs.com/package/jose/v/6.2.0) (from `6.1.3`,
    in `dependencies`)

- [#3162](https://github.com/Urigo/accounter-fullstack/pull/3162)
  [`87ed17f`](https://github.com/Urigo/accounter-fullstack/commit/87ed17f5269aee029165f0ca5b84690024d5d8ba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.48.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.48.0) (from
    `0.47.3`, in `dependencies`)

- [#3165](https://github.com/Urigo/accounter-fullstack/pull/3165)
  [`8c2de24`](https://github.com/Urigo/accounter-fullstack/commit/8c2de240a2bc926a33200cba756f6ca5ceb5e875)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.18.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.18.1)
    (from `3.18.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.18.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.18.1) (from `5.18.0`,
    in `dependencies`)

- [#3166](https://github.com/Urigo/accounter-fullstack/pull/3166)
  [`26474f3`](https://github.com/Urigo/accounter-fullstack/commit/26474f32495cc9fe028476840bd3d15fee8b5143)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.58` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.58) (from
    `3.0.51`, in `dependencies`)
  - Updated dependency [`ai@6.0.116` ↗︎](https://www.npmjs.com/package/ai/v/6.0.116) (from `6.0.106`,
    in `dependencies`)
  - Updated dependency [`graphql@16.13.1` ↗︎](https://www.npmjs.com/package/graphql/v/16.13.1) (from
    `16.13.0`, in `dependencies`)
  - Updated dependency [`jose@6.2.1` ↗︎](https://www.npmjs.com/package/jose/v/6.2.1) (from `6.2.0`,
    in `dependencies`)

- [#3170](https://github.com/Urigo/accounter-fullstack/pull/3170)
  [`376a3a5`](https://github.com/Urigo/accounter-fullstack/commit/376a3a5a9fc8b3ff6b7ca28f3de04365109a9bb6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`auth0@5.3.1` ↗︎](https://www.npmjs.com/package/auth0/v/5.3.1) (to
    `dependencies`)

- [#3171](https://github.com/Urigo/accounter-fullstack/pull/3171)
  [`c0dc497`](https://github.com/Urigo/accounter-fullstack/commit/c0dc4978cf26b745c3a35fad6035ed42c254ec85)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`auth0@5.4.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.4.0) (from `5.3.1`,
    in `dependencies`)

- [#3179](https://github.com/Urigo/accounter-fullstack/pull/3179)
  [`d67c113`](https://github.com/Urigo/accounter-fullstack/commit/d67c113936e3b936509ae461b88306337f107b43)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`@envelop/core@5.5.1` ↗︎](https://www.npmjs.com/package/@envelop/core/v/5.5.1)
    (to `dependencies`)
  - Added dependency
    [`@graphql-tools/utils@11.0.0` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/11.0.0)
    (to `dependencies`)

- [#3179](https://github.com/Urigo/accounter-fullstack/pull/3179)
  [`d67c113`](https://github.com/Urigo/accounter-fullstack/commit/d67c113936e3b936509ae461b88306337f107b43)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`@envelop/core@5.5.1` ↗︎](https://www.npmjs.com/package/@envelop/core/v/5.5.1)
    (to `dependencies`)
  - Added dependency
    [`@graphql-tools/utils@11.0.0` ↗︎](https://www.npmjs.com/package/@graphql-tools/utils/v/11.0.0)
    (to `dependencies`)

- [#3206](https://github.com/Urigo/accounter-fullstack/pull/3206)
  [`443e2f1`](https://github.com/Urigo/accounter-fullstack/commit/443e2f1e812547b5d80be05f003e4fe579e88e6b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`auth0@5.5.0` ↗︎](https://www.npmjs.com/package/auth0/v/5.5.0) (from `5.4.0`,
    in `dependencies`)

- [#3214](https://github.com/Urigo/accounter-fullstack/pull/3214)
  [`69a150b`](https://github.com/Urigo/accounter-fullstack/commit/69a150bcb25903593316b4c9d3f344b428585a72)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.63` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.63) (from
    `3.0.58`, in `dependencies`)
  - Updated dependency [`ai@6.0.134` ↗︎](https://www.npmjs.com/package/ai/v/6.0.134) (from `6.0.116`,
    in `dependencies`)
  - Updated dependency [`jose@6.2.2` ↗︎](https://www.npmjs.com/package/jose/v/6.2.2) (from `6.2.1`,
    in `dependencies`)

- [#3246](https://github.com/Urigo/accounter-fullstack/pull/3246)
  [`cb0dbc5`](https://github.com/Urigo/accounter-fullstack/commit/cb0dbc518e8f31a0e69180d83c444658a6ca019e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.63` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.63) (from
    `3.0.58`, in `dependencies`)
  - Updated dependency [`ai@6.0.134` ↗︎](https://www.npmjs.com/package/ai/v/6.0.134) (from `6.0.116`,
    in `dependencies`)
  - Updated dependency [`jose@6.2.2` ↗︎](https://www.npmjs.com/package/jose/v/6.2.2) (from `6.2.1`,
    in `dependencies`)

- [#3247](https://github.com/Urigo/accounter-fullstack/pull/3247)
  [`43dab70`](https://github.com/Urigo/accounter-fullstack/commit/43dab70e682bd96b4e7c252a2bbda94df8f0e0ba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.64` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.64) (from
    `3.0.63`, in `dependencies`)
  - Updated dependency [`ai@6.0.141` ↗︎](https://www.npmjs.com/package/ai/v/6.0.141) (from `6.0.134`,
    in `dependencies`)
  - Updated dependency [`graphql@16.13.2` ↗︎](https://www.npmjs.com/package/graphql/v/16.13.2) (from
    `16.13.1`, in `dependencies`)

- [#3262](https://github.com/Urigo/accounter-fullstack/pull/3262)
  [`41417f2`](https://github.com/Urigo/accounter-fullstack/commit/41417f251c65a517a6312c1b393f96518a0c1179)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@opentelemetry/api@1.9.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/api/v/1.9.1) (to
    `dependencies`)
  - Added dependency
    [`@opentelemetry/auto-instrumentations-node@0.72.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.72.0)
    (to `dependencies`)
  - Added dependency
    [`@opentelemetry/exporter-trace-otlp-http@0.214.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.214.0)
    (to `dependencies`)
  - Added dependency
    [`@opentelemetry/resources@2.6.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/2.6.1)
    (to `dependencies`)
  - Added dependency
    [`@opentelemetry/sdk-node@0.214.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.214.0)
    (to `dependencies`)
  - Added dependency
    [`@opentelemetry/semantic-conventions@1.40.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.40.0)
    (to `dependencies`)

- [#3262](https://github.com/Urigo/accounter-fullstack/pull/3262)
  [`41417f2`](https://github.com/Urigo/accounter-fullstack/commit/41417f251c65a517a6312c1b393f96518a0c1179)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@opentelemetry/api@1.9.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/api/v/1.9.1) (to
    `dependencies`)
  - Added dependency
    [`@opentelemetry/auto-instrumentations-node@0.72.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/auto-instrumentations-node/v/0.72.0)
    (to `dependencies`)
  - Added dependency
    [`@opentelemetry/exporter-trace-otlp-http@0.214.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http/v/0.214.0)
    (to `dependencies`)
  - Added dependency
    [`@opentelemetry/resources@2.6.1` ↗︎](https://www.npmjs.com/package/@opentelemetry/resources/v/2.6.1)
    (to `dependencies`)
  - Added dependency
    [`@opentelemetry/sdk-node@0.214.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/sdk-node/v/0.214.0)
    (to `dependencies`)
  - Added dependency
    [`@opentelemetry/semantic-conventions@1.40.0` ↗︎](https://www.npmjs.com/package/@opentelemetry/semantic-conventions/v/1.40.0)
    (to `dependencies`)

- [#3275](https://github.com/Urigo/accounter-fullstack/pull/3275)
  [`422938d`](https://github.com/Urigo/accounter-fullstack/commit/422938d80ef44a11e45b55c639e3238bf5d19160)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`playwright@1.59.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.59.0)
    (from `1.58.2`, in `dependencies`)

- [#3072](https://github.com/Urigo/accounter-fullstack/pull/3072)
  [`1b54fbd`](https://github.com/Urigo/accounter-fullstack/commit/1b54fbd83e0c2c9ed829b8fca2da2b879da0138d)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - A new provider,
  `FinancialAccountsTaxCategoriesProvider`, has been added to handle database operations for
  financial account tax categories. This provider includes SQL queries for fetching, updating,
  inserting, and deleting tax categories, and utilizes a `DataLoader` for efficient data retrieval.
  - The `financial-accounts.resolver.ts` now includes comprehensive logic to manage tax categories
    during financial account creation and updates. This involves identifying new categories to
    insert, existing ones to update, and old ones to delete, ensuring data consistency.

- [#3273](https://github.com/Urigo/accounter-fullstack/pull/3273)
  [`d27d6b2`](https://github.com/Urigo/accounter-fullstack/commit/d27d6b2e26f8db119589476615c0d0e1e2147315)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - fix charge amount where credit invoices
  exist
  - validate document amount is positive (sign determined according to debtor and creditor sides)
  - enhance error messaging levaraging Green Invoice's error messages

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Provider Cache Patterns
  Documentation**: Added a new document outlining provider cache patterns and isolation strategies
  to prevent data leakage in multi-tenant architectures.
  - **AdminContext Provider Refactoring**: Refactored the existing `AdminContextProvider` to use
    `Scope.Operation` for request-scoped caching and proper DI integration, addressing tenant
    leakage risks. The original plugin remains active.
  - **TenantAwareDBClient and AUTH_CONTEXT**: The PR prepares for a future phase (4.8) where
    `DBProvider` will be switched to `TenantAwareDBClient` and `AUTH_CONTEXT` will be integrated.
    The current refactoring keeps the existing `DBProvider` to avoid breaking changes.
  - **Cache Isolation Integration Tests**: Added new integration tests to verify cache isolation
    between concurrent requests for various providers.
  - **Provider Scope Changes**: Many providers are changed to `Scope.Operation` to ensure
    tenant-specific data is handled with request-level isolation.

- [#3179](https://github.com/Urigo/accounter-fullstack/pull/3179)
  [`d67c113`](https://github.com/Urigo/accounter-fullstack/commit/d67c113936e3b936509ae461b88306337f107b43)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Authorization Provider**: Created
  provider-layer authorization for complex checks.

- [#3101](https://github.com/Urigo/accounter-fullstack/pull/3101)
  [`7dd3537`](https://github.com/Urigo/accounter-fullstack/commit/7dd35375be2648dfbfbfeee8cffa254536ea835a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Owner ID Enforcement**: Implemented a
  system-wide enforcement of `owner_id` for all new record insertions into various protected
  database tables, ensuring data ownership and multi-tenancy.
  - **New Helper Function**: Introduced a new helper function, `reassureOwnerIdExists`, to
    standardize the injection of `owner_id` into database insert parameters, falling back to the
    default admin business ID if not explicitly provided.
  - **SQL Query Modifications**: Modified numerous SQL `INSERT` statements across multiple modules
    to include the `owner_id` column and its corresponding value, and updated `ON CONFLICT` clauses
    where applicable.
  - **Provider Integration**: Injected the GraphQL `CONTEXT` into the constructors of various data
    providers to enable access to the `owner_id` and integrated the `reassureOwnerIdExists` helper
    into their `insert` methods.

- [#3000](https://github.com/Urigo/accounter-fullstack/pull/3000)
  [`653f97c`](https://github.com/Urigo/accounter-fullstack/commit/653f97cb5ed3a4d420023d22494452ac3e80b1ec)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Account Filtering for Balance Report**:
  The 'Transactions Balance' report now supports filtering by financial accounts, allowing users to
  include or exclude specific accounts from the report.
  - **Frontend UI Enhancements**: The balance report filter form has been updated with new account
    selection fields, improved form validation using Zod, and UI component adjustments for better
    responsiveness.
  - **Backend GraphQL Integration**: The GraphQL schema and resolvers have been extended to include
    financial account data for transactions and to support the new account-based filtering logic.
  - **Reusable Account Fetching Logic**: A new helper function and a client-side hook were
    introduced to centralize and streamline the fetching and management of financial account data.

- [#3003](https://github.com/Urigo/accounter-fullstack/pull/3003)
  [`7809f6d`](https://github.com/Urigo/accounter-fullstack/commit/7809f6dc1a16373a205d76bdc2458d6132785e2c)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Swift Code Integration**: This PR
  introduces the 'swiftCode' field to financial bank accounts, enhancing the system's ability to
  manage international banking details.
  - **Schema and UI Updates**: The changes include updates to the financial account schema, UI
    components, and database migrations to accommodate the new 'swiftCode' field.
  - **Database Migration**: A new migration script is added to update the 'financial_bank_accounts'
    table with a 'swift_code' column.

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Authentication Plugin (Auth Plugin
  V2)**: Introduced a new GraphQL Yoga plugin, `authPluginV2`, responsible for extracting raw
  authentication credentials (JWT or API Key) from request headers. This plugin is designed to be
  part of the v2 authentication system, specifically for Auth0 integration, and focuses solely on
  credential extraction without verification.
  - **Environment Variable for Auth0 Control**: Added a new environment variable, `USE_AUTH0`, to
    the server's configuration. This variable allows for toggling the use of Auth0, indicating a
    phased rollout or conditional activation of the new authentication system.
  - **Support for JWT and API Key Extraction**: The new plugin can extract JWTs from the
    `Authorization: Bearer` header and API keys from the `X-API-Key` header, with JWT taking
    precedence when both are present. It also handles cases of missing or malformed headers
    gracefully.
  - **Comprehensive Unit Tests**: A dedicated test file (`auth-plugin-v2.test.ts`) has been added to
    thoroughly test the functionality of the `authPluginV2`, covering various scenarios including
    token extraction, header precedence, and error handling for malformed inputs.

- [#3170](https://github.com/Urigo/accounter-fullstack/pull/3170)
  [`376a3a5`](https://github.com/Urigo/accounter-fullstack/commit/376a3a5a9fc8b3ff6b7ca28f3de04365109a9bb6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Auth0 Management Service
  Enhancements**: The Auth0ManagementService now includes new functionalities for user management,
  such as unblocking users and initiating password reset emails.
  - **User Creation Flow Adjustment**: The `createUser` method has been renamed to
    `createBlockedUser` to explicitly reflect that newly created users are initially blocked,
    aligning with an invitation-based registration process.
  - **Dependency Injection for Environment**: The service now uses dependency injection for
    environment variables, improving testability and modularity.

- [#3088](https://github.com/Urigo/accounter-fullstack/pull/3088)
  [`392b25f`](https://github.com/Urigo/accounter-fullstack/commit/392b25fabd0154488569b14c6ebda805e1e0f9e3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Enforcement**: A new
  migration was introduced to enforce the `owner_id` column as `NOT NULL` across numerous tables in
  the `accounter_schema`, a critical step for strengthening tenant isolation.
  - **Migration Refinements**: An existing migration for `ledger_records` was updated to temporarily
    disable and re-enable Row Level Security (RLS) on the `charges` table during the `owner_id`
    backfill process, ensuring proper data manipulation without RLS interference.
  - **Data Seeding and Testing Alignment**: All relevant test factories, fixture definitions, and
    data seeding scripts were updated to explicitly include and correctly handle the `owner_id`
    field, ensuring consistency with the new non-nullable constraint.
  - **Query Optimization**: Several database queries in various providers (contracts, cron-jobs,
    documents, reports, transactions) were refactored to directly access the `owner_id` from the
    primary table (e.g., `transactions.owner_id`, `documents.owner_id`) instead of relying on joins
    to the `charges` table, simplifying query logic and improving efficiency.
  - **Migration Cleanup**: Initial data insertion statements were removed from older migration files
    (`refactor-tags.ts`, `add-to-context-salary-excess-expenses.ts`), indicating a cleanup or
    relocation of initial data seeding logic.

- [#3114](https://github.com/Urigo/accounter-fullstack/pull/3114)
  [`84f9e20`](https://github.com/Urigo/accounter-fullstack/commit/84f9e203c696c8b76a7cef2128547e8cde7559f0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Provider Migration**: Replaced
  the generic `DBProvider` with `TenantAwareDBClient` across numerous modules, including business
  trips, cron jobs, and Deel invoices, to facilitate tenant-aware database operations.
  - **Tax Category Lookup Simplification**: Refactored tax category lookups to remove the explicit
    `ownerId` parameter, now relying on the `TenantAwareDBClient` to handle tenant context
    implicitly. This involved updates to GraphQL schemas, resolvers, and DataLoader implementations.
  - **SQL Query and Schema Adjustments**: Modified SQL `UPDATE` queries in charges and financial
    entities to no longer explicitly update `owner_id`. GraphQL input types and queries were also
    updated to remove `ownerId` parameters where appropriate.
  - **VAT Report Logic Update**: Adjusted the logic for determining `isExpense` and `counterpartyId`
    in VAT reporting to correctly use `doc.owner_id` instead of `charge.owner_id`, aligning with the
    new tenant-aware data model.
  - **Service Scope Change**: Changed the scope of `CronJobsProvider` from `Singleton` to
    `Operation` to ensure proper tenant context isolation for background tasks.

- [#3037](https://github.com/Urigo/accounter-fullstack/pull/3037)
  [`854112e`](https://github.com/Urigo/accounter-fullstack/commit/854112e6a5ac27c85cfe46a5661f2e1658c8f995)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Depreciation Category Deletion**:
  Corrected the table name used in the `deleteDepreciationCategory` SQL query from `depreciation` to
  `depreciation_categories` to ensure accurate data deletion.
  - **Document Filtering Logic**: Updated the `getDocumentsByExtendedFilters` query to join with the
    `charges` table instead of `extended_charges` and refined the logic for identifying 'unmatched'
    documents by using a `NOT EXISTS` subquery against the `transactions` table.
  - **Tax Category Query Removal**: Removed the `getTaxCategoryByChargeIDs` SQL query, its
    associated DataLoader, and related type definitions and invalidation calls, indicating the
    deprecation or removal of this specific lookup mechanism.

- [#3054](https://github.com/Urigo/accounter-fullstack/pull/3054)
  [`20ef6fd`](https://github.com/Urigo/accounter-fullstack/commit/20ef6fd9099f5646e85f28a31130bb149ab8da81)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Extension**: A new
  database migration was added to introduce a `recipient_legal_entity_id` column to the
  `accounter_schema.deel_invoices` table, enhancing data capture for legal entities.
  - **API Schema Updates for Deel Integration**: The Deel invoice schema was extended to include
    `recipient_legal_entity_id` and `deel_reference`, and the `timezone` field for payment receipts
    was made nullable. Additionally, pagination fields (`next_cursor`, `has_more`, `total_count`)
    were integrated into the API response schema for retrieving payment receipts.
  - **Workaround for Contractor-Related Fee Invoices**: A temporary fix was implemented in the Deel
    helper to address an issue where fee invoices with empty contractor unique identifiers were
    causing processing problems, ensuring these specific invoices are now handled correctly.

- [#3190](https://github.com/Urigo/accounter-fullstack/pull/3190)
  [`75c1c91`](https://github.com/Urigo/accounter-fullstack/commit/75c1c9156109bf3386d93394c3070f7ec24f631b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **API Key Management Mutations**: New
  GraphQL mutations `generateApiKey` and `revokeApiKey` have been introduced to allow business
  owners to manage API keys, including creating new keys with specific roles and revoking existing
  ones.
  - **API Key Listing Query**: A new GraphQL query `listApiKeys` is now available, enabling business
    owners to view all active API keys associated with their business.

- [#3245](https://github.com/Urigo/accounter-fullstack/pull/3245)
  [`ca5d912`](https://github.com/Urigo/accounter-fullstack/commit/ca5d912e70f58230f832666f25482abcc725077e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Enhanced Search Performance**:
  Introduced the `pg_trgm` PostgreSQL extension and created GIN indexes on relevant text columns
  (`user_description`, `source_description`, `source_reference`, `description`, `remarks`,
  `serial_number`) across `charges`, `transactions`, and `documents` tables to significantly improve
  the performance of free-text search queries.
  - **SQL Query Refactoring for `getChargesByFilters`**: The `getChargesByFilters` SQL query was
    extensively refactored using Common Table Expressions (CTEs) to optimize its structure and
    execution. This includes a new `search_matches` CTE that leverages the new GIN indexes for
    efficient initial filtering based on free text, and a `filtered_charges` CTE to serve as the
    primary data source for subsequent joins and aggregations.
  - **SQL Query Refactoring for `getSimilarCharges`**: The `getSimilarCharges` SQL query was also
    refactored to utilize CTEs, improving its readability and maintainability by breaking down
    complex logic into smaller, more manageable parts.

- [#2968](https://github.com/Urigo/accounter-fullstack/pull/2968)
  [`1ad4fa1`](https://github.com/Urigo/accounter-fullstack/commit/1ad4fa10d74628abade8ce175ad4b35c8f63eb70)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Table Duplication**: A new
  migration duplicate the `accounter_schema.users` table to
  `accounter_schema.legacy_business_users`, as a step of renaming the users table. This change is
  crucial for distinguishing between business entities and future personal user accounts.
  - **Authentication Query Update**: The `auth-plugin.ts` file is updated to reflect the new table,
    modifying the `getUserByName` SQL query to target the `legacy_business_users` table.
  - **Core User Authentication Tables**: Introduced foundational database tables for user
    authentication and authorization, including `roles`, `permissions`, `role_permissions`,
    `business_users`, and `user_permission_overrides`.
  - **Auth0 Integration Readiness**: The `business_users` table is designed to link external Auth0
    user IDs with internal business and role assignments, preparing the system for Auth0
    integration.
  - **Role-Based Access Control (RBAC)**: Implemented a role-based access control system with
    predefined roles (e.g., business owner, accountant) and permissions, with provisions for future
    granular permission management.
  - **Initial Seed Data**: The migration script includes seed data for initial roles, permissions,
    and their mappings, providing a ready-to-use access control setup.

- [#2980](https://github.com/Urigo/accounter-fullstack/pull/2980)
  [`1930e65`](https://github.com/Urigo/accounter-fullstack/commit/1930e653c898afa7d41676d40e0be60e8f9f0611)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Enhanced Reliability with
  Auto-Restart**: Implemented an automatic restart mechanism for the Gmail Pub/Sub listener. Upon
  encountering subscription errors or health check failures, the listener will now attempt to stop
  and restart itself, improving resilience and ensuring continuous operation.
  - **Comprehensive Health Monitoring**: Introduced a periodic health check system that runs every
    10 minutes. This system verifies the listener's active state, tracks message reception, and
    confirms Gmail API connectivity. If any check fails, an auto-restart is triggered to restore
    service.
  - **Extensive and Structured Logging**: Significantly improved logging across the Pub/Sub service.
    Log messages now include clear prefixes (e.g., "[PubSub]", "[Gmail]", "[PubSub Health]") and
    provide more detailed information on topic/subscription creation, message processing, error
    handling, and Gmail watch renewals, aiding in debugging and operational visibility.
  - **Improved Error Handling for Message Processing**: Modified the message processing logic to
    acknowledge messages even if an error occurs during their handling. This prevents messages from
    being infinitely redelivered and allows for better error recovery strategies.
  - **Robust Topic and Subscription Management**: Updated the logic for validating and creating
    Pub/Sub topics and subscriptions to explicitly check for their existence using the `exists()`
    method and provide more informative logging during creation or error scenarios.

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Robust Initialization**: Implemented a
  constructor check in `DBProvider` to ensure a PostgreSQL pool instance is always provided,
  improving initialization robustness.
  - **Database Health Check**: Introduced a `healthCheck` method to `DBProvider` for verifying
    database connectivity, crucial for monitoring and readiness probes.
  - **Graceful Shutdown**: Added a `shutdown` method to `DBProvider` to enable graceful termination
    of the database connection pool during application shutdown.
  - **Clear Usage Documentation**: Enhanced `DBProvider` with detailed JSDoc comments, clearly
    distinguishing between system-level database access (bypassing RLS) and future request-level
    access (enforcing RLS via `TenantAwareDBClient`).
  - **Comprehensive Test Coverage**: Created a comprehensive test suite for `DBProvider`, covering
    its constructor, `query`, `healthCheck`, and `shutdown` methods, ensuring reliability and
    correctness.

- [#3179](https://github.com/Urigo/accounter-fullstack/pull/3179)
  [`d67c113`](https://github.com/Urigo/accounter-fullstack/commit/d67c113936e3b936509ae461b88306337f107b43)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New GraphQL Authorization Directives**:
  Introduced three new GraphQL directives: `@requiresAuth` for general authentication,
  `@requiresRole` for specific role enforcement, and `@requiresAnyRole` for allowing multiple roles.
  These directives provide more granular control over access to GraphQL fields.
  - **Migration to New Directives**: Replaced the deprecated `@auth` directive with the new
    `@requiresAuth`, `@requiresRole`, and `@requiresAnyRole` directives across numerous GraphQL type
    definitions, enhancing clarity and flexibility in authorization rules.
  - **Refactoring Auth0 Management**: Renamed `Auth0ManagementService` to `Auth0ManagementProvider`
    and updated its usage and test files to reflect the new naming convention, aligning with
    provider patterns.

- [#3082](https://github.com/Urigo/accounter-fullstack/pull/3082)
  [`a37f867`](https://github.com/Urigo/accounter-fullstack/commit/a37f8675285a889ea31b71ac9dd86e2c91a04f4e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Database Migration**: A new
  database migration was added to populate the `owner_id` column in
  `accounter_schema.ledger_records` based on associated `charges` and subsequently enforce a
  `NOT NULL` constraint on this column.
  - **Comprehensive Owner ID Backfill Script**: A comprehensive backfill script was introduced to
    systematically populate `owner_id` values across 30+ tables within the `accounter_schema`,
    addressing various data relationships.

- [#3190](https://github.com/Urigo/accounter-fullstack/pull/3190)
  [`75c1c91`](https://github.com/Urigo/accounter-fullstack/commit/75c1c9156109bf3386d93394c3070f7ec24f631b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **API Key Generation Mutation**:
  Introduced a new GraphQL mutation `generateApiKey` allowing `business_owner` roles to create API
  keys.
  - **Secure Key Storage**: Implemented a mechanism to store SHA-256 hashes of API keys in the
    database, ensuring plaintext keys are never persisted.
  - **Role-Based Access Control**: Enforced that API keys can only be assigned the `scraper` role
    and explicitly rejects assigning higher-privilege roles such as `business_owner` for security.

- [#3218](https://github.com/Urigo/accounter-fullstack/pull/3218)
  [`8c049ac`](https://github.com/Urigo/accounter-fullstack/commit/8c049ac8cfa2d55d80d2539868dac2df8e018f3e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Introduced Annual Audit Flow UI**: A
  new, comprehensive 'Annual Audit Flow' user interface has been added, providing a structured,
  multi-step process for managing yearly financial operations and compliance. This includes a
  progress overview, filtering capabilities, and dedicated steps for various audit tasks.
  - **New GraphQL API Endpoints for Audit Operations**: New GraphQL queries and mutations were
    implemented on the server-side to support the annual audit flow, including fetching accountant
    approval status for charges, retrieving annual financial charges, and locking ledger records.
  - **Enhanced Confirmation Modal and New Hooks**: The `ConfirmationModal` component was enhanced to
    allow external control of its open state, and new React hooks (`useGenerateFinancialCharge`,
    `useLedgerLock`) were introduced to streamline financial charge generation and ledger locking
    operations with integrated toast notifications.
  - **Updated Navigation and Routing**: The application's sidebar navigation and routing
    configuration were updated to include the new 'Workflows' section and the 'Annual Audit' page,
    making the new feature accessible.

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

- [#3170](https://github.com/Urigo/accounter-fullstack/pull/3170)
  [`376a3a5`](https://github.com/Urigo/accounter-fullstack/commit/376a3a5a9fc8b3ff6b7ca28f3de04365109a9bb6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Auth0 Integration**: Integrated the
  Auth0 management client library to enable programmatic interaction with Auth0 for user management.
  - **New Auth0 Module**: Introduced a new `auth` GraphQL module to encapsulate Auth0-related
    services and types within the application.
  - **Auth0 Management Service**: Implemented `Auth0ManagementService` to handle creating and
    deleting users in Auth0, including generating secure temporary passwords and setting initial
    user states (blocked, unverified email).
  - **Dependency Management**: Added the `auth0` package as a dependency and updated `yarn.lock` to
    reflect new and resolved package versions.

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Tenant-Aware Database Client**:
  Introduced a `TenantAwareDBClient` class, which is request-scoped and designed to manage database
  connections and operations for individual GraphQL requests, ensuring tenant isolation and secure
  data access.
  - **Row-Level Security (RLS) Enforcement**: The new client automatically sets PostgreSQL session
    variables (`app.current_business_id`, `app.current_user_id`, `app.auth_type`) based on the
    authenticated user's context, enabling robust Row-Level Security policies.
  - **Advanced Transaction Management**: Implemented comprehensive transaction handling, including
    support for nested transactions using `SAVEPOINT`s, automatic transaction initiation for single
    queries, and proper rollback mechanisms on errors for both top-level and nested transactions.
  - **Resource Lifecycle Management**: The `TenantAwareDBClient` integrates with GraphQL Modules'
    lifecycle, automatically disposing of database connections and rolling back any active
    transactions when the operation scope ends, preventing resource leaks.
  - **AuthContext Integration**: A new `AuthContext` interface and an `AUTH_CONTEXT` injection token
    were added to provide a standardized way to inject authentication and tenant information into
    services, which the `TenantAwareDBClient` utilizes.

- [#3069](https://github.com/Urigo/accounter-fullstack/pull/3069)
  [`92edfde`](https://github.com/Urigo/accounter-fullstack/commit/92edfde9512a85ea545a2d1dac26ebf86109005e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Asynchronous Cache Operations**:
  Modified the `updateContract` and `deleteContract` methods to explicitly `await` calls to
  `this.clearCache()` and `this.invalidateCacheForContract()`, ensuring these asynchronous cache
  operations complete before subsequent logic.

- [#3270](https://github.com/Urigo/accounter-fullstack/pull/3270)
  [`1815013`](https://github.com/Urigo/accounter-fullstack/commit/181501367c4dbdeb0010296e7d418af955f4e75e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Environment Variable Cleanup**: Removed
  hardcoded and auto-generated environment variables like DEFAULT_FINANCIAL_ENTITY_ID and Gmail
  credentials from the main configuration, promoting a cleaner and more secure setup.
  - **OpenTelemetry Integration**: Added comprehensive OpenTelemetry configuration settings to the
    environment template to support better observability and tracing.
  - **Configuration Loading Improvements**: Updated various packages to support loading environment
    variables from both local and parent directory files, improving flexibility across different
    environments.
  - **Removal of Legacy Helpers**: Removed the writeEnvVar helper and associated tests, as the
    automatic modification of .env files during seeding processes has been deprecated.

- [#3216](https://github.com/Urigo/accounter-fullstack/pull/3216)
  [`0176e16`](https://github.com/Urigo/accounter-fullstack/commit/0176e1613d306a319b975cb0b04c55ce2d460aeb)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **New GraphQL API for Document
  Ingestion**: A new GraphQL module (`gmail-listener`) has been introduced on the Accounter server,
  exposing `businessEmailConfig` (query) and `insertEmailDocuments` (mutation) operations. This API
  allows the dedicated Gmail listener service to fetch business-specific email processing
  configurations and programmatically insert extracted documents, ensuring structured and
  authenticated communication.
  - **Introduction of 'gmail_listener' Role**: A new `gmail_listener` role has been added to the
    system via a database migration. This role is specifically designed for the automated Gmail
    listener service, granting it necessary permissions to interact with the new GraphQL API and
    perform document insertion operations.
  - **Enhanced Document Upload Process**: The `getDocumentFromFile` helper function has been updated
    to support passing `counterPartyId` and a pre-calculated `hash`, improving flexibility and
    efficiency when uploading documents, especially from external services like the new Gmail
    listener.
  - **Refactored Authorization for Charge Creation**: The `canWriteCharge` authorization logic has
    been updated to explicitly allow the new `gmail_listener` role (and the existing `scraper` role)
    to create charges, reflecting their automated document processing responsibilities.

- [#3184](https://github.com/Urigo/accounter-fullstack/pull/3184)
  [`6959737`](https://github.com/Urigo/accounter-fullstack/commit/6959737eef1674deacab4364b3380e5f40394147)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Centralized Audit Logging**: Introduced
  a dedicated AuditLogsProvider to centralize and standardize audit log entries across the
  application, improving consistency and maintainability.
  - **Refactored Audit Log Calls**: Refactored existing audit log calls in invitation-related
    functionalities (creation, acceptance, cleanup) to utilize the new AuditLogsProvider.
  - **Migration Data Integrity**: Enhanced the 'add-user-id-to-invitations' migration with a check
    to ensure the invitations table is empty before adding a non-nullable user_id column, preventing
    data integrity issues.
  - **New Audit Event Types**: Defined a new AuditEvent type to provide a structured and type-safe
    way to log audit events, along with comprehensive unit tests for the new provider.

- [#2975](https://github.com/Urigo/accounter-fullstack/pull/2975)
  [`4b37fc8`](https://github.com/Urigo/accounter-fullstack/commit/4b37fc85d294571c0a209901e64f7b4a1c7dc5ab)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **GraphQL Schema Update**: The 'zip'
  field in the 'ClientInput' GraphQL type has been renamed to 'zipCode' for better clarity and
  consistency across the system.
  - **Green Invoice Client Data Mapping**: The logic for converting local client data to Green
    Invoice client input has been updated to correctly use 'city' and 'zip_code' from local business
    data and to ensure all client details are sourced from the initial input, resolving potential
    data discrepancies.
  - **UI Event Propagation Prevention**: The 'stopPropagation' method has been added to key UI
    elements in document generation and preview modals to prevent unintended click event bubbling,
    improving user interaction and preventing unexpected behavior.
  - **UI Text Refinement**: A dialog title in the merge charges component has been updated from
    'Issue New Document' to 'Merge Charges' for improved clarity and accuracy.

- [#3170](https://github.com/Urigo/accounter-fullstack/pull/3170)
  [`376a3a5`](https://github.com/Urigo/accounter-fullstack/commit/376a3a5a9fc8b3ff6b7ca28f3de04365109a9bb6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Auth0 Environment Variables**:
  Auth0-related environment variables have been introduced in `.env.template` to support JWT
  verification and Management API access.
  - **Environment Configuration Update**: The server's environment configuration
    (`packages/server/src/environment.ts`) has been updated to parse and validate the new Auth0
    variables, ensuring that if Auth0 is configured, all necessary related variables are present.
  - **New Unit Tests**: A new test file (`packages/server/src/__tests__/environment.test.ts`) has
    been added to verify the correct loading and validation of Auth0 environment variables under
    various scenarios.
  - **Dependency Addition**: The `jose` library has been added as a new dependency, likely for
    handling JSON Web Tokens (JWTs).

- [#3057](https://github.com/Urigo/accounter-fullstack/pull/3057)
  [`cac79a9`](https://github.com/Urigo/accounter-fullstack/commit/cac79a983189c61e40d9e66a6a7a0da133aff31a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Row Level Security (RLS) Enabled on
  Charges Table**: A new database migration has been introduced to enable Row Level Security on the
  `accounter_schema.charges` table, including an index on `owner_id` and a `tenant_isolation` policy
  to ensure data separation by business ID.
  - **Temporary RLS Provider Workaround**: To facilitate the RLS transition, a temporary workaround
    has been implemented in the `ChargesProvider`. It now injects the `AccounterContext` and uses a
    new `getRlsDbClient` helper to ensure all database queries respect RLS policies until the
    `TenantAwareDBClient` is fully integrated in a later phase.
  - **RLS Helper Function**: A new `getRlsDbClient` helper function has been added to
    `rls-context-plugin.ts` to provide an RLS-enabled database client, falling back to the regular
    provider if no RLS context is available.
  - **Test Utility Adjustment**: The test utility `ledger-injector.ts` was updated to accommodate
    the new constructor signature of `ChargesProvider`, passing an empty `AccounterContext` for
    testing purposes.

- [#3032](https://github.com/Urigo/accounter-fullstack/pull/3032)
  [`c577872`](https://github.com/Urigo/accounter-fullstack/commit/c57787204e9f943ded6b47cb26ca010689ef0d7b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Introduced Temporary RLS Context
  Plugin**: A new plugin (rls-context-plugin.ts) was added, leveraging GraphQL Yoga's onExecute hook
  to establish a per-request database transaction. It sets the PostgreSQL Row-Level Security (RLS)
  session variable app.current_business_id for authenticated users using SELECT set_config, bridging
  the gap until TenantAwareDBClient is implemented.

- [#3090](https://github.com/Urigo/accounter-fullstack/pull/3090)
  [`cf45ef1`](https://github.com/Urigo/accounter-fullstack/commit/cf45ef1ac04e713c99554f539a7473947b283686)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Extended migration infrastructure to
  support non-transactional migrations via a new `noTransaction` flag
  - Added indexes and foreign keys for `owner_id` columns across 47 tables
  - Created test coverage for the migration to verify indexes and foreign keys are properly created

- [#3262](https://github.com/Urigo/accounter-fullstack/pull/3262)
  [`41417f2`](https://github.com/Urigo/accounter-fullstack/commit/41417f251c65a517a6312c1b393f96518a0c1179)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **OpenTelemetry Integration**:
  Implemented OpenTelemetry tracing for the server, enabling observability for GraphQL requests,
  PostgreSQL queries, and outbound HTTP calls.
  - **Configuration & Bootstrapping**: Added comprehensive environment variable configuration with
    Zod validation and a dedicated bootstrap module to ensure telemetry initializes before
    application startup.
  - **Graceful Shutdown**: Integrated telemetry shutdown into the server's lifecycle to ensure all
    spans are flushed before process exit.
  - **Testing & Documentation**: Added unit tests for environment configuration, integration tests
    for the telemetry pipeline, and updated the README with observability setup instructions.

- [#3170](https://github.com/Urigo/accounter-fullstack/pull/3170)
  [`376a3a5`](https://github.com/Urigo/accounter-fullstack/commit/376a3a5a9fc8b3ff6b7ca28f3de04365109a9bb6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Added a server script to create/match
  Auth0 users and seed `business_users` mappings for migration testing.
  - Extended `Auth0ManagementService` with user lookup by email and optional password for
    blocked-user creation; adjusted password reset ticket handling.

- [#3174](https://github.com/Urigo/accounter-fullstack/pull/3174)
  [`b7621b3`](https://github.com/Urigo/accounter-fullstack/commit/b7621b343dd8e49a24903e2f42f56589f76d7892)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Authentication Component Renaming**:
  Renamed core authentication files and classes, including `AuthContextV2Provider` to
  `AuthContextProvider` and `authPluginV2` to `authPlugin`, removing the 'V2' suffix to signify
  their stable status.

- [#3096](https://github.com/Urigo/accounter-fullstack/pull/3096)
  [`2ddc822`](https://github.com/Urigo/accounter-fullstack/commit/2ddc8223b2a90d4820416a40940fa43cba928542)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Owner ID Integration**: The `owner_id`
  field has been added to both miscellaneous expenses and salary records to ensure proper ownership
  tracking for financial entries.
  - **Salary Record Upload Refinements**: The process for uploading salary records from files has
    been made more robust, including improved data validation and more reliable handling of
    associated charges.
  - **Data Validation Enhancement**: Null checks in salary data parsing functions were updated to
    explicitly differentiate between `null` and `undefined` values, preventing potential errors
    during file processing.

- [#3190](https://github.com/Urigo/accounter-fullstack/pull/3190)
  [`75c1c91`](https://github.com/Urigo/accounter-fullstack/commit/75c1c9156109bf3386d93394c3070f7ec24f631b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **API Key Authentication
  Implementation**: Implemented the core logic for API key authentication within the
  `AuthContextProvider`, allowing the system to validate API keys against a database, check for
  revocation, and establish an authentication context.
  - **API Key Usage Tracking**: Introduced a mechanism to track API key usage by updating a
    `last_used_at` timestamp in the database, with a built-in hourly throttling to reduce write
    amplification.

- [#3063](https://github.com/Urigo/accounter-fullstack/pull/3063)
  [`6d2fdff`](https://github.com/Urigo/accounter-fullstack/commit/6d2fdfffef81eb80047a6706648598495c4ae299)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **PostgreSQL Connection Limits**: Reduced
  the default maximum PostgreSQL client connections from 100 to 20 to better manage database
  resources and prevent exhaustion.
  - **Database Client Disposal Logic**: Improved the `TenantAwareDBClient` disposal logic to prevent
    connection leaks, handle cases where an active client is still present during disposal, and
    ensure proper cleanup in error scenarios.
  - **Asynchronous Cleanup Execution**: Ensured that database client cleanup operations are properly
    awaited in the execution pipeline, specifically within the `dbCleanupPlugin`, to guarantee
    connections are released before responses are sent and prevent connection accumulation.

- [#3132](https://github.com/Urigo/accounter-fullstack/pull/3132)
  [`f1088e9`](https://github.com/Urigo/accounter-fullstack/commit/f1088e9683bd4fe4460899763be9882dec0b39d0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **DataLoader Cache Keys**: Ensured stable
  and consistent cache keys for DataLoader instances to improve cache hits and prevent unexpected
  behavior.
  - **Date Handling**: Standardized date handling in cache keys to avoid issues caused by timezones
    or inconsistent date representations.

- [#3170](https://github.com/Urigo/accounter-fullstack/pull/3170)
  [`376a3a5`](https://github.com/Urigo/accounter-fullstack/commit/376a3a5a9fc8b3ff6b7ca28f3de04365109a9bb6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Backend Authentication Refactoring**:
  Transitioned the backend's dependency injection pattern from `AUTH_CONTEXT` injection tokens to
  direct provider injection for `AuthContextProvider` and `AdminContextProvider` to handle
  asynchronous context loading more effectively.
  - **Frontend Auth0 Integration**: Implemented Auth0 login on the client-side, including a new
    dedicated callback page and modifications to the existing login page to support a dual
    authentication mechanism during the transition period.
  - **Enhanced Row-Level Security (RLS) Enforcement**: Modified the `TenantAwareDBClient` to
    exclusively rely on the `AuthContextProvider` for RLS variables, removing temporary fallbacks to
    legacy user context.

- [#3240](https://github.com/Urigo/accounter-fullstack/pull/3240)
  [`ec5229a`](https://github.com/Urigo/accounter-fullstack/commit/ec5229a331ddaa77e7098ba4bc1932f9d20eaf41)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Ensured Unique Extended Charges**:
  Modified the `getChargesByFilters` SQL query to use a `LEFT JOIN LATERAL` with `LIMIT 1` when
  joining `extended_charges`, preventing potential duplicate charge entries if multiple
  `extended_charges` exist for a single charge ID.
  - **Improved Query Sorting Determinism**: Updated the `ORDER BY` clause in the
    `getChargesByFilters` query to include `ec.id` as a final tie-breaker, ensuring consistent and
    deterministic sorting of results.

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **TenantAwareDBClient Registration**: The
  `TenantAwareDBClient` is now registered as an operation-scoped provider in GraphQL Modules,
  enabling dependency injection for RLS enforcement.
  - **ESLint Rule for DBProvider**: Added an ESLint rule to prevent direct imports of `DBProvider`
    in resolver and service files, encouraging the use of `TenantAwareDBClient`.

- [#3067](https://github.com/Urigo/accounter-fullstack/pull/3067)
  [`fbfad66`](https://github.com/Urigo/accounter-fullstack/commit/fbfad66dae7876e2d6f0e7c064a11304d9768892)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Frontend Enhancement**: Implemented a
  new free text search input field within the charges filter user interface, allowing users to
  search for charges using keywords.
  - **Database Schema Update**: Introduced a database migration to enhance the `extended_charges`
    view with a `merged_search_text` column, which concatenates various textual fields (user
    descriptions, transaction details, document information) for comprehensive search capabilities.
  - **API and Backend Integration**: Extended the GraphQL schema to support a `freeText` filter for
    charges and integrated this filter into the backend charges provider, utilizing the new
    `merged_search_text` column for efficient filtering.

- [#3170](https://github.com/Urigo/accounter-fullstack/pull/3170)
  [`376a3a5`](https://github.com/Urigo/accounter-fullstack/commit/376a3a5a9fc8b3ff6b7ca28f3de04365109a9bb6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Added `test-auth0-parallel.ts` script to
  test Auth0 JWT verification and database access with RLS context
  - Integrated `AuthContextV2Provider` into the DI container in `modules-app.ts`
  - Added npm script `test:auth0-parallel` to run the test script

- [#3205](https://github.com/Urigo/accounter-fullstack/pull/3205)
  [`3eb28e0`](https://github.com/Urigo/accounter-fullstack/commit/3eb28e045b6403a6da039c5af2d79bff069ff6ac)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Adds a new client-side
  `AcceptInvitationPage` with login-redirect support, a `useAcceptInvitation` hook, and routing
  configuration, plus associated session storage plumbing in `auth-callback` and `PublicOnlyGuard`
  to preserve the invitation return-to URL across the Auth0 login flow.
  - Introduces `getJwtIdentity()` on `AuthContextProvider` and `getUserEmailById()` on
    `Auth0ManagementProvider` to support fallback identity resolution when the full auth context
    isn't established, and adds verified-email-based relinking of Auth0 subjects in
    `mapAuth0UserToLocal`.
  - Reorders `insertBusinessUser` before `insertInvitation` in the invitation creation flow and
    updates vitest config to support `@` alias and `.tsx` test files.

- [#3080](https://github.com/Urigo/accounter-fullstack/pull/3080)
  [`d5a78d2`](https://github.com/Urigo/accounter-fullstack/commit/d5a78d27d80d36a1fea20756e178a42f65e0aead)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Migration for RLS**: A new
  migration was added to introduce a nullable `owner_id` column to 38 tables within the
  `accounter_schema`. This is explicitly noted as 'Phase 1 of 4' in the broader strategy to
  implement Row-Level Security (RLS).
  - **SQL Query Adjustments**: Several existing SQL queries across various modules were updated to
    either explicitly select columns instead of using `SELECT *`, or to correctly qualify the
    `owner_id` column with its table alias to prevent ambiguity.
  - **Mock Data Enhancement**: Mock data creation functions for `Transaction` and `Document` objects
    now include a default `owner_id`, ensuring consistency with the evolving database schema.

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Auth0 JWT Integration**: Introduced the
  `AuthContextV2Provider` to handle JWT authentication, verifying tokens using Auth0's JSON Web Key
  Set (JWKS) and the `jose` library.
  - **Environment Configuration for Auth0**: Added `Auth0Model` to `environment.ts` to validate and
    expose `AUTH0_DOMAIN` and `AUTH0_AUDIENCE` environment variables, ensuring they are provided
    together.
  - **Expanded Authentication Context**: The `AuthContext` and related types (`AuthUser`,
    `TenantContext`) have been significantly extended to include more detailed user information
    (e.g., email, permissions, `auth0UserId`, `emailVerified`) and `accessTokenExpiresAt`.
  - **Database Mapping for Auth0 Users**: Implemented logic to map authenticated Auth0 user IDs to
    existing local user and business IDs in the `accounter_schema.business_users` table.
  - **New Dependency**: The `jose` library (version `6.1.3`) has been added to `package.json` and
    `yarn.lock` to facilitate JWT operations.
  - **Unit Tests for Auth Context**: New unit tests for `AuthContextV2Provider` were added, covering
    various scenarios like null auth types, API key placeholders, successful JWT verification, and
    different failure modes.

- [#3184](https://github.com/Urigo/accounter-fullstack/pull/3184)
  [`6959737`](https://github.com/Urigo/accounter-fullstack/commit/6959737eef1674deacab4364b3380e5f40394147)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Invitation Creation Mutation**:
  Introduced a new GraphQL mutation `createInvitation` allowing `business_owner` roles to invite new
  users to their organization.
  - **Auth0 Integration**: Integrated with the Auth0 Management API to create blocked user accounts
    for invited individuals, ensuring centralized user management.
  - **Robust Error Handling**: Implemented comprehensive error handling for Auth0 API interactions,
    gracefully managing rate limits and conflicts (e.g., user already exists) by mapping them to
    specific GraphQL errors.
  - **Database Persistence and Audit Logging**: Ensured that invitation details are persisted in the
    database, a corresponding `business_users` record is pre-created, and an audit log entry is
    generated for each invitation created.

- [#3057](https://github.com/Urigo/accounter-fullstack/pull/3057)
  [`cac79a9`](https://github.com/Urigo/accounter-fullstack/commit/cac79a983189c61e40d9e66a6a7a0da133aff31a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Centralized Temporary Fallback**: A
  temporary fallback mechanism has been introduced directly into the `TenantAwareDBClient` to use
  legacy authentication (`context.currentUser?.userId`) when `authContext` is not yet available
  during the migration phase.
  - **Simplified Provider Migration**: Providers can now directly inject `TenantAwareDBClient`
    without needing to implement their own intermediate RLS workaround code, streamlining the
    migration process.
  - **Streamlined Cleanup**: The future cleanup process for temporary RLS logic is simplified, as it
    is now centralized within `TenantAwareDBClient` rather than being scattered across multiple
    provider files.
  - **ChargesProvider Update**: The `ChargesProvider` has been updated to directly inject
    `TenantAwareDBClient`, removing its previous temporary RLS client setup.
  - **Removal of Old Helper**: The `getRlsDbClient` helper function and the `rlsContextPlugin` have
    been removed as they are no longer required with the new strategy.
  - **New DB Cleanup Plugin**: A new `dbCleanupPlugin` has been introduced to manage the disposal of
    `TenantAwareDBClient` instances, ensuring proper resource management and preventing connection
    leaks.
- Updated dependencies
  [[`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1),
  [`560aaa4`](https://github.com/Urigo/accounter-fullstack/commit/560aaa4e320f71cc9a721945d3ead070c4b5cfed),
  [`992e2ed`](https://github.com/Urigo/accounter-fullstack/commit/992e2edb1507dcb64ccf07b24b7b850fe6fe815b),
  [`2265bd3`](https://github.com/Urigo/accounter-fullstack/commit/2265bd35a651989d47f1e791c8638b82f4bdeaf0),
  [`26474f3`](https://github.com/Urigo/accounter-fullstack/commit/26474f32495cc9fe028476840bd3d15fee8b5143),
  [`69a150b`](https://github.com/Urigo/accounter-fullstack/commit/69a150bcb25903593316b4c9d3f344b428585a72),
  [`cb0dbc5`](https://github.com/Urigo/accounter-fullstack/commit/cb0dbc518e8f31a0e69180d83c444658a6ca019e),
  [`43dab70`](https://github.com/Urigo/accounter-fullstack/commit/43dab70e682bd96b4e7c252a2bbda94df8f0e0ba),
  [`6ad77d5`](https://github.com/Urigo/accounter-fullstack/commit/6ad77d50d6a9b2cf93a097c593f45ef314ce58b2),
  [`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1),
  [`79fef66`](https://github.com/Urigo/accounter-fullstack/commit/79fef668ca7a7f2b2411ae5f5d4d0bdc5bb2fa2b),
  [`79fef66`](https://github.com/Urigo/accounter-fullstack/commit/79fef668ca7a7f2b2411ae5f5d4d0bdc5bb2fa2b),
  [`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1),
  [`79fef66`](https://github.com/Urigo/accounter-fullstack/commit/79fef668ca7a7f2b2411ae5f5d4d0bdc5bb2fa2b),
  [`4d4e60d`](https://github.com/Urigo/accounter-fullstack/commit/4d4e60dd85f6c7779c556b513e2de844615dd293),
  [`1815013`](https://github.com/Urigo/accounter-fullstack/commit/181501367c4dbdeb0010296e7d418af955f4e75e)]:
  - @accounter/green-invoice-graphql@0.8.5
  - @accounter/pcn874-generator@0.6.6
  - @accounter/shaam-uniform-format-generator@0.2.5
  - @accounter/shaam6111-generator@0.1.7

## 0.0.10

### Patch Changes

- [#2791](https://github.com/Urigo/accounter-fullstack/pull/2791)
  [`6a9292c`](https://github.com/Urigo/accounter-fullstack/commit/6a9292c5901336182e7a46a8f04f79adb2ebad35)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@168.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/168.0.0)
    (from `167.0.0`, in `dependencies`)

- [#2792](https://github.com/Urigo/accounter-fullstack/pull/2792)
  [`523a362`](https://github.com/Urigo/accounter-fullstack/commit/523a3623f1825b3c4c7c4591f06ce88b77f8bf89)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.54` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.54) (from
    `2.0.53`, in `dependencies`)

- [#2811](https://github.com/Urigo/accounter-fullstack/pull/2811)
  [`8d945df`](https://github.com/Urigo/accounter-fullstack/commit/8d945df956dae8c2711eaa31d592d2bfcdbfd9cd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.110` ↗︎](https://www.npmjs.com/package/ai/v/5.0.110) (from `5.0.108`,
    in `dependencies`)

- [#2816](https://github.com/Urigo/accounter-fullstack/pull/2816)
  [`6a9926c`](https://github.com/Urigo/accounter-fullstack/commit/6a9926c3948fa736e2c52ce93207b4f35e28f931)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.56` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.56) (from
    `2.0.54`, in `dependencies`)
  - Updated dependency [`ai@5.0.113` ↗︎](https://www.npmjs.com/package/ai/v/5.0.113) (from `5.0.110`,
    in `dependencies`)

- [#2824](https://github.com/Urigo/accounter-fullstack/pull/2824)
  [`ca5e62b`](https://github.com/Urigo/accounter-fullstack/commit/ca5e62b91faaf33c99ac178575304797150efe1a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.2.0` ↗︎](https://www.npmjs.com/package/zod/v/4.2.0) (from `4.1.13`, in
    `dependencies`)

- [#2828](https://github.com/Urigo/accounter-fullstack/pull/2828)
  [`bfe3085`](https://github.com/Urigo/accounter-fullstack/commit/bfe30852483b8ab5f10906776005546542a4c068)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@169.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/169.0.0)
    (from `168.0.0`, in `dependencies`)

- [#2829](https://github.com/Urigo/accounter-fullstack/pull/2829)
  [`73b11ba`](https://github.com/Urigo/accounter-fullstack/commit/73b11ba1fd676a21b4ba44fe99e2bfd181e513dc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.2.1` ↗︎](https://www.npmjs.com/package/zod/v/4.2.1) (from `4.2.0`, in
    `dependencies`)

- [#2833](https://github.com/Urigo/accounter-fullstack/pull/2833)
  [`5101bed`](https://github.com/Urigo/accounter-fullstack/commit/5101bede64671d83d5e8ffd157e90a3623f9bd1e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.114` ↗︎](https://www.npmjs.com/package/ai/v/5.0.114) (from `5.0.113`,
    in `dependencies`)

- [#2835](https://github.com/Urigo/accounter-fullstack/pull/2835)
  [`eba068e`](https://github.com/Urigo/accounter-fullstack/commit/eba068e3ec3ee3b19450cb42f19d468504b422e0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.115` ↗︎](https://www.npmjs.com/package/ai/v/5.0.115) (from `5.0.114`,
    in `dependencies`)

- [#2844](https://github.com/Urigo/accounter-fullstack/pull/2844)
  [`0c958e5`](https://github.com/Urigo/accounter-fullstack/commit/0c958e5d914aa88fd9c367b30f353a552c5636c4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.18.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.18.0)
    (from `3.17.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.18.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.18.0) (from `5.17.1`,
    in `dependencies`)

- [#2850](https://github.com/Urigo/accounter-fullstack/pull/2850)
  [`0e34832`](https://github.com/Urigo/accounter-fullstack/commit/0e34832a3755a67cf627c75e2669e3ff58654f9f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.116` ↗︎](https://www.npmjs.com/package/ai/v/5.0.116) (from `5.0.115`,
    in `dependencies`)

- [#2862](https://github.com/Urigo/accounter-fullstack/pull/2862)
  [`d734f50`](https://github.com/Urigo/accounter-fullstack/commit/d734f50264cb4160fa1bd3538fa185192298b603)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.1` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.1) (from
    `2.0.56`, in `dependencies`)
  - Updated dependency [`ai@6.0.3` ↗︎](https://www.npmjs.com/package/ai/v/6.0.3) (from `5.0.116`, in
    `dependencies`)

- [#2873](https://github.com/Urigo/accounter-fullstack/pull/2873)
  [`eea8a89`](https://github.com/Urigo/accounter-fullstack/commit/eea8a89638a3893814fd9a341e0080922fc703a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.3.2` ↗︎](https://www.npmjs.com/package/zod/v/4.3.2) (from `4.2.1`, in
    `dependencies`)

- [#2876](https://github.com/Urigo/accounter-fullstack/pull/2876)
  [`30eea05`](https://github.com/Urigo/accounter-fullstack/commit/30eea059168e41803441fbadbec53388c7778f6e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.2` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.2) (from
    `3.0.1`, in `dependencies`)
  - Updated dependency [`ai@6.0.5` ↗︎](https://www.npmjs.com/package/ai/v/6.0.5) (from `6.0.3`, in
    `dependencies`)

- [#2877](https://github.com/Urigo/accounter-fullstack/pull/2877)
  [`1c209c8`](https://github.com/Urigo/accounter-fullstack/commit/1c209c8a6045bef747039bbff3780812c6b8678f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.3.4` ↗︎](https://www.npmjs.com/package/zod/v/4.3.4) (from `4.3.2`, in
    `dependencies`)

- [#2879](https://github.com/Urigo/accounter-fullstack/pull/2879)
  [`486eaa1`](https://github.com/Urigo/accounter-fullstack/commit/486eaa16d72d059ac2740e088fe09c6ea0e283a7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@6.0.6` ↗︎](https://www.npmjs.com/package/ai/v/6.0.6) (from `6.0.5`, in
    `dependencies`)

- [#2881](https://github.com/Urigo/accounter-fullstack/pull/2881)
  [`bc3ab26`](https://github.com/Urigo/accounter-fullstack/commit/bc3ab260704b677363561ef1c9403eac704a29aa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.3.5` ↗︎](https://www.npmjs.com/package/zod/v/4.3.5) (from `4.3.4`, in
    `dependencies`)

- [#2891](https://github.com/Urigo/accounter-fullstack/pull/2891)
  [`54a68ad`](https://github.com/Urigo/accounter-fullstack/commit/54a68ad2d3690570e62021440c7248a3d08df052)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@6.0.7` ↗︎](https://www.npmjs.com/package/ai/v/6.0.7) (from `6.0.6`, in
    `dependencies`)

- [#2895](https://github.com/Urigo/accounter-fullstack/pull/2895)
  [`7d5a8c3`](https://github.com/Urigo/accounter-fullstack/commit/7d5a8c3fb0e1bf25011b02ab6289a2fd644db811)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.6` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.6) (from
    `3.0.2`, in `dependencies`)
  - Updated dependency [`ai@6.0.11` ↗︎](https://www.npmjs.com/package/ai/v/6.0.11) (from `6.0.7`, in
    `dependencies`)

- [#2898](https://github.com/Urigo/accounter-fullstack/pull/2898)
  [`7a99847`](https://github.com/Urigo/accounter-fullstack/commit/7a998472e99cd3c56f6ba182a803757d882a36bb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.7` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.7) (from
    `3.0.6`, in `dependencies`)
  - Updated dependency [`ai@6.0.12` ↗︎](https://www.npmjs.com/package/ai/v/6.0.12) (from `6.0.11`, in
    `dependencies`)

- [#2899](https://github.com/Urigo/accounter-fullstack/pull/2899)
  [`d4bd2e6`](https://github.com/Urigo/accounter-fullstack/commit/d4bd2e6ad130cfea90b6e71832fdaaf74a1db5c9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@google-cloud/pubsub@5.2.1` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/5.2.1)
    (from `5.2.0`, in `dependencies`)
  - Updated dependency [`ai@6.0.14` ↗︎](https://www.npmjs.com/package/ai/v/6.0.14) (from `6.0.12`, in
    `dependencies`)

- [#2902](https://github.com/Urigo/accounter-fullstack/pull/2902)
  [`b7eb5e1`](https://github.com/Urigo/accounter-fullstack/commit/b7eb5e1a74a609066282cad1e91152b1e90d1581)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@170.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/170.0.0)
    (from `169.0.0`, in `dependencies`)

- [#2904](https://github.com/Urigo/accounter-fullstack/pull/2904)
  [`17ae14f`](https://github.com/Urigo/accounter-fullstack/commit/17ae14f2482ad876e1adce23cdbc7cb173b88dfb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.12` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.12) (from
    `3.0.7`, in `dependencies`)
  - Updated dependency [`ai@6.0.31` ↗︎](https://www.npmjs.com/package/ai/v/6.0.31) (from `6.0.14`, in
    `dependencies`)

- [#2908](https://github.com/Urigo/accounter-fullstack/pull/2908)
  [`066d81f`](https://github.com/Urigo/accounter-fullstack/commit/066d81fa43b24dc3cb025cdcbafef3fdd1acc654)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.47.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.47.0) (from
    `0.46.0`, in `dependencies`)

- [#2914](https://github.com/Urigo/accounter-fullstack/pull/2914)
  [`3a64674`](https://github.com/Urigo/accounter-fullstack/commit/3a64674117ca16d96697f6b8de61e60d354405f9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@6.0.33` ↗︎](https://www.npmjs.com/package/ai/v/6.0.33) (from `6.0.31`, in
    `dependencies`)

- [#2922](https://github.com/Urigo/accounter-fullstack/pull/2922)
  [`b01d45e`](https://github.com/Urigo/accounter-fullstack/commit/b01d45e4d46ebdd57e4130cffd88f80cf8abd664)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.13` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.13) (from
    `3.0.12`, in `dependencies`)
  - Updated dependency
    [`@google-cloud/pubsub@5.2.2` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/5.2.2)
    (from `5.2.1`, in `dependencies`)
  - Updated dependency [`ai@6.0.34` ↗︎](https://www.npmjs.com/package/ai/v/6.0.34) (from `6.0.33`, in
    `dependencies`)

- [#2923](https://github.com/Urigo/accounter-fullstack/pull/2923)
  [`4af9915`](https://github.com/Urigo/accounter-fullstack/commit/4af9915f505d4ac913af984ad5ccfb307281b15c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.17.0` ↗︎](https://www.npmjs.com/package/pg/v/8.17.0) (from `8.16.3`, in
    `dependencies`)

- [#2928](https://github.com/Urigo/accounter-fullstack/pull/2928)
  [`afab992`](https://github.com/Urigo/accounter-fullstack/commit/afab99296e6c4d0d25cce4a04cc14b6183c21067)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.15` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.15) (from
    `3.0.13`, in `dependencies`)
  - Updated dependency [`ai@6.0.40` ↗︎](https://www.npmjs.com/package/ai/v/6.0.40) (from `6.0.34`, in
    `dependencies`)
  - Updated dependency [`pg@8.17.1` ↗︎](https://www.npmjs.com/package/pg/v/8.17.1) (from `8.17.0`, in
    `dependencies`)

- [#2934](https://github.com/Urigo/accounter-fullstack/pull/2934)
  [`2cb9621`](https://github.com/Urigo/accounter-fullstack/commit/2cb9621452a73693c2e813ab530b32acbd129850)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@170.1.0` ↗︎](https://www.npmjs.com/package/googleapis/v/170.1.0)
    (from `170.0.0`, in `dependencies`)

- [#2936](https://github.com/Urigo/accounter-fullstack/pull/2936)
  [`c522ff5`](https://github.com/Urigo/accounter-fullstack/commit/c522ff598b080dc496c74ba90d0d506850cc0acb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.9.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.9.0)
    (from `2.8.0`, in `dependencies`)

- [#2938](https://github.com/Urigo/accounter-fullstack/pull/2938)
  [`2218773`](https://github.com/Urigo/accounter-fullstack/commit/22187738e1e68957cb2b1fc439205a7de9b0579c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`graphql-modules@3.1.1` ↗︎](https://www.npmjs.com/package/graphql-modules/v/3.1.1) (from
    `3.0.0`, in `dependencies`)

- [#2946](https://github.com/Urigo/accounter-fullstack/pull/2946)
  [`32fb7b4`](https://github.com/Urigo/accounter-fullstack/commit/32fb7b496fbe5a42badd5cddb8608f7e7f260cd3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@3.0.17` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/3.0.17) (from
    `3.0.15`, in `dependencies`)
  - Updated dependency [`ai@6.0.42` ↗︎](https://www.npmjs.com/package/ai/v/6.0.42) (from `6.0.40`, in
    `dependencies`)
  - Updated dependency [`pg@8.17.2` ↗︎](https://www.npmjs.com/package/pg/v/8.17.2) (from `8.17.1`, in
    `dependencies`)

- [#2951](https://github.com/Urigo/accounter-fullstack/pull/2951)
  [`ac8885f`](https://github.com/Urigo/accounter-fullstack/commit/ac8885f2144b8529109bfc5a83881f399fc06cef)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@11.1.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/11.1.0)
    (from `11.0.0`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@9.1.0` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/9.1.0)
    (from `9.0.0`, in `dependencies`)

- [#2851](https://github.com/Urigo/accounter-fullstack/pull/2851)
  [`e1b8941`](https://github.com/Urigo/accounter-fullstack/commit/e1b8941948cc947a25dd85cd60a67a95a42021bd)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Duplicate Contract Feature**:
  Introduced the ability to duplicate existing contracts, allowing users to quickly create new
  contracts based on an existing one's details.
  - **User Interface Enhancements**: Added a dedicated 'Duplicate Contract' button to the contract
    card and integrated a new option within the contract modification dialog to deactivate the
    original contract upon duplication.
  - **Backend Flexibility for Purchase Orders**: The `purchaseOrders` field in contract updates has
    been made optional, both in the GraphQL input type and the resolver logic, to accommodate cases
    where it might be empty or undefined.

- [#2884](https://github.com/Urigo/accounter-fullstack/pull/2884)
  [`8c87187`](https://github.com/Urigo/accounter-fullstack/commit/8c871871d3ebc99c93b12cd45f22a6e082536f56)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New `createRemarks` Helper Function**:
  A new utility function, `createRemarks`, has been introduced to standardize the generation of
  document remarks, ensuring consistent formatting for purchase orders and existing contract
  remarks.
  - **VAT Type Deduction Logic Update**: The `deduceVatTypeFromBusiness` function now utilizes the
    `locality` property from the `GraphQLModules.Context` for determining the VAT type, enhancing
    accuracy and consistency.

- [#2945](https://github.com/Urigo/accounter-fullstack/pull/2945)
  [`37adbe1`](https://github.com/Urigo/accounter-fullstack/commit/37adbe170fdb430d287482e27391cc08b0892cbb)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Bank Deposit Charges Provider
  Enhancement**: The `BankDepositChargesProvider` now includes a new public method,
  `deleteChargeDepositsByChargeIds`, which wraps the new SQL deletion query. This method provides an
  interface for other parts of the application to trigger the removal of bank deposit linkages for
  specific charges.
  - **Integration with Charge Deletion Process**: The `deleteCharges` helper function has been
    updated to incorporate the new bank deposit linkage deletion logic. When a charge is deleted,
    the system will now also attempt to clear any associated bank deposit records using the new
    provider method, ensuring data consistency and preventing orphaned entries. Robust error
    handling has been added for this operation.

- [#2874](https://github.com/Urigo/accounter-fullstack/pull/2874)
  [`9aad7bf`](https://github.com/Urigo/accounter-fullstack/commit/9aad7bf12c8853950852d5645725f58777b5f042)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Demo Staging Dataset System**:
  Introduced a comprehensive system for seeding rich, deterministic financial data for staging and
  development environments, based on predefined use-cases.
  - **Comprehensive Ledger Validation**: Implemented a robust validation layer
    (`packages/server/src/demo-fixtures/validators/`) that performs per-record, aggregate, and
    entity-level balance checks, along with data integrity, foreign currency, and date validations.
  - **Use-Case Driven Data Seeding**: The system now uses a registry of self-contained financial
    scenarios (`packages/server/src/demo-fixtures/use-cases/`) that can be seeded with a single
    command, ensuring stable entity IDs across deployments using deterministic UUIDs.
  - **New NPM Scripts and Test Suite**: Added new `package.json` scripts (`seed:staging-demo`,
    `validate:demo`, `test:demo-seed`) and a dedicated Vitest project (`demo-seed`) for end-to-end
    testing of the seeding and validation pipeline.
  - **Refactored Seed Helpers**: Centralized and improved helpers for idempotent creation of
    financial entities, businesses, and tax categories, along with new helpers for seeding exchange
    rates and VAT defaults.
  - **Extensive Documentation**: New documentation files (`docs/demo-staging-dataset-spec.md`,
    `docs/demo-staging-dataset-prompt-plan.md`, `docs/demo-staging-dataset-todo.md`,
    `packages/server/docs/demo-staging-guide.md`) provide detailed specifications, implementation
    plans, and developer guides.

- [#2948](https://github.com/Urigo/accounter-fullstack/pull/2948)
  [`2e779f1`](https://github.com/Urigo/accounter-fullstack/commit/2e779f1943e983bfa23c6e1c3b0a85897e0be580)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **PCN Report Date Fix**: Corrected an
  issue with PCN (Payment Card Number) report snapshot dates by implementing fake timers in tests,
  ensuring consistent date generation for reports.

- [#2941](https://github.com/Urigo/accounter-fullstack/pull/2941)
  [`d14f2e1`](https://github.com/Urigo/accounter-fullstack/commit/d14f2e157209a90315edf7676a8ab80c25726bd1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Table Refactoring**: The VAT report's
  expenses and income tables have been refactored to utilize the `@tanstack/react-table` library,
  replacing custom table rendering logic.
  - **New Column Definitions**: Dedicated `columns.tsx` files were introduced for both expenses and
    income sections, centralizing column configurations and enabling features like sorting and row
    expansion.
  - **Improved Table Functionality**: The refactoring introduces advanced table features such as
    sorting, column visibility management, and expandable rows for detailed charge information.
  - **GraphQL Schema Update**: The `VatReportRecord` GraphQL type and its resolver were updated to
    include an `allocationNumber` field, which is now displayed in the tables.
  - **Code Simplification**: The previous `expenses-row.tsx` and `income-row.tsx` components have
    been removed, as their rendering logic is now handled directly within the `expenses-table.tsx`
    and `income-table.tsx` components using `react-table`'s `flexRender`.

- [#2831](https://github.com/Urigo/accounter-fullstack/pull/2831)
  [`6136464`](https://github.com/Urigo/accounter-fullstack/commit/61364643eafac0c15ea5f444d3ecc9c33e854811)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New GraphQL Scalar for Country Codes**:
  A new GraphQL scalar type, `CountryCode`, has been introduced to represent country codes. This
  scalar includes validation to ensure that all country codes conform to the ISO 3166-1 alpha-3
  standard.
  - **Centralized CountryCode Enum**: The `CountryCode` enum definition has been moved from
    `packages/server/src/modules/countries/types.ts` to a shared location at
    `packages/server/src/shared/enums.ts`. This centralizes the enum, making it accessible across
    different modules and ensuring consistency.
  - **GraphQL Schema and Resolver Updates**: The GraphQL schema and various resolvers have been
    updated to utilize the new `CountryCode` scalar and the shared enum. This includes changes in
    `business-trips`, `countries`, and `financial-entities` modules to correctly handle country code
    types.
  - **Client-Side Component Adjustments**: Client-side components, specifically
    `contact-info-section.tsx` and `accommodations-row.tsx`, have been modified to correctly query
    and display country information, adapting to the new structured `Country` type and `CountryCode`
    scalar.

- [#2893](https://github.com/Urigo/accounter-fullstack/pull/2893)
  [`b317835`](https://github.com/Urigo/accounter-fullstack/commit/b3178356166245858be956319aa81bc61e6ff29c)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Deel Contract Schema Validation**: New
  Zod schemas are introduced for comprehensive validation of Deel contract data, ensuring data
  integrity and type safety across the application.
  - **Deel Contract Details API Integration**: A new public method, `getContractDetails`, has been
    added to the `DeelClientProvider` to fetch detailed contract information directly from the Deel
    API, complete with robust error handling and schema validation.
  - **Enhanced Invoice-Contract Matching**: The invoice processing logic in `fetchAndFilterInvoices`
    now actively verifies that all invoices are linked to existing contracts. If a contract ID is
    not found locally, it fetches details from Deel and raises an error, guiding users to manually
    match the contract to prevent data inconsistencies.
  - **Dynamic Charge Creation for Receipts**: The process for generating charges for new Deel
    receipts has been refactored. Charges are now dynamically created within the resolver when a
    receipt is encountered without an existing charge, streamlining the financial reconciliation
    workflow.

- [#2916](https://github.com/Urigo/accounter-fullstack/pull/2916)
  [`625b08e`](https://github.com/Urigo/accounter-fullstack/commit/625b08e1a617c9c9501831375766384da7c73394)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Negative VAT Handling**: Negative VAT
  values, such as those found in credit invoices, are now correctly categorized as `SALE_REGULAR`
  instead of being misclassified as `SALE_UNIDENTIFIED_ZERO_OR_EXEMPT`.

- [#2952](https://github.com/Urigo/accounter-fullstack/pull/2952)
  [`460d270`](https://github.com/Urigo/accounter-fullstack/commit/460d27027ee7663b3fc1ace4239b77aa8e7f7f2b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Charge Type Refactoring**: Replaced the
  boolean `isConversion` field with a comprehensive `ChargeType` enum across the application,
  providing a more explicit and flexible way to categorize charges.
  - **Database Migration**: A new database migration was added to enrich the
    `accounter_schema.charge_type` enum with several new values, including 'BUSINESS_TRIP',
    'COMMON', 'CREDITCARD_BANK', 'DIVIDEND', 'FOREIGN_SECURITIES', 'INTERNAL', and 'VAT'.
  - **GraphQL Schema and Resolvers Update**: The GraphQL schema was updated to include the new
    `ChargeType` enum and integrate it into the `Charge` input type.
  - **Client-side UI Enhancements**: The UI for editing and merging charges was updated to replace
    the 'Is Conversion' switch with a selectable dropdown for `ChargeType`, improving user
    experience and data accuracy. Icons and names for charge types are now dynamically displayed
    using helper functions.
  - **Unified Charge Type Management**: Replaced disparate boolean flags (e.g., 'isConversion',
    'isSalary') with a single, comprehensive 'ChargeType' enum across the application for better
    categorization and extensibility.
  - **Database Schema Evolution**: Introduced a new database migration to expand the
    'accounter_schema.charge_type' enum with several new values, aligning the backend with the new
    type system.
  - **GraphQL API Modernization**: Updated the GraphQL schema to incorporate the new 'ChargeType'
    enum, modifying input types for charge updates and ensuring all charge types expose their 'type'
    via resolvers.
  - **Enhanced User Interface for Charge Editing**: Revamped the client-side UI for editing and
    merging charges, replacing simple boolean switches with a user-friendly dropdown selector for
    'ChargeType', complete with dynamic icons and labels.
  - **Streamlined Backend Logic**: Adjusted server-side helpers and resolvers to correctly handle
    the new 'ChargeType' enum, ensuring consistent type assignment and retrieval throughout the
    system.

- [#2806](https://github.com/Urigo/accounter-fullstack/pull/2806)
  [`e06209f`](https://github.com/Urigo/accounter-fullstack/commit/e06209f3e99ddf00c5c2172d75891b983e43bcb0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Fixture Type Independence**: The test
  fixture types (for businesses, tax categories, and financial accounts) have been decoupled from
  the `pgtyped`-generated database types. This enhances test independence and flexibility, allowing
  fixtures to define their own minimal interfaces.
  - **Standardized Naming Convention**: The `createBusiness` and `createTaxCategory` factories now
    use a generic `name` field for display purposes, replacing the more specific `hebrewName` and
    `hashavshevetName` fields. The original specific fields are retained as optional/nullable.
  - **Intelligent Name Defaulting**: New logic has been implemented in the `createBusiness` and
    `createTaxCategory` factories to intelligently default the `name` field. If a `name` is not
    explicitly provided, it will fall back to the `id` of the entity, ensuring a meaningful display
    name in test scenarios.
  - **Updated Fixture Usage and Tests**: All existing test files and fixture scenarios have been
    updated to reflect the new `name` field and type definitions. This includes updates to factory
    calls, test assertions, and the `fixture-loader`'s database insertion logic.

- [#2917](https://github.com/Urigo/accounter-fullstack/pull/2917)
  [`09ae580`](https://github.com/Urigo/accounter-fullstack/commit/09ae5809b83f8d0f3d991380b9fef8e150081108)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Client UI Enhancement**: A new toggle
  switch for "Is Decreased VAT" has been added to the `EditCharge` form, allowing users to directly
  modify this status for individual charges.
  - **Charge Merging Functionality**: The `MergeChargesSelectionForm` now supports viewing and
    selecting the "Is Decreased VAT" status for charges during the merge process, enabling
    consistent application of this attribute across merged charges.
  - **GraphQL Schema Extension**: The GraphQL schema has been updated across various `Charge` and
    `FinancialCharge` types to include a new `decreasedVAT: Boolean` field, and
    `isDecreasedVAT: Boolean` in input types, to support this new attribute.
  - **Server-Side Logic Update**: The server-side resolvers for `updateCharge`,
    `batchUpdateCharges`, and `mergeCharges` have been modified to process the `isDecreasedVAT`
    input. Notably, the `isDecreasedVAT` value is currently mapped to the `isProperty` field
    (`is_property` attribute on `charges` DB table).

- [#2949](https://github.com/Urigo/accounter-fullstack/pull/2949)
  [`97094b7`](https://github.com/Urigo/accounter-fullstack/commit/97094b70b60d4acbdf5c7ad92444c4b092daed72)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Generalized `getEntryTypeByRecord`
  function**: The `getEntryTypeByRecord` function has been refactored to accept a more comprehensive
  object containing `pcn874RecordType`, `isExpense`, `vatNumber`, `localVat`, and
  `foreignVatAfterDeduction`. This allows for more dynamic and accurate inference of the PCN874
  entry type when an explicit type is not provided.
  - **Enhanced Error Handling for Unmapped Types**: The function now throws an error for unhandled
    `pcn874RecordType` values, replacing a previous debug log. This ensures that any unmapped types
    are explicitly caught and addressed, improving system robustness.
  - **Conditional VAT Number Handling for Foreign Businesses**: The `adjustTaxRecord` function now
    checks if a business is local and only includes the VAT number in the record if it is. For
    foreign businesses, the VAT number is set to `undefined`, which correctly triggers the new
    inference logic in `getEntryTypeByRecord` for foreign transactions.
  - **Updated and Expanded Test Coverage**: Existing test cases for `getEntryTypeByRecord` have been
    updated to match the new function signature, and new tests have been added to specifically cover
    the inference logic for various edge cases. Snapshot tests were also updated and expanded to
    include new scenarios for local customer credit invoices, ensuring the generated PCN874 reports
    are accurate.

- [#2802](https://github.com/Urigo/accounter-fullstack/pull/2802)
  [`f37d6fd`](https://github.com/Urigo/accounter-fullstack/commit/f37d6fd3f3721663609840177c8fc077fda0c8b0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Centralized Test Database Management**:
  Integration tests now leverage a `TestDatabase` utility class, centralizing database connection,
  pooling, and transaction management for improved consistency and isolation.
  - **Transactional Test Isolation**: Individual test cases are now wrapped in `db.withTransaction`
    blocks, ensuring that each test runs within its own transaction and automatically rolls back
    changes, preventing data leakage between tests.
  - **Simplified Test Setup/Teardown**: The `beforeAll`, `afterAll`, `beforeEach`, and `afterEach`
    hooks in several test files have been streamlined, removing manual `pg.Pool` and `pg.PoolClient`
    management in favor of the `TestDatabase` class's methods.
  - **Removed Obsolete Function**: The `resetSetupFlags` function, previously a no-op, has been
    removed from `db-setup.ts`.
  - **Import Path Correction**: A minor import path correction for `DBProvider` was made in
    `business-trips.provider.ts`.

- [#2913](https://github.com/Urigo/accounter-fullstack/pull/2913)
  [`e5e5ea9`](https://github.com/Urigo/accounter-fullstack/commit/e5e5ea9cf4e3ca1307bd17c81fe922738c1a132e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Receipt Prioritization in Matching**:
  The definition of a "matched" charge has been updated. A charge is now considered matched if it
  contains both transactions and receipt documents. Invoices and credit invoices no longer
  contribute to a charge's matched status.
  - **Document Aggregation Logic Refinement**: When aggregating documents for a charge, receipts are
    now given higher priority. If receipts are present, only receipt-type documents will be
    considered for aggregation, overriding invoices and credit invoices.
  - **Unified Accounting Document Check**: The `isAccountingDocument` helper function has been
    simplified to always include `Proforma` documents, removing the need for a separate
    `includeProforma` parameter.
  - **Code Cleanup**: Unused helper functions (`hasOnlyTransactions`, `hasOnlyDocuments`) and their
    corresponding tests have been removed to streamline the codebase.

- [#2858](https://github.com/Urigo/accounter-fullstack/pull/2858)
  [`eaaa23e`](https://github.com/Urigo/accounter-fullstack/commit/eaaa23eedfe57d2db4a60a5d86066df586325071)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Business Entity Enrichment**: Added
  'city' and 'zipCode' fields to the Business entity across the application to provide more detailed
  address information.
  - **Database Schema Update and Cleanup**: A new migration introduces 'city' (VARCHAR(50)) and
    'zip_code' (VARCHAR(15)) columns to the 'businesses' table. Concurrently, numerous deprecated
    and unused columns (e.g., 'password', 'tax_siduri_number_2021', 'wizcloud_token',
    'bank_account_IBAN') have been removed from the 'businesses' table.
  - **UI and API Integration**: The new fields are integrated into various client-side forms (e.g.,
    ContactInfoSection, ClientForm, InsertBusiness modal) and GraphQL types/resolvers for both
    querying and mutating business data.
  - **Form Component Refactoring**: The 'insert-business-fields.tsx' and
    'modify-business-fields.tsx' components were removed, indicating a potential consolidation or
    simplification of business form logic.

- [#2862](https://github.com/Urigo/accounter-fullstack/pull/2862)
  [`d734f50`](https://github.com/Urigo/accounter-fullstack/commit/d734f50264cb4160fa1bd3538fa185192298b603)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Anthropic API Migration**: The
  Anthropic API calls have been refactored to align with the new `ai` SDK, specifically migrating
  from the `generateObject` function to `generateText` with an `Output.object` configuration for
  structured responses.
  - **Model Name Update**: The Anthropic model name used in the `AnthropicProvider` has been updated
    from `claude-4-sonnet-20250514` to `claude-sonnet-4-5`.

- [#2832](https://github.com/Urigo/accounter-fullstack/pull/2832)
  [`bc69d12`](https://github.com/Urigo/accounter-fullstack/commit/bc69d126abf0b594e0908bd924b42ffbefbfcecc)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Refactored Document Issuing Logic**:
  The core document issuing and drafting functionalities have been extracted from the
  `green-invoice` module and relocated to a new, dedicated `documents-issuing` module within the
  `documents` domain. This enhances modularity and improves the separation of concerns.
  - **Standardized Document Types**: Green Invoice specific enums like `GreenInvoiceDocumentLang`,
    `GreenInvoiceVatType`, `GreenInvoiceDiscountType`, `GreenInvoicePaymentType`,
    `GreenInvoicePaymentCardType`, and `GreenInvoiceLinkType` have been replaced with more generic
    and reusable types such as `DocumentLanguage`, `DocumentVatType`, `DocumentDiscountType`,
    `PaymentType`, `DocumentPaymentRecordCardType`, and `DocumentLinkType`. This change reduces
    coupling to the Green Invoice API.
  - **Standardized Country Codes**: A new `CountryCode` enum has been introduced in the client-side
    helpers, replacing the Green Invoice specific country enum. This ensures consistent country
    handling across the application.
  - **Renamed Sync Functionality**: The `PullDocumentsModal` component and `useFetchIncomeDocuments`
    hook have been renamed to `SyncDocumentsModal` and `useSyncGreenInvoiceDocuments` respectively,
    to more accurately reflect their purpose of synchronizing documents with Green Invoice.
  - **GraphQL Schema and Type Renames**: GraphQL types and fragments related to document drafting
    have been renamed for clarity and consistency. `NewDocumentInfo` is now `DocumentDraft`, and
    `NewDocumentInput` is `DocumentIssueInput`, with corresponding updates across queries and
    mutations.

- [#2955](https://github.com/Urigo/accounter-fullstack/pull/2955)
  [`6375322`](https://github.com/Urigo/accounter-fullstack/commit/63753228d270a4de7a0a3ac9240397bb57813d90)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Automatic Gmail Watch Renewal**: The
  Gmail API watch subscription now automatically renews itself one day before its expiration,
  preventing service interruptions and ensuring continuous real-time email processing.
  - **Enhanced Health Check**: The `healthCheck` method for the Gmail listener has been upgraded to
    perform an asynchronous call to the Gmail API (fetching user profile) to verify active
    connectivity, providing a more accurate status.
  - **Improved Error Handling**: The initial setup of Gmail push notifications now explicitly throws
    an error if it fails, preventing the application from starting in a misconfigured or
    non-functional state.

- [#2788](https://github.com/Urigo/accounter-fullstack/pull/2788)
  [`4bbed45`](https://github.com/Urigo/accounter-fullstack/commit/4bbed4591cb3e23e129e46865e9ac4eb7d3b40d5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Test Suite Split**: The project's test
  suite has been formally split into distinct 'unit' and 'integration' test projects using Vitest,
  enhancing organization and execution efficiency.
  - **New Test Commands**: New `yarn` commands have been introduced: `yarn test` for unit tests,
    `yarn test:integration` for both unit and integration tests, and `yarn test:all` for running all
    suites.
  - **Updated Documentation**: Both the root `README.md` and `packages/server/README.md` have been
    updated with comprehensive documentation on the new test suite structure, how to run tests, and
    prerequisites for integration tests.

- [#2813](https://github.com/Urigo/accounter-fullstack/pull/2813)
  [`ed96294`](https://github.com/Urigo/accounter-fullstack/commit/ed962940d2c677486913ef7ddd2fc1c0e1c897f0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Hook for Admin Businesses**:
  Implemented a new React hook, `useGetAdminBusinesses`, to specifically fetch and manage admin
  business data, replacing the more generic financial entities.
  - **VAT Report Filter Update**: Updated the VAT monthly report filters to utilize the new
    `useGetAdminBusinesses` hook and changed the UI label from 'Financial Entities' to 'Report
    Issuer (Admin Business)' for clarity.
  - **Conditional Data Fetching**: Modified the VAT monthly report component to pause data fetching
    when no admin business ID (represented by `financialEntityId`) is selected, preventing
    unnecessary queries and potential errors.
  - **Server-side Environment Validation**: Added a defensive null check in the server's
    `PubsubServiceProvider` to ensure the Gmail environment configuration is present, throwing an
    explicit error if it's missing.

- [#2912](https://github.com/Urigo/accounter-fullstack/pull/2912)
  [`58aa5c9`](https://github.com/Urigo/accounter-fullstack/commit/58aa5c974d34fb482883ee534a8bf0e49ee122c7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Property VAT Category**: Introduced a
  new `propertyOutputVatTaxCategoryId` to specifically handle output VAT for property-related
  charges, ensuring distinct categorization in ledger entries and reports.
  - **VAT Adjustment Rule**: Implemented a '2/3 rule' for VAT calculation on property charges,
    adjusting the VAT amount in both ledger generation and VAT report helpers.
  - **Validation for Property Charges**: Added validation checks to ensure that charges marked as
    'property' have the necessary `propertyOutputVatTaxCategoryId` configured and are associated
    with depreciation records, preventing data inconsistencies.
  - **Code Refactoring**: Refactored the `transformTransactions` function in `pcn.helper.ts` to
    `transactionsFormVatReportRecords` for improved clarity and semantic accuracy.

- [#2796](https://github.com/Urigo/accounter-fullstack/pull/2796)
  [`11b37d7`](https://github.com/Urigo/accounter-fullstack/commit/11b37d7543cf857859d7605c1e48c59870aedcc6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Centralized Migration Verification
  Logic**: Introduced a new helper module `migration-verification.ts` that centralizes the logic for
  checking and asserting whether the latest database migration has been applied. This module
  provides both a non-throwing `checkLatestMigration` function and an `assertLatestMigrationApplied`
  function that throws an error if the migration is not found.
  - **New CI/CD Migration Verification Script**: Added a new standalone script
    `verify-migrations.ts` that leverages the centralized verification logic. This script connects
    to a PostgreSQL database using environment variables and exits with a non-zero status if the
    latest migration is not applied, making it suitable for CI/CD pipelines.
  - **Refactored Test Suite**: Updated the `db-bootstrap.test.ts` file to utilize the newly created
    `assertLatestMigrationApplied` utility, replacing the previous inline query for migration
    verification. This improves consistency and reduces code duplication in tests.

- [#2920](https://github.com/Urigo/accounter-fullstack/pull/2920)
  [`98e075c`](https://github.com/Urigo/accounter-fullstack/commit/98e075c58e76a836627aaa4620521c06dbf24f76)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **SQL Query Modification**: A
  `WHERE t.id IS NOT NULL` clause has been added to the `getTransactionsByBankDeposits` SQL query.
  This ensures that only deposit charges that have a corresponding transaction are included in the
  results, effectively filtering out charges with no associated transactions.

- [#2868](https://github.com/Urigo/accounter-fullstack/pull/2868)
  [`b2afb4d`](https://github.com/Urigo/accounter-fullstack/commit/b2afb4d3d4d6e622bed1960855216267fc8b5817)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Enhanced Deel Invoice Fetching**: The
  system now fetches up to 500 Deel invoices by implementing pagination, ensuring a more
  comprehensive retrieval of financial data.
  - **Handling of Unlinked Invoices**: New logic has been introduced to automatically create charges
    and corresponding records for Deel invoices that were previously unlinked or unmatched in the
    system.
  - **Refactored Invoice Processing**: The process for uploading Deel invoices and inserting their
    records into the database has been centralized into a new helper function, improving code
    modularity and error handling.
  - **Improved Document Type Classification**: Refunded Deel invoices are now correctly identified
    and classified as `CreditInvoice` documents, enhancing financial reporting accuracy.
  - **Metadata Adjustment for Invoices**: The `description` and `remarks` fields for uploaded Deel
    invoices have been swapped to provide more relevant information in the primary description
    field.

- [#2864](https://github.com/Urigo/accounter-fullstack/pull/2864)
  [`e54a986`](https://github.com/Urigo/accounter-fullstack/commit/e54a986aa8211566055fd7311141a61c1960aba6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Flexible Document Requirement**:
  Introduced logic to conditionally require document entries based on a new
  `charge.documents_optional_flag`, allowing charges to be processed even without associated
  documents if specified.
  - **Dynamic Invoice Date Calculation**: Modified the `invoiceDate` determination to use the
    earliest transaction `valueDate` when documents are optional, ensuring proper ledger entry
    creation for charges without associated documents.
  - **Refined Error Handling**: Updated error messages to be more specific regarding missing
    transaction or document entries, aligning with the new conditional requirement for documents.

- [#2940](https://github.com/Urigo/accounter-fullstack/pull/2940)
  [`e2818d1`](https://github.com/Urigo/accounter-fullstack/commit/e2818d1c7715649c5ebdd63f0065606982a66c31)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Enhanced PCN Report Generation for
  Foreign Customers**: Implemented specific logic within `getHeaderDataFromRecords` to correctly
  categorize and sum sales from `EntryType.SALE_UNIDENTIFIED_CUSTOMER`, ensuring proper handling of
  both zero-VAT and taxable transactions for foreign businesses.
  - **Improved Transaction Classification**: Modified the `transactionsFromVatReportRecords`
    function to accurately assign `EntryType.SALE_UNIDENTIFIED_CUSTOMER` to non-expense transactions
    from foreign entities that have a VAT number but an undefined `pcn874RecordType`.
  - **Refactoring and Export of Helper Functions**: Several internal helper functions
    (`getHeaderDataFromRecords`, `getEntryTypeByRecord`, `getVatIdForTransaction`,
    `getReferenceForTransaction`, `getTotalVAT`) were refactored, renamed, and exported to improve
    modularity and testability.
  - **Comprehensive Test Coverage**: Added extensive unit and integration tests, including snapshot
    tests, for the PCN helper functions and the `getPcn874String` generation, specifically covering
    foreign businesses with VAT, credit invoices, imports/exports, and various other edge cases to
    ensure report accuracy.

- [#2800](https://github.com/Urigo/accounter-fullstack/pull/2800)
  [`d08379c`](https://github.com/Urigo/accounter-fullstack/commit/d08379c1762d9af8ed085b25f84af34f423e3f69)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Centralized UUID Generation**: The
  deterministic UUID generation logic has been centralized into a new file,
  `packages/server/src/demo-fixtures/helpers/deterministic-uuid.ts`, replacing the previous
  `packages/server/src/__tests__/factories/ids.ts`.
  - **UUID v5 Implementation**: The new `makeUUID` function now generates UUID v5, which is
    specifically designed for deterministic UUIDs based on a namespace and a name. This ensures
    stable and reproducible IDs across environments.
  - **Structured ID Generation**: The `makeUUID` function now requires two arguments: a `namespace`
    (e.g., 'business', 'charge') and a `name` (a semantic identifier). This provides better
    organization and prevents ID collisions between different entity types.
  - **Backward Compatibility**: A `makeUUIDLegacy` function has been introduced to maintain
    compatibility with older calls that used a single seed or generated random UUIDs when no seed
    was provided.
  - **Codebase Migration**: All existing calls to `makeUUID` across various factory files, test
    files, and fixture definitions have been updated to use the new centralized `makeUUID` or
    `makeUUIDLegacy` functions with appropriate namespaces.
  - **Improved Test Fixture Stability**: This change enhances the stability and reproducibility of
    test fixtures and demo data, making it easier to reference specific entities in documentation
    and external links without fear of IDs changing.

- [#2834](https://github.com/Urigo/accounter-fullstack/pull/2834)
  [`6d3b566`](https://github.com/Urigo/accounter-fullstack/commit/6d3b566ea4eb18c46226d6579defe281df683c2a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Introduced client-aware date confidence
  scoring with gentle mode for eligible scenarios
  - Converted matching functions to async to support DataLoader-based client and status lookups
  - Consolidated DocumentType usage from database string literals to shared enums
  - Added PROFORMA to accounting document types to enable gentle scoring eligibility

- [#2950](https://github.com/Urigo/accounter-fullstack/pull/2950)
  [`b0a7a13`](https://github.com/Urigo/accounter-fullstack/commit/b0a7a130af4e6d0aa3ed3dcc98c4cc946dc1faaf)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **VAT Report Summary UI**: Introduced a
  new summary section at the top of the VAT monthly report, providing a high-level overview of key
  financial figures such as Taxable Sales Total, Taxable Sales VAT, Zero/Exempt Sales, Equipment
  Inputs, and Total VAT Amount.
  - **Detailed/Summarized View Toggle**: Added a toggle functionality to the Income and Expenses
    tables, allowing users to switch between a detailed table view and a summarized view grouped by
    'Record Type'.
  - **Record Type Column**: Integrated a new 'Record Type' column into the detailed Income and
    Expenses tables, displaying both the raw record type code and its human-readable name.
  - **UI Component Refactoring**: Refactored several report components (Business Trips, Expenses,
    Income, Misc, Missing Info) to wrap their content within a `Card` component, enhancing visual
    consistency and structure across the report.
  - **Backend and GraphQL Updates**: Extended the GraphQL schema and resolvers to include
    `recordType` and `isProperty` fields for VAT report charges, supporting the new summary and
    detailed views.

- [#2855](https://github.com/Urigo/accounter-fullstack/pull/2855)
  [`b6ad028`](https://github.com/Urigo/accounter-fullstack/commit/b6ad028230df89fb7c9d646b9407406456a52234)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Extension**: A new
  migration has been added to the database to include 'description' and 'remarks' columns in the
  'documents' table, allowing for more detailed document information storage.
  - **Frontend UI Updates**: The user interface has been enhanced to display 'description' and
    'remarks' in the recent business documents table and within document editing forms, providing
    users with the ability to view and modify these new fields.
  - **GraphQL API Integration**: The GraphQL schema, resolvers, and providers have been updated to
    support the new 'description' and 'remarks' fields across various document types and input
    operations (insert, update), ensuring API compatibility.
  - **OCR and External Service Enhancements**: The OCR processing (Anthropic) and external
    integrations (Gmail, Deel) have been modified to extract, capture, and store 'description' and
    'remarks' automatically when new documents are processed or uploaded.

- [#2866](https://github.com/Urigo/accounter-fullstack/pull/2866)
  [`a8ade58`](https://github.com/Urigo/accounter-fullstack/commit/a8ade5823342ff2fa6c7dbebd448281f0cf1a33b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Internal Transfer Logic Refinement**:
  Updated the categorization logic for `ChargeTypeEnum.InternalTransfer` to identify transfers based
  on whether a charge involves transactions across more than one unique account ID, replacing the
  previous `internalWalletsIds` based check.
- Updated dependencies
  [[`7d5a8c3`](https://github.com/Urigo/accounter-fullstack/commit/7d5a8c3fb0e1bf25011b02ab6289a2fd644db811),
  [`d4bd2e6`](https://github.com/Urigo/accounter-fullstack/commit/d4bd2e6ad130cfea90b6e71832fdaaf74a1db5c9),
  [`afab992`](https://github.com/Urigo/accounter-fullstack/commit/afab99296e6c4d0d25cce4a04cc14b6183c21067),
  [`32fb7b4`](https://github.com/Urigo/accounter-fullstack/commit/32fb7b496fbe5a42badd5cddb8608f7e7f260cd3),
  [`ca5e62b`](https://github.com/Urigo/accounter-fullstack/commit/ca5e62b91faaf33c99ac178575304797150efe1a),
  [`73b11ba`](https://github.com/Urigo/accounter-fullstack/commit/73b11ba1fd676a21b4ba44fe99e2bfd181e513dc),
  [`eea8a89`](https://github.com/Urigo/accounter-fullstack/commit/eea8a89638a3893814fd9a341e0080922fc703a1),
  [`1c209c8`](https://github.com/Urigo/accounter-fullstack/commit/1c209c8a6045bef747039bbff3780812c6b8678f),
  [`bc3ab26`](https://github.com/Urigo/accounter-fullstack/commit/bc3ab260704b677363561ef1c9403eac704a29aa),
  [`6a9926c`](https://github.com/Urigo/accounter-fullstack/commit/6a9926c3948fa736e2c52ce93207b4f35e28f931),
  [`ca5e62b`](https://github.com/Urigo/accounter-fullstack/commit/ca5e62b91faaf33c99ac178575304797150efe1a),
  [`73b11ba`](https://github.com/Urigo/accounter-fullstack/commit/73b11ba1fd676a21b4ba44fe99e2bfd181e513dc),
  [`eea8a89`](https://github.com/Urigo/accounter-fullstack/commit/eea8a89638a3893814fd9a341e0080922fc703a1),
  [`1c209c8`](https://github.com/Urigo/accounter-fullstack/commit/1c209c8a6045bef747039bbff3780812c6b8678f),
  [`bc3ab26`](https://github.com/Urigo/accounter-fullstack/commit/bc3ab260704b677363561ef1c9403eac704a29aa),
  [`17ae14f`](https://github.com/Urigo/accounter-fullstack/commit/17ae14f2482ad876e1adce23cdbc7cb173b88dfb),
  [`6a9926c`](https://github.com/Urigo/accounter-fullstack/commit/6a9926c3948fa736e2c52ce93207b4f35e28f931),
  [`ca5e62b`](https://github.com/Urigo/accounter-fullstack/commit/ca5e62b91faaf33c99ac178575304797150efe1a),
  [`73b11ba`](https://github.com/Urigo/accounter-fullstack/commit/73b11ba1fd676a21b4ba44fe99e2bfd181e513dc),
  [`eea8a89`](https://github.com/Urigo/accounter-fullstack/commit/eea8a89638a3893814fd9a341e0080922fc703a1),
  [`1c209c8`](https://github.com/Urigo/accounter-fullstack/commit/1c209c8a6045bef747039bbff3780812c6b8678f),
  [`bc3ab26`](https://github.com/Urigo/accounter-fullstack/commit/bc3ab260704b677363561ef1c9403eac704a29aa),
  [`17ae14f`](https://github.com/Urigo/accounter-fullstack/commit/17ae14f2482ad876e1adce23cdbc7cb173b88dfb)]:
  - @accounter/green-invoice-graphql@0.8.4
  - @accounter/pcn874-generator@0.6.5
  - @accounter/shaam-uniform-format-generator@0.2.4
  - @accounter/shaam6111-generator@0.1.6

## 0.0.9

### Patch Changes

- [#2744](https://github.com/Urigo/accounter-fullstack/pull/2744)
  [`ef68321`](https://github.com/Urigo/accounter-fullstack/commit/ef68321608d60a7208e82a2c413f27beb502e3cc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.43.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.43.1) (from
    `0.43.0`, in `dependencies`)
  - Updated dependency [`ai@5.0.101` ↗︎](https://www.npmjs.com/package/ai/v/5.0.101) (from `5.0.100`,
    in `dependencies`)
  - Updated dependency [`zod@4.1.13` ↗︎](https://www.npmjs.com/package/zod/v/4.1.13) (from `4.1.12`,
    in `dependencies`)

- [#2746](https://github.com/Urigo/accounter-fullstack/pull/2746)
  [`933a71e`](https://github.com/Urigo/accounter-fullstack/commit/933a71ec5640f6ef18d79ad5ebb9414ea05dc352)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`playwright@1.57.0` ↗︎](https://www.npmjs.com/package/playwright/v/1.57.0)
    (from `1.56.1`, in `dependencies`)

- [#2753](https://github.com/Urigo/accounter-fullstack/pull/2753)
  [`8edd047`](https://github.com/Urigo/accounter-fullstack/commit/8edd047c161f54b186972bf43151d68e837d845b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.49` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.49) (from
    `2.0.45`, in `dependencies`)
  - Updated dependency [`ai@5.0.103` ↗︎](https://www.npmjs.com/package/ai/v/5.0.103) (from `5.0.101`,
    in `dependencies`)

- [#2757](https://github.com/Urigo/accounter-fullstack/pull/2757)
  [`51b43e1`](https://github.com/Urigo/accounter-fullstack/commit/51b43e1de23746c5c8983cb5e8ee89e6b762666e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.50` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.50) (from
    `2.0.49`, in `dependencies`)
  - Updated dependency [`ai@5.0.104` ↗︎](https://www.npmjs.com/package/ai/v/5.0.104) (from `5.0.103`,
    in `dependencies`)

- [#2758](https://github.com/Urigo/accounter-fullstack/pull/2758)
  [`a399ad1`](https://github.com/Urigo/accounter-fullstack/commit/a399ad1fc2e0c954eb75a687ec355c82621df4b4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.17.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.17.0)
    (from `3.16.2`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.17.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.17.0) (from `5.16.2`,
    in `dependencies`)

- [#2765](https://github.com/Urigo/accounter-fullstack/pull/2765)
  [`cbf2717`](https://github.com/Urigo/accounter-fullstack/commit/cbf27175d72499a6f7509eecee351f4831227f12)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.53` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.53) (from
    `2.0.50`, in `dependencies`)
  - Updated dependency [`ai@5.0.106` ↗︎](https://www.npmjs.com/package/ai/v/5.0.106) (from `5.0.104`,
    in `dependencies`)

- [#2767](https://github.com/Urigo/accounter-fullstack/pull/2767)
  [`9789030`](https://github.com/Urigo/accounter-fullstack/commit/9789030faa9712723aa8b4771061b61b8002c312)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.46.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.46.0) (from
    `0.43.1`, in `dependencies`)

- [#2768](https://github.com/Urigo/accounter-fullstack/pull/2768)
  [`12a26cb`](https://github.com/Urigo/accounter-fullstack/commit/12a26cb049a0f601a7d0d8664114a4bfe9b8be86)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.17.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.17.1)
    (from `3.17.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.17.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.17.1) (from `5.17.0`,
    in `dependencies`)

- [#2769](https://github.com/Urigo/accounter-fullstack/pull/2769)
  [`4a16f8f`](https://github.com/Urigo/accounter-fullstack/commit/4a16f8fc4048e46b305adc887f926f1ff94f9bf2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.17.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.17.1)
    (from `3.17.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.17.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.17.1) (from `5.17.0`,
    in `dependencies`)

- [#2777](https://github.com/Urigo/accounter-fullstack/pull/2777)
  [`4b558c0`](https://github.com/Urigo/accounter-fullstack/commit/4b558c0e30f4e88671c7990344b0f6d9f509f7ab)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@167.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/167.0.0)
    (from `166.0.0`, in `dependencies`)

- [#2778](https://github.com/Urigo/accounter-fullstack/pull/2778)
  [`eb4e853`](https://github.com/Urigo/accounter-fullstack/commit/eb4e853581ac5cded01c5c804ee4894f9fb7dff6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.108` ↗︎](https://www.npmjs.com/package/ai/v/5.0.108) (from `5.0.106`,
    in `dependencies`)

- [#2768](https://github.com/Urigo/accounter-fullstack/pull/2768)
  [`12a26cb`](https://github.com/Urigo/accounter-fullstack/commit/12a26cb049a0f601a7d0d8664114a4bfe9b8be86)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **GraphQL Schema & Resolver Update**: The
  GraphQL schema for `GreenInvoiceClient` now includes a `businessId` field, and a corresponding
  resolver has been implemented on the server to fetch this ID from the internal client service.
  - **Frontend Data & Type Alignment**: Client-side GraphQL fragments and TypeScript type
    definitions have been updated to consistently include and handle the new `businessId` field for
    client objects.
  - **Business Link Correction**: The `IssueDocumentsTable` component has been modified to correctly
    utilize the `businessId` when constructing links to business detail pages, resolving the issue
    of incorrect navigation.

- [#2750](https://github.com/Urigo/accounter-fullstack/pull/2750)
  [`98b8b85`](https://github.com/Urigo/accounter-fullstack/commit/98b8b859ad566372ec3cd65bc57bcc0d6fcdd6fb)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Update**: A new `users`
  table is introduced in the `accounter_schema` to store user names, IDs, creation timestamps, and
  roles, with `name` as the primary key and a foreign key constraint linking `users.id` to
  `financial_entities.id`.
  - **Dynamic User Authentication**: The authentication plugin (`auth-plugin.ts`) is refactored to
    fetch user roles and associated business IDs directly from the new `users` database table,
    replacing previous static or hardcoded role assignments.
  - **Enhanced Password Encryption Validation**: The `encrypt-password.mjs` script now includes more
    comprehensive validation checks for bcrypt, confirming that unique salts are used and hashes are
    correctly compared against plaintext.

- [#2727](https://github.com/Urigo/accounter-fullstack/pull/2727)
  [`6a8a686`](https://github.com/Urigo/accounter-fullstack/commit/6a8a68620fe70d4109d92a279cac5be355987e2f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Test Data and Integration Testing**:
  This pull request introduces reusable demo/staging data and an integration testing framework for
  the `@accounter/server` package, focusing on foundational admin context, expense charge scenarios,
  and ledger generation.
  - **Architectural Improvements**: Key improvements include a modular test harness, exact schema
    version enforcement, diagnostics & observability, transactional seeding, environment isolation,
    and a CI workflow.
  - **Documentation**: Extensive documentation has been added, including JSDoc examples, idempotency
    semantics, security warnings, and thread safety considerations.

- [#2751](https://github.com/Urigo/accounter-fullstack/pull/2751)
  [`77ad870`](https://github.com/Urigo/accounter-fullstack/commit/77ad8705cfadfab6a4e182c80937b8d96467098a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Centralized DB Pool Management**: The
  application now utilizes a single PostgreSQL connection pool, initialized at startup and shared
  across the entire server, replacing individual client instantiations.
  - **Dependency Injection for Database Access**: The database connection pool is now injected into
    the GraphQL application context and passed explicitly to modules and plugins, promoting a
    cleaner and more consistent approach to database interactions.
  - **Graceful Shutdown Implementation**: New logic has been added to ensure the server and database
    pool shut down gracefully upon receiving termination signals (e.g., SIGINT, SIGTERM) or
    encountering critical errors, allowing in-flight requests to complete.
  - **Enhanced Error Handling**: The centralized connection pool includes error handling that
    triggers a graceful shutdown for database-related issues, unhandled promise rejections, and
    uncaught exceptions, improving application stability.

- [#2786](https://github.com/Urigo/accounter-fullstack/pull/2786)
  [`e5e6a90`](https://github.com/Urigo/accounter-fullstack/commit/e5e6a90a8bfd7c25f24dab31aab06a1ca17bdf56)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Alias Removal**: Custom path aliases
  like `@modules/*` and `@shared/*` have been removed from the `tsconfig.json` and
  `vitest.config.ts` configuration files.
  - **Import Path Updates**: All affected TypeScript files across the `packages/server/src`
    directory have been updated to use explicit relative import paths instead of the previously
    configured aliases. This includes imports for GraphQL types, shared types, enums, constants, and
    module-specific files.
  - **Improved Module Resolution**: The change promotes more explicit and self-contained module
    dependencies, which can simplify module resolution and enhance code readability and
    maintainability.

- [#2754](https://github.com/Urigo/accounter-fullstack/pull/2754)
  [`92d8cb1`](https://github.com/Urigo/accounter-fullstack/commit/92d8cb161398c2681d22fc1d390143f1cdc2e8eb)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Cleanup**: A new migration has
  been added to drop the deprecated `deel_documents` and `deel_employees` tables from the database,
  streamlining the schema.
  - **Enhanced Deel Contract Handling**: New functionality has been introduced to automatically
    validate and insert new Deel contracts into the database, ensuring all relevant contract
    information is persisted.
  - **Refined Invoice-to-Charge Mapping**: The logic for associating Deel invoices with charges has
    been improved, now providing a more robust mapping that considers both receipt and invoice
    charge IDs.
  - **Charge Cleanup Mechanism**: The `fetchDeelDocuments` resolver now includes a post-processing
    step to identify and delete any charges that end up without associated documents or
    transactions, preventing orphaned data.
  - **GraphQL API Update**: The `fetchDeelDocuments` GraphQL mutation now returns a list of `Charge`
    objects instead of a boolean, providing more detailed feedback on the processed charges.

- [#2789](https://github.com/Urigo/accounter-fullstack/pull/2789)
  [`c7d6f21`](https://github.com/Urigo/accounter-fullstack/commit/c7d6f21ed62658159b1323334501daca03c8d3e5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Client Integration**: Added a new
  public method, `getDocumentLinks`, within the `GreenInvoiceClientProvider` to abstract the
  fetching of document download links using the new GraphQL query.
  - **Document URL Retrieval Logic**: Updated the `insertNewDocumentFromGreenInvoice` helper
    function to utilize the new `getDocumentLinks` method for retrieving document file URLs,
    prioritizing English language links and including error handling for cases where no links are
    found.

- [#2781](https://github.com/Urigo/accounter-fullstack/pull/2781)
  [`0590c3f`](https://github.com/Urigo/accounter-fullstack/commit/0590c3fdb9f1a9718ea80530361bbeb7512d11fd)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **GreenInvoiceClient ID Refinement**: The
  'id' field has been removed from GreenInvoiceClient type definitions and GraphQL fragments across
  the client and server, standardizing on 'businessId' or 'greenInvoiceId' as primary identifiers.
  - **Frontend Form Logic Enhancement**: The GenerateDocument component now uses a 'formDefaults'
    object for initial state, and 'useEffect' ensures form data resets correctly when
    'initialFormData' changes.
  - **Performance Optimizations**: React's 'useCallback' and 'useMemo' hooks have been introduced in
    GenerateDocument to memoize event handlers and computed values, improving rendering performance.
  - **Backend Client ID Consistency**: Green Invoice resolvers have been updated to consistently use
    'greenInvoiceClientId' when issuing or previewing documents, ensuring the correct client is
    associated.
- Updated dependencies
  [[`cbf2717`](https://github.com/Urigo/accounter-fullstack/commit/cbf27175d72499a6f7509eecee351f4831227f12),
  [`eb4e853`](https://github.com/Urigo/accounter-fullstack/commit/eb4e853581ac5cded01c5c804ee4894f9fb7dff6),
  [`ef68321`](https://github.com/Urigo/accounter-fullstack/commit/ef68321608d60a7208e82a2c413f27beb502e3cc),
  [`ef68321`](https://github.com/Urigo/accounter-fullstack/commit/ef68321608d60a7208e82a2c413f27beb502e3cc),
  [`ef68321`](https://github.com/Urigo/accounter-fullstack/commit/ef68321608d60a7208e82a2c413f27beb502e3cc),
  [`c7d6f21`](https://github.com/Urigo/accounter-fullstack/commit/c7d6f21ed62658159b1323334501daca03c8d3e5)]:
  - @accounter/green-invoice-graphql@0.8.3
  - @accounter/pcn874-generator@0.6.4
  - @accounter/shaam-uniform-format-generator@0.2.3
  - @accounter/shaam6111-generator@0.1.5

## 0.0.8

### Patch Changes

- [#2513](https://github.com/Urigo/accounter-fullstack/pull/2513)
  [`a2308dc`](https://github.com/Urigo/accounter-fullstack/commit/a2308dc812562b22f290bdd2e638c676fad77ac8)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@google-cloud/pubsub@5.2.0` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/5.2.0) (to
    `dependencies`)
  - Added dependency [`googleapis@159.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/159.0.0)
    (to `dependencies`)
  - Added dependency
    [`node-html-to-image@5.0.0` ↗︎](https://www.npmjs.com/package/node-html-to-image/v/5.0.0) (to
    `dependencies`)

- [#2534](https://github.com/Urigo/accounter-fullstack/pull/2534)
  [`2d56d4e`](https://github.com/Urigo/accounter-fullstack/commit/2d56d4e7a4c38277ba9a9b99843ed4013290ab46)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.22` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.22) (from
    `2.0.20`, in `dependencies`)

- [#2543](https://github.com/Urigo/accounter-fullstack/pull/2543)
  [`65e3c7f`](https://github.com/Urigo/accounter-fullstack/commit/65e3c7f01993eb4f41244a40feefefa08b31a4e6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.23` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.23) (from
    `2.0.22`, in `dependencies`)
  - Updated dependency [`ai@5.0.60` ↗︎](https://www.npmjs.com/package/ai/v/5.0.60) (from `5.0.57`, in
    `dependencies`)
  - Updated dependency [`dotenv@17.2.3` ↗︎](https://www.npmjs.com/package/dotenv/v/17.2.3) (from
    `17.2.2`, in `dependencies`)
  - Updated dependency [`zod@4.1.12` ↗︎](https://www.npmjs.com/package/zod/v/4.1.12) (from `4.1.11`,
    in `dependencies`)

- [#2555](https://github.com/Urigo/accounter-fullstack/pull/2555)
  [`6143bfe`](https://github.com/Urigo/accounter-fullstack/commit/6143bfeedfaccb56ea7f11f38e58063d9895a923)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Added dependency
    [`@google-cloud/pubsub@5.2.0` ↗︎](https://www.npmjs.com/package/@google-cloud/pubsub/v/5.2.0) (to
    `dependencies`)
  - Added dependency [`googleapis@159.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/159.0.0)
    (to `dependencies`)
  - Added dependency
    [`node-html-to-image@5.0.0` ↗︎](https://www.npmjs.com/package/node-html-to-image/v/5.0.0) (to
    `dependencies`)

- [#2559](https://github.com/Urigo/accounter-fullstack/pull/2559)
  [`a7fc425`](https://github.com/Urigo/accounter-fullstack/commit/a7fc4250e5f7141b0f64e651c1103f38fae2a3dd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.30` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.30) (from
    `2.0.23`, in `dependencies`)
  - Updated dependency [`ai@5.0.72` ↗︎](https://www.npmjs.com/package/ai/v/5.0.72) (from `5.0.60`, in
    `dependencies`)
  - Updated dependency [`strip-indent@4.1.1` ↗︎](https://www.npmjs.com/package/strip-indent/v/4.1.1)
    (from `4.1.0`, in `dependencies`)

- [#2570](https://github.com/Urigo/accounter-fullstack/pull/2570)
  [`584937c`](https://github.com/Urigo/accounter-fullstack/commit/584937c941c0b7d6b325a4384861d8a8c5bb483f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`graphql-scalars@1.25.0` ↗︎](https://www.npmjs.com/package/graphql-scalars/v/1.25.0) (from
    `1.24.2`, in `dependencies`)

- [#2572](https://github.com/Urigo/accounter-fullstack/pull/2572)
  [`a5875ad`](https://github.com/Urigo/accounter-fullstack/commit/a5875ad5be33b77938d43050cbb22af23e829b3a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`inline-css@4.0.3` ↗︎](https://www.npmjs.com/package/inline-css/v/4.0.3) (to
    `dependencies`)
  - Added dependency [`puppeteer@24.25.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.25.0) (to
    `dependencies`)
  - Removed dependency
    [`node-html-to-image@5.0.0` ↗︎](https://www.npmjs.com/package/node-html-to-image/v/5.0.0) (from
    `dependencies`)

- [#2573](https://github.com/Urigo/accounter-fullstack/pull/2573)
  [`7d85775`](https://github.com/Urigo/accounter-fullstack/commit/7d85775aaa41c5b9e3bd00df878cd23c0f45cba3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@163.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/163.0.0)
    (from `159.0.0`, in `dependencies`)

- [#2576](https://github.com/Urigo/accounter-fullstack/pull/2576)
  [`e1d4718`](https://github.com/Urigo/accounter-fullstack/commit/e1d4718af281b6c8c9a988c758187db237757e9c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.31` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.31) (from
    `2.0.30`, in `dependencies`)

- [#2580](https://github.com/Urigo/accounter-fullstack/pull/2580)
  [`ff4553b`](https://github.com/Urigo/accounter-fullstack/commit/ff4553b04544d4db0fdfd22799f2f0b8efd8e737)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@164.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/164.0.0)
    (from `163.0.0`, in `dependencies`)

- [#2586](https://github.com/Urigo/accounter-fullstack/pull/2586)
  [`d0b183f`](https://github.com/Urigo/accounter-fullstack/commit/d0b183f9dce58ecf7a5c7086868a7fd397b2c752)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.8.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.8.0)
    (from `2.7.0`, in `dependencies`)

- [#2587](https://github.com/Urigo/accounter-fullstack/pull/2587)
  [`eaf61c3`](https://github.com/Urigo/accounter-fullstack/commit/eaf61c36d916e8363352d9b18e6b124f0333b437)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.34` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.34) (from
    `2.0.31`, in `dependencies`)
  - Updated dependency [`ai@5.0.76` ↗︎](https://www.npmjs.com/package/ai/v/5.0.76) (from `5.0.72`, in
    `dependencies`)

- [#2590](https://github.com/Urigo/accounter-fullstack/pull/2590)
  [`dc48475`](https://github.com/Urigo/accounter-fullstack/commit/dc484759c8bc27e54e65d0672702fcce3a65f873)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@164.1.0` ↗︎](https://www.npmjs.com/package/googleapis/v/164.1.0)
    (from `164.0.0`, in `dependencies`)

- [#2594](https://github.com/Urigo/accounter-fullstack/pull/2594)
  [`d23a9a2`](https://github.com/Urigo/accounter-fullstack/commit/d23a9a29af7c52662e3c07c5286867ea54ca4bd6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.34` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.34) (from
    `2.0.31`, in `dependencies`)
  - Updated dependency [`ai@5.0.76` ↗︎](https://www.npmjs.com/package/ai/v/5.0.76) (from `5.0.72`, in
    `dependencies`)
  - Updated dependency [`googleapis@164.1.0` ↗︎](https://www.npmjs.com/package/googleapis/v/164.1.0)
    (from `164.0.0`, in `dependencies`)

- [#2595](https://github.com/Urigo/accounter-fullstack/pull/2595)
  [`738c3d7`](https://github.com/Urigo/accounter-fullstack/commit/738c3d75046cbd3b6a091b3ede84f292ebf7e12c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.0)
    (from `24.25.0`, in `dependencies`)

- [#2597](https://github.com/Urigo/accounter-fullstack/pull/2597)
  [`8750702`](https://github.com/Urigo/accounter-fullstack/commit/8750702fd33bbf1458cc5facd4508b562fe0a560)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.35` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.35) (from
    `2.0.34`, in `dependencies`)

- [#2605](https://github.com/Urigo/accounter-fullstack/pull/2605)
  [`863a592`](https://github.com/Urigo/accounter-fullstack/commit/863a592f83b480a82156c829914b7e7a270a3f96)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`puppeteer@24.26.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.0)
    (from `24.25.0`, in `dependencies`)

- [#2612](https://github.com/Urigo/accounter-fullstack/pull/2612)
  [`232f7c2`](https://github.com/Urigo/accounter-fullstack/commit/232f7c2276aad578000ff99f264ea0b978079906)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.38` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.38) (from
    `2.0.35`, in `dependencies`)
  - Updated dependency [`ai@5.0.81` ↗︎](https://www.npmjs.com/package/ai/v/5.0.81) (from `5.0.76`, in
    `dependencies`)
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2618](https://github.com/Urigo/accounter-fullstack/pull/2618)
  [`5d24324`](https://github.com/Urigo/accounter-fullstack/commit/5d24324d9f5ba6e5875a331afe55d999e510451f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.35` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.35) (from
    `2.0.31`, in `dependencies`)
  - Updated dependency [`ai@5.0.76` ↗︎](https://www.npmjs.com/package/ai/v/5.0.76) (from `5.0.72`, in
    `dependencies`)
  - Updated dependency [`cloudinary@2.8.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.8.0)
    (from `2.7.0`, in `dependencies`)
  - Updated dependency [`googleapis@164.1.0` ↗︎](https://www.npmjs.com/package/googleapis/v/164.1.0)
    (from `164.0.0`, in `dependencies`)
  - Updated dependency [`puppeteer@24.26.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.0)
    (from `24.25.0`, in `dependencies`)

- [#2626](https://github.com/Urigo/accounter-fullstack/pull/2626)
  [`b2049c0`](https://github.com/Urigo/accounter-fullstack/commit/b2049c0a242afb4dc1f63366a6e4611050b3c7c0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.38` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.38) (from
    `2.0.35`, in `dependencies`)
  - Updated dependency [`ai@5.0.81` ↗︎](https://www.npmjs.com/package/ai/v/5.0.81) (from `5.0.76`, in
    `dependencies`)
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2629](https://github.com/Urigo/accounter-fullstack/pull/2629)
  [`6244c1b`](https://github.com/Urigo/accounter-fullstack/commit/6244c1bbafa7029f426bdaf796d830ff62cee006)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.38` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.38) (from
    `2.0.35`, in `dependencies`)
  - Updated dependency [`ai@5.0.81` ↗︎](https://www.npmjs.com/package/ai/v/5.0.81) (from `5.0.76`, in
    `dependencies`)
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2634](https://github.com/Urigo/accounter-fullstack/pull/2634)
  [`b05ab20`](https://github.com/Urigo/accounter-fullstack/commit/b05ab20692349fbc7b74f36d9f0f19c02f5ba9a3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.38` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.38) (from
    `2.0.35`, in `dependencies`)
  - Updated dependency [`ai@5.0.81` ↗︎](https://www.npmjs.com/package/ai/v/5.0.81) (from `5.0.76`, in
    `dependencies`)
  - Updated dependency [`puppeteer@24.26.1` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.26.1)
    (from `24.26.0`, in `dependencies`)

- [#2638](https://github.com/Urigo/accounter-fullstack/pull/2638)
  [`cad4ed9`](https://github.com/Urigo/accounter-fullstack/commit/cad4ed9a12ef09c22d0c55715ba1453a73aa0773)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv-cli@11.0.0` ↗︎](https://www.npmjs.com/package/dotenv-cli/v/11.0.0)
    (from `10.0.0`, in `dependencies`)

- [#2639](https://github.com/Urigo/accounter-fullstack/pull/2639)
  [`0792f80`](https://github.com/Urigo/accounter-fullstack/commit/0792f80e6c83326e63066e3d51c65cf554cb0a6e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.27.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.27.0)
    (from `24.26.1`, in `dependencies`)

- [#2643](https://github.com/Urigo/accounter-fullstack/pull/2643)
  [`485cec8`](https://github.com/Urigo/accounter-fullstack/commit/485cec843689ba4777711231b88d876f1eac7022)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@10.0.1` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/10.0.1)
    (from `10.0.0`, in `dependencies`)

- [#2644](https://github.com/Urigo/accounter-fullstack/pull/2644)
  [`7f9f9be`](https://github.com/Urigo/accounter-fullstack/commit/7f9f9be25556b5f66f430a5f660a71ef1b1b3464)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.39` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.39) (from
    `2.0.38`, in `dependencies`)
  - Updated dependency [`ai@5.0.82` ↗︎](https://www.npmjs.com/package/ai/v/5.0.82) (from `5.0.81`, in
    `dependencies`)

- [#2646](https://github.com/Urigo/accounter-fullstack/pull/2646)
  [`1c8d288`](https://github.com/Urigo/accounter-fullstack/commit/1c8d28840c2c54a3948cd965695e16f84f0fccf2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.39` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.39) (from
    `2.0.38`, in `dependencies`)
  - Updated dependency [`ai@5.0.82` ↗︎](https://www.npmjs.com/package/ai/v/5.0.82) (from `5.0.81`, in
    `dependencies`)

- [#2647](https://github.com/Urigo/accounter-fullstack/pull/2647)
  [`f171a4a`](https://github.com/Urigo/accounter-fullstack/commit/f171a4a83c5f30b0135c72991b4796677223ff39)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.40` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.40) (from
    `2.0.39`, in `dependencies`)
  - Updated dependency [`ai@5.0.86` ↗︎](https://www.npmjs.com/package/ai/v/5.0.86) (from `5.0.82`, in
    `dependencies`)

- [#2654](https://github.com/Urigo/accounter-fullstack/pull/2654)
  [`7fef068`](https://github.com/Urigo/accounter-fullstack/commit/7fef0682c7316153ae5ffde42f97ce7284dd4c9a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.12.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.12.0) (from
    `16.11.0`, in `dependencies`)

- [#2655](https://github.com/Urigo/accounter-fullstack/pull/2655)
  [`e3dc806`](https://github.com/Urigo/accounter-fullstack/commit/e3dc80677201cdbdd038953b572486c25119989e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.16.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.16.1)
    (from `3.16.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.16.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.16.1) (from `5.16.0`,
    in `dependencies`)

- [#2662](https://github.com/Urigo/accounter-fullstack/pull/2662)
  [`fa15c75`](https://github.com/Urigo/accounter-fullstack/commit/fa15c754be3cf82893a3573b4ebe60776c96a296)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`puppeteer@24.28.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.28.0)
    (from `24.27.0`, in `dependencies`)

- [#2664](https://github.com/Urigo/accounter-fullstack/pull/2664)
  [`21a384a`](https://github.com/Urigo/accounter-fullstack/commit/21a384abf59e615d29a5aae591815f6540ab51ac)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`playwright@1.56.1` ↗︎](https://www.npmjs.com/package/playwright/v/1.56.1) (to
    `dependencies`)
  - Removed dependency [`puppeteer@24.28.0` ↗︎](https://www.npmjs.com/package/puppeteer/v/24.28.0)
    (from `dependencies`)

- [#2669](https://github.com/Urigo/accounter-fullstack/pull/2669)
  [`3d3f443`](https://github.com/Urigo/accounter-fullstack/commit/3d3f4430cae9f6371507a6cfc785213797715405)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.16.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.16.1)
    (from `3.16.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.16.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.16.1) (from `5.16.0`,
    in `dependencies`)

- [#2671](https://github.com/Urigo/accounter-fullstack/pull/2671)
  [`76e0893`](https://github.com/Urigo/accounter-fullstack/commit/76e089345bc7ede786a28a4c93ed0c19f896e980)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`json-bigint-patch@0.0.8` ↗︎](https://www.npmjs.com/package/json-bigint-patch/v/0.0.8) (to
    `dependencies`)

- [#2677](https://github.com/Urigo/accounter-fullstack/pull/2677)
  [`88e1537`](https://github.com/Urigo/accounter-fullstack/commit/88e153761668a2c29445b6bcf61b2b85cd28c10b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.41` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.41) (from
    `2.0.40`, in `dependencies`)
  - Updated dependency
    [`@whatwg-node/fetch@0.10.12` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.12)
    (from `0.10.11`, in `dependencies`)
  - Updated dependency [`ai@5.0.87` ↗︎](https://www.npmjs.com/package/ai/v/5.0.87) (from `5.0.86`, in
    `dependencies`)

- [#2678](https://github.com/Urigo/accounter-fullstack/pull/2678)
  [`8a3a1c4`](https://github.com/Urigo/accounter-fullstack/commit/8a3a1c4319709929b6dbdb4281d56309dfc2168c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@11.0.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/11.0.0)
    (from `10.0.1`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@9.0.0` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/9.0.0)
    (from `8.0.0`, in `dependencies`)

- [#2679](https://github.com/Urigo/accounter-fullstack/pull/2679)
  [`f2cd908`](https://github.com/Urigo/accounter-fullstack/commit/f2cd908b2e7bc48777fb65aa2c3c3b517f52179c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`googleapis@165.0.0` ↗︎](https://www.npmjs.com/package/googleapis/v/165.0.0)
    (from `164.1.0`, in `dependencies`)

- [#2680](https://github.com/Urigo/accounter-fullstack/pull/2680)
  [`1b79c90`](https://github.com/Urigo/accounter-fullstack/commit/1b79c90962c177004cdcc2546dcf857210389ab5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.16.2` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.16.2)
    (from `3.16.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.16.2` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.16.2) (from `5.16.1`,
    in `dependencies`)

- [#2685](https://github.com/Urigo/accounter-fullstack/pull/2685)
  [`80402e0`](https://github.com/Urigo/accounter-fullstack/commit/80402e07198a7c6bb78aa9402df7ea4ead779411)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.42` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.42) (from
    `2.0.41`, in `dependencies`)
  - Updated dependency [`ai@5.0.89` ↗︎](https://www.npmjs.com/package/ai/v/5.0.89) (from `5.0.87`, in
    `dependencies`)

- [#2687](https://github.com/Urigo/accounter-fullstack/pull/2687)
  [`051f82a`](https://github.com/Urigo/accounter-fullstack/commit/051f82aaf9f49dc49875a52e18713f6ed7b3408f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.44` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.44) (from
    `2.0.42`, in `dependencies`)
  - Updated dependency
    [`@graphql-hive/yoga@0.42.4` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.42.4) (from
    `0.42.2`, in `dependencies`)
  - Updated dependency
    [`@whatwg-node/fetch@0.10.13` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.13)
    (from `0.10.12`, in `dependencies`)
  - Updated dependency [`ai@5.0.93` ↗︎](https://www.npmjs.com/package/ai/v/5.0.93) (from `5.0.89`, in
    `dependencies`)
  - Updated dependency
    [`json-bigint-patch@0.0.9` ↗︎](https://www.npmjs.com/package/json-bigint-patch/v/0.0.9) (from
    `0.0.8`, in `dependencies`)

- [#2720](https://github.com/Urigo/accounter-fullstack/pull/2720)
  [`5857419`](https://github.com/Urigo/accounter-fullstack/commit/5857419c1c3f5fe685ab7a56fc4e65049415fd19)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.43.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.43.0) (from
    `0.42.4`, in `dependencies`)

- [#2721](https://github.com/Urigo/accounter-fullstack/pull/2721)
  [`2a5bddd`](https://github.com/Urigo/accounter-fullstack/commit/2a5bddd48ce2ef233d50b4c0c9fc91b94ba01585)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.45` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.45) (from
    `2.0.44`, in `dependencies`)
  - Updated dependency [`ai@5.0.95` ↗︎](https://www.npmjs.com/package/ai/v/5.0.95) (from `5.0.93`, in
    `dependencies`)

- [#2729](https://github.com/Urigo/accounter-fullstack/pull/2729)
  [`543e8f5`](https://github.com/Urigo/accounter-fullstack/commit/543e8f53b215f912fe26811e26f5a9783347e6ef)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.97` ↗︎](https://www.npmjs.com/package/ai/v/5.0.97) (from `5.0.95`, in
    `dependencies`)

- [#2735](https://github.com/Urigo/accounter-fullstack/pull/2735)
  [`5eeb7d4`](https://github.com/Urigo/accounter-fullstack/commit/5eeb7d444c49fd56d61b2916d4770f4c9c9eaf9d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.100` ↗︎](https://www.npmjs.com/package/ai/v/5.0.100) (from `5.0.97`,
    in `dependencies`)

- [#2631](https://github.com/Urigo/accounter-fullstack/pull/2631)
  [`86c8b3e`](https://github.com/Urigo/accounter-fullstack/commit/86c8b3ebea4e3be0c0e99a108ec1cdad8b39e5d8)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Update**: A new
  "operations_count" column has been added to the "clients_contracts" table to store the operational
  limit for each contract.
  - **GraphQL API Extension**: The GraphQL schema, resolvers, and database providers have been
    updated to support the "operationsLimit" field for creating, updating, and querying contract
    data.
  - **User Interface Integration**: The client application now includes a dedicated input field for
    setting the "operationsLimit" in the contract modification dialog and displays this value in the
    contract details section.

- [#2719](https://github.com/Urigo/accounter-fullstack/pull/2719)
  [`05ffb2d`](https://github.com/Urigo/accounter-fullstack/commit/05ffb2d1247360e54d3b668605410094235fc423)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Refactored Charge Attributes**: The
  pull request removes the direct usage of 'extended_charge' attributes, which were denormalized
  fields. Instead, charge-related metadata such as total amounts, document counts, transaction
  counts, and business IDs are now dynamically computed using new helper functions that query
  associated entities (transactions, documents, ledger records) on demand.
  - **Enhanced Data Retrieval Helpers**: New helper functions like 'calculateTotalAmount',
    'getChargeBusinesses', 'getChargeDocumentsMeta', 'getChargeLedgerMeta',
    'getChargeTaxCategoryId', 'getTransactionsMeta', and 'getLedgerMeta' have been introduced or
    significantly updated. These helpers ensure that charge metadata is always derived from the most
    current source data.
  - **Updated Resolvers and Logic**: Numerous resolvers and helper functions across various modules
    (e.g., accountant-approval, business-trips, documents, ledger, reports) have been updated to
    utilize the new data retrieval helpers. This ensures that all parts of the application correctly
    fetch and process charge information without relying on the deprecated 'extended_charge'
    attributes.
  - **Improved Caching and Type Definitions**: Caching has been added to the 'ChargesProvider' for
    better performance. Additionally, GraphQL type definitions for 'ChargeMetadata' have been
    simplified by removing redundant fields like 'invalidDocuments' and 'invalidTransactions', as
    these are now computed dynamically.

- [#2551](https://github.com/Urigo/accounter-fullstack/pull/2551)
  [`14900d1`](https://github.com/Urigo/accounter-fullstack/commit/14900d10209272429118ff4bd2e52893c813170b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Error Handling Standardization**: The
  primary goal of this PR is to standardize and enhance error handling across various modules. This
  involves ensuring that error messages are more descriptive, consistent, and that the original
  error context is preserved in logs.

- [#2734](https://github.com/Urigo/accounter-fullstack/pull/2734)
  [`d6ea553`](https://github.com/Urigo/accounter-fullstack/commit/d6ea553a5c5da6d4b552bc09f65ab39ca843c668)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Country Seeding Utility**: A new
  helper file, `seed-countries.helper.ts`, has been introduced to centralize the logic for managing
  country data, including retrieval and database seeding.
  - **Dynamic and Idempotent Country Seeding**: The new utility provides a `seedCountries` function
    that dynamically inserts country names and codes from an enum into the database, utilizing
    `ON CONFLICT (code) DO NOTHING` to ensure idempotency.
  - **Refactored Seed Script**: The main `scripts/seed.ts` file has been updated to use the new
    `seedCountries` utility, replacing a large, hardcoded SQL `INSERT` statement with a cleaner,
    more maintainable function call.

- [#2584](https://github.com/Urigo/accounter-fullstack/pull/2584)
  [`549a2a6`](https://github.com/Urigo/accounter-fullstack/commit/549a2a6fed7959795d7ca130b0ad567c5f4f62c8)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Update**: Introduced a
  'locality' column to the 'user_context' table and established foreign key relationships for
  country codes in both 'user_context' and 'businesses' tables, linking them to a 'countries' table.
  - **Dynamic Country Selection**: The 'Locality' field in the 'ModifyBusinessFields' component now
    dynamically fetches and displays a list of all countries, replacing previous hardcoded options.
  - **User-Contextual Default Country**: New businesses created via the 'InsertBusiness' modal will
    now default their country based on the user's 'locality' from their 'userContext'.
  - **Centralized Locality Management**: The 'admin-context' and 'user-context' modules on the
    server-side have been updated to store and retrieve the user's 'locality', ensuring consistent
    access across the application.
  - **VAT Logic Enhancement**: VAT validation and deduction logic now utilize the dynamically
    retrieved 'adminContext.locality' instead of a hardcoded country name, improving flexibility and
    accuracy.

- [#2697](https://github.com/Urigo/accounter-fullstack/pull/2697)
  [`e2cc7b8`](https://github.com/Urigo/accounter-fullstack/commit/e2cc7b80dbd798f8639e0a67b367c67e719e7891)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Annual Revenue Report**: A new
  report screen has been added to display annual revenue data, categorized by country and client.
  - **Interactive User Interface**: The report features an interactive user interface allowing users
    to expand and collapse country and client details to view underlying transactions.
  - **Data Filtering and Export**: Users can filter the report by year using a dedicated year picker
    and export the displayed data into a CSV format.
  - **GraphQL API Integration**: New GraphQL types and a query have been introduced on the
    server-side to fetch the structured annual revenue data.
  - **Navigation Integration**: The new Annual Revenue Report is now accessible via a new entry in
    the application's sidebar navigation.

- [#2649](https://github.com/Urigo/accounter-fullstack/pull/2649)
  [`15ed6f9`](https://github.com/Urigo/accounter-fullstack/commit/15ed6f982a5d288a1159ccd069fca14b35801a18)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **New Charges Auto-Matcher Module**: A
  new GraphQL module `charges-matcher` has been introduced, complete with its directory structure,
  TypeScript types, and GraphQL schema definitions for single-match and auto-match functionalities.
  - **Comprehensive Documentation**: Detailed `SPEC.md`, `PROMPT_PLAN.md`, and `TODO.md` documents
    have been added, outlining the technical specification, a 17-step implementation plan, and a
    checklist for the transaction-document matching system.
  - **Core Matching Logic Implemented**: Helper functions for calculating confidence scores based on
    amount, currency, business ID, and date proximity have been implemented and thoroughly tested.
  - **Data Aggregation Providers**: Providers for aggregating multiple transactions and documents
    into single representations, including filtering, currency/business ID validation, and
    description concatenation, are now in place.
  - **Single-Match & Auto-Match Core Functions**: The core logic for finding single matches (with
    date window filtering and tie-breaking) and for processing charges for auto-matching (including
    merge direction determination and high-confidence thresholding) has been developed.
  - **Robust Testing Infrastructure**: A comprehensive testing framework, including mock factories
    and 494 passing unit and integration tests, has been established, ensuring high code coverage.
  - **GraphQL Integration**: GraphQL resolvers for `findChargeMatches` and `autoMatchCharges`
    mutations/queries have been added, and the module is registered in the main GraphQL application.
  - **Type Safety Improvement**: The `amount` type in the `DocumentSuggestionsProto` interface has
    been updated from `string` to `number` for enhanced type safety.

- [#2664](https://github.com/Urigo/accounter-fullstack/pull/2664)
  [`21a384a`](https://github.com/Urigo/accounter-fullstack/commit/21a384abf59e615d29a5aae591815f6540ab51ac)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Puppeteer Replacement**: This PR
  replaces Puppeteer with Playwright for generating PDFs from HTML in the
  `gmail-service.provider.ts` file.
  - **Dependency Updates**: The PR adds `playwright` as a dependency to
    `packages/server/package.json` and removes Puppeteer configurations.

- [#2714](https://github.com/Urigo/accounter-fullstack/pull/2714)
  [`4e3dd01`](https://github.com/Urigo/accounter-fullstack/commit/4e3dd01eb2215d09ece496f25456bec76c3bf9d1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Function Signature Refactor**: The
  `ledgerGenerationByCharge` function has been refactored from a higher-order function that returned
  another function, to a direct `async` function that accepts all its parameters at once.
  - **Simplified Call Sites**: All instances where `ledgerGenerationByCharge` was called have been
    updated across various resolvers and reports to reflect its new, simplified signature, removing
    the double-invocation pattern.
  - **Improved Type Safety**: The function's return type and parameters have been explicitly defined
    with `Promise<Maybe<ResolverTypeWrapper<CommonError | LedgerRecordsProto>>>` and
    `GraphQLResolveInfo`, enhancing type safety and clarity.

- [#2629](https://github.com/Urigo/accounter-fullstack/pull/2629)
  [`6244c1b`](https://github.com/Urigo/accounter-fullstack/commit/6244c1bbafa7029f426bdaf796d830ff62cee006)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Update**: The
  `clients_contracts` table in the database has been updated to replace the single `purchase_order`
  column (string) with a new `purchase_orders` column, which is an array of text (`text[]`),
  allowing multiple POs per contract.
  - **GraphQL API Evolution**: The GraphQL schema has been modified to reflect this change, updating
    `purchaseOrder: String` to `purchaseOrders: [String!]!` across the `Contract` type,
    `CreateContractInput`, and `UpdateContractInput`.
  - **Frontend User Interface**: The client-side application now supports displaying and managing
    multiple Purchase Orders. Users can add new POs, view all associated POs (with the latest one
    highlighted), and remove POs directly from the contract modification dialog.
  - **Backend Logic Adaptation**: Server-side resolvers and database providers have been updated to
    correctly handle the new `purchase_orders` array when creating, updating, and querying
    contracts.
  - **Green Invoice Integration**: The integration with Green Invoice has been adjusted to use the
    first Purchase Order from the `purchase_orders` array when generating document remarks, ensuring
    compatibility with external systems that might expect a single PO reference.

- [#2513](https://github.com/Urigo/accounter-fullstack/pull/2513)
  [`a2308dc`](https://github.com/Urigo/accounter-fullstack/commit/a2308dc812562b22f290bdd2e638c676fad77ac8)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Gmail Listener Implementation**:
  Introduced core functionality to listen for Gmail notifications using Google Cloud Pub/Sub,
  enabling real-time email processing.
  - **Comprehensive Setup Guide**: Added `GMAIL_LISTENER.md` with detailed steps for Google Cloud
    project setup, API enablement, service accounts, Pub/Sub topics, OAuth2 credentials, and
    environment variables.
  - **Modular Service Architecture**: Implemented `GmailService` for email interaction and
    `PubSubService` for handling incoming notifications, ensuring a clean separation of concerns.
  - **OAuth2 Troubleshooting Utility**: Included a `troubleshootOAuth` function to assist with
    debugging common OAuth2 and Gmail watch permission issues, simplifying the setup process.
  - **Alternative Polling Mechanism**: Provided a documented fallback polling approach for scenarios
    where Pub/Sub integration might be overly complex or not feasible.

- [#2661](https://github.com/Urigo/accounter-fullstack/pull/2661)
  [`bf705b9`](https://github.com/Urigo/accounter-fullstack/commit/bf705b93457bf20b72633f70b5d6782ceaef8a03)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Charge Matching UI**: A
  comprehensive frontend has been introduced for displaying and interacting with charge matches,
  including dedicated cell components for various data types like business, date, tags, tax
  category, and charge type.
  - **Charge Matches Table Implementation**: A new `ChargeMatchesTable` component has been
    implemented using `@tanstack/react-table`, featuring sorting, column visibility, and integration
    with a `MergeChargesButton`.
  - **Integration with Extended Charge Info**: The new charge matches table is now conditionally
    displayed within the `ChargeExtendedInfo` component, appearing when a charge is missing
    accounting documents or transactions.
  - **GraphQL Schema and Resolver Updates**: The `ChargeMatch` GraphQL type has been extended to
    include the full `Charge` object, and a corresponding resolver was added on the backend to fetch
    this related charge data.
  - **Reusable UI Components**: New generic `DataTableColumnHeader` and `Score` components were
    developed to standardize table headers and score visualizations across the application,
    promoting consistency and reusability.
  - **Improved Merge Charges UX**: The `MergeChargesButton` now requires at least two charges to be
    selected for merging and utilizes a more modern Shadcn `Dialog` component with tooltips for
    better user guidance and clarity.

- [#2548](https://github.com/Urigo/accounter-fullstack/pull/2548)
  [`d72901a`](https://github.com/Urigo/accounter-fullstack/commit/d72901adb3b1dcc3e1e88fc797d8097f49f00cc5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Intent**: This pull request aims to
  enhance the backend's business suggestions by introducing a new `emailListener` configuration.
  This allows for more detailed control over how emails related to a business are processed,
  including specifying internal email links, whether to process the email body, and which attachment
  types (PDF, PNG, JPEG) to consider.
  - **Key Changes**: The core changes involve refactoring the `suggestionDataSchema` from
    `modules/documents` to `modules/financial-entities`, extending this schema to include a new
    `emailListener` field, and updating the GraphQL API to expose these new types. Business logic
    for merging and handling `emailListener` configurations during updates has been implemented.
    Additionally, a new `getBusinessByEmail` method was added to retrieve businesses based on emails
    in their suggestion data, along with enhanced cache invalidation for business data.
  - **Affected Files**: The changes span across multiple files:
  * `eslint.config.mjs`: Updated to recognize the new `SuggestionsEmailListenerConfig`.
  * `packages/server/src/modules/charges/resolvers/charge-suggestions/charge-suggestions.resolver.ts`:
    Updated import path for `suggestionDataSchema`.
  * `packages/server/src/modules/documents/helpers/suggestion-data-schema.helper.ts`: Removed.
  * `packages/server/src/modules/documents/types.ts`: Removed `SuggestionData` export.
  * `packages/server/src/modules/financial-entities/helpers/business-suggestion-data-schema.helper.ts`:
    Added, defining `suggestionDataSchema` with `emailListener` and `EmailListenerConfig`.
  * `packages/server/src/modules/financial-entities/helpers/businesses.helper.ts`: Modified to
    handle `emailListener` merging logic and updated suggestion field merging.
  * `packages/server/src/modules/financial-entities/providers/businesses.provider.ts`: Added
    `getBusinessByEmail` query and method, renamed `insertBusinessesLoader`, and enhanced cache
    invalidation for business emails.
  * `packages/server/src/modules/financial-entities/resolvers/businesses.resolver.ts`: Updated to
    use the new `emailListener` field in mutations and resolvers, and adjusted DataLoader usage.
  * `packages/server/src/modules/financial-entities/typeDefs/businesses.graphql.ts`: Modified
    GraphQL schema to include `SuggestionsEmailListenerConfig`, `EmailAttachmentType` enum, and
    updated `Suggestion` and `SuggestionInput` types.
  * `packages/server/src/modules/financial-entities/types.ts`: Exported new `SuggestionData` and
    `EmailListenerConfig` types.
  * `packages/server/src/modules/transactions/resolvers/transaction-suggestions.resolver.ts`:
    Updated import path for `suggestionDataSchema`.

- [#2626](https://github.com/Urigo/accounter-fullstack/pull/2626)
  [`b2049c0`](https://github.com/Urigo/accounter-fullstack/commit/b2049c0a242afb4dc1f63366a6e4611050b3c7c0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Client Creation Flow Enhancement**: The
  "Create New Business" dialog now includes an option to immediately create a client associated with
  the new business. If selected, a `ModifyClientDialog` will automatically open after business
  creation, streamlining the onboarding process.
  - **`ModifyClientDialog` Flexibility**: The `ModifyClientDialog` component has been enhanced with
    a `showTrigger` prop, allowing it to be rendered without its default trigger button, making it
    suitable for programmatic opening. It also now consistently calls the `onDone` callback when
    closed, improving callback reliability.
  - **User Navigation Improvements**: The user dropdown menu now displays the actual logged-in
    username from the `UserContext` and includes a direct link to the "Admin Configurations" page
    for the user's primary business, providing quicker access to administrative settings.
  - **Form Schema Refinements**: The business creation form schema has been updated to use more
    direct Zod validators (`z.email()`, `z.url()`) for better type safety and includes a new
    `isClient` boolean field to indicate if the business is also a client.

- [#2582](https://github.com/Urigo/accounter-fullstack/pull/2582)
  [`32276b4`](https://github.com/Urigo/accounter-fullstack/commit/32276b47e164f0976fcdd5523fa5e26f0704014f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Business/Client Page**: Introduced
  a comprehensive new page for businesses and clients, consolidating various details into a single,
  tabbed interface for improved management and overview.
  - **Modular UI Components**: Developed several new UI components (`BusinessHeader`,
    `ChargesSection`, `ChartsSection`, `ConfigurationsSection`, `ContactInfoSection`,
    `ContractsSection`, `DocumentsSection`, `IntegrationsSection`) to structure and display
    different aspects of business information.
  - **Dynamic Routing and Tab Navigation**: Implemented dynamic routing for the new business page
    (`/businesses/:businessId`) and integrated tab-based navigation to switch between different
    sections like contact info, configurations, and analytics.
  - **Business Configuration Form**: Added a detailed configuration form allowing users to manage
    VAT settings, tax exemptions, default sort codes, tax categories, IRS codes, and auto-matching
    rules for bank transactions and documents (phrases, emails, attachment types).
  - **Backend GraphQL Enhancements**: Extended GraphQL types for `Business`, `FinancialEntity`, and
    `TaxCategory` to include `createdAt` and `updatedAt` fields, providing essential timestamp
    information.
  - **UI Library Integration**: Integrated the `@radix-ui/react-progress` component and refactored
    the `pcn874RecordType` enum definition into a shared helper for better code organization.

- [#2718](https://github.com/Urigo/accounter-fullstack/pull/2718)
  [`067b2d6`](https://github.com/Urigo/accounter-fullstack/commit/067b2d65d54e94915a0c4fa6577cfe34ba29b686)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Feature Plan Document**: A detailed
  `bank-deposits-extension-plan.md` is added, outlining the scope, implementation steps, technical
  decisions, and UI/GraphQL patterns for upcoming bank deposit management features.
  - **Client-Side Transaction Table Components**: New React components are introduced to display
    bank deposit transactions, including individual cells for date, amount, cumulative balances
    (origin and local), and a deposit/withdrawal indicator, laying the groundwork for the UI.
  - **Core Deposit Transactions Table**: A `DepositsTransactionsTable` component is added,
    leveraging `@tanstack/react-table` to render transactions for a given deposit, calculate
    cumulative balances, and display loading states.
  - **GraphQL Schema Expansion**: The server's GraphQL schema for bank deposits is significantly
    extended with a new `allDeposits` query, `createDeposit` and `assignTransactionToDeposit`
    mutations, and enriched `BankDeposit` type fields (e.g., `currency`, `openDate`,
    `currentBalance`, `currencyError`).
  - **Authorization and Error Handling**: All new GraphQL operations are secured with
    `@auth(role: ACCOUNTANT)`, and a minor improvement to error handling in the `deposit` resolver
    is included to re-throw `GraphQLError` instances directly.
  - Added ledger generation logic for "breathing deposits" (multi-transaction deposits) with
    automatic foreign exchange revaluation

- [#2627](https://github.com/Urigo/accounter-fullstack/pull/2627)
  [`6f775f0`](https://github.com/Urigo/accounter-fullstack/commit/6f775f0670dbabad5b4ce0746b4ad18d349d313f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New 'Accounts' Section in Admin
  Business View**: A dedicated tab named 'Accounts' has been added to the admin business page,
  allowing administrators to manage financial accounts associated with a business.
  - **Comprehensive Financial Account Management**: The new section introduces functionality to
    view, create, and edit various types of financial accounts, including bank accounts, credit
    cards, crypto wallets, bank deposit accounts, and foreign securities accounts. This includes a
    modal for modifying account details.
  - **Extended Bank Account Details**: Bank accounts can now store a wide array of specific
    information such as extended bank numbers, party preferred indications, account involvement
    codes, various dates (deal, update, agreement opening), and other descriptive fields like
    service authorization and product labels.
  - **Dynamic Currency and Tax Category Handling**: Financial accounts now support multiple
    currencies, each linked to its own tax category. The UI allows for dynamic addition and removal
    of these currency-tax category pairs during account creation or editing.
  - **Backend CRUD Operations for Financial Accounts**: New GraphQL queries and mutations have been
    implemented on the server-side to support full Create, Read, Update, and Delete (CRUD)
    operations for financial accounts, including fetching accounts by owner and by ID.
  - **Database Migration for Account Name**: A new database migration has been added to introduce an
    `account_name` column to the `financial_accounts` table, providing more flexibility for account
    naming.

- [#2572](https://github.com/Urigo/accounter-fullstack/pull/2572)
  [`a5875ad`](https://github.com/Urigo/accounter-fullstack/commit/a5875ad5be33b77938d43050cbb22af23e829b3a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **HTML to PDF Conversion**: The method
  for converting HTML content has been upgraded from generating PNG images using
  `node-html-to-image` to producing high-fidelity PDF documents using `puppeteer`. This change
  significantly improves the quality and format of generated documents.
  - **Dependency Management**: The project dependencies have been updated to reflect the new
    conversion mechanism. `node-html-to-image` was removed, and new packages including `puppeteer`,
    `handlebars`, and `inline-css` were added to facilitate the enhanced PDF generation.
  - **Improved Error Handling**: Error messages within the `GmailServiceProvider` have been refined
    to provide more specific and actionable information, aiding in debugging and troubleshooting
    document processing failures.

- [#2554](https://github.com/Urigo/accounter-fullstack/pull/2554)
  [`437352d`](https://github.com/Urigo/accounter-fullstack/commit/437352dfc33e40cb6a6e89e9c3c26df9ece063e1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Intent**: This pull request aims to
  prevent the creation of duplicate document entries by introducing a file hashing mechanism. It
  adds a `file_hash` column to the `documents` table and integrates file hash generation and storage
  into the document upload process.
  - **Key Changes**: A new database migration adds a `file_hash` column to the
    `accounter_schema.documents` table. File content is now hashed during the upload process (e.g.,
    for Deel invoices and general document uploads) and stored in this new column. A new DataLoader
    is introduced to efficiently retrieve documents by their file hash, and caching is updated to
    include hash-based lookups. Integrations like Green Invoice and direct document insertion via
    resolvers are updated to handle the new `fileHash` field, initially setting it to `null` where
    the hash is not immediately available.
  - **Database Schema Updates**: A new migration (`2025-09-19T10-06-24.add-documents-hash.ts`) is
    added to create a `file_hash` column (type `text`) in the `accounter_schema.documents` table.
    This migration is registered in `run-pg-migrations.ts`.
  - **File Hashing Logic**: The `hashStringToInt` helper is imported and used to generate an integer
    hash from file content. This is applied in `deel.helper.ts` when uploading Deel invoices and in
    `upload.helper.ts` for general document uploads. The hashing process runs in parallel with other
    asynchronous operations like Cloudinary uploads and OCR data extraction.
  - **Document Upload and Processing**: The `uploadDeelInvoice` function in `deel.helper.ts` now
    calculates and stores the file hash. The `getDocumentFromFile` function in `upload.helper.ts` is
    refactored to use a new helper `getDocumentFromUrlsAndOceData` and also calculates the file
    hash, passing it to the document creation logic. This ensures the hash is captured for newly
    uploaded documents.
  - **Data Access Layer**: The `DocumentsProvider` in `documents.provider.ts` is updated with a new
    SQL query (`getDocumentsByHashes`) and a `DataLoader` (`getDocumentByHash`) to fetch documents
    efficiently using their file hash. Cache invalidation in `deleteDocument` now also clears
    entries based on `file_hash`.
  - **Integrations and Resolvers**: The `insertDocuments` SQL query and related
    `IInsertDocumentsParams` are updated to include the `file_hash` field. In
    `documents.resolver.ts` and `green-invoice.helper.ts`, new document insertions explicitly set
    `fileHash` to `null` where the hash is not generated at that specific point in the workflow.

- [#2605](https://github.com/Urigo/accounter-fullstack/pull/2605)
  [`863a592`](https://github.com/Urigo/accounter-fullstack/commit/863a592f83b480a82156c829914b7e7a270a3f96)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Admin Business Configuration Tab**:
  Introduced a dedicated "Admin" tab within the business details page to manage administrative
  financial information.
  - **Frontend Component Development**: A new `AdminBusinessSection` React component was created,
    featuring a form for various tax and registration details, with client-side validation using
    `zod` and `react-hook-form`.
  - **GraphQL API Extension**: New GraphQL types (`CreateAdminBusinessInput`,
    `UpdateAdminBusinessInput`) and mutations (`createAdminBusiness`, `updateAdminBusiness`,
    `deleteAdminBusiness`) were added to the backend to support the management of admin business
    data.
  - **Data Fetching and Update Logic**: A new `useUpdateAdminBusiness` hook was implemented on the
    frontend to interact with the new GraphQL mutations, handling data submission and user feedback.
  - **Backend Resolver Implementation**: Server-side resolvers were updated to expose administrative
    business fields and handle the logic for fetching and updating this data.

- [#2561](https://github.com/Urigo/accounter-fullstack/pull/2561)
  [`e853097`](https://github.com/Urigo/accounter-fullstack/commit/e853097bbe987be8292981c527ba49562bf2f28b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Refactored Ledger Storage Helper**: The
  `storeInitialGeneratedRecords` function in `ledgrer-storage.helper.ts` has been updated to accept
  a `chargeId` string instead of a full `charge` object. It now internally fetches the `charge`
  using `ChargesProvider` to ensure the most up-to-date data is used.
  - **Enhanced Data Integrity**: A null check for the fetched `charge` object has been added within
    `storeInitialGeneratedRecords`, preventing potential errors and ensuring that ledger records are
    only processed for existing charges.
  - **Widespread Resolver Updates**: All relevant ledger generation resolvers across the application
    have been updated to pass `charge.id` to the refactored `storeInitialGeneratedRecords` function,
    aligning with the new signature and ensuring consistent behavior.

- [#2608](https://github.com/Urigo/accounter-fullstack/pull/2608)
  [`b27476e`](https://github.com/Urigo/accounter-fullstack/commit/b27476e4e67717223990c57b990510edbc93d910)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Businesses Screen UI Overhaul**: The
  main businesses listing screen has been completely redesigned, transitioning from a traditional
  table layout to a modern, card-like display for improved aesthetics and user experience.
  - **New BusinessHeader Component**: A dedicated `BusinessHeader` component was introduced to
    standardize the display of business information, including dynamic status (Active/Inactive) and
    role (Admin/Client) badges.
  - **Enhanced Business Navigation**: Each business entry in the list is now clickable, allowing
    direct navigation to its detailed page, and includes integrated checkboxes for selection,
    enhancing interactivity.
  - **Refactored New Business Form**: The 'Insert Business' modal has been significantly refactored,
    incorporating Zod for robust validation and organizing the form into distinct, user-friendly
    sections for contact information, default settings, and auto-matching configurations.
  - **Simplified Business Insertion Logic**: The backend `insertBusiness` resolver was updated to
    streamline the process of adding new businesses, specifically by simplifying the handling of tax
    category insertions.

- [#2645](https://github.com/Urigo/accounter-fullstack/pull/2645)
  [`9d8f87a`](https://github.com/Urigo/accounter-fullstack/commit/9d8f87ad54b583964ba731b8478742c09c5600df)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Refactor**: The
  `businesses_admin` table is updated to replace single-value fields for tax and social security
  identifiers with array-based JSONB columns, allowing for multiple annual IDs and historical tax
  rates.
  - **GraphQL Schema Update**: The GraphQL `AdminBusiness` type and related input types
    (`CreateAdminBusinessInput`, `UpdateAdminBusinessInput`) are modified to reflect the new array
    structures, introducing `AnnualId` and `TaxAdvancesRate` types.
  - **Frontend Form Overhaul**: The `admin-business-section.tsx` component is refactored to use
    `react-hook-form`'s `useFieldArray` for dynamic management of annual IDs and tax rates,
    providing a more flexible user interface.
  - **Backend Logic Adaptation**: New Zod schemas and resolver logic are implemented on the server
    to validate and process the updated array-based data for admin business updates.

- [#2640](https://github.com/Urigo/accounter-fullstack/pull/2640)
  [`26618ff`](https://github.com/Urigo/accounter-fullstack/commit/26618ff2d4a47d63e16ecec59f39887f48df52cf)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Renaming and Restructuring**: Key
  components and routes related to "Business Transactions" have been renamed to "Business Ledger
  Records" and moved into a new `business-ledger` directory, improving clarity and organization.
  - **New Business Detail Tabs**: The business detail page now features new dedicated tabs for
    "Ledger" and "Balance", providing a more structured view of financial data.
  - **Enhanced Ledger and Transaction Tables**: Both the `LedgerTable` and `TransactionsTable`
    components have been updated with pagination, improved sorting capabilities, and clearer column
    headers for better user experience.
  - **API Expansion**: New GraphQL queries and resolvers have been introduced on the server-side to
    support fetching ledger records and transactions specifically by financial entity, catering to
    the new UI structure.

- [#2646](https://github.com/Urigo/accounter-fullstack/pull/2646)
  [`1c8d288`](https://github.com/Urigo/accounter-fullstack/commit/1c8d28840c2c54a3948cd965695e16f84f0fccf2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Contracts Screen**: A dedicated
  user interface has been introduced for viewing and managing client contracts, accessible via a new
  sidebar link.
  - **Enhanced Contract Management**: The new screen features a comprehensive data table for
    contracts, offering functionalities like sorting, filtering by various criteria (product type,
    billing cycle, subscription plan, active status), column visibility toggling, and pagination.
  - **Contract Editing Functionality**: Users can now edit existing contracts directly from the
    contracts table through a modified dialog that fetches and pre-fills contract details for a
    seamless editing experience.
  - **Bulk Document Issuance**: A new modal allows users to select multiple contracts and generate
    document drafts for a specified month, streamlining the process of creating invoices or other
    contract-related documents.
  - **Backend API and Caching Improvements**: New GraphQL queries and resolvers have been added to
    support fetching contracts by administrator ID and individual contract details. The backend also
    includes refined cache invalidation logic for contract operations, ensuring data consistency and
    improved performance.

- [#2658](https://github.com/Urigo/accounter-fullstack/pull/2658)
  [`7a898a0`](https://github.com/Urigo/accounter-fullstack/commit/7a898a0ff1ee15420ab2532370a1d2f618cc86ab)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Updated all type references from
  `definitions` to `$defs` (represented as `_DOLLAR_defs` in TypeScript)
  - Added client management operations (add, update, delete)
  - Introduced country code conversion utilities
  - Moved client helper functions to a dedicated module

- [#2547](https://github.com/Urigo/accounter-fullstack/pull/2547)
  [`fd9fb24`](https://github.com/Urigo/accounter-fullstack/commit/fd9fb2445cba9a450f8c78f8100160d9b7c5c38a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - 1. **Environment Variable Validation**: The
  `HIVE_TOKEN` and `DEEL_TOKEN` environment variables are now marked as mandatory (`zod.string()`
  instead of `zod.string().optional()`) within their respective Zod schemas in
  `packages/server/src/environment.ts`. 2. **Model Renaming**: The `GoogleModel` has been renamed to
  `GoogleDriveModel` in `packages/server/src/environment.ts`, and all references to it in `configs`
  and `env` exports have been updated accordingly. 3. **Conditional Configuration Export**: The
  `env` export in `packages/server/src/environment.ts` now conditionally defines the nested
  configuration objects for `greenInvoice`, `hive`, `googleDrive`, and `deel`. If the corresponding
  environment variables are not present, these top-level objects will be `undefined`. 4. **Safe
  Access to Environment Variables**: Throughout the application, specifically in
  `packages/server/src/index.ts`,
  `packages/server/src/modules/app-providers/deel/deel-client.provider.ts`,
  `packages/server/src/modules/app-providers/google-drive/google-drive.provider.ts`, and
  `packages/server/src/modules/app-providers/green-invoice-client.ts`, the access patterns for these
  environment variables have been updated to use optional chaining (`?.`) to safely handle cases
  where the configuration might be `undefined`.

- [#2655](https://github.com/Urigo/accounter-fullstack/pull/2655)
  [`e3dc806`](https://github.com/Urigo/accounter-fullstack/commit/e3dc80677201cdbdd038953b572486c25119989e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Introduced a new `ClientIntegrations`
  GraphQL type with a JSONB-backed structure
  - Migrated `green_invoice_id` and `hive_id` columns to a unified `integrations` JSONB field
  - Added validation helper using Zod schema for client integrations
  - Updated GraphQL resolvers to use the new structure, with `GreenInvoiceClient` now resolving as a
    string ID
  - Activate integrations section in the client management UI to reflect backend changes

- [#2684](https://github.com/Urigo/accounter-fullstack/pull/2684)
  [`34cb4cc`](https://github.com/Urigo/accounter-fullstack/commit/34cb4cce5e64caaa4a689247f6cbe92c400dc75c)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Database Schema Refactor**: A new
  table, `financial_bank_accounts`, has been introduced to specifically store bank account details,
  separating them from the general `financial_accounts` table. A migration is included to populate
  this new table with existing bank account data.
  - **New GraphQL Module for Bank Accounts**: A dedicated GraphQL module, provider, and resolvers
    have been created for `financial-bank-accounts`, allowing for more granular management and
    querying of bank account-specific data.
  - **Updated Financial Accounts Provider**: The existing `FinancialAccountsProvider` queries have
    been updated to explicitly select core financial account fields, as bank-specific details are
    now handled by the new `FinancialBankAccountsProvider`.
- Updated dependencies
  [[`1ae19c6`](https://github.com/Urigo/accounter-fullstack/commit/1ae19c6f8dabd995120862795284dab6e363dc79),
  [`7fef068`](https://github.com/Urigo/accounter-fullstack/commit/7fef0682c7316153ae5ffde42f97ce7284dd4c9a),
  [`80402e0`](https://github.com/Urigo/accounter-fullstack/commit/80402e07198a7c6bb78aa9402df7ea4ead779411),
  [`48c6d16`](https://github.com/Urigo/accounter-fullstack/commit/48c6d1624c696fc23ab82e28860bd9c290abc07d),
  [`65e3c7f`](https://github.com/Urigo/accounter-fullstack/commit/65e3c7f01993eb4f41244a40feefefa08b31a4e6),
  [`65e3c7f`](https://github.com/Urigo/accounter-fullstack/commit/65e3c7f01993eb4f41244a40feefefa08b31a4e6),
  [`65e3c7f`](https://github.com/Urigo/accounter-fullstack/commit/65e3c7f01993eb4f41244a40feefefa08b31a4e6),
  [`7a898a0`](https://github.com/Urigo/accounter-fullstack/commit/7a898a0ff1ee15420ab2532370a1d2f618cc86ab),
  [`15ed6f9`](https://github.com/Urigo/accounter-fullstack/commit/15ed6f982a5d288a1159ccd069fca14b35801a18)]:
  - @accounter/green-invoice-graphql@0.8.2
  - @accounter/pcn874-generator@0.6.3
  - @accounter/shaam-uniform-format-generator@0.2.2
  - @accounter/shaam6111-generator@0.1.4

## 0.0.7

### Patch Changes

- [#2291](https://github.com/Urigo/accounter-fullstack/pull/2291)
  [`633a688`](https://github.com/Urigo/accounter-fullstack/commit/633a68824433dcd4df7be7e9c118ddadbf9a2029)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.0.17` ↗︎](https://www.npmjs.com/package/zod/v/4.0.17) (from `3.25.76`,
    in `dependencies`)

- [#2368](https://github.com/Urigo/accounter-fullstack/pull/2368)
  [`1aa95ab`](https://github.com/Urigo/accounter-fullstack/commit/1aa95abcab34009fa5133352bc3fa54511e293fd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.5` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.5) (from
    `1.2.12`, in `dependencies`)
  - Updated dependency [`ai@5.0.16` ↗︎](https://www.npmjs.com/package/ai/v/5.0.16) (from `4.3.19`, in
    `dependencies`)

- [#2444](https://github.com/Urigo/accounter-fullstack/pull/2444)
  [`6b530f5`](https://github.com/Urigo/accounter-fullstack/commit/6b530f551f1fc559913d966a6e93874338704d9c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.18` ↗︎](https://www.npmjs.com/package/ai/v/5.0.18) (from `5.0.16`, in
    `dependencies`)

- [#2449](https://github.com/Urigo/accounter-fullstack/pull/2449)
  [`2651e0c`](https://github.com/Urigo/accounter-fullstack/commit/2651e0c98b37d7e58ef123353abcc33738e97b3e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.20` ↗︎](https://www.npmjs.com/package/ai/v/5.0.20) (from `5.0.18`, in
    `dependencies`)

- [#2453](https://github.com/Urigo/accounter-fullstack/pull/2453)
  [`00ec66f`](https://github.com/Urigo/accounter-fullstack/commit/00ec66f498c07814004813fde92ea177003317a5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.6` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.6) (from
    `2.0.5`, in `dependencies`)
  - Updated dependency [`ai@5.0.21` ↗︎](https://www.npmjs.com/package/ai/v/5.0.21) (from `5.0.20`, in
    `dependencies`)

- [#2456](https://github.com/Urigo/accounter-fullstack/pull/2456)
  [`3fe961a`](https://github.com/Urigo/accounter-fullstack/commit/3fe961a8338359ed544ce4de5730a1898fb1cc43)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.0` ↗︎](https://www.npmjs.com/package/zod/v/4.1.0) (from `4.0.17`, in
    `dependencies`)

- [#2457](https://github.com/Urigo/accounter-fullstack/pull/2457)
  [`16b0040`](https://github.com/Urigo/accounter-fullstack/commit/16b0040862d1bf9d65eb9829e8eb33117d60a1c2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.22` ↗︎](https://www.npmjs.com/package/ai/v/5.0.22) (from `5.0.21`, in
    `dependencies`)
  - Updated dependency [`zod@4.1.1` ↗︎](https://www.npmjs.com/package/zod/v/4.1.1) (from `4.1.0`, in
    `dependencies`)

- [#2459](https://github.com/Urigo/accounter-fullstack/pull/2459)
  [`fd1519e`](https://github.com/Urigo/accounter-fullstack/commit/fd1519e1f3bdd98135fd0cff07a2e2594d5543b8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.23` ↗︎](https://www.npmjs.com/package/ai/v/5.0.23) (from `5.0.22`, in
    `dependencies`)

- [#2469](https://github.com/Urigo/accounter-fullstack/pull/2469)
  [`7176d0d`](https://github.com/Urigo/accounter-fullstack/commit/7176d0d3e1808cc1800e1cabe121b380f0480d63)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.7` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.7) (from
    `2.0.6`, in `dependencies`)
  - Updated dependency [`ai@5.0.24` ↗︎](https://www.npmjs.com/package/ai/v/5.0.24) (from `5.0.23`, in
    `dependencies`)
  - Updated dependency [`zod@4.1.3` ↗︎](https://www.npmjs.com/package/zod/v/4.1.3) (from `4.1.1`, in
    `dependencies`)

- [#2471](https://github.com/Urigo/accounter-fullstack/pull/2471)
  [`0675d71`](https://github.com/Urigo/accounter-fullstack/commit/0675d71ce97b03d4b8b499f8d6c86b27ee2f348a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.8` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.8) (from
    `2.0.7`, in `dependencies`)
  - Updated dependency [`ai@5.0.26` ↗︎](https://www.npmjs.com/package/ai/v/5.0.26) (from `5.0.24`, in
    `dependencies`)

- [#2478](https://github.com/Urigo/accounter-fullstack/pull/2478)
  [`86e628e`](https://github.com/Urigo/accounter-fullstack/commit/86e628e40cc0d8fac239cfea2563326094013df4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.9` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.9) (from
    `2.0.8`, in `dependencies`)
  - Updated dependency [`ai@5.0.29` ↗︎](https://www.npmjs.com/package/ai/v/5.0.29) (from `5.0.26`, in
    `dependencies`)
  - Updated dependency [`zod@4.1.5` ↗︎](https://www.npmjs.com/package/zod/v/4.1.5) (from `4.1.3`, in
    `dependencies`)

- [#2483](https://github.com/Urigo/accounter-fullstack/pull/2483)
  [`43760d7`](https://github.com/Urigo/accounter-fullstack/commit/43760d77cb29ea44257d37ca0bc7a97e17aa1c89)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.17` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.17) (from
    `2.0.9`, in `dependencies`)
  - Updated dependency [`ai@5.0.44` ↗︎](https://www.npmjs.com/package/ai/v/5.0.44) (from `5.0.29`, in
    `dependencies`)
  - Updated dependency [`dotenv@17.2.2` ↗︎](https://www.npmjs.com/package/dotenv/v/17.2.2) (from
    `17.2.1`, in `dependencies`)
  - Updated dependency [`zod@4.1.8` ↗︎](https://www.npmjs.com/package/zod/v/4.1.8) (from `4.1.5`, in
    `dependencies`)

- [#2489](https://github.com/Urigo/accounter-fullstack/pull/2489)
  [`05129a7`](https://github.com/Urigo/accounter-fullstack/commit/05129a7913520dcbc129fcac05787280834db8a5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.15.2` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.15.2)
    (from `3.15.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.15.2` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.15.2) (from `5.15.1`,
    in `dependencies`)
  - Updated dependency [`strip-indent@4.1.0` ↗︎](https://www.npmjs.com/package/strip-indent/v/4.1.0)
    (from `4.0.0`, in `dependencies`)

- [#2491](https://github.com/Urigo/accounter-fullstack/pull/2491)
  [`e87e1c7`](https://github.com/Urigo/accounter-fullstack/commit/e87e1c7182df6ebd1cbc3ebd20f62664a354e992)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.15.2` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.15.2)
    (from `3.15.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.15.2` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.15.2) (from `5.15.1`,
    in `dependencies`)

- [#2499](https://github.com/Urigo/accounter-fullstack/pull/2499)
  [`4e931f8`](https://github.com/Urigo/accounter-fullstack/commit/4e931f8767ae1a6a2ed10a120147ca42c2730273)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.15.2` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.15.2)
    (from `3.15.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.15.2` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.15.2) (from `5.15.1`,
    in `dependencies`)
  - Updated dependency [`strip-indent@4.1.0` ↗︎](https://www.npmjs.com/package/strip-indent/v/4.1.0)
    (from `4.0.0`, in `dependencies`)

- [#2500](https://github.com/Urigo/accounter-fullstack/pull/2500)
  [`b39aa39`](https://github.com/Urigo/accounter-fullstack/commit/b39aa39174d4f6374a74ff71a9a78e500b352e4d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`strip-indent@4.1.0` ↗︎](https://www.npmjs.com/package/strip-indent/v/4.1.0)
    (from `4.0.0`, in `dependencies`)

- [#2512](https://github.com/Urigo/accounter-fullstack/pull/2512)
  [`590823c`](https://github.com/Urigo/accounter-fullstack/commit/590823cf7105b018a3127abc2343ac714f2845ac)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.45` ↗︎](https://www.npmjs.com/package/ai/v/5.0.45) (from `5.0.44`, in
    `dependencies`)
  - Updated dependency [`zod@4.1.9` ↗︎](https://www.npmjs.com/package/zod/v/4.1.9) (from `4.1.8`, in
    `dependencies`)

- [#2518](https://github.com/Urigo/accounter-fullstack/pull/2518)
  [`e0d72c7`](https://github.com/Urigo/accounter-fullstack/commit/e0d72c7c0fac89997f9c96b0180523ac7d889b43)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.47` ↗︎](https://www.npmjs.com/package/ai/v/5.0.47) (from `5.0.45`, in
    `dependencies`)

- [#2522](https://github.com/Urigo/accounter-fullstack/pull/2522)
  [`df6b635`](https://github.com/Urigo/accounter-fullstack/commit/df6b63558a951ae7a318515d1d8b86b1b49a74a0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@2.0.20` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/2.0.20) (from
    `2.0.17`, in `dependencies`)
  - Updated dependency
    [`@whatwg-node/fetch@0.10.11` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.11)
    (from `0.10.10`, in `dependencies`)
  - Updated dependency [`ai@5.0.56` ↗︎](https://www.npmjs.com/package/ai/v/5.0.56) (from `5.0.47`, in
    `dependencies`)
  - Updated dependency [`zod@4.1.11` ↗︎](https://www.npmjs.com/package/zod/v/4.1.11) (from `4.1.9`,
    in `dependencies`)

- [#2523](https://github.com/Urigo/accounter-fullstack/pull/2523)
  [`48d540a`](https://github.com/Urigo/accounter-fullstack/commit/48d540afe8c4b1479d65b39014af5d3744885ded)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.16.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.16.0)
    (from `3.15.2`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.16.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.16.0) (from `5.15.2`,
    in `dependencies`)

- [#2531](https://github.com/Urigo/accounter-fullstack/pull/2531)
  [`fc3c91d`](https://github.com/Urigo/accounter-fullstack/commit/fc3c91dca23866b73165e076bad1b50c6d2687ab)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@5.0.57` ↗︎](https://www.npmjs.com/package/ai/v/5.0.57) (from `5.0.56`, in
    `dependencies`)

- [#2436](https://github.com/Urigo/accounter-fullstack/pull/2436)
  [`17c75ad`](https://github.com/Urigo/accounter-fullstack/commit/17c75ad6c675c3db6e35c4ef309b9d005dacd265)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Performance Optimization**: Introduced
  DataLoader for batching and caching requests to the Green Invoice API for both documents and
  clients, significantly reducing redundant API calls.
  - **Caching Implementation**: Implemented a caching layer for Green Invoice API responses,
    improving response times and overall system efficiency.
  - **Document Status Update Fix**: Fixed an issue with document status updates by ensuring that
    document data is invalidated from the cache when a document is closed, preventing stale data
    from being served.
  - **API Call Refactoring**: Refactored various parts of the codebase to utilize the newly
    introduced DataLoader and caching mechanisms, streamlining interactions with the Green Invoice
    API.

- [#2532](https://github.com/Urigo/accounter-fullstack/pull/2532)
  [`8e079cd`](https://github.com/Urigo/accounter-fullstack/commit/8e079cdd9405f078c8b87ac54e67f05dad95bca4)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Enhanced Business Suggestion Data**:
  The `suggestionData` structure for businesses has been extended to include new fields: `emails`,
  `internalEmailLinks`, and `priority`, allowing for more comprehensive business suggestions.
  - **Introduced Zod for Data Validation**: A new Zod schema (`suggestionDataSchema`) has been
    implemented to provide robust runtime validation for `suggestionData`. This replaces previous
    type assertions, ensuring data integrity and consistency across the application.
  - **Refactored Suggestion Handling Logic**: The `updateSuggestions` helper function and various
    resolvers have been updated to correctly process, merge, and validate the new `suggestionData`
    fields using the Zod schema, improving reliability and error handling.
  - **GraphQL Schema Update**: The GraphQL types `Suggestion` and `SuggestionInput` have been
    modified to reflect the newly added `emails`, `internalEmailLinks`, and `priority` fields,
    making them available through the API.

- [#2510](https://github.com/Urigo/accounter-fullstack/pull/2510)
  [`40bf4ab`](https://github.com/Urigo/accounter-fullstack/commit/40bf4abfec0c323fdfd4170980e99d42667a3457)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Batch Transaction Update API**:
  Introduced a new GraphQL mutation, `updateTransactions`, allowing multiple transactions to be
  updated in a single API call. This mutation accepts an array of transaction IDs and the fields to
  update.
  - **Client-Side Hook for Batch Updates**: A new React hook, `useUpdateTransactions`, has been
    added to facilitate client-side consumption of the batch update functionality, complete with
    loading, success, and error state notifications.
  - **Backend Logic for Batch Updates**: Implemented a new SQL query and a corresponding provider
    method to efficiently handle batch updates on the `transactions` table. The existing single
    transaction update method was refactored to utilize this new batch mechanism.
  - **UI Integration**: The `similar-transactions-modal` component was updated to leverage the new
    `useUpdateTransactions` hook, enabling users to approve and update multiple similar transactions
    with a single action, improving user experience and reducing server load.

- [#2467](https://github.com/Urigo/accounter-fullstack/pull/2467)
  [`6a20538`](https://github.com/Urigo/accounter-fullstack/commit/6a20538592f5a8781ce9598caa73882ccb2c9a50)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New GraphQL Module**: A dedicated
  `admin-context` GraphQL module has been added to the application. This module centralizes the
  management of various administrative context settings, such as default currencies, tax categories,
  and business IDs.
  - **Admin Context Management**: The module introduces new GraphQL queries to fetch `adminContext`
    by `ownerId` and mutations to `updateAdminContext`. These operations allow for comprehensive
    management of a wide range of configurable fields related to financial and tax operations.
  - **Data Layer Integration**: An `AdminContextProvider` has been implemented, leveraging
    DataLoader for efficient data fetching. This provider interacts with the `user_context` database
    table, ensuring that data retrieval is optimized through batching and caching.
  - **Related Entity Resolution**: Helper functions and resolvers have been added to automatically
    fetch and resolve associated `TaxCategory` and `Business` entities. This ensures that when an
    `AdminContext` is queried, all related details are seamlessly provided.
  - **Schema Definition**: The GraphQL schema for the `AdminContext` type and its input has been
    defined, detailing a comprehensive set of fields for various financial and tax-related
    configurations, ensuring a clear and structured API.

- [#2517](https://github.com/Urigo/accounter-fullstack/pull/2517)
  [`dfd2de0`](https://github.com/Urigo/accounter-fullstack/commit/dfd2de0892a8d5d4c2f89cf3a610d2a5d45e847a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Database Migration for SWIFT Fee
  Handling**: A new PostgreSQL migration is introduced to modify the
  `insert_poalim_swift_transaction_handler` function, ensuring proper processing of SWIFT fees.
  - **Conditional Fee Transaction Creation**: The updated database function now explicitly checks if
    the calculated `fee_amount` is greater than or equal to zero before creating a transaction
    record for the fee, preventing the creation of transactions for negative fees.
  - **Preventing Zero-Amount Ledger Entries**: The `getEntriesFromFeeTransaction` helper function in
    the ledger module has been updated to return early if a fee transaction has a zero amount,
    thereby preventing the creation of unnecessary ledger entries.
- Updated dependencies
  [[`86e628e`](https://github.com/Urigo/accounter-fullstack/commit/86e628e40cc0d8fac239cfea2563326094013df4),
  [`43760d7`](https://github.com/Urigo/accounter-fullstack/commit/43760d77cb29ea44257d37ca0bc7a97e17aa1c89),
  [`e0d72c7`](https://github.com/Urigo/accounter-fullstack/commit/e0d72c7c0fac89997f9c96b0180523ac7d889b43),
  [`633a688`](https://github.com/Urigo/accounter-fullstack/commit/633a68824433dcd4df7be7e9c118ddadbf9a2029),
  [`3fe961a`](https://github.com/Urigo/accounter-fullstack/commit/3fe961a8338359ed544ce4de5730a1898fb1cc43),
  [`16b0040`](https://github.com/Urigo/accounter-fullstack/commit/16b0040862d1bf9d65eb9829e8eb33117d60a1c2),
  [`7176d0d`](https://github.com/Urigo/accounter-fullstack/commit/7176d0d3e1808cc1800e1cabe121b380f0480d63),
  [`86e628e`](https://github.com/Urigo/accounter-fullstack/commit/86e628e40cc0d8fac239cfea2563326094013df4),
  [`43760d7`](https://github.com/Urigo/accounter-fullstack/commit/43760d77cb29ea44257d37ca0bc7a97e17aa1c89),
  [`590823c`](https://github.com/Urigo/accounter-fullstack/commit/590823cf7105b018a3127abc2343ac714f2845ac),
  [`df6b635`](https://github.com/Urigo/accounter-fullstack/commit/df6b63558a951ae7a318515d1d8b86b1b49a74a0),
  [`633a688`](https://github.com/Urigo/accounter-fullstack/commit/633a68824433dcd4df7be7e9c118ddadbf9a2029),
  [`c56e276`](https://github.com/Urigo/accounter-fullstack/commit/c56e276f6e2addab88cd9fcd11b68fbc15c6f41a),
  [`3fe961a`](https://github.com/Urigo/accounter-fullstack/commit/3fe961a8338359ed544ce4de5730a1898fb1cc43),
  [`16b0040`](https://github.com/Urigo/accounter-fullstack/commit/16b0040862d1bf9d65eb9829e8eb33117d60a1c2),
  [`7176d0d`](https://github.com/Urigo/accounter-fullstack/commit/7176d0d3e1808cc1800e1cabe121b380f0480d63),
  [`86e628e`](https://github.com/Urigo/accounter-fullstack/commit/86e628e40cc0d8fac239cfea2563326094013df4),
  [`43760d7`](https://github.com/Urigo/accounter-fullstack/commit/43760d77cb29ea44257d37ca0bc7a97e17aa1c89),
  [`590823c`](https://github.com/Urigo/accounter-fullstack/commit/590823cf7105b018a3127abc2343ac714f2845ac),
  [`df6b635`](https://github.com/Urigo/accounter-fullstack/commit/df6b63558a951ae7a318515d1d8b86b1b49a74a0),
  [`633a688`](https://github.com/Urigo/accounter-fullstack/commit/633a68824433dcd4df7be7e9c118ddadbf9a2029),
  [`c56e276`](https://github.com/Urigo/accounter-fullstack/commit/c56e276f6e2addab88cd9fcd11b68fbc15c6f41a),
  [`3fe961a`](https://github.com/Urigo/accounter-fullstack/commit/3fe961a8338359ed544ce4de5730a1898fb1cc43),
  [`16b0040`](https://github.com/Urigo/accounter-fullstack/commit/16b0040862d1bf9d65eb9829e8eb33117d60a1c2),
  [`7176d0d`](https://github.com/Urigo/accounter-fullstack/commit/7176d0d3e1808cc1800e1cabe121b380f0480d63),
  [`86e628e`](https://github.com/Urigo/accounter-fullstack/commit/86e628e40cc0d8fac239cfea2563326094013df4),
  [`43760d7`](https://github.com/Urigo/accounter-fullstack/commit/43760d77cb29ea44257d37ca0bc7a97e17aa1c89),
  [`590823c`](https://github.com/Urigo/accounter-fullstack/commit/590823cf7105b018a3127abc2343ac714f2845ac),
  [`df6b635`](https://github.com/Urigo/accounter-fullstack/commit/df6b63558a951ae7a318515d1d8b86b1b49a74a0)]:
  - @accounter/green-invoice-graphql@0.8.1
  - @accounter/pcn874-generator@0.6.2
  - @accounter/shaam-uniform-format-generator@0.2.1
  - @accounter/shaam6111-generator@0.1.3

## 0.0.6

### Patch Changes

- [#2252](https://github.com/Urigo/accounter-fullstack/pull/2252)
  [`f783100`](https://github.com/Urigo/accounter-fullstack/commit/f783100e05aa0aeb4bd5587760d098613cb2e24f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv@17.2.1` ↗︎](https://www.npmjs.com/package/dotenv/v/17.2.1) (from
    `16.6.1`, in `dependencies`)

- [#2263](https://github.com/Urigo/accounter-fullstack/pull/2263)
  [`6003953`](https://github.com/Urigo/accounter-fullstack/commit/6003953e6fd21be6601ec7f7d9b5a077453ab094)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.14.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.14.0)
    (from `3.13.5`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.14.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.14.0) (from `5.13.5`,
    in `dependencies`)

- [#2268](https://github.com/Urigo/accounter-fullstack/pull/2268)
  [`1069779`](https://github.com/Urigo/accounter-fullstack/commit/1069779e986bbdb9f5d1ef8c1f25ccd66e2b1691)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.71` ↗︎](https://www.npmjs.com/package/zod/v/3.25.71) (from
    `3.25.67`, in `dependencies`)

- [#2273](https://github.com/Urigo/accounter-fullstack/pull/2273)
  [`dc6fae4`](https://github.com/Urigo/accounter-fullstack/commit/dc6fae4ae197f8ec12e426bb773cfb88fa111a46)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.74` ↗︎](https://www.npmjs.com/package/zod/v/3.25.74) (from
    `3.25.71`, in `dependencies`)

- [#2278](https://github.com/Urigo/accounter-fullstack/pull/2278)
  [`2bab7e1`](https://github.com/Urigo/accounter-fullstack/commit/2bab7e1529ef7ee313f928f58772aefe200a16ee)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`zod@3.25.74` ↗︎](https://www.npmjs.com/package/zod/v/3.25.74) (from
    `3.25.71`, in `dependencies`)

- [#2281](https://github.com/Urigo/accounter-fullstack/pull/2281)
  [`138acaa`](https://github.com/Urigo/accounter-fullstack/commit/138acaa9014546f9fffa30386fa956340f92df61)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.75` ↗︎](https://www.npmjs.com/package/zod/v/3.25.75) (from
    `3.25.74`, in `dependencies`)

- [#2285](https://github.com/Urigo/accounter-fullstack/pull/2285)
  [`53c880d`](https://github.com/Urigo/accounter-fullstack/commit/53c880d21e0cc49333e725a57659bdcbb5bf1232)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`zod@3.25.75` ↗︎](https://www.npmjs.com/package/zod/v/3.25.75) (from
    `3.25.74`, in `dependencies`)

- [#2286](https://github.com/Urigo/accounter-fullstack/pull/2286)
  [`b72c486`](https://github.com/Urigo/accounter-fullstack/commit/b72c48695f7f2f1a3e99077da1a362ab5f389f23)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.3.17` ↗︎](https://www.npmjs.com/package/ai/v/4.3.17) (from `4.3.16`, in
    `dependencies`)
  - Updated dependency [`zod@3.25.76` ↗︎](https://www.npmjs.com/package/zod/v/3.25.76) (from
    `3.25.75`, in `dependencies`)

- [#2289](https://github.com/Urigo/accounter-fullstack/pull/2289)
  [`bd7a74b`](https://github.com/Urigo/accounter-fullstack/commit/bd7a74b173994b6449d250e4868509a1243e5af6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.42.2` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.42.2) (from
    `0.42.1`, in `dependencies`)
  - Updated dependency [`ai@4.3.17` ↗︎](https://www.npmjs.com/package/ai/v/4.3.17) (from `4.3.16`, in
    `dependencies`)
  - Updated dependency [`zod@3.25.76` ↗︎](https://www.npmjs.com/package/zod/v/3.25.76) (from
    `3.25.75`, in `dependencies`)

- [#2292](https://github.com/Urigo/accounter-fullstack/pull/2292)
  [`6c797c6`](https://github.com/Urigo/accounter-fullstack/commit/6c797c6f885ee1d45395a76089f92a95483d5d3a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`ai@4.3.17` ↗︎](https://www.npmjs.com/package/ai/v/4.3.17) (from `4.3.16`, in
    `dependencies`)
  - Updated dependency [`zod@3.25.76` ↗︎](https://www.npmjs.com/package/zod/v/3.25.76) (from
    `3.25.75`, in `dependencies`)

- [#2293](https://github.com/Urigo/accounter-fullstack/pull/2293)
  [`3a511ca`](https://github.com/Urigo/accounter-fullstack/commit/3a511ca20d9cf7f62f0d5f6c1f8283d103160de4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.42.2` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.42.2) (from
    `0.42.1`, in `dependencies`)

- [#2298](https://github.com/Urigo/accounter-fullstack/pull/2298)
  [`814c130`](https://github.com/Urigo/accounter-fullstack/commit/814c13063fbf41bd7a737005eb618efd20876d0f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.15.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.15.0)
    (from `3.14.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.15.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.15.0) (from `5.14.0`,
    in `dependencies`)

- [#2306](https://github.com/Urigo/accounter-fullstack/pull/2306)
  [`a491206`](https://github.com/Urigo/accounter-fullstack/commit/a491206eeedf25ddab8e308a409357d841673062)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.15.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.15.0)
    (from `3.14.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.15.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.15.0) (from `5.14.0`,
    in `dependencies`)

- [#2307](https://github.com/Urigo/accounter-fullstack/pull/2307)
  [`70e1f9e`](https://github.com/Urigo/accounter-fullstack/commit/70e1f9e5b1139aaecf3be58b616ccb361256b917)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.15.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.15.1)
    (from `3.15.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.15.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.15.1) (from `5.15.0`,
    in `dependencies`)

- [#2310](https://github.com/Urigo/accounter-fullstack/pull/2310)
  [`95da5aa`](https://github.com/Urigo/accounter-fullstack/commit/95da5aa4e2666e78fc42c3c8f231b43a3f23a506)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.3.18` ↗︎](https://www.npmjs.com/package/ai/v/4.3.18) (from `4.3.17`, in
    `dependencies`)

- [#2315](https://github.com/Urigo/accounter-fullstack/pull/2315)
  [`4b8b51f`](https://github.com/Urigo/accounter-fullstack/commit/4b8b51f3b33577283137caa8232f4457c20aa9cf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.3.19` ↗︎](https://www.npmjs.com/package/ai/v/4.3.19) (from `4.3.18`, in
    `dependencies`)

- [#2320](https://github.com/Urigo/accounter-fullstack/pull/2320)
  [`fcf060c`](https://github.com/Urigo/accounter-fullstack/commit/fcf060c93a42fceb401cab55f62104dba14ddc36)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.10.9` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.9) (from
    `0.10.8`, in `dependencies`)

- [#2322](https://github.com/Urigo/accounter-fullstack/pull/2322)
  [`408b287`](https://github.com/Urigo/accounter-fullstack/commit/408b287588f1753776cd98755383fc269d7410fb)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@accounter/shaam-uniform-format-generator@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/shaam-uniform-format-generator/v/workspace:^)
    (to `dependencies`)

- [#2336](https://github.com/Urigo/accounter-fullstack/pull/2336)
  [`5dea1b7`](https://github.com/Urigo/accounter-fullstack/commit/5dea1b7c849d901ce7d161e24169c24b4d5bea61)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv-cli@9.0.0` ↗︎](https://www.npmjs.com/package/dotenv-cli/v/9.0.0)
    (from `8.0.0`, in `dependencies`)

- [#2357](https://github.com/Urigo/accounter-fullstack/pull/2357)
  [`eac0da7`](https://github.com/Urigo/accounter-fullstack/commit/eac0da793a164a332aa0fdee86b257945ec8ec6a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv-cli@10.0.0` ↗︎](https://www.npmjs.com/package/dotenv-cli/v/10.0.0)
    (from `9.0.0`, in `dependencies`)

- [#2376](https://github.com/Urigo/accounter-fullstack/pull/2376)
  [`dbd9059`](https://github.com/Urigo/accounter-fullstack/commit/dbd905919904037404bde90b3d34f055b0c8a4c8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.10.10` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.10)
    (from `0.10.9`, in `dependencies`)

- [#2374](https://github.com/Urigo/accounter-fullstack/pull/2374)
  [`44a0512`](https://github.com/Urigo/accounter-fullstack/commit/44a0512e18d2c103a7d307397f3c4bd94f244441)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - * **Refactored Invoice Filtering**: The
  `fetchAndFilterInvoices` helper function in `deel.helper.ts` has been streamlined. It now
  exclusively identifies and returns Deel invoices that are *not\* yet present in the database,
  removing the previous logic for tracking 'known' receipt IDs. This simplifies its responsibility
  to only provide new invoices for processing.
  - **Improved Receipt-Charge Matching Efficiency**: A new, optimized database query
    (`getReceiptToCharge`) has been introduced in `deel-invoices.provider.ts`. This query
    efficiently retrieves all existing Deel receipt-to-charge mappings directly from the database,
    ensuring that for each payment ID, the most recent associated charge ID is fetched.
  - **Streamlined Charge Matching Logic**: The `getChargeMatchesForPayments` helper function in
    `deel.helper.ts` has been updated to leverage the new `getReceiptToCharge` method from
    `DeelInvoicesProvider`. This change eliminates the need to pass an intermediate
    `knownReceiptIds` set and perform individual lookups, leading to a more direct and efficient
    matching process.

- [#2300](https://github.com/Urigo/accounter-fullstack/pull/2300)
  [`aa95d61`](https://github.com/Urigo/accounter-fullstack/commit/aa95d61169177165cbe513c8a9ccb7766518e824)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **New Features**
  - Added modal to display similar charges by business, accessible from business card.
  - The modal appears after updating business information if suggestion tags or descriptions are
    present.
  - **Improvements**
    - Enhanced filtering of similar charges to exclude charges with identical tags or descriptions.
    - Improved suggestion merging logic to better retain existing tags and phrases.
  - **Bug Fixes**
    - Fixed modal behavior to ensure correct display and filtering based on user actions.

- [#2334](https://github.com/Urigo/accounter-fullstack/pull/2334)
  [`0c6ac6c`](https://github.com/Urigo/accounter-fullstack/commit/0c6ac6c0fd8d7afe96ce26260a514ccb682e621b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Document Generation UI**: I've
  introduced a brand new UI screen, `IssueDocumentScreen`, that allows users to create and configure
  various accounting documents like invoices and receipts with extensive settings for document type,
  language, currency, and VAT.
  - **Real-time PDF Document Preview**: Users can now preview generated documents in real-time
    directly within the UI before issuing them, powered by the `pdfjs-dist` library for client-side
    PDF rendering.
  - **Comprehensive Document Configuration**: The new UI provides detailed configuration options,
    including fields for client information, managing multiple income items (description, price,
    quantity, VAT), and specifying various payment methods with their unique details (e.g., bank,
    credit card, PayPal, payment app).
  - **GraphQL API Extensions for Document Management**: I've extended the GraphQL API with a new
    `previewGreenInvoiceDocument` mutation for generating PDF previews and a `newDocumentInfoDraft`
    query to pre-populate document forms based on existing charge data.
  - **Enhanced Document Actions in Table View**: I've added the ability to close and re-issue
    documents directly from the documents table, providing a more streamlined workflow for managing
    document statuses.
  - **New 'With Open Documents' Filter**: A new filter, 'With Open Documents', has been added to the
    charges filter, allowing users to easily identify and manage charges that have associated open
    documents.
  - **GraphQL Query Refactoring**: I've refactored several GraphQL queries from fetching multiple
    charges (`chargesByIDs`) to fetching a single charge (`charge`), simplifying data retrieval for
    individual charge details.
  - **Database Migration for Open Documents Flag**: A new database migration introduces an
    `open_docs_flag` to the `extended_charges` view, enabling efficient filtering of charges based
    on their associated open documents.

- [#2424](https://github.com/Urigo/accounter-fullstack/pull/2424)
  [`140bb3e`](https://github.com/Urigo/accounter-fullstack/commit/140bb3e9a4604a7f0d32e3fcee0e53c30d5c277b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **Introduced Client and Contract
  Management**: Replaced the GreenInvoiceBusiness concept with dedicated Client and Contract
  entities, enabling more granular management of client relationships and billing agreements.
  - **Database Schema Evolution**: Implemented a new migration to rename the
    businesses_green_invoice_match table to clients and introduced a new clients_contracts table to
    store contract details.
  - **GraphQL API Expansion**: Added new GraphQL modules for contracts and enhanced the
    financial-entities module with clients resolvers and types, providing a more structured API for
    client and contract data.
  - **Streamlined Monthly Document Generation UI**: Updated the user interface for issuing monthly
    documents to leverage the new client and contract data, improving the selection process and
    draft generation.
  - **Removed Legacy CSV Functionality**: Deprecated and removed the CSV upload and download
    features related to monthly document drafts, simplifying the workflow.

- [#2399](https://github.com/Urigo/accounter-fullstack/pull/2399)
  [`ffe296d`](https://github.com/Urigo/accounter-fullstack/commit/ffe296d26899cb8cf6d843c4efebefa170cac95e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **Client Form Refactoring**: The client
  form (`client-form.tsx`) has been updated to use GraphQL fragments for client data, introducing a
  `normalizeClientInfo` utility for consistent data transformation. It now includes a `fetching`
  state to provide better loading feedback.
  - **Income Form Enhancements**: The income form (`income-form.tsx`) has been reorganized to
    improve layout and data input, including the addition of currency selection and reordering of
    fields. Some previously included fields like 'Catalog Number' have been commented out or removed
    from the data structure.
  - **Main Document Issuance Form Logic**: The central `GenerateDocument` component (`index.tsx`)
    now dynamically fetches client information using `urql`'s `useQuery` hook, allowing for
    pre-population of client details. Several sections related to description, footer text,
    discount, rounding, and digital signature have been temporarily commented out in the UI.
  - **Payment Form Modularity**: The payment form (`payment-form.tsx`) has been refactored to
    generalize account and transaction input fields using a `useCallback` hook, and payment
    type-specific fields (e.g., for wire transfers, cheques, PayPal, and other payment apps) are now
    conditionally rendered for better clarity.
  - **Backend Data Handling**: On the server-side, new helper functions have been introduced
    (`issue-document.helper.ts`) to deduce VAT types, retrieve linked document attributes, determine
    document dates from transactions, and fetch detailed client information from Green Invoice. The
    GraphQL schema (`green-invoice.graphql.ts`) and resolvers (`green-invoice.resolvers.ts`) have
    been updated to reflect these new data structures and logic, including the removal of redundant
    fields from `GreenInvoiceIncome`.
  - **Document Naming Conventions**: Minor textual updates have been made to document names (e.g.,
    "Proforma" to "Proforma Invoice") for improved clarity.

- [#2334](https://github.com/Urigo/accounter-fullstack/pull/2334)
  [`0c6ac6c`](https://github.com/Urigo/accounter-fullstack/commit/0c6ac6c0fd8d7afe96ce26260a514ccb682e621b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **New UI for Document Generation**: A
  comprehensive new UI screen (`IssueDocumentScreen`) has been added, allowing users to create and
  configure various accounting documents (e.g., invoices, receipts) with detailed settings for
  document type, language, currency, and VAT.
  - **Real-time Document Preview**: Users can now preview generated documents (likely PDFs) directly
    within the UI before officially issuing them, powered by the `pdfjs-dist` library for
    client-side rendering.
  - **Detailed Document Configuration**: The new UI provides extensive fields for capturing client
    information, managing multiple income items (description, price, quantity, VAT), and specifying
    various payment methods with their unique details (e.g., bank, credit card, PayPal, payment
    app).
  - **GraphQL API Extension for Preview**: The backend GraphQL API has been extended with a new
    `previewGreenInvoiceDocument` mutation, enabling the client to send detailed document input and
    receive a base64-encoded PDF preview.
  - **Improved Green Invoice Integration**: New helper functions and schema updates ensure proper
    mapping of UI inputs to the Green Invoice API's complex data structures for document generation
    and preview, handling various enums and nested objects.

- [#2392](https://github.com/Urigo/accounter-fullstack/pull/2392)
  [`abe60ad`](https://github.com/Urigo/accounter-fullstack/commit/abe60ad1cece8223c7c95b472c3b8104e9a91acb)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Email Sending Control**: I've added a
  new sendEmail option to the document issuing flow, giving users the flexibility to decide whether
  an email should be dispatched to the client along with the document.
  - **Enhanced UI for Email Options**: I've integrated a 'Should Send Email' checkbox into the
    document issuance modal. This checkbox dynamically controls the enabled state of the email
    content and attachment fields, ensuring a streamlined user experience.
  - **Backend Email Dispatch Logic**: On the server side, I've updated the issueGreenInvoiceDocument
    resolver to honor the sendEmail flag. If sendEmail is false, the system will prevent emails from
    being sent by clearing the client's email addresses before processing.
  - **Automated Linked Document Closure**: I've implemented a feature that automatically closes any
    linked documents when a new document is successfully issued, improving document lifecycle
    management.
  - **Improved Green Invoice Remarks**: I've enhanced the Green Invoice integration to automatically
    pull and apply remarks from associated business matches, providing more relevant document
    descriptions.

- [#2435](https://github.com/Urigo/accounter-fullstack/pull/2435)
  [`eeb533e`](https://github.com/Urigo/accounter-fullstack/commit/eeb533e95042abb684bb72461a89e780cd25121e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Feature: Foreign Securities
  Charges**: Comprehensive support for 'Foreign Securities Charges' has been introduced across the
  application. This includes new database fields, GraphQL types, frontend UI components, and backend
  resolvers to correctly categorize, display, and process these charges.
  - **Module Refactoring and Enhancements: Bank Deposits**: A new dedicated GraphQL module for 'Bank
    Deposits' has been created, along with new UI components to display bank deposit information,
    including balances and associated transactions. This refactors existing bank deposit logic into
    a more organized structure.
  - **Enhanced Ledger Generation for Foreign Securities**: Advanced ledger generation logic has been
    implemented specifically for 'Foreign Securities Charges'. This new resolver handles complex
    scenarios involving main transactions, associated fees, and currency exchange rates to ensure
    accurate financial record-keeping.
  - **Admin Context Configuration for Foreign Securities**: The application's administrative context
    has been updated to include configuration for foreign securities, allowing for the definition of
    specific business and fees categories related to these charges.
  - **System-Wide Integration of New Charge Type**: Various frontend and backend components have
    been updated to recognize and correctly handle the new 'ForeignSecuritiesCharge' type, ensuring
    proper display, validation, and integration with existing features like accountant approval,
    documents, and tags.

- [#2338](https://github.com/Urigo/accounter-fullstack/pull/2338)
  [`585d74c`](https://github.com/Urigo/accounter-fullstack/commit/585d74cb2867c933e745468e496d951b6488c155)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Support SEK currency across all layers of
  the project.

- [#2322](https://github.com/Urigo/accounter-fullstack/pull/2322)
  [`408b287`](https://github.com/Urigo/accounter-fullstack/commit/408b287588f1753776cd98755383fc269d7410fb)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **New Client-Side Feature**: I've added
  a new modal component (`FileDownloadModal`) to the client application, allowing users to select a
  date range and trigger the generation and download of uniform format files (bkmvdata and ini)
  directly from the UI.
  - **Data Model Extension**: The `JournalEntry` and `BusinessMetadata` schemas have been extended
    to support additional optional fields, such as `batchNumber`, `transactionType`,
    `referenceDocument`, `currencyCode`, `foreignCurrencyAmount` for journal entries, and `address`
    details for business metadata. This enriches the data available for reporting.
  - **Uniform Format Generator Enhancement**: The `generateUniformFormatReport` function in the
    generator package has been updated to consume and incorporate these new extended fields from the
    `JournalEntry` and `BusinessMetadata` into the generated uniform format files, ensuring more
    comprehensive reports.
  - **Testing**: New unit tests have been added to verify that the uniform format generator
    correctly handles journal entries with the newly introduced extended fields, ensuring data
    integrity and proper report generation.

- [#2367](https://github.com/Urigo/accounter-fullstack/pull/2367)
  [`33b7fd7`](https://github.com/Urigo/accounter-fullstack/commit/33b7fd7f476bd59aad37442ad1d0b7497e31d3d4)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **New Database Schema for Issued
  Documents**: I've introduced a new `documents_issued` table in the database. This table stores
  crucial metadata for documents generated by our system (e.g., via Green Invoice), including their
  external ID, current status, and any linked documents. A new `document_status` enum has also been
  added to track the lifecycle of these documents.
  - **Enhanced Green Invoice Integration**: The Green Invoice client and GraphQL API have been
    significantly extended. New capabilities allow us to preview, issue, and close documents
    directly through the Green Invoice API via new GraphQL mutations. This provides more
    comprehensive control over self-issued financial documents.
  - **Improved Document Synchronization Logic**: The `fetchIncomeDocuments` mutation has been
    refactored to not only ingest new documents from Green Invoice but also to intelligently
    identify and update the status and linked documents of existing self-issued records in our
    database. This ensures better data consistency with the external system.
  - **GraphQL API Expansion for Document Management**: I've exposed new GraphQL types
    (`IssuedDocumentInfo`) and mutations (`closeDocument`, `previewGreenInvoiceDocument`,
    `issueGreenInvoiceDocument`) to provide a richer API for managing self-issued documents and
    their associated information, including their status and links to other documents.

- [#2272](https://github.com/Urigo/accounter-fullstack/pull/2272)
  [`a6f9e78`](https://github.com/Urigo/accounter-fullstack/commit/a6f9e78705414e772d6b92dcab8319f529e886e6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Introduce Admin Businesses module,to
  defrenciate from common businesses and add unique relevant information

- [#2409](https://github.com/Urigo/accounter-fullstack/pull/2409)
  [`bb522fd`](https://github.com/Urigo/accounter-fullstack/commit/bb522fd110a880397cda47c7baf20ef6b0479166)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **Component Renaming**: I've renamed the
  `IssueDocumentModal` to `PreviewDocumentModal` across the client-side components to better reflect
  its primary function of preparing and reviewing documents before final issuance.
  - **Enhanced Document Closure**: The `CloseDocumentButton` now includes enhanced functionality,
    allowing users to optionally issue a credit invoice when closing certain types of documents,
    complete with a confirmation modal for a smoother workflow.
  - **Improved Document Generation Form**: I've refined the `GenerateDocument` form by implementing
    conditional rendering for fields like `maxPayments` and `dueDate`, and for the `IncomeForm` and
    `PaymentForm`, ensuring only relevant fields are displayed based on the document type.
    Additionally, `linkedDocumentIds` are now passed to `RecentClientDocs` for better context.
  - **Refactored Document Tables**: The `RecentClientDocs` component has been refactored to leverage
    `@tanstack/react-table`, providing a more robust and flexible table display. It now also
    highlights linked documents, making it easier to identify related entries.
  - **New Document Description Column**: I've introduced a new `Description` column to document
    tables, which displays a summary of income descriptions from the associated documents, offering
    more immediate insight into document content.
  - **Backend Document Synchronization and Closure Improvements**: On the backend, I've updated the
    document synchronization logic to first process new document insertions and then handle updates
    to existing documents. The process for closing linked documents has also been improved to use
    `updateIssuedDocumentByExternalId` and now correctly avoids closing receipts.
  - **GraphQL API Enhancement**: A new `originalDocument` field has been added to the
    `IssuedDocumentInfo` GraphQL type, enabling the retrieval of full Green Invoice document details
    directly from the API.

- [#2257](https://github.com/Urigo/accounter-fullstack/pull/2257)
  [`29895c4`](https://github.com/Urigo/accounter-fullstack/commit/29895c4af2e34455a438743a37c43fc1d67531b7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Extend Deel API response schema

- [#2285](https://github.com/Urigo/accounter-fullstack/pull/2285)
  [`53c880d`](https://github.com/Urigo/accounter-fullstack/commit/53c880d21e0cc49333e725a57659bdcbb5bf1232)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Enable batch approval for charge
  tags/description suggestions.

- [#2404](https://github.com/Urigo/accounter-fullstack/pull/2404)
  [`9c2c79c`](https://github.com/Urigo/accounter-fullstack/commit/9c2c79cf9c36bfeea84119e61a062c6fec843ec0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New GraphQL Queries and Resolvers**:
  Introduced new GraphQL queries (`recentDocumentsByClient` and `recentIssuedDocumentsByType`) and
  corresponding backend resolvers to efficiently fetch documents based on client ID and document
  type, respectively. This enables the new UI features.
  - **Reusable Documents Table**: The `DocumentsTable` component has been refactored to be more
    generic and reusable. It now accepts a direct array of document fragments and includes a
    `limited` prop to control column visibility, making it suitable for displaying concise lists of
    documents in various contexts.
  - **Backend Data Fetching Improvements**: New SQL queries and a DataLoader have been added to the
    `IssuedDocumentsProvider` to optimize the fetching of documents by client ID, ensuring efficient
    data retrieval for the new frontend features.
- Updated dependencies
  [[`b1352c4`](https://github.com/Urigo/accounter-fullstack/commit/b1352c4190bad2d93d1be823d96ff2b53df7387a),
  [`1069779`](https://github.com/Urigo/accounter-fullstack/commit/1069779e986bbdb9f5d1ef8c1f25ccd66e2b1691),
  [`dc6fae4`](https://github.com/Urigo/accounter-fullstack/commit/dc6fae4ae197f8ec12e426bb773cfb88fa111a46),
  [`2bab7e1`](https://github.com/Urigo/accounter-fullstack/commit/2bab7e1529ef7ee313f928f58772aefe200a16ee),
  [`138acaa`](https://github.com/Urigo/accounter-fullstack/commit/138acaa9014546f9fffa30386fa956340f92df61),
  [`53c880d`](https://github.com/Urigo/accounter-fullstack/commit/53c880d21e0cc49333e725a57659bdcbb5bf1232),
  [`b72c486`](https://github.com/Urigo/accounter-fullstack/commit/b72c48695f7f2f1a3e99077da1a362ab5f389f23),
  [`bd7a74b`](https://github.com/Urigo/accounter-fullstack/commit/bd7a74b173994b6449d250e4868509a1243e5af6),
  [`6c797c6`](https://github.com/Urigo/accounter-fullstack/commit/6c797c6f885ee1d45395a76089f92a95483d5d3a),
  [`1069779`](https://github.com/Urigo/accounter-fullstack/commit/1069779e986bbdb9f5d1ef8c1f25ccd66e2b1691),
  [`dc6fae4`](https://github.com/Urigo/accounter-fullstack/commit/dc6fae4ae197f8ec12e426bb773cfb88fa111a46),
  [`2bab7e1`](https://github.com/Urigo/accounter-fullstack/commit/2bab7e1529ef7ee313f928f58772aefe200a16ee),
  [`138acaa`](https://github.com/Urigo/accounter-fullstack/commit/138acaa9014546f9fffa30386fa956340f92df61),
  [`53c880d`](https://github.com/Urigo/accounter-fullstack/commit/53c880d21e0cc49333e725a57659bdcbb5bf1232),
  [`b72c486`](https://github.com/Urigo/accounter-fullstack/commit/b72c48695f7f2f1a3e99077da1a362ab5f389f23),
  [`bd7a74b`](https://github.com/Urigo/accounter-fullstack/commit/bd7a74b173994b6449d250e4868509a1243e5af6),
  [`6c797c6`](https://github.com/Urigo/accounter-fullstack/commit/6c797c6f885ee1d45395a76089f92a95483d5d3a),
  [`0c6ac6c`](https://github.com/Urigo/accounter-fullstack/commit/0c6ac6c0fd8d7afe96ce26260a514ccb682e621b),
  [`0c6ac6c`](https://github.com/Urigo/accounter-fullstack/commit/0c6ac6c0fd8d7afe96ce26260a514ccb682e621b),
  [`88207b1`](https://github.com/Urigo/accounter-fullstack/commit/88207b1f3fbafbd67b67fe8edca6a576d42e25bd),
  [`1be8c87`](https://github.com/Urigo/accounter-fullstack/commit/1be8c87be477204ddfc57c38d1ab8cfc66cea1a9),
  [`9915dd2`](https://github.com/Urigo/accounter-fullstack/commit/9915dd2c0f7f78103320bc99dabd2de2384bbfbc),
  [`408b287`](https://github.com/Urigo/accounter-fullstack/commit/408b287588f1753776cd98755383fc269d7410fb)]:
  - @accounter/green-invoice-graphql@0.8.0
  - @accounter/pcn874-generator@0.6.1
  - @accounter/shaam6111-generator@0.1.2
  - @accounter/shaam-uniform-format-generator@0.2.0

## 0.0.5

### Patch Changes

- [#1754](https://github.com/Urigo/accounter-fullstack/pull/1754)
  [`2711ade`](https://github.com/Urigo/accounter-fullstack/commit/2711ade6c369a6c0fa858f0f3047776f5979ae68)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`ai@4.3.5` ↗︎](https://www.npmjs.com/package/ai/v/4.3.5) (from `4.3.4`, in
    `dependencies`)
  - Updated dependency [`dotenv@16.5.0` ↗︎](https://www.npmjs.com/package/dotenv/v/16.5.0) (from
    `16.4.7`, in `dependencies`)

- [#1994](https://github.com/Urigo/accounter-fullstack/pull/1994)
  [`c73af73`](https://github.com/Urigo/accounter-fullstack/commit/c73af737d68cff22b560b615a5bd48296aa8b653)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.4` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.4) (from
    `1.2.2`, in `dependencies`)
  - Updated dependency [`ai@4.2.10` ↗︎](https://www.npmjs.com/package/ai/v/4.2.10) (from `4.2.8`, in
    `dependencies`)

- [#2007](https://github.com/Urigo/accounter-fullstack/pull/2007)
  [`c1c42bf`](https://github.com/Urigo/accounter-fullstack/commit/c1c42bf430e7bc1030c9432b0417b2310b9f2412)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.5` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.5) (from
    `1.2.4`, in `dependencies`)

- [#2020](https://github.com/Urigo/accounter-fullstack/pull/2020)
  [`b242f4c`](https://github.com/Urigo/accounter-fullstack/commit/b242f4cfccadcc6dae83c7c6055ba8795ce4c770)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.6` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.6) (from
    `1.2.5`, in `dependencies`)

- [#2021](https://github.com/Urigo/accounter-fullstack/pull/2021)
  [`026df05`](https://github.com/Urigo/accounter-fullstack/commit/026df059d7ccb8ef67602106b01d5020e936b418)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.6` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.6) (from
    `1.2.5`, in `dependencies`)

- [#2022](https://github.com/Urigo/accounter-fullstack/pull/2022)
  [`9b2e24e`](https://github.com/Urigo/accounter-fullstack/commit/9b2e24ec470a6ab3b377313a2ec6be5771bf6145)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.3.2` ↗︎](https://www.npmjs.com/package/ai/v/4.3.2) (from `4.2.10`, in
    `dependencies`)

- [#2028](https://github.com/Urigo/accounter-fullstack/pull/2028)
  [`ed1758c`](https://github.com/Urigo/accounter-fullstack/commit/ed1758ccebf849fde17a4c6e208a6e76913aea2c)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`ai@4.3.2` ↗︎](https://www.npmjs.com/package/ai/v/4.3.2) (from `4.2.10`, in
    `dependencies`)

- [#2029](https://github.com/Urigo/accounter-fullstack/pull/2029)
  [`bd3a3c6`](https://github.com/Urigo/accounter-fullstack/commit/bd3a3c62d877f662485cd5dfe7b3b1460ede0dda)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.7` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.7) (from
    `1.2.6`, in `dependencies`)
  - Updated dependency [`ai@4.3.3` ↗︎](https://www.npmjs.com/package/ai/v/4.3.3) (from `4.3.2`, in
    `dependencies`)

- [#2032](https://github.com/Urigo/accounter-fullstack/pull/2032)
  [`2b60daa`](https://github.com/Urigo/accounter-fullstack/commit/2b60daa5678f94c9710372172601db82340be2ff)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.8` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.8) (from
    `1.2.7`, in `dependencies`)
  - Updated dependency [`ai@4.3.4` ↗︎](https://www.npmjs.com/package/ai/v/4.3.4) (from `4.3.3`, in
    `dependencies`)

- [#2033](https://github.com/Urigo/accounter-fullstack/pull/2033)
  [`c8b8ee9`](https://github.com/Urigo/accounter-fullstack/commit/c8b8ee9422916435881db92e50fccf8e8f9c9fa8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.9` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.9) (from
    `1.2.8`, in `dependencies`)

- [#2034](https://github.com/Urigo/accounter-fullstack/pull/2034)
  [`6b46090`](https://github.com/Urigo/accounter-fullstack/commit/6b460905177148b06a485c6bc0e2a470562b5c4b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.13.3` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.13.3)
    (from `3.13.2`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.13.3` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.13.3) (from `5.13.2`,
    in `dependencies`)

- [#2044](https://github.com/Urigo/accounter-fullstack/pull/2044)
  [`8fd3d43`](https://github.com/Urigo/accounter-fullstack/commit/8fd3d431858e40690970bdaed6d2fef158933f02)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv@16.5.0` ↗︎](https://www.npmjs.com/package/dotenv/v/16.5.0) (from
    `16.4.7`, in `dependencies`)

- [#2045](https://github.com/Urigo/accounter-fullstack/pull/2045)
  [`21d5e4d`](https://github.com/Urigo/accounter-fullstack/commit/21d5e4d3fffbbcaaa1975bb748ca46d18b37bf1f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.3.5` ↗︎](https://www.npmjs.com/package/ai/v/4.3.5) (from `4.3.4`, in
    `dependencies`)

- [#2050](https://github.com/Urigo/accounter-fullstack/pull/2050)
  [`68ca1e1`](https://github.com/Urigo/accounter-fullstack/commit/68ca1e1c29187b2c29f5699113927ba55be61739)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.10` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.10) (from
    `1.2.9`, in `dependencies`)
  - Updated dependency
    [`@whatwg-node/fetch@0.10.6` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.6) (from
    `0.10.5`, in `dependencies`)
  - Updated dependency [`ai@4.3.6` ↗︎](https://www.npmjs.com/package/ai/v/4.3.6) (from `4.3.5`, in
    `dependencies`)

- [#2056](https://github.com/Urigo/accounter-fullstack/pull/2056)
  [`67166ad`](https://github.com/Urigo/accounter-fullstack/commit/67166addecc6d768cc1507cd1d1f2d810f8cb78c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.13.4` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.13.4)
    (from `3.13.3`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.13.4` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.13.4) (from `5.13.3`,
    in `dependencies`)

- [#2058](https://github.com/Urigo/accounter-fullstack/pull/2058)
  [`931c554`](https://github.com/Urigo/accounter-fullstack/commit/931c5547459b0e92b58c6fc0b0f8897d077e9f1a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.3.7` ↗︎](https://www.npmjs.com/package/ai/v/4.3.7) (from `4.3.6`, in
    `dependencies`)

- [#2060](https://github.com/Urigo/accounter-fullstack/pull/2060)
  [`4efa957`](https://github.com/Urigo/accounter-fullstack/commit/4efa9571e0bdb634ba77156a5c353656b814a595)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.3.8` ↗︎](https://www.npmjs.com/package/ai/v/4.3.8) (from `4.3.7`, in
    `dependencies`)

- [#2067](https://github.com/Urigo/accounter-fullstack/pull/2067)
  [`c96f3b0`](https://github.com/Urigo/accounter-fullstack/commit/c96f3b0f71d75ecb02d67b262c5b31070cef08f9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.3.9` ↗︎](https://www.npmjs.com/package/ai/v/4.3.9) (from `4.3.8`, in
    `dependencies`)

- [#2074](https://github.com/Urigo/accounter-fullstack/pull/2074)
  [`e73947f`](https://github.com/Urigo/accounter-fullstack/commit/e73947f075b8e175011a98a4cb27834ad6cb3b4d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.15.5` ↗︎](https://www.npmjs.com/package/pg/v/8.15.5) (from `8.14.1`, in
    `dependencies`)

- [#2083](https://github.com/Urigo/accounter-fullstack/pull/2083)
  [`82c17d6`](https://github.com/Urigo/accounter-fullstack/commit/82c17d615205dd460ba5453b18d23ca2c4800303)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`graphql-scalars@1.24.2` ↗︎](https://www.npmjs.com/package/graphql-scalars/v/1.24.2) (to
    `dependencies`)
  - Added dependency [`zod@3.24.3` ↗︎](https://www.npmjs.com/package/zod/v/3.24.3) (to
    `dependencies`)

- [#2085](https://github.com/Urigo/accounter-fullstack/pull/2085)
  [`0f04fe9`](https://github.com/Urigo/accounter-fullstack/commit/0f04fe915f70c54401cb530ee58e439b6cb29b00)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.3.13` ↗︎](https://www.npmjs.com/package/ai/v/4.3.13) (from `4.3.9`, in
    `dependencies`)
  - Updated dependency [`pg@8.15.6` ↗︎](https://www.npmjs.com/package/pg/v/8.15.6) (from `8.15.5`, in
    `dependencies`)
  - Updated dependency [`zod@3.24.4` ↗︎](https://www.npmjs.com/package/zod/v/3.24.4) (from `3.24.3`,
    in `dependencies`)

- [#2086](https://github.com/Urigo/accounter-fullstack/pull/2086)
  [`5308911`](https://github.com/Urigo/accounter-fullstack/commit/530891185ab33f53299fa7fc8c623104e1b1dc94)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`graphql@16.11.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.11.0) (from
    `16.10.0`, in `dependencies`)

- [#2087](https://github.com/Urigo/accounter-fullstack/pull/2087)
  [`5ecc50d`](https://github.com/Urigo/accounter-fullstack/commit/5ecc50d3d20efb3f03db59b906c9032097add473)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.6.1` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.6.1)
    (from `2.6.0`, in `dependencies`)

- [#2100](https://github.com/Urigo/accounter-fullstack/pull/2100)
  [`8af4bdb`](https://github.com/Urigo/accounter-fullstack/commit/8af4bdb8abc2ae36c8c3e2e3a75a201f9071c8d1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.11` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.11) (from
    `1.2.10`, in `dependencies`)
  - Updated dependency
    [`@whatwg-node/fetch@0.10.7` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.7) (from
    `0.10.6`, in `dependencies`)
  - Updated dependency [`ai@4.3.15` ↗︎](https://www.npmjs.com/package/ai/v/4.3.15) (from `4.3.13`, in
    `dependencies`)

- [#2110](https://github.com/Urigo/accounter-fullstack/pull/2110)
  [`d5c808b`](https://github.com/Urigo/accounter-fullstack/commit/d5c808b50af4fc8089e25ec9f3696c22a3d9aa3e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`bcrypt@6.0.0` ↗︎](https://www.npmjs.com/package/bcrypt/v/6.0.0) (from
    `5.1.1`, in `dependencies`)

- [#2116](https://github.com/Urigo/accounter-fullstack/pull/2116)
  [`465aa1b`](https://github.com/Urigo/accounter-fullstack/commit/465aa1bea5442b00f8d8beaf40a37eee099b0960)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.16.0` ↗︎](https://www.npmjs.com/package/pg/v/8.16.0) (from `8.15.6`, in
    `dependencies`)

- [#2124](https://github.com/Urigo/accounter-fullstack/pull/2124)
  [`0d30d14`](https://github.com/Urigo/accounter-fullstack/commit/0d30d14501128d73ae7a571f66bc231a3254b8f7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.42.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.42.0) (from
    `0.41.1`, in `dependencies`)

- [#2126](https://github.com/Urigo/accounter-fullstack/pull/2126)
  [`f406046`](https://github.com/Urigo/accounter-fullstack/commit/f4060469ee9b30241ec7f7a4f0da5ad39abd4b7d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.3.16` ↗︎](https://www.npmjs.com/package/ai/v/4.3.16) (from `4.3.15`, in
    `dependencies`)

- [#2145](https://github.com/Urigo/accounter-fullstack/pull/2145)
  [`bfede15`](https://github.com/Urigo/accounter-fullstack/commit/bfede15da25cfcdca96a4242b5c5b9b1d08e0b28)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.1` ↗︎](https://www.npmjs.com/package/zod/v/3.25.1) (from `3.24.4`,
    in `dependencies`)

- [#2147](https://github.com/Urigo/accounter-fullstack/pull/2147)
  [`6cd6686`](https://github.com/Urigo/accounter-fullstack/commit/6cd66863456b6231a374b8f61798707bea11b213)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.3` ↗︎](https://www.npmjs.com/package/zod/v/3.25.3) (from `3.25.1`,
    in `dependencies`)

- [#2148](https://github.com/Urigo/accounter-fullstack/pull/2148)
  [`d20b48b`](https://github.com/Urigo/accounter-fullstack/commit/d20b48bf5dd25432f6db37c1807c4988d6ff5c09)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.6` ↗︎](https://www.npmjs.com/package/zod/v/3.25.6) (from `3.25.3`,
    in `dependencies`)

- [#2150](https://github.com/Urigo/accounter-fullstack/pull/2150)
  [`33a25c2`](https://github.com/Urigo/accounter-fullstack/commit/33a25c2d4c0e6231eff0a650ae79bdc1f502b125)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.7` ↗︎](https://www.npmjs.com/package/zod/v/3.25.7) (from `3.25.6`,
    in `dependencies`)

- [#2152](https://github.com/Urigo/accounter-fullstack/pull/2152)
  [`09e9153`](https://github.com/Urigo/accounter-fullstack/commit/09e91531ba51f96bc32292f4594d499fc296abd2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.10.8` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.8) (from
    `0.10.7`, in `dependencies`)

- [#2153](https://github.com/Urigo/accounter-fullstack/pull/2153)
  [`0d2879c`](https://github.com/Urigo/accounter-fullstack/commit/0d2879c2afa447b31d60f01a98290ad2adb31196)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.10.8` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.8) (from
    `0.10.7`, in `dependencies`)

- [#2155](https://github.com/Urigo/accounter-fullstack/pull/2155)
  [`6718088`](https://github.com/Urigo/accounter-fullstack/commit/6718088b64c7d187d1934a7fc2a72f7fb08439b2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.14` ↗︎](https://www.npmjs.com/package/zod/v/3.25.14) (from
    `3.25.7`, in `dependencies`)

- [#2159](https://github.com/Urigo/accounter-fullstack/pull/2159)
  [`f850fb6`](https://github.com/Urigo/accounter-fullstack/commit/f850fb62ba36ed46344b937e790a8cccb80e9f7d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.12` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.12) (from
    `1.2.11`, in `dependencies`)
  - Updated dependency
    [`@graphql-hive/yoga@0.42.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.42.1) (from
    `0.42.0`, in `dependencies`)
  - Updated dependency [`zod@3.25.28` ↗︎](https://www.npmjs.com/package/zod/v/3.25.28) (from
    `3.25.14`, in `dependencies`)

- [#2160](https://github.com/Urigo/accounter-fullstack/pull/2160)
  [`433c1b8`](https://github.com/Urigo/accounter-fullstack/commit/433c1b8c272980f9ba3fa1f39ef731d642ae80c1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`zod@3.25.49` ↗︎](https://www.npmjs.com/package/zod/v/3.25.49) (from
    `3.25.30`, in `dependencies`)
  - Added dependency
    [`@accounter/shaam6111-generator@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/shaam6111-generator/v/workspace:^)
    (to `dependencies`)

- [#2162](https://github.com/Urigo/accounter-fullstack/pull/2162)
  [`5a5cb06`](https://github.com/Urigo/accounter-fullstack/commit/5a5cb067aacc338cd36bd5fc8177a640c49211fa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.13.5` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.13.5)
    (from `3.13.4`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.13.5` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.13.5) (from `5.13.4`,
    in `dependencies`)

- [#2172](https://github.com/Urigo/accounter-fullstack/pull/2172)
  [`c8dab86`](https://github.com/Urigo/accounter-fullstack/commit/c8dab8625d35d7aad836bd3bf5227fbbf1e7cc77)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.30` ↗︎](https://www.npmjs.com/package/zod/v/3.25.30) (from
    `3.25.28`, in `dependencies`)

- [#2176](https://github.com/Urigo/accounter-fullstack/pull/2176)
  [`4226408`](https://github.com/Urigo/accounter-fullstack/commit/422640856fdc0735e100b04777769f82c6a9f1b9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.49` ↗︎](https://www.npmjs.com/package/zod/v/3.25.49) (from
    `3.25.30`, in `dependencies`)

- [#2186](https://github.com/Urigo/accounter-fullstack/pull/2186)
  [`4797e93`](https://github.com/Urigo/accounter-fullstack/commit/4797e9366fae9393252dfdcf68b862f0991a8761)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.56` ↗︎](https://www.npmjs.com/package/zod/v/3.25.56) (from
    `3.25.49`, in `dependencies`)

- [#2205](https://github.com/Urigo/accounter-fullstack/pull/2205)
  [`e0443e7`](https://github.com/Urigo/accounter-fullstack/commit/e0443e71948a3bb3284b6bf2abbfadd7ba96f438)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.57` ↗︎](https://www.npmjs.com/package/zod/v/3.25.57) (from
    `3.25.56`, in `dependencies`)

- [#2211](https://github.com/Urigo/accounter-fullstack/pull/2211)
  [`901784d`](https://github.com/Urigo/accounter-fullstack/commit/901784d6f3d128d8624207eee45dd69e6e7308c5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.63` ↗︎](https://www.npmjs.com/package/zod/v/3.25.63) (from
    `3.25.57`, in `dependencies`)

- [#2218](https://github.com/Urigo/accounter-fullstack/pull/2218)
  [`2325c46`](https://github.com/Urigo/accounter-fullstack/commit/2325c467ab09cd9414f4dcf82a0646847d2dc974)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.67` ↗︎](https://www.npmjs.com/package/zod/v/3.25.67) (from
    `3.25.63`, in `dependencies`)

- [#2221](https://github.com/Urigo/accounter-fullstack/pull/2221)
  [`2f00b0e`](https://github.com/Urigo/accounter-fullstack/commit/2f00b0e9ec1e8cb35bdeb412ca5aef996c5b0bf1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.7.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.7.0)
    (from `2.6.1`, in `dependencies`)

- [#2222](https://github.com/Urigo/accounter-fullstack/pull/2222)
  [`0edd716`](https://github.com/Urigo/accounter-fullstack/commit/0edd71632c36a652b438fd8839b68491668ed365)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.16.1` ↗︎](https://www.npmjs.com/package/pg/v/8.16.1) (from `8.16.0`, in
    `dependencies`)

- [#2226](https://github.com/Urigo/accounter-fullstack/pull/2226)
  [`598b22e`](https://github.com/Urigo/accounter-fullstack/commit/598b22ec84ba2f02998ba03a1544d96d879d1a7b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@10.0.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/10.0.0)
    (from `9.1.3`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@8.0.0` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/8.0.0)
    (from `7.1.3`, in `dependencies`)

- [#2232](https://github.com/Urigo/accounter-fullstack/pull/2232)
  [`e69a0f8`](https://github.com/Urigo/accounter-fullstack/commit/e69a0f8fd2003bf6b834d3ca0830974110a23c8e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.16.2` ↗︎](https://www.npmjs.com/package/pg/v/8.16.2) (from `8.16.1`, in
    `dependencies`)

- [#2241](https://github.com/Urigo/accounter-fullstack/pull/2241)
  [`a4dac49`](https://github.com/Urigo/accounter-fullstack/commit/a4dac49aad13c3558b4cc01d9e7390a5bc76bd02)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv@16.6.1` ↗︎](https://www.npmjs.com/package/dotenv/v/16.6.1) (from
    `16.5.0`, in `dependencies`)

- [#2246](https://github.com/Urigo/accounter-fullstack/pull/2246)
  [`12a8f20`](https://github.com/Urigo/accounter-fullstack/commit/12a8f205c1081a4f540bf14072ded447fbf619b0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.16.3` ↗︎](https://www.npmjs.com/package/pg/v/8.16.3) (from `8.16.2`, in
    `dependencies`)

- [#2250](https://github.com/Urigo/accounter-fullstack/pull/2250)
  [`0d33be9`](https://github.com/Urigo/accounter-fullstack/commit/0d33be90e08269204a63fc190887b678c94f9f96)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Support JPY currency

- [#2160](https://github.com/Urigo/accounter-fullstack/pull/2160)
  [`433c1b8`](https://github.com/Urigo/accounter-fullstack/commit/433c1b8c272980f9ba3fa1f39ef731d642ae80c1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Features**
  - Introduced a comprehensive Shaam6111 financial report with multi-tab views for header, profit
    and loss, tax adjustment, and balance sheet data.
  - Added a new route and sidebar link for accessing the Shaam6111 report.
  - Implemented filter options for selecting business, year, and reference year within the report
    interface.
  - **Improvements**
    - Enhanced forms and queries to support IRS codes for business and tax category data.
    - Updated UI components for more precise type handling.
    - Improved report data fetching with parallel loading of ledger records and financial entities.
    - Added detailed GraphQL schema definitions and resolvers for Shaam6111 reports.
    - Integrated new helper functions for generating Shaam6111 report data.
    - Refactored cumulative calculation logic for research and development expenses in tax reports.
    - Centralized and streamlined validation formulas for profit and loss and balance sheet
      summaries.
  - **Bug Fixes**
    - Adjusted tax adjustment summary validation logic and updated corresponding tests.
  - **Documentation**
    - Added detailed GraphQL schema definitions for Shaam6111 reports.
  - **Tests**
    - Updated and expanded test cases for tax adjustment and header validation.
  - **Chores**
    - Refined internal configuration and export orders for improved maintainability.
    - Added new dependency for Shaam6111 report generation.

- [#2139](https://github.com/Urigo/accounter-fullstack/pull/2139)
  [`305c659`](https://github.com/Urigo/accounter-fullstack/commit/305c659b83bb4466964489979b52c51addc5f7c7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Introduce optional document attribute -
  `exchangeRateOverride`, for cases of foreign amount documents which also notes the local amount
  value and exchange rate

- [#2158](https://github.com/Urigo/accounter-fullstack/pull/2158)
  [`8d128a2`](https://github.com/Urigo/accounter-fullstack/commit/8d128a2159e2ea912cf02229ea72d075b3bca2ae)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Extend sort codes schema: add fetch by key,
  insert and update capabilities. Create sort codes screen.

- [#2197](https://github.com/Urigo/accounter-fullstack/pull/2197)
  [`32fca0c`](https://github.com/Urigo/accounter-fullstack/commit/32fca0c2bab986358390f14389c8441c7d6fe2be)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Features**
  - Added support for an optional "taxExcluded" field when creating tax categories, allowing users
    to specify whether a tax category is tax-excluded.
  - **Bug Fixes**
    - Corrected parameter naming to ensure proper handling of the "taxExcluded" value during tax
      category creation.

- [#2146](https://github.com/Urigo/accounter-fullstack/pull/2146)
  [`f5d5cd4`](https://github.com/Urigo/accounter-fullstack/commit/f5d5cd44548a4c7f2d750005e99b98547dd3d1b6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - New business attribute: PCN874 record type
  override (to force the generator to create a specific type of PCN874 entry)

- [#2169](https://github.com/Urigo/accounter-fullstack/pull/2169)
  [`83d19e2`](https://github.com/Urigo/accounter-fullstack/commit/83d19e21a7bd9146de2886627515affceb4abe69)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Features**
  - Added support for associating multiple IRS codes with sort codes, tax categories, and financial
    entities.
  - Introduced a new IRS codes input component allowing users to add, edit, and validate multiple
    IRS codes in forms.
  - Forms now dynamically update IRS codes based on sort code selection.
  - **Improvements**
    - Enhanced UI feedback by visually marking modified (dirty) fields in forms, except during
      insert mode.
    - Updated tables and detail views to display multiple IRS codes where applicable.
  - **Bug Fixes**
    - Ensured IRS code validation enforces uniqueness and valid ranges for all entries.
  - **Database Migration**
    - Migrated database columns to support arrays of IRS codes, preserving existing data.
  - **API Changes**
    - Updated GraphQL schema and API endpoints to handle arrays of IRS codes instead of single
      values.

- [#2143](https://github.com/Urigo/accounter-fullstack/pull/2143)
  [`cd22658`](https://github.com/Urigo/accounter-fullstack/commit/cd226583c0765388fe713b90261267119fc3e3b4)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix ledger generation for edge case:
  cross-year, VAT-included, foreign-currency. Corrected VAT payment entries to ensure credit amounts
  are accurately reflected.

- [#2203](https://github.com/Urigo/accounter-fullstack/pull/2203)
  [`ad8b87c`](https://github.com/Urigo/accounter-fullstack/commit/ad8b87c7033dd29042db6bc600cda6cb0566811d)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Features**
  - Simplified IRS code handling throughout the app: IRS codes are now managed as a single value
    instead of an array in all relevant forms, tables, and modals.
  - **Bug Fixes**
    - Updated number input fields to only accept whole numbers (no decimals) where applicable.
  - **Refactor**
    - Unified IRS code fields and logic across the user interface for consistency.
    - Updated all related queries, mutations, and schema fields to use singular IRS code values.
  - **Database Migration**
    - Migrated existing IRS code data from arrays to single-value columns for improved data
      consistency.

- Updated dependencies
  [[`7d70618`](https://github.com/Urigo/accounter-fullstack/commit/7d706185e337c05efd2c8cbeb3b4b919522c5336),
  [`ed1758c`](https://github.com/Urigo/accounter-fullstack/commit/ed1758ccebf849fde17a4c6e208a6e76913aea2c),
  [`4efa957`](https://github.com/Urigo/accounter-fullstack/commit/4efa9571e0bdb634ba77156a5c353656b814a595),
  [`5308911`](https://github.com/Urigo/accounter-fullstack/commit/530891185ab33f53299fa7fc8c623104e1b1dc94),
  [`4797e93`](https://github.com/Urigo/accounter-fullstack/commit/4797e9366fae9393252dfdcf68b862f0991a8761),
  [`2325c46`](https://github.com/Urigo/accounter-fullstack/commit/2325c467ab09cd9414f4dcf82a0646847d2dc974),
  [`e69a0f8`](https://github.com/Urigo/accounter-fullstack/commit/e69a0f8fd2003bf6b834d3ca0830974110a23c8e),
  [`f0dc5d0`](https://github.com/Urigo/accounter-fullstack/commit/f0dc5d0083c522c3504a89ba494888d97494910a),
  [`0f04fe9`](https://github.com/Urigo/accounter-fullstack/commit/0f04fe915f70c54401cb530ee58e439b6cb29b00),
  [`bfede15`](https://github.com/Urigo/accounter-fullstack/commit/bfede15da25cfcdca96a4242b5c5b9b1d08e0b28),
  [`6cd6686`](https://github.com/Urigo/accounter-fullstack/commit/6cd66863456b6231a374b8f61798707bea11b213),
  [`d20b48b`](https://github.com/Urigo/accounter-fullstack/commit/d20b48bf5dd25432f6db37c1807c4988d6ff5c09),
  [`33a25c2`](https://github.com/Urigo/accounter-fullstack/commit/33a25c2d4c0e6231eff0a650ae79bdc1f502b125),
  [`6718088`](https://github.com/Urigo/accounter-fullstack/commit/6718088b64c7d187d1934a7fc2a72f7fb08439b2),
  [`f850fb6`](https://github.com/Urigo/accounter-fullstack/commit/f850fb62ba36ed46344b937e790a8cccb80e9f7d),
  [`433c1b8`](https://github.com/Urigo/accounter-fullstack/commit/433c1b8c272980f9ba3fa1f39ef731d642ae80c1),
  [`c8dab86`](https://github.com/Urigo/accounter-fullstack/commit/c8dab8625d35d7aad836bd3bf5227fbbf1e7cc77),
  [`4226408`](https://github.com/Urigo/accounter-fullstack/commit/422640856fdc0735e100b04777769f82c6a9f1b9),
  [`4797e93`](https://github.com/Urigo/accounter-fullstack/commit/4797e9366fae9393252dfdcf68b862f0991a8761),
  [`e0443e7`](https://github.com/Urigo/accounter-fullstack/commit/e0443e71948a3bb3284b6bf2abbfadd7ba96f438),
  [`901784d`](https://github.com/Urigo/accounter-fullstack/commit/901784d6f3d128d8624207eee45dd69e6e7308c5),
  [`2325c46`](https://github.com/Urigo/accounter-fullstack/commit/2325c467ab09cd9414f4dcf82a0646847d2dc974),
  [`bfede15`](https://github.com/Urigo/accounter-fullstack/commit/bfede15da25cfcdca96a4242b5c5b9b1d08e0b28),
  [`6cd6686`](https://github.com/Urigo/accounter-fullstack/commit/6cd66863456b6231a374b8f61798707bea11b213),
  [`d20b48b`](https://github.com/Urigo/accounter-fullstack/commit/d20b48bf5dd25432f6db37c1807c4988d6ff5c09),
  [`33a25c2`](https://github.com/Urigo/accounter-fullstack/commit/33a25c2d4c0e6231eff0a650ae79bdc1f502b125),
  [`6718088`](https://github.com/Urigo/accounter-fullstack/commit/6718088b64c7d187d1934a7fc2a72f7fb08439b2),
  [`f850fb6`](https://github.com/Urigo/accounter-fullstack/commit/f850fb62ba36ed46344b937e790a8cccb80e9f7d),
  [`433c1b8`](https://github.com/Urigo/accounter-fullstack/commit/433c1b8c272980f9ba3fa1f39ef731d642ae80c1),
  [`c8dab86`](https://github.com/Urigo/accounter-fullstack/commit/c8dab8625d35d7aad836bd3bf5227fbbf1e7cc77),
  [`4226408`](https://github.com/Urigo/accounter-fullstack/commit/422640856fdc0735e100b04777769f82c6a9f1b9),
  [`4797e93`](https://github.com/Urigo/accounter-fullstack/commit/4797e9366fae9393252dfdcf68b862f0991a8761),
  [`e0443e7`](https://github.com/Urigo/accounter-fullstack/commit/e0443e71948a3bb3284b6bf2abbfadd7ba96f438),
  [`901784d`](https://github.com/Urigo/accounter-fullstack/commit/901784d6f3d128d8624207eee45dd69e6e7308c5),
  [`2325c46`](https://github.com/Urigo/accounter-fullstack/commit/2325c467ab09cd9414f4dcf82a0646847d2dc974),
  [`433c1b8`](https://github.com/Urigo/accounter-fullstack/commit/433c1b8c272980f9ba3fa1f39ef731d642ae80c1),
  [`f0dc5d0`](https://github.com/Urigo/accounter-fullstack/commit/f0dc5d0083c522c3504a89ba494888d97494910a),
  [`f5d5cd4`](https://github.com/Urigo/accounter-fullstack/commit/f5d5cd44548a4c7f2d750005e99b98547dd3d1b6)]:
  - @accounter/green-invoice-graphql@0.7.4
  - @accounter/pcn874-generator@0.6.0
  - @accounter/shaam6111-generator@0.1.1

## 0.0.4

### Patch Changes

- [#1535](https://github.com/Urigo/accounter-fullstack/pull/1535)
  [`6cb4e98`](https://github.com/Urigo/accounter-fullstack/commit/6cb4e98a6b1acac126a4f496ad4a08da2cc6c966)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv-cli@8.0.0` ↗︎](https://www.npmjs.com/package/dotenv-cli/v/8.0.0)
    (from `7.4.4`, in `dependencies`)

- [#1543](https://github.com/Urigo/accounter-fullstack/pull/1543)
  [`777920c`](https://github.com/Urigo/accounter-fullstack/commit/777920c6e076538e99fec4a20853529a968be26e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.8` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.8)
    (from `3.10.6`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.8` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.8) (from `5.10.6`,
    in `dependencies`)

- [#1564](https://github.com/Urigo/accounter-fullstack/pull/1564)
  [`b080d4c`](https://github.com/Urigo/accounter-fullstack/commit/b080d4c0e3553f8a7240a131db44d7f2bf8b3491)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.9` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.9)
    (from `3.10.8`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.9` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.9) (from `5.10.8`,
    in `dependencies`)

- [#1587](https://github.com/Urigo/accounter-fullstack/pull/1587)
  [`6d56b87`](https://github.com/Urigo/accounter-fullstack/commit/6d56b87180d569a263fc382b1614a0f27145a3ba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.10.3` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.3) (from
    `0.10.1`, in `dependencies`)

- [#1603](https://github.com/Urigo/accounter-fullstack/pull/1603)
  [`f2d556e`](https://github.com/Urigo/accounter-fullstack/commit/f2d556e1174c8e704e60a2ac36d1c117b675cc27)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.10` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.10)
    (from `3.10.9`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.10` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.10) (from `5.10.9`,
    in `dependencies`)

- [#1632](https://github.com/Urigo/accounter-fullstack/pull/1632)
  [`84afa0a`](https://github.com/Urigo/accounter-fullstack/commit/84afa0a41f08a819714f6ba04bca8e18fd9c5f07)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.11` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.11)
    (from `3.10.10`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.11` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.11) (from
    `5.10.10`, in `dependencies`)

- [#1674](https://github.com/Urigo/accounter-fullstack/pull/1674)
  [`b5fca56`](https://github.com/Urigo/accounter-fullstack/commit/b5fca56e69aff166b67a7d9ccaadac58207c613d)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.39.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.39.0) (from
    `^0.39.0`, in `dependencies`)
  - Added dependency
    [`@anthropic-ai/sdk@0.36.3` ↗︎](https://www.npmjs.com/package/@anthropic-ai/sdk/v/0.36.3) (to
    `dependencies`)

- [#1683](https://github.com/Urigo/accounter-fullstack/pull/1683)
  [`0ff1300`](https://github.com/Urigo/accounter-fullstack/commit/0ff13003f72c88bca26d2cba6eca52c64269c8da)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.39.4` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.39.4) (from
    `0.39.0`, in `dependencies`)

- [#1688](https://github.com/Urigo/accounter-fullstack/pull/1688)
  [`340ddb6`](https://github.com/Urigo/accounter-fullstack/commit/340ddb63a9728d41cabeddffc428e48d90db89c4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.11.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.11.0)
    (from `3.10.11`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.11.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.11.0) (from `5.10.11`,
    in `dependencies`)

- [#1700](https://github.com/Urigo/accounter-fullstack/pull/1700)
  [`5185005`](https://github.com/Urigo/accounter-fullstack/commit/5185005c5c7ddc711ebc93b1c6215ee3a59fe345)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`@pgtyped/cli@2.4.2` ↗︎](https://www.npmjs.com/package/@pgtyped/cli/v/2.4.2)
    (from `2.3.0`, in `dependencies`)

- [#1706](https://github.com/Urigo/accounter-fullstack/pull/1706)
  [`eaf31e9`](https://github.com/Urigo/accounter-fullstack/commit/eaf31e9cfe56ac1f2a954dc986148fcb38d1e63b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.13.3` ↗︎](https://www.npmjs.com/package/pg/v/8.13.3) (from `8.13.1`, in
    `dependencies`)

- [#1707](https://github.com/Urigo/accounter-fullstack/pull/1707)
  [`e2e424f`](https://github.com/Urigo/accounter-fullstack/commit/e2e424fe7b82b0319bdf65312ead7d1bd85cd256)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.40.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.40.1) (from
    `0.39.4`, in `dependencies`)

- [#1751](https://github.com/Urigo/accounter-fullstack/pull/1751)
  [`b3f9a2e`](https://github.com/Urigo/accounter-fullstack/commit/b3f9a2ecaa4f5ec81fad5566902ff57963c98676)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.12.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.12.0)
    (from `3.11.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.12.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.12.0) (from `5.11.0`,
    in `dependencies`)

- [#1757](https://github.com/Urigo/accounter-fullstack/pull/1757)
  [`ddae74a`](https://github.com/Urigo/accounter-fullstack/commit/ddae74ac7f9911fb6b6ad2bdadb934973fcec7a9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.9` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.9) (from
    `1.1.8`, in `dependencies`)
  - Updated dependency [`ai@4.1.42` ↗︎](https://www.npmjs.com/package/ai/v/4.1.42) (from `4.1.41`, in
    `dependencies`)

- [#1762](https://github.com/Urigo/accounter-fullstack/pull/1762)
  [`f71389a`](https://github.com/Urigo/accounter-fullstack/commit/f71389a90c6912af2ae9feea4a0c2ae1139f5725)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`graphql-modules@3.0.0` ↗︎](https://www.npmjs.com/package/graphql-modules/v/3.0.0) (from
    `2.4.0`, in `dependencies`)

- [#1767](https://github.com/Urigo/accounter-fullstack/pull/1767)
  [`44e9a17`](https://github.com/Urigo/accounter-fullstack/commit/44e9a1761305e199b686b3d04ba8b038985a9fc6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.1.44` ↗︎](https://www.npmjs.com/package/ai/v/4.1.44) (from `4.1.42`, in
    `dependencies`)

- [#1769](https://github.com/Urigo/accounter-fullstack/pull/1769)
  [`bbffb29`](https://github.com/Urigo/accounter-fullstack/commit/bbffb290d8419f717644fe69121d7dadeb26e71a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@9.0.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/9.0.0)
    (from `8.0.1`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@7.0.1` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/7.0.1)
    (from `6.0.0`, in `dependencies`)

- [#1774](https://github.com/Urigo/accounter-fullstack/pull/1774)
  [`c4b8fc0`](https://github.com/Urigo/accounter-fullstack/commit/c4b8fc022f3f81de3ced338d6d26271f414091e6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.1.45` ↗︎](https://www.npmjs.com/package/ai/v/4.1.45) (from `4.1.44`, in
    `dependencies`)

- [#1778](https://github.com/Urigo/accounter-fullstack/pull/1778)
  [`8c48509`](https://github.com/Urigo/accounter-fullstack/commit/8c48509db682ef4f928966abd98c2e01f0ce14c9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.10.4` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.4) (from
    `0.10.3`, in `dependencies`)

- [#1786](https://github.com/Urigo/accounter-fullstack/pull/1786)
  [`59c0b6c`](https://github.com/Urigo/accounter-fullstack/commit/59c0b6cc3dd29921af7de0f601c791bbdb630148)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.10.5` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.5) (from
    `0.10.4`, in `dependencies`)

- [#1790](https://github.com/Urigo/accounter-fullstack/pull/1790)
  [`56a0d24`](https://github.com/Urigo/accounter-fullstack/commit/56a0d243c46ec3bf22f31c5b2ef8276e4a79ced5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@9.0.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/9.0.0)
    (from `8.0.1`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@7.0.1` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/7.0.1)
    (from `6.0.0`, in `dependencies`)
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.12.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.12.1)
    (from `3.12.0`, in `dependencies`)
  - Updated dependency
    [`@whatwg-node/fetch@0.10.5` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.5) (from
    `0.10.4`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.12.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.12.1) (from `5.12.0`,
    in `dependencies`)

- [#1792](https://github.com/Urigo/accounter-fullstack/pull/1792)
  [`3119fcb`](https://github.com/Urigo/accounter-fullstack/commit/3119fcbbf5a10dc80574224af1cfe037e2149c1b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@9.0.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/9.0.0)
    (from `8.0.1`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@7.0.1` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/7.0.1)
    (from `6.0.0`, in `dependencies`)

- [#1793](https://github.com/Urigo/accounter-fullstack/pull/1793)
  [`257b2c9`](https://github.com/Urigo/accounter-fullstack/commit/257b2c9c76d9972056a450f6ab3246cc40948dd0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.12.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.12.1)
    (from `3.12.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.12.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.12.1) (from `5.12.0`,
    in `dependencies`)

- [#1800](https://github.com/Urigo/accounter-fullstack/pull/1800)
  [`d3c17bc`](https://github.com/Urigo/accounter-fullstack/commit/d3c17bcfd5a8059f94c40ff52d55a304bfa6d2fa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.10` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.10) (from
    `1.1.9`, in `dependencies`)
  - Updated dependency [`ai@4.1.46` ↗︎](https://www.npmjs.com/package/ai/v/4.1.46) (from `4.1.45`, in
    `dependencies`)

- [#1804](https://github.com/Urigo/accounter-fullstack/pull/1804)
  [`eb46d7b`](https://github.com/Urigo/accounter-fullstack/commit/eb46d7b2bdf199b964bbad7bb5863da892298a02)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@accounter/green-invoice-graphql@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/green-invoice-graphql/v/workspace:^)
    (from `^0.7.2`, in `dependencies`)
  - Updated dependency
    [`@accounter/pcn874-generator@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/pcn874-generator/v/workspace:^)
    (from `^0.4.1`, in `dependencies`)

- [#1809](https://github.com/Urigo/accounter-fullstack/pull/1809)
  [`4365b57`](https://github.com/Urigo/accounter-fullstack/commit/4365b577e858f4c0525165c244a900b2aef5f5ca)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@9.0.1` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/9.0.1)
    (from `9.0.0`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@7.0.2` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/7.0.2)
    (from `7.0.1`, in `dependencies`)

- [#1815](https://github.com/Urigo/accounter-fullstack/pull/1815)
  [`a8deeab`](https://github.com/Urigo/accounter-fullstack/commit/a8deeabbec6d1078a04c078a9a2f7effbc19fd9f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.11` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.11) (from
    `1.1.10`, in `dependencies`)

- [#1820](https://github.com/Urigo/accounter-fullstack/pull/1820)
  [`d659fc0`](https://github.com/Urigo/accounter-fullstack/commit/d659fc07a610a078de6ac9df81efd17d1073a934)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`@pgtyped/cli@2.4.3` ↗︎](https://www.npmjs.com/package/@pgtyped/cli/v/2.4.3)
    (from `2.3.0`, in `dependencies`)
  - Updated dependency
    [`@pgtyped/runtime@2.4.2` ↗︎](https://www.npmjs.com/package/@pgtyped/runtime/v/2.4.2) (from
    `2.3.0`, in `dependencies`)

- [#1821](https://github.com/Urigo/accounter-fullstack/pull/1821)
  [`1f16f95`](https://github.com/Urigo/accounter-fullstack/commit/1f16f957188200967a4dc9328fc809ca6484c186)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.13` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.13) (from
    `1.1.11`, in `dependencies`)
  - Updated dependency [`ai@4.1.47` ↗︎](https://www.npmjs.com/package/ai/v/4.1.47) (from `4.1.46`, in
    `dependencies`)

- [#1832](https://github.com/Urigo/accounter-fullstack/pull/1832)
  [`9d3201e`](https://github.com/Urigo/accounter-fullstack/commit/9d3201ea99b48f8a6ecac0533bcedbeb2c07fac4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.13` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.13) (from
    `1.1.11`, in `dependencies`)
  - Updated dependency [`ai@4.1.47` ↗︎](https://www.npmjs.com/package/ai/v/4.1.47) (from `4.1.46`, in
    `dependencies`)

- [#1836](https://github.com/Urigo/accounter-fullstack/pull/1836)
  [`ccb912d`](https://github.com/Urigo/accounter-fullstack/commit/ccb912df13a3bb09764df993b20638fa79fbed7a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.12.2` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.12.2)
    (from `3.12.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.12.2` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.12.2) (from `5.12.1`,
    in `dependencies`)

- [#1838](https://github.com/Urigo/accounter-fullstack/pull/1838)
  [`1ae254a`](https://github.com/Urigo/accounter-fullstack/commit/1ae254abb99a09c523108b1b064f31d8acc1bf14)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.1.50` ↗︎](https://www.npmjs.com/package/ai/v/4.1.50) (from `4.1.47`, in
    `dependencies`)

- [#1854](https://github.com/Urigo/accounter-fullstack/pull/1854)
  [`99d60c1`](https://github.com/Urigo/accounter-fullstack/commit/99d60c1eff405242cdde69d52ac3e6c52b4799f7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@9.1.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/9.1.0)
    (from `9.0.1`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@7.1.0` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/7.1.0)
    (from `7.0.2`, in `dependencies`)

- [#1855](https://github.com/Urigo/accounter-fullstack/pull/1855)
  [`e2446b4`](https://github.com/Urigo/accounter-fullstack/commit/e2446b4a45d038ffeff7accfff6571e790bbce01)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.14` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.14) (from
    `1.1.13`, in `dependencies`)
  - Updated dependency [`ai@4.1.51` ↗︎](https://www.npmjs.com/package/ai/v/4.1.51) (from `4.1.50`, in
    `dependencies`)

- [#1856](https://github.com/Urigo/accounter-fullstack/pull/1856)
  [`92b833b`](https://github.com/Urigo/accounter-fullstack/commit/92b833b16436c49f2d11db42383669fac085bb1d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@9.1.1` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/9.1.1)
    (from `9.1.0`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@7.1.1` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/7.1.1)
    (from `7.1.0`, in `dependencies`)

- [#1857](https://github.com/Urigo/accounter-fullstack/pull/1857)
  [`f12418b`](https://github.com/Urigo/accounter-fullstack/commit/f12418b102e24b9f45f5431ad4d12e09d00a2d8d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.1.52` ↗︎](https://www.npmjs.com/package/ai/v/4.1.52) (from `4.1.51`, in
    `dependencies`)

- [#1859](https://github.com/Urigo/accounter-fullstack/pull/1859)
  [`5a66a5b`](https://github.com/Urigo/accounter-fullstack/commit/5a66a5b9b93dac30b1dc46321dfd44794a651468)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@9.1.3` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/9.1.3)
    (from `9.1.1`, in `dependencies`)
  - Updated dependency
    [`@envelop/graphql-modules@7.1.3` ↗︎](https://www.npmjs.com/package/@envelop/graphql-modules/v/7.1.3)
    (from `7.1.1`, in `dependencies`)
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.13.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.13.1)
    (from `3.13.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.13.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.13.1) (from `5.13.0`,
    in `dependencies`)

- [#1859](https://github.com/Urigo/accounter-fullstack/pull/1859)
  [`5a66a5b`](https://github.com/Urigo/accounter-fullstack/commit/5a66a5b9b93dac30b1dc46321dfd44794a651468)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.13.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.13.0)
    (from `3.12.2`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.13.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.13.0) (from `5.12.2`,
    in `dependencies`)

- [#1862](https://github.com/Urigo/accounter-fullstack/pull/1862)
  [`577cd81`](https://github.com/Urigo/accounter-fullstack/commit/577cd815e2b728823292502d90d144ffb965bb7d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.15` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.15) (from
    `1.1.14`, in `dependencies`)
  - Updated dependency [`ai@4.1.54` ↗︎](https://www.npmjs.com/package/ai/v/4.1.54) (from `4.1.52`, in
    `dependencies`)

- [#1880](https://github.com/Urigo/accounter-fullstack/pull/1880)
  [`66fa68f`](https://github.com/Urigo/accounter-fullstack/commit/66fa68f19e2c8a9376748020d828080854b93fb7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@0.41.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.41.0) (from
    `0.40.1`, in `dependencies`)

- [#1895](https://github.com/Urigo/accounter-fullstack/pull/1895)
  [`9ecdc1c`](https://github.com/Urigo/accounter-fullstack/commit/9ecdc1c25b7e97198287f97cc5c367e1b2cbd00b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.6.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.6.0)
    (from `2.5.1`, in `dependencies`)

- [#1902](https://github.com/Urigo/accounter-fullstack/pull/1902)
  [`d955810`](https://github.com/Urigo/accounter-fullstack/commit/d95581080d5cbc79b1511e9ea3561fe802ffa187)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.14.0` ↗︎](https://www.npmjs.com/package/pg/v/8.14.0) (from `8.13.3`, in
    `dependencies`)

- [#1905](https://github.com/Urigo/accounter-fullstack/pull/1905)
  [`8ad26e4`](https://github.com/Urigo/accounter-fullstack/commit/8ad26e444a7da929077a4da0b07b96e664e81bba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.16` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.16) (from
    `1.1.15`, in `dependencies`)
  - Updated dependency [`ai@4.1.58` ↗︎](https://www.npmjs.com/package/ai/v/4.1.58) (from `4.1.54`, in
    `dependencies`)

- [#1908](https://github.com/Urigo/accounter-fullstack/pull/1908)
  [`6728a51`](https://github.com/Urigo/accounter-fullstack/commit/6728a51d3d64053c4d4ec2fe12297e1f5fcd6c06)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.1.60` ↗︎](https://www.npmjs.com/package/ai/v/4.1.60) (from `4.1.58`, in
    `dependencies`)

- [#1910](https://github.com/Urigo/accounter-fullstack/pull/1910)
  [`3eae58f`](https://github.com/Urigo/accounter-fullstack/commit/3eae58ffffff0cc8a9324e1bc2bfd8a6601c74c0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.17` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.17) (from
    `1.1.16`, in `dependencies`)
  - Updated dependency [`ai@4.1.61` ↗︎](https://www.npmjs.com/package/ai/v/4.1.61) (from `4.1.60`, in
    `dependencies`)

- [#1911](https://github.com/Urigo/accounter-fullstack/pull/1911)
  [`7de124b`](https://github.com/Urigo/accounter-fullstack/commit/7de124b4003e3b2e8de60d2991f681a3f3e53462)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.17` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.17) (from
    `1.1.16`, in `dependencies`)
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.13.2` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.13.2)
    (from `3.13.1`, in `dependencies`)
  - Updated dependency [`ai@4.1.61` ↗︎](https://www.npmjs.com/package/ai/v/4.1.61) (from `4.1.60`, in
    `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.13.2` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.13.2) (from `5.13.1`,
    in `dependencies`)

- [#1927](https://github.com/Urigo/accounter-fullstack/pull/1927)
  [`ab15906`](https://github.com/Urigo/accounter-fullstack/commit/ab1590690b73a96725164703f8d1efdfb0dba3b7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.13.2` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.13.2)
    (from `3.13.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.13.2` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.13.2) (from `5.13.1`,
    in `dependencies`)

- [#1932](https://github.com/Urigo/accounter-fullstack/pull/1932)
  [`1ddff51`](https://github.com/Urigo/accounter-fullstack/commit/1ddff517562c26a0ed03064ac42411bc0c7edd08)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.18` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.18) (from
    `1.1.17`, in `dependencies`)
  - Updated dependency [`ai@4.1.63` ↗︎](https://www.npmjs.com/package/ai/v/4.1.63) (from `4.1.61`, in
    `dependencies`)
  - Updated dependency [`pg@8.14.1` ↗︎](https://www.npmjs.com/package/pg/v/8.14.1) (from `8.14.0`, in
    `dependencies`)

- [#1936](https://github.com/Urigo/accounter-fullstack/pull/1936)
  [`9c2fa34`](https://github.com/Urigo/accounter-fullstack/commit/9c2fa34e3497a643f82685b4880111a44fc83bb3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.19` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.19) (from
    `1.1.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-hive/yoga@0.41.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.41.1) (from
    `0.41.0`, in `dependencies`)
  - Updated dependency [`ai@4.1.66` ↗︎](https://www.npmjs.com/package/ai/v/4.1.66) (from `4.1.63`, in
    `dependencies`)

- [#1942](https://github.com/Urigo/accounter-fullstack/pull/1942)
  [`27430e4`](https://github.com/Urigo/accounter-fullstack/commit/27430e4216d4480e1422d7011b47f4cb144570e5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.1.19` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.1.19) (from
    `1.1.18`, in `dependencies`)
  - Updated dependency
    [`@graphql-hive/yoga@0.41.1` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.41.1) (from
    `0.41.0`, in `dependencies`)
  - Updated dependency [`ai@4.1.66` ↗︎](https://www.npmjs.com/package/ai/v/4.1.66) (from `4.1.63`, in
    `dependencies`)

- [#1946](https://github.com/Urigo/accounter-fullstack/pull/1946)
  [`771c7b7`](https://github.com/Urigo/accounter-fullstack/commit/771c7b7ef344097675af0cdd0ee6d8d4b392dc60)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.0` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.0) (from
    `1.1.19`, in `dependencies`)

- [#1947](https://github.com/Urigo/accounter-fullstack/pull/1947)
  [`ea0560d`](https://github.com/Urigo/accounter-fullstack/commit/ea0560d606723b27fe1b53166a75bab039c1c0db)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.2.5` ↗︎](https://www.npmjs.com/package/ai/v/4.2.5) (from `4.1.66`, in
    `dependencies`)

- [#1966](https://github.com/Urigo/accounter-fullstack/pull/1966)
  [`7c6679c`](https://github.com/Urigo/accounter-fullstack/commit/7c6679cd5843722a90abce00b1590dfa701a2689)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@ai-sdk/anthropic@1.2.2` ↗︎](https://www.npmjs.com/package/@ai-sdk/anthropic/v/1.2.2) (from
    `1.2.0`, in `dependencies`)
  - Updated dependency [`ai@4.2.6` ↗︎](https://www.npmjs.com/package/ai/v/4.2.6) (from `4.2.5`, in
    `dependencies`)

- [#1975](https://github.com/Urigo/accounter-fullstack/pull/1975)
  [`ae203c4`](https://github.com/Urigo/accounter-fullstack/commit/ae203c4fa23d172ec9a9ca95904838a39718964f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`ai@4.2.8` ↗︎](https://www.npmjs.com/package/ai/v/4.2.8) (from `4.2.6`, in
    `dependencies`)
- Updated dependencies
  [[`e5acaa1`](https://github.com/Urigo/accounter-fullstack/commit/e5acaa1fd5e4bc3027d308425a235ba55d93902f),
  [`6afccff`](https://github.com/Urigo/accounter-fullstack/commit/6afccfff0e669c7e57ba4b7faea13d5cb6995fec),
  [`3edcf26`](https://github.com/Urigo/accounter-fullstack/commit/3edcf268807300fe70dfe5a57f6241677768c496),
  [`745dfe6`](https://github.com/Urigo/accounter-fullstack/commit/745dfe6a644ed43c6a2bb02814bb08182edbd465),
  [`16d7c0a`](https://github.com/Urigo/accounter-fullstack/commit/16d7c0ab3965699cda4e9fa1b32838932d127622),
  [`6d56b87`](https://github.com/Urigo/accounter-fullstack/commit/6d56b87180d569a263fc382b1614a0f27145a3ba),
  [`c845a24`](https://github.com/Urigo/accounter-fullstack/commit/c845a24450cecedf40b9e32568a5008cd0d63da9),
  [`6c9a985`](https://github.com/Urigo/accounter-fullstack/commit/6c9a98525f1423b46f90b66baea71a0c8705df72),
  [`424065e`](https://github.com/Urigo/accounter-fullstack/commit/424065ea0311f8293b3b5f00d69b0fc561e47442),
  [`53d22fc`](https://github.com/Urigo/accounter-fullstack/commit/53d22fcaf5481a19c026a361931bd4df67d98f8f),
  [`eaf31e9`](https://github.com/Urigo/accounter-fullstack/commit/eaf31e9cfe56ac1f2a954dc986148fcb38d1e63b),
  [`ddae74a`](https://github.com/Urigo/accounter-fullstack/commit/ddae74ac7f9911fb6b6ad2bdadb934973fcec7a9),
  [`8c48509`](https://github.com/Urigo/accounter-fullstack/commit/8c48509db682ef4f928966abd98c2e01f0ce14c9),
  [`59c0b6c`](https://github.com/Urigo/accounter-fullstack/commit/59c0b6cc3dd29921af7de0f601c791bbdb630148),
  [`564e868`](https://github.com/Urigo/accounter-fullstack/commit/564e868011f732d63cc725dc55014940eda99a24),
  [`56a0d24`](https://github.com/Urigo/accounter-fullstack/commit/56a0d243c46ec3bf22f31c5b2ef8276e4a79ced5),
  [`3119fcb`](https://github.com/Urigo/accounter-fullstack/commit/3119fcbbf5a10dc80574224af1cfe037e2149c1b),
  [`79ef4e2`](https://github.com/Urigo/accounter-fullstack/commit/79ef4e2e2401562732be3eabf73571889bd7cd0f),
  [`5a66a5b`](https://github.com/Urigo/accounter-fullstack/commit/5a66a5b9b93dac30b1dc46321dfd44794a651468),
  [`fb3fc0a`](https://github.com/Urigo/accounter-fullstack/commit/fb3fc0a1b409c088561d1aa4197221c5559f5763),
  [`7c6679c`](https://github.com/Urigo/accounter-fullstack/commit/7c6679cd5843722a90abce00b1590dfa701a2689),
  [`f55bdcd`](https://github.com/Urigo/accounter-fullstack/commit/f55bdcddb5afb3a4c4c9bd230b70b195d55c1b00)]:
  - @accounter/green-invoice-graphql@0.7.3
  - @accounter/pcn874-generator@0.5.0

## 0.0.3

### Patch Changes

- [#1194](https://github.com/Urigo/accounter-fullstack/pull/1194)
  [`29bde12`](https://github.com/Urigo/accounter-fullstack/commit/29bde12f28b47ecbe7e3d699aa4cbcbb809dca62)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.1.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.1.0) (from
    `3.6.0`, in `dependencies`)

- [#1220](https://github.com/Urigo/accounter-fullstack/pull/1220)
  [`a4624cb`](https://github.com/Urigo/accounter-fullstack/commit/a4624cb4ea83055d3043a81a0bd860186efbfbab)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@accounter/green-invoice-graphql@^0.7.1` ↗︎](https://www.npmjs.com/package/@accounter/green-invoice-graphql/v/0.7.1)
    (from `^0.6.0`, in `dependencies`)

- [#1255](https://github.com/Urigo/accounter-fullstack/pull/1255)
  [`b1388db`](https://github.com/Urigo/accounter-fullstack/commit/b1388db7e1dde486f5f5a4c0155e954fefd323e8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.5.1` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.5.1)
    (from `2.5.0`, in `dependencies`)

- [#1287](https://github.com/Urigo/accounter-fullstack/pull/1287)
  [`2ef2c87`](https://github.com/Urigo/accounter-fullstack/commit/2ef2c8718974a6882e8867c87f314f0ad9d93700)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.9.22` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.9.22) (from
    `0.9.21`, in `dependencies`)

- [#1292](https://github.com/Urigo/accounter-fullstack/pull/1292)
  [`f454038`](https://github.com/Urigo/accounter-fullstack/commit/f45403846f1c394cc26001534961421544fc609a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.13.1` ↗︎](https://www.npmjs.com/package/pg/v/8.13.1) (from `8.13.0`, in
    `dependencies`)

- [#1293](https://github.com/Urigo/accounter-fullstack/pull/1293)
  [`2c1d87a`](https://github.com/Urigo/accounter-fullstack/commit/2c1d87a0725660625de072c56db2579804898318)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`graphql-modules@2.4.0` ↗︎](https://www.npmjs.com/package/graphql-modules/v/2.4.0) (from
    `2.3.0`, in `dependencies`)

- [#1309](https://github.com/Urigo/accounter-fullstack/pull/1309)
  [`72fb1aa`](https://github.com/Urigo/accounter-fullstack/commit/72fb1aa680c8bc0eb7248c342513884548009ef4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.8.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.8.0)
    (from `3.7.0`, in `dependencies`)
  - Updated dependency [`graphql-yoga@5.8.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.8.0)
    (from `5.7.0`, in `dependencies`)

- [#1312](https://github.com/Urigo/accounter-fullstack/pull/1312)
  [`0f6f813`](https://github.com/Urigo/accounter-fullstack/commit/0f6f81399419b5811a51c07c28865eaee9a4a290)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.9.23` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.9.23) (from
    `0.9.22`, in `dependencies`)

- [#1322](https://github.com/Urigo/accounter-fullstack/pull/1322)
  [`bc5f190`](https://github.com/Urigo/accounter-fullstack/commit/bc5f19036d8961cc9c1fe9545f3c8f21a3008034)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.9.23` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.9.23) (from
    `0.9.22`, in `dependencies`)

- [#1329](https://github.com/Urigo/accounter-fullstack/pull/1329)
  [`8095595`](https://github.com/Urigo/accounter-fullstack/commit/80955956e44e67e0263bfdb1797db5cdc15df725)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@graphql-hive/yoga@^0.38.2` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.38.2) (to
    `dependencies`)

- [#1334](https://github.com/Urigo/accounter-fullstack/pull/1334)
  [`a2a4589`](https://github.com/Urigo/accounter-fullstack/commit/a2a4589374fb537c208e81c9660348b50b802b95)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.9.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.9.0)
    (from `3.8.0`, in `dependencies`)
  - Updated dependency [`graphql-yoga@5.9.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.9.0)
    (from `5.8.0`, in `dependencies`)

- [#1336](https://github.com/Urigo/accounter-fullstack/pull/1336)
  [`232b050`](https://github.com/Urigo/accounter-fullstack/commit/232b050b4d85fabe1090fa87b9b3677753daac0f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.10.0` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.0) (from
    `0.9.23`, in `dependencies`)

- [#1340](https://github.com/Urigo/accounter-fullstack/pull/1340)
  [`840ea17`](https://github.com/Urigo/accounter-fullstack/commit/840ea175933014f51453b9c18cf965feeed9160f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.10.1` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.10.1) (from
    `0.10.0`, in `dependencies`)

- [#1359](https://github.com/Urigo/accounter-fullstack/pull/1359)
  [`dd28718`](https://github.com/Urigo/accounter-fullstack/commit/dd2871873049bca68ae7eb2d191afa2ba4cd5048)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.0)
    (from `3.9.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.0) (from `5.9.0`, in
    `dependencies`)

- [#1360](https://github.com/Urigo/accounter-fullstack/pull/1360)
  [`459616c`](https://github.com/Urigo/accounter-fullstack/commit/459616c67919dd40d313e4170235d5c731b59e99)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-hive/yoga@^0.39.0` ↗︎](https://www.npmjs.com/package/@graphql-hive/yoga/v/0.39.0)
    (from `^0.38.2`, in `dependencies`)

- [#1362](https://github.com/Urigo/accounter-fullstack/pull/1362)
  [`802ee94`](https://github.com/Urigo/accounter-fullstack/commit/802ee94e0d4c4c05ad769405171db4c4a6d449a2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.1)
    (from `3.10.0`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.1) (from `5.10.0`,
    in `dependencies`)

- [#1364](https://github.com/Urigo/accounter-fullstack/pull/1364)
  [`ad9a6f4`](https://github.com/Urigo/accounter-fullstack/commit/ad9a6f430a60aa4633f5f24cb618054ca37e6225)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`node-xlsx@0.24.0` ↗︎](https://www.npmjs.com/package/node-xlsx/v/0.24.0) (to
    `dependencies`)

- [#1369](https://github.com/Urigo/accounter-fullstack/pull/1369)
  [`a185265`](https://github.com/Urigo/accounter-fullstack/commit/a1852650123afb073d188fbc9ef0cf50a56f9af6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.2` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.2)
    (from `3.10.1`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.2` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.2) (from `5.10.1`,
    in `dependencies`)

- [#1387](https://github.com/Urigo/accounter-fullstack/pull/1387)
  [`60ddea5`](https://github.com/Urigo/accounter-fullstack/commit/60ddea53c9cc0bdb6f9d63a2164d59ceebf4d02e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv-cli@7.4.3` ↗︎](https://www.npmjs.com/package/dotenv-cli/v/7.4.3)
    (from `7.4.2`, in `dependencies`)

- [#1393](https://github.com/Urigo/accounter-fullstack/pull/1393)
  [`bdc1cbd`](https://github.com/Urigo/accounter-fullstack/commit/bdc1cbd22699dd3b9e0e3b18861ab9a10b6085c5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.3` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.3)
    (from `3.10.2`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.3` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.3) (from `5.10.2`,
    in `dependencies`)

- [#1400](https://github.com/Urigo/accounter-fullstack/pull/1400)
  [`8b29bd1`](https://github.com/Urigo/accounter-fullstack/commit/8b29bd14c51422bf17ac488bd0296c4d239d1b76)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv-cli@7.4.4` ↗︎](https://www.npmjs.com/package/dotenv-cli/v/7.4.4)
    (from `7.4.3`, in `dependencies`)

- [#1404](https://github.com/Urigo/accounter-fullstack/pull/1404)
  [`90c67ec`](https://github.com/Urigo/accounter-fullstack/commit/90c67ecb93c23dfa42b2ae15b4e5400cbe7936fe)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Removed dependency
    [`@graphql-yoga/node@3.9.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/node/v/3.9.1) (from
    `dependencies`)

- [#1432](https://github.com/Urigo/accounter-fullstack/pull/1432)
  [`f6c14fd`](https://github.com/Urigo/accounter-fullstack/commit/f6c14fd8df12d761ad988553452bb473bea81cb9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.4` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.4)
    (from `3.10.3`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.4` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.4) (from `5.10.3`,
    in `dependencies`)

- [#1442](https://github.com/Urigo/accounter-fullstack/pull/1442)
  [`4bdf9f0`](https://github.com/Urigo/accounter-fullstack/commit/4bdf9f05ef20926eede70c518433b71fba34e595)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dataloader@2.2.3` ↗︎](https://www.npmjs.com/package/dataloader/v/2.2.3)
    (from `2.2.2`, in `dependencies`)
  - Updated dependency [`dotenv@16.4.7` ↗︎](https://www.npmjs.com/package/dotenv/v/16.4.7) (from
    `16.4.5`, in `dependencies`)

- [#1478](https://github.com/Urigo/accounter-fullstack/pull/1478)
  [`cc9ef53`](https://github.com/Urigo/accounter-fullstack/commit/cc9ef538bf0a8af93553bedbb0f8da406d6f6dce)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@8.0.1` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/8.0.1)
    (from `8.0.0`, in `dependencies`)

- [#1492](https://github.com/Urigo/accounter-fullstack/pull/1492)
  [`78f0730`](https://github.com/Urigo/accounter-fullstack/commit/78f073076a51169c96217c6edda277d8a6d6d254)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.5` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.5)
    (from `3.10.4`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.5` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.5) (from `5.10.4`,
    in `dependencies`)

- [#1493](https://github.com/Urigo/accounter-fullstack/pull/1493)
  [`32949d5`](https://github.com/Urigo/accounter-fullstack/commit/32949d52114e603fe7e003b1354e95f4528ff483)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.10.6` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.10.6)
    (from `3.10.5`, in `dependencies`)
  - Updated dependency
    [`graphql-yoga@5.10.6` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.10.6) (from `5.10.5`,
    in `dependencies`)

- [#1496](https://github.com/Urigo/accounter-fullstack/pull/1496)
  [`36f1255`](https://github.com/Urigo/accounter-fullstack/commit/36f12555e4f68484f247e1677dd794b2dc2fcb59)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.10.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.10.0) (from
    `16.9.0`, in `dependencies`)
- Updated dependencies
  [[`f5ae7a3`](https://github.com/Urigo/accounter-fullstack/commit/f5ae7a346d7309a7d24a04641c667de0a483aff4),
  [`147de78`](https://github.com/Urigo/accounter-fullstack/commit/147de78aead9f79589c6c7a2fae5e84be6b6c545),
  [`a324408`](https://github.com/Urigo/accounter-fullstack/commit/a324408adc12d5dfbc76dc65765886811d56823b),
  [`f454038`](https://github.com/Urigo/accounter-fullstack/commit/f45403846f1c394cc26001534961421544fc609a),
  [`09a3624`](https://github.com/Urigo/accounter-fullstack/commit/09a36248c62bd7949cc41a00222e1d3f8cc31b1e),
  [`aec397d`](https://github.com/Urigo/accounter-fullstack/commit/aec397d307d403223226546e2f54dfd6cef2afb5),
  [`840ea17`](https://github.com/Urigo/accounter-fullstack/commit/840ea175933014f51453b9c18cf965feeed9160f),
  [`4689ab0`](https://github.com/Urigo/accounter-fullstack/commit/4689ab0fae6cf9e009e8aff74aa46c069cfc2a7b),
  [`1061c1d`](https://github.com/Urigo/accounter-fullstack/commit/1061c1dc5b38962a009857c4d328b08e1311e4db),
  [`a2cd4f4`](https://github.com/Urigo/accounter-fullstack/commit/a2cd4f4925e99932a085abbe99b57f0848d31c44),
  [`1cfc0c9`](https://github.com/Urigo/accounter-fullstack/commit/1cfc0c948c77efda00b5fd1f568215574b8015a5),
  [`8b29bd1`](https://github.com/Urigo/accounter-fullstack/commit/8b29bd14c51422bf17ac488bd0296c4d239d1b76),
  [`a230f9b`](https://github.com/Urigo/accounter-fullstack/commit/a230f9bd6ccf545fdd031b123514cedef04b1d2a),
  [`de23ce0`](https://github.com/Urigo/accounter-fullstack/commit/de23ce015297c2b1dba17f7ad6159a54fab1bd60),
  [`307c69a`](https://github.com/Urigo/accounter-fullstack/commit/307c69a44df87e1b85272e11de2245927d0a5153),
  [`58cb7ee`](https://github.com/Urigo/accounter-fullstack/commit/58cb7ee7689772081ebf23771399fecbbf4c9983),
  [`dd5facb`](https://github.com/Urigo/accounter-fullstack/commit/dd5facb1ed9186d062479b25998bfe7855f6ca1c),
  [`29ec26d`](https://github.com/Urigo/accounter-fullstack/commit/29ec26dc57abed99c7cab24f85e96909a4921aba),
  [`50ea0a2`](https://github.com/Urigo/accounter-fullstack/commit/50ea0a2366a7b8f21cf5b6c26d8120dbaf067c10),
  [`6581954`](https://github.com/Urigo/accounter-fullstack/commit/6581954f05f7d216c24d7fb13772d2941ca241a4),
  [`2e3417e`](https://github.com/Urigo/accounter-fullstack/commit/2e3417e60af5372f8b30ba4a2d1265aaa2864332),
  [`36f1255`](https://github.com/Urigo/accounter-fullstack/commit/36f12555e4f68484f247e1677dd794b2dc2fcb59)]:
  - @accounter/green-invoice-graphql@0.7.2

## 0.0.2

### Patch Changes

- [#1104](https://github.com/Urigo/accounter-fullstack/pull/1104)
  [`9e659bc`](https://github.com/Urigo/accounter-fullstack/commit/9e659bcebea37b4628ede218ecc09f6a1ecc8a16)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.9.21` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.9.21) (from
    `0.9.20`, in `dependencies`)

- [#1150](https://github.com/Urigo/accounter-fullstack/pull/1150)
  [`120e61f`](https://github.com/Urigo/accounter-fullstack/commit/120e61f4842852d50701d0e40a49f22d2b7b7486)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@8.0.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/8.0.0)
    (from `7.0.0`, in `dependencies`)

- [#1155](https://github.com/Urigo/accounter-fullstack/pull/1155)
  [`f957c2f`](https://github.com/Urigo/accounter-fullstack/commit/f957c2fe71704ff85534ed46efb20b9c1e49d32d)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@envelop/generic-auth@7.0.0` ↗︎](https://www.npmjs.com/package/@envelop/generic-auth/v/7.0.0)
    (from `8.0.0`, in `dependencies`)

- [#1189](https://github.com/Urigo/accounter-fullstack/pull/1189)
  [`9c4f4ab`](https://github.com/Urigo/accounter-fullstack/commit/9c4f4abcbba070616730595861882e8a461a70a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.5.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.5.0)
    (from `2.4.0`, in `dependencies`)

- [#1193](https://github.com/Urigo/accounter-fullstack/pull/1193)
  [`bd80324`](https://github.com/Urigo/accounter-fullstack/commit/bd80324efed9ab40e3d01e35e45f72d289de202c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.13.0` ↗︎](https://www.npmjs.com/package/pg/v/8.13.0) (from `8.12.0`, in
    `dependencies`)
- Updated dependencies
  [[`32489f3`](https://github.com/Urigo/accounter-fullstack/commit/32489f38a9bbca43b1e128f0643e3b16949a199f),
  [`a5d144a`](https://github.com/Urigo/accounter-fullstack/commit/a5d144aa5ecf63491677a13568727ce49ced5b1a),
  [`9e659bc`](https://github.com/Urigo/accounter-fullstack/commit/9e659bcebea37b4628ede218ecc09f6a1ecc8a16),
  [`e5ae050`](https://github.com/Urigo/accounter-fullstack/commit/e5ae0509ab03b8fb2df74a962b15fd19cd509d23),
  [`62d2729`](https://github.com/Urigo/accounter-fullstack/commit/62d272915d75063206f53305a3bfcf8a5b6277e8),
  [`f2910cf`](https://github.com/Urigo/accounter-fullstack/commit/f2910cf1862f04899641bb13b5e691e5646f83b4),
  [`b9bd839`](https://github.com/Urigo/accounter-fullstack/commit/b9bd8396bf73d77eccbf7f8681eeffebf2a5471b),
  [`cd4be2b`](https://github.com/Urigo/accounter-fullstack/commit/cd4be2bb680eda1826e740e54c9a92d55accad18),
  [`d67572c`](https://github.com/Urigo/accounter-fullstack/commit/d67572cbc82d7da308e7f37430c0d05ef8573915)]:
  - @accounter/green-invoice-graphql@0.7.1

## 0.0.1

### Patch Changes

- [#1012](https://github.com/Urigo/accounter-fullstack/pull/1012)
  [`6e6bb6c`](https://github.com/Urigo/accounter-fullstack/commit/6e6bb6c6b065d85d67f0161a223ce425b2b471e9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.6.3` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.6.3)
    (from `3.6.2`, in `dependencies`)
  - Updated dependency [`graphql-yoga@5.6.3` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.6.3)
    (from `5.6.2`, in `dependencies`)

- [#1064](https://github.com/Urigo/accounter-fullstack/pull/1064)
  [`b9ad8b7`](https://github.com/Urigo/accounter-fullstack/commit/b9ad8b72dad72779d43bcd37996b878e8f9a394a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.9.20` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.9.20) (from
    `0.9.19`, in `dependencies`)

- [#1067](https://github.com/Urigo/accounter-fullstack/pull/1067)
  [`8f44050`](https://github.com/Urigo/accounter-fullstack/commit/8f44050865c0ea18abb1f1976d054796047f163b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.7.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.7.0)
    (from `3.6.3`, in `dependencies`)
  - Updated dependency [`graphql-yoga@5.7.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.7.0)
    (from `5.6.3`, in `dependencies`)

- [#462](https://github.com/Urigo/accounter-fullstack/pull/462)
  [`9908666`](https://github.com/Urigo/accounter-fullstack/commit/9908666f53cb05623f8f9485621e500cb1be77d2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@accounter-toolkit/green-invoice-graphql@0.6.0` ↗︎](https://www.npmjs.com/package/@accounter-toolkit/green-invoice-graphql/v/0.6.0)
    (from `0.5.2`, in `dependencies`)
  - Updated dependency
    [`@whatwg-node/fetch@0.9.17` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.9.17) (from
    `0.9.14`, in `dependencies`)
  - Updated dependency [`cloudinary@2.0.3` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.0.3)
    (from `1.41.3`, in `dependencies`)
  - Updated dependency [`dotenv@16.4.5` ↗︎](https://www.npmjs.com/package/dotenv/v/16.4.5) (from
    `16.4.0`, in `dependencies`)

- [#470](https://github.com/Urigo/accounter-fullstack/pull/470)
  [`4c86678`](https://github.com/Urigo/accounter-fullstack/commit/4c866780ef1c78880f9b62854d5ab9a5eb74db95)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`dotenv-cli@7.4.1` ↗︎](https://www.npmjs.com/package/dotenv-cli/v/7.4.1)
    (from `7.3.0`, in `dependencies`)
  - Added dependency
    [`@accounter/green-invoice-graphql@0.6.0` ↗︎](https://www.npmjs.com/package/@accounter/green-invoice-graphql/v/0.6.0)
    (to `dependencies`)
  - Added dependency
    [`@accounter/pcn874-generator@0.4.1` ↗︎](https://www.npmjs.com/package/@accounter/pcn874-generator/v/0.4.1)
    (to `dependencies`)
  - Removed dependency
    [`@accounter-toolkit/green-invoice-graphql@0.6.0` ↗︎](https://www.npmjs.com/package/@accounter-toolkit/green-invoice-graphql/v/0.6.0)
    (from `dependencies`)
  - Removed dependency
    [`@accounter-toolkit/pcn874-generator@0.4.1` ↗︎](https://www.npmjs.com/package/@accounter-toolkit/pcn874-generator/v/0.4.1)
    (from `dependencies`)

- [#481](https://github.com/Urigo/accounter-fullstack/pull/481)
  [`fbdceb0`](https://github.com/Urigo/accounter-fullstack/commit/fbdceb08df26fe815b34db4194caf07e3442b9a2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@3.4.0` ↗︎](https://www.npmjs.com/package/date-fns/v/3.4.0) (from
    `3.3.1`, in `dependencies`)

- [#488](https://github.com/Urigo/accounter-fullstack/pull/488)
  [`0b90ae8`](https://github.com/Urigo/accounter-fullstack/commit/0b90ae881ad84250b58cb050c61b8c027f4f86cf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.2.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.2.0)
    (from `3.1.1`, in `dependencies`)
  - Updated dependency [`graphql-yoga@5.2.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.2.0)
    (from `5.1.1`, in `dependencies`)

- [#491](https://github.com/Urigo/accounter-fullstack/pull/491)
  [`15f7b08`](https://github.com/Urigo/accounter-fullstack/commit/15f7b08dd1651c5ec7cd5bd9c51486d0a90c5883)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@3.5.0` ↗︎](https://www.npmjs.com/package/date-fns/v/3.5.0) (from
    `3.4.0`, in `dependencies`)

- [#498](https://github.com/Urigo/accounter-fullstack/pull/498)
  [`4666850`](https://github.com/Urigo/accounter-fullstack/commit/46668503a1d502f71fb61d64f5b64769d9e6142e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@3.6.0` ↗︎](https://www.npmjs.com/package/date-fns/v/3.6.0) (from
    `3.5.0`, in `dependencies`)

- [#522](https://github.com/Urigo/accounter-fullstack/pull/522)
  [`0c0b2e2`](https://github.com/Urigo/accounter-fullstack/commit/0c0b2e24ddf9777262ced77f75f8044a0ad6990d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.11.4` ↗︎](https://www.npmjs.com/package/pg/v/8.11.4) (from `8.11.3`, in
    `dependencies`)
  - Updated dependency
    [`reflect-metadata@0.2.2` ↗︎](https://www.npmjs.com/package/reflect-metadata/v/0.2.2) (from
    `0.2.1`, in `dependencies`)

- [#531](https://github.com/Urigo/accounter-fullstack/pull/531)
  [`06cada9`](https://github.com/Urigo/accounter-fullstack/commit/06cada921bcdcc0ef36fa7164abb310381dd1ad0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.1.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.1.0)
    (from `2.0.3`, in `dependencies`)

- [#532](https://github.com/Urigo/accounter-fullstack/pull/532)
  [`d87fa2f`](https://github.com/Urigo/accounter-fullstack/commit/d87fa2fa690a3b5723b49013db905d1a2030a129)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.3.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.3.0)
    (from `3.2.0`, in `dependencies`)
  - Updated dependency [`graphql-yoga@5.3.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.3.0)
    (from `5.2.0`, in `dependencies`)

- [#553](https://github.com/Urigo/accounter-fullstack/pull/553)
  [`1ad893a`](https://github.com/Urigo/accounter-fullstack/commit/1ad893a646d1f80fc3f853252d12a40315c237a9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pg@8.11.5` ↗︎](https://www.npmjs.com/package/pg/v/8.11.5) (from `8.11.4`, in
    `dependencies`)

- [#617](https://github.com/Urigo/accounter-fullstack/pull/617)
  [`3caf386`](https://github.com/Urigo/accounter-fullstack/commit/3caf386a1e1a9697c7626f8578b032a1b4a67ed9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.2.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.2.0)
    (from `2.1.0`, in `dependencies`)

- [#643](https://github.com/Urigo/accounter-fullstack/pull/643)
  [`559fa5e`](https://github.com/Urigo/accounter-fullstack/commit/559fa5ebcc51d5963d3421461408de8bb5c94b5e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql-yoga@5.3.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.3.1)
    (from `5.3.0`, in `dependencies`)

- [#645](https://github.com/Urigo/accounter-fullstack/pull/645)
  [`310e362`](https://github.com/Urigo/accounter-fullstack/commit/310e3623aee044da8ad6256d9d689f2dd0d33b74)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv-cli@7.4.2` ↗︎](https://www.npmjs.com/package/dotenv-cli/v/7.4.2)
    (from `7.4.1`, in `dependencies`)

- [#646](https://github.com/Urigo/accounter-fullstack/pull/646)
  [`b0fd1e6`](https://github.com/Urigo/accounter-fullstack/commit/b0fd1e65636d974f8411d4e9cdf952ca82e2f35f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.3.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.3.1)
    (from `3.3.0`, in `dependencies`)

- [#730](https://github.com/Urigo/accounter-fullstack/pull/730)
  [`65cbe28`](https://github.com/Urigo/accounter-fullstack/commit/65cbe2850726a0da5aa1433c51a34c993f8598d5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.9.18` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.9.18) (from
    `0.9.17`, in `dependencies`)

- [#745](https://github.com/Urigo/accounter-fullstack/pull/745)
  [`8f16dc6`](https://github.com/Urigo/accounter-fullstack/commit/8f16dc691c5fa9b011ee59191d62ece8b7aae1b3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.8.2` ↗︎](https://www.npmjs.com/package/graphql/v/16.8.2) (from
    `16.8.1`, in `dependencies`)

- [#777](https://github.com/Urigo/accounter-fullstack/pull/777)
  [`f5eab11`](https://github.com/Urigo/accounter-fullstack/commit/f5eab11a148d779807f05b8c3706d58f25a4180f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.4.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.4.0)
    (from `3.3.1`, in `dependencies`)
  - Updated dependency [`graphql-yoga@5.4.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.4.0)
    (from `5.3.1`, in `dependencies`)

- [#794](https://github.com/Urigo/accounter-fullstack/pull/794)
  [`3adbc26`](https://github.com/Urigo/accounter-fullstack/commit/3adbc26730bae4f147df93481f3d875a667fcc68)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.9.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.9.0) (from
    `16.8.2`, in `dependencies`)

- [#831](https://github.com/Urigo/accounter-fullstack/pull/831)
  [`bbc4083`](https://github.com/Urigo/accounter-fullstack/commit/bbc4083892d9760f5a196a7a28530192fe377e85)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.6.0` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.6.0)
    (from `3.5.0`, in `dependencies`)
  - Updated dependency [`graphql-yoga@5.6.0` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.6.0)
    (from `5.5.0`, in `dependencies`)

- [#834](https://github.com/Urigo/accounter-fullstack/pull/834)
  [`f753750`](https://github.com/Urigo/accounter-fullstack/commit/f753750532b696d33386a6500642ef378deb0b67)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`node-cache@5.1.2` ↗︎](https://www.npmjs.com/package/node-cache/v/5.1.2) (to
    `dependencies`)

- [#926](https://github.com/Urigo/accounter-fullstack/pull/926)
  [`7b8d567`](https://github.com/Urigo/accounter-fullstack/commit/7b8d567467434b97e12493d0a8e33af13f5ec38e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.3.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.3.0)
    (from `2.2.0`, in `dependencies`)

- [#938](https://github.com/Urigo/accounter-fullstack/pull/938)
  [`eebe180`](https://github.com/Urigo/accounter-fullstack/commit/eebe180ca8234c54df68b633702287c2ceffd74b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.6.1` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.6.1)
    (from `3.6.0`, in `dependencies`)
  - Updated dependency [`graphql-yoga@5.6.1` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.6.1)
    (from `5.6.0`, in `dependencies`)

- [#968](https://github.com/Urigo/accounter-fullstack/pull/968)
  [`9dac6ea`](https://github.com/Urigo/accounter-fullstack/commit/9dac6ea259c0b4565c1560675d54b8ecf0bfe7b7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.3.1` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.3.1)
    (from `2.3.0`, in `dependencies`)

- [#971](https://github.com/Urigo/accounter-fullstack/pull/971)
  [`0489b1a`](https://github.com/Urigo/accounter-fullstack/commit/0489b1a9f0665e911d70de4cab4acbd42b4c7fad)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@graphql-yoga/plugin-defer-stream@3.6.2` ↗︎](https://www.npmjs.com/package/@graphql-yoga/plugin-defer-stream/v/3.6.2)
    (from `3.6.1`, in `dependencies`)
  - Updated dependency [`graphql-yoga@5.6.2` ↗︎](https://www.npmjs.com/package/graphql-yoga/v/5.6.2)
    (from `5.6.1`, in `dependencies`)

- [#977](https://github.com/Urigo/accounter-fullstack/pull/977)
  [`821eb86`](https://github.com/Urigo/accounter-fullstack/commit/821eb86d5859108768f167d75e490ee9c3bc22c0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@whatwg-node/fetch@0.9.19` ↗︎](https://www.npmjs.com/package/@whatwg-node/fetch/v/0.9.19) (from
    `0.9.18`, in `dependencies`)

- [#988](https://github.com/Urigo/accounter-fullstack/pull/988)
  [`a5e828c`](https://github.com/Urigo/accounter-fullstack/commit/a5e828c62edddb5831643c2840a2cc4dff24b5fa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cloudinary@2.4.0` ↗︎](https://www.npmjs.com/package/cloudinary/v/2.4.0)
    (from `2.3.1`, in `dependencies`)

- [#1049](https://github.com/Urigo/accounter-fullstack/pull/1049)
  [`55e7838`](https://github.com/Urigo/accounter-fullstack/commit/55e7838abbc2f6939a60425c787edb0bbc906261)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Better treat refund charges - set exchange
  ledger to tax category instead of income category

- [#470](https://github.com/Urigo/accounter-fullstack/pull/470)
  [`4c86678`](https://github.com/Urigo/accounter-fullstack/commit/4c866780ef1c78880f9b62854d5ab9a5eb74db95)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Local usage of accounter-toolkit packages

- [#546](https://github.com/Urigo/accounter-fullstack/pull/546)
  [`8a11d6b`](https://github.com/Urigo/accounter-fullstack/commit/8a11d6b380dfb1f8095ce3fc566056fa5b8ba76a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Extend DB charge's businesses array with
  ledger financial entities (include tax categories)

- [#514](https://github.com/Urigo/accounter-fullstack/pull/514)
  [`1b5ed4b`](https://github.com/Urigo/accounter-fullstack/commit/1b5ed4b87bb83d6d552caecc5f20736ae416cfb9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix GreenInvoice numeric enums handling:
  use numbers instead of underscore-prefixed strings

- Updated dependencies
  [[`8fa5fa3`](https://github.com/Urigo/accounter-fullstack/commit/8fa5fa38a2e0a2dc66e7d58434b0ab0b49501e8e),
  [`e01539c`](https://github.com/Urigo/accounter-fullstack/commit/e01539c4a2e6a4df8b2c8b7e558a0c29b1f1e36e),
  [`1aff4f0`](https://github.com/Urigo/accounter-fullstack/commit/1aff4f02f3b9f28f7f5f3b05eb87c9913ebf32da),
  [`395fa90`](https://github.com/Urigo/accounter-fullstack/commit/395fa900c3b40aab0346182abd304bf113fd4643),
  [`d4342d4`](https://github.com/Urigo/accounter-fullstack/commit/d4342d4641b48a148bf8ba6ea473a44dfc4ff186),
  [`544defb`](https://github.com/Urigo/accounter-fullstack/commit/544defb5a58aeef64c9e89beb7d470f7bd78bf06),
  [`e33b9ae`](https://github.com/Urigo/accounter-fullstack/commit/e33b9ae42db7adf7e853d6f4765231352f261a55),
  [`8d4658e`](https://github.com/Urigo/accounter-fullstack/commit/8d4658eff9a77e90e0e5f9b5df894fb9852684e5),
  [`85f6b47`](https://github.com/Urigo/accounter-fullstack/commit/85f6b471c29f7b5133cc8d40b7d185d6d3acad88),
  [`92a3b41`](https://github.com/Urigo/accounter-fullstack/commit/92a3b4183ae433189b96a061464beb0b9b94de92),
  [`b56e384`](https://github.com/Urigo/accounter-fullstack/commit/b56e38483b4a2b854f94f7a519e46c0fe11b9a5f),
  [`e6ba95a`](https://github.com/Urigo/accounter-fullstack/commit/e6ba95a212fcb58f44ab183ccf209207bf35b3b6),
  [`f4c917c`](https://github.com/Urigo/accounter-fullstack/commit/f4c917c7af5bf91f94a2457c0edf002db8298808),
  [`0c0b2e2`](https://github.com/Urigo/accounter-fullstack/commit/0c0b2e24ddf9777262ced77f75f8044a0ad6990d),
  [`d53495b`](https://github.com/Urigo/accounter-fullstack/commit/d53495b0efce17348795766b7cc88786507fe61e),
  [`a610797`](https://github.com/Urigo/accounter-fullstack/commit/a6107970b9c6526860f862002246bd5be872db55),
  [`b03449e`](https://github.com/Urigo/accounter-fullstack/commit/b03449ed32bbaec45975866a0b50257d0b99fb02),
  [`a7a1ccb`](https://github.com/Urigo/accounter-fullstack/commit/a7a1ccbacb18ddc86d1de4b996900e1be3c12ad3),
  [`ebc6252`](https://github.com/Urigo/accounter-fullstack/commit/ebc625216c68c0d5fade0cbdf7dde6bee8ee46c3),
  [`589ec6b`](https://github.com/Urigo/accounter-fullstack/commit/589ec6bc3e987c8bc670b05b0022d59422131934),
  [`6a14adf`](https://github.com/Urigo/accounter-fullstack/commit/6a14adfe23c354697b082c58c1df87d1fef9f53e),
  [`60a0845`](https://github.com/Urigo/accounter-fullstack/commit/60a0845cdf5754c182fed84e36522e9555b4e30c),
  [`8f16dc6`](https://github.com/Urigo/accounter-fullstack/commit/8f16dc691c5fa9b011ee59191d62ece8b7aae1b3),
  [`d6247ce`](https://github.com/Urigo/accounter-fullstack/commit/d6247ce0657c40a941c6e86a1c3ef260a8f52cf4),
  [`3adbc26`](https://github.com/Urigo/accounter-fullstack/commit/3adbc26730bae4f147df93481f3d875a667fcc68),
  [`c61694b`](https://github.com/Urigo/accounter-fullstack/commit/c61694bc859ce89ba04d1ea52629a1bc8657d070),
  [`10b4fa0`](https://github.com/Urigo/accounter-fullstack/commit/10b4fa03cd4a38fcdb4069a1c2ea42d1713c040c),
  [`be71797`](https://github.com/Urigo/accounter-fullstack/commit/be71797d59f358e1458d357aabd1996d3c5558ae),
  [`c9d0e34`](https://github.com/Urigo/accounter-fullstack/commit/c9d0e34cf45f2e4a5f4ba2c3c09e62cd9ca1c929),
  [`c8db25c`](https://github.com/Urigo/accounter-fullstack/commit/c8db25cc858367df457445cb37116d4f79d7541e),
  [`406859f`](https://github.com/Urigo/accounter-fullstack/commit/406859ff9d8edd9f7590d79acdeb9ef679dd1e89),
  [`12ac465`](https://github.com/Urigo/accounter-fullstack/commit/12ac4658cb9e4d4b5d023f054f5355465338218b),
  [`695feef`](https://github.com/Urigo/accounter-fullstack/commit/695feef85cbadb487639ac951cb68a7387864e3f),
  [`745c4d5`](https://github.com/Urigo/accounter-fullstack/commit/745c4d55e7d5337722c0a858c57c7dab5ffdbf07),
  [`dd81ccb`](https://github.com/Urigo/accounter-fullstack/commit/dd81ccb4849607ef71a4859fe5e472b5e2126dc4),
  [`2a154e6`](https://github.com/Urigo/accounter-fullstack/commit/2a154e63486f9637b59dd12a5296e831e5379210),
  [`77dd3dc`](https://github.com/Urigo/accounter-fullstack/commit/77dd3dcb8160eac3ac75bb783cbc89185ff59f8b),
  [`537ae05`](https://github.com/Urigo/accounter-fullstack/commit/537ae057bd575f99b6344a647b5de50def53c224),
  [`4c86678`](https://github.com/Urigo/accounter-fullstack/commit/4c866780ef1c78880f9b62854d5ab9a5eb74db95),
  [`1b5ed4b`](https://github.com/Urigo/accounter-fullstack/commit/1b5ed4b87bb83d6d552caecc5f20736ae416cfb9)]:
  - @accounter/green-invoice-graphql@0.7.0
  - @accounter/pcn874-generator@0.4.2
