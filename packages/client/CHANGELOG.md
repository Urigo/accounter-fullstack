# @accounter/client

## 1.1.0

### Minor Changes

- [#5230](https://github.com/Urigo/accounter-fullstack/pull/5230) [`37a0ce6`](https://github.com/Urigo/accounter-fullstack/commit/37a0ce6815f5f95d5b588368397a81a7120e3a75) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Admin business settings gain a "Tax Authority Representation" section: the tax assessing office
  (משרד פקיד השומה), the representative's name and the CPA licence no. (מ.ר.). Omitting a field on
  update keeps it and an empty value clears it; these details feed the upcoming form 1342
  depreciation printout.

- [#5017](https://github.com/Urigo/accounter-fullstack/pull/5017) [`34cf913`](https://github.com/Urigo/accounter-fullstack/commit/34cf913590141a38a36addc1b74a8205a5ace3e3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Annual audit step 09 now locks a final template per report — one for the Balance Sheet and one for
  Profit and Loss — and completes once both are locked (`setAnnualAuditStep09Status` takes an
  optional `reportType`; omitted locks the template for both). Step 05 opens each report with last
  year's final template for it. Years locked with a single template keep using it for both reports.

- [#5019](https://github.com/Urigo/accounter-fullstack/pull/5019) [`84bfa84`](https://github.com/Urigo/accounter-fullstack/commit/84bfa849e826810ca0d38918be5ad2cdbe12501e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Annual audit step 05 shows, for the Balance Sheet and for Profit and Loss, last year's final template
  as the baseline and a picker for this year's working template. Working templates save on change and
  can be changed any time; the step's report links open them, falling back to the baseline per report.

- [#5020](https://github.com/Urigo/accounter-fullstack/pull/5020) [`85507ae`](https://github.com/Urigo/accounter-fullstack/commit/85507ae77726c7a8c7cf78fd4c8b6f1c046cd154) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Annual audit step 09 lists each report's working template first, tagged "(working)", and offers a
  one-click "Lock working templates" for the reports whose working template isn't locked yet. Any
  other template can still be picked as the final one.

- [#5823](https://github.com/Urigo/accounter-fullstack/pull/5823) [`9a62231`](https://github.com/Urigo/accounter-fullstack/commit/9a62231cee8de625ebab92e5edf4857359bd8155) Thanks [@Urigo](https://github.com/Urigo)! - The app's interface is available in Hebrew. A language switch in the header (English / עברית)
  changes every screen, right-to-left, and is remembered per browser; English stays the default.
  The Hebrew is loaded only when it is chosen. The Israeli tax forms and payslips were already
  Hebrew and are unchanged.

- [#5812](https://github.com/Urigo/accounter-fullstack/pull/5812) [`7cb5222`](https://github.com/Urigo/accounter-fullstack/commit/7cb52220519fe0c24beb18c054d474b71a1452d1) Thanks [@Urigo](https://github.com/Urigo)! - The app takes the Honeycomb design, in light and dark.
  
  - Colours and fonts come from the Honeycomb tokens: warm neutrals, the lime primary, Instrument Sans
    with Noto Sans Hebrew, and serif page titles.
  - Status, link and chart colours use the Honeycomb palettes.
  - Header, sidebar, tables, cards and focus rings are restyled.
  - New dark theme, with a Light / Dark / System switch in the header. Light is the default, and
    printing is always light.
  - Muted text, status colours and the edges of inputs meet WCAG AA contrast in both themes.
  - The Accept, Filter, Clear and Cancel buttons of the older forms are the shared button.
  - The dark theme is applied before the first paint, and people who ask their system for less motion
    get it.

- [#5993](https://github.com/Urigo/accounter-fullstack/pull/5993) [`ece7abf`](https://github.com/Urigo/accounter-fullstack/commit/ece7abf1f9e2c7ec6081f9f29da269d85adfadab) Thanks [@Urigo](https://github.com/Urigo)! - Balance report: shows what the bank accounts really held at the end of each period, as the banks reported it, in place of a running sum that started from zero. With several bank accounts, it also shows how the balance splits between them: in the tile, in a chart of its own and in each open period. An open period explains how the balance changed. The API has it as `BalanceReportPeriod.bankBalance` and `BalanceReport.openingBankBalance`, each with its `accounts`. `financialAccountBalances` now includes Payoneer.

- [#5995](https://github.com/Urigo/accounter-fullstack/pull/5995) [`e5c5f43`](https://github.com/Urigo/accounter-fullstack/commit/e5c5f43b2ad8142c65e4dd5510f0dedba69f8486) Thanks [@Urigo](https://github.com/Urigo)! - Balance report: who paid and who was paid, by counterparty and by tag, for the whole report and for
  an open period; why the bank balance changed; a comparison with the year before; and transactions
  that open their charge under their row. The bank balance chart can show
  every day (`BalanceReport.dailyBankBalances`). An open period loads faster.

- [#5988](https://github.com/Urigo/accounter-fullstack/pull/5988) [`c4da9cd`](https://github.com/Urigo/accounter-fullstack/commit/c4da9cd97c5f3403c92e138e7c36aadfec578713) Thanks [@Urigo](https://github.com/Urigo)! - Balance report: the server sums the periods (new `balanceReport` and `balanceReportTransactions` queries), so the page loads a small answer instead of every transaction. The page reads through Relay, its address holds readable filters, and it has totals, one chart with an axis, and a table whose periods open to their transactions.

- [#6003](https://github.com/Urigo/accounter-fullstack/pull/6003) [`bc4638b`](https://github.com/Urigo/accounter-fullstack/commit/bc4638bee912648a0e7d9029504f48f439dc9686) Thanks [@Urigo](https://github.com/Urigo)! - Balance report: save the filters on the screen as a named view and open it from a menu, with the
  dates left as they are, fixed, or moving with the calendar. Views are kept per user on the server
  (`savedReportViews`, `saveReportView`, `deleteReportView`). On a phone, the filter bar scrolls
  sideways instead of hiding its last buttons.

- [#5307](https://github.com/Urigo/accounter-fullstack/pull/5307) [`8d70e74`](https://github.com/Urigo/accounter-fullstack/commit/8d70e742fab4ed32a1ed3084b65c6513d9b75d27) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a "Charge" button to each row of a deposit on the Bank Deposits screen. It opens the row's
  charge in a new tab.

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

- [#5673](https://github.com/Urigo/accounter-fullstack/pull/5673) [`158abc4`](https://github.com/Urigo/accounter-fullstack/commit/158abc4423be1556294f34d7c0e7e95689c11116) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Act on discussions in a charge's details. An open issue has a Resolve button and a resolved one a
  Reopen button, for any owner or accountant; the member who started a discussion can also turn it
  into a note or an issue. A message of your own has Edit and Remove: Edit opens the message in the
  same box that writes one, mentions included, and Remove asks first, since the text is erased for
  good. Each action shows only where the server allows it.

- [#5674](https://github.com/Urigo/accounter-fullstack/pull/5674) [`7e78b62`](https://github.com/Urigo/accounter-fullstack/commit/7e78b6231497e65712219b4fa27eab24066e14df) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Discussion counters. The "more info" cell of every charge row shows a speech-bubble counter: filled,
  with the number of open issues, when the charge or any document or transaction it holds has some;
  outlined, with no number, when there are only notes and resolved issues; nothing when there are no
  discussions. In All Charges the counter arrives as a deferred part of its own, so the rows and their
  slower fields do not wait for it. Inside a charge's details, each document and transaction row has
  the same counter; pressing it opens the Discussions section on that item, with the composer set to
  it. After any change to a discussion the row's counter is read again.

- [#5670](https://github.com/Urigo/accounter-fullstack/pull/5670) [`3491e8d`](https://github.com/Urigo/accounter-fullstack/commit/3491e8d5d8538b02a8540081ad53c28644dfcb36) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The delete-charge and delete-document confirmations, single and batch, say how many discussions the
  delete takes (or, for a document on a charge, that they move to the charge) and send that number. When
  someone wrote or removed a discussion meanwhile, the confirmation shows the new number and asks again.

- [#5676](https://github.com/Urigo/accounter-fullstack/pull/5676) [`2f6f37c`](https://github.com/Urigo/accounter-fullstack/commit/2f6f37c047968b7e611507787fee0cb3099615fa) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Open issues in the header and a Discussions page. An "N open" badge sits beside "N to fix" and links
  to the page; it hides at zero and is read again after any change to a discussion. Charges has a new
  Discussions page, in the sidebar and the command palette, with "Open issues" and "All" tabs, one
  search box over the text of every discussion, and the number of open issues always shown. Each
  result is a discussion you can reply to and resolve, with a link to its charge (a discussion on a
  document in no charge has none).

- [#5672](https://github.com/Urigo/accounter-fullstack/pull/5672) [`6ca8157`](https://github.com/Urigo/accounter-fullstack/commit/6ca815790bd9a910cae5129227efe6765fb4fc2e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Mention people in a discussion. Typing `@` at the start of a word in the composer or a reply opens a
  list of the charge's business's owners and accountants, fetched when it first opens. Typing after the
  `@` narrows the list, the arrow keys, Enter and Escape work as in any list, and picking a person
  writes their mention in place. The charge's details now also read the charge's owning business.

- [#5667](https://github.com/Urigo/accounter-fullstack/pull/5667) [`2a4a7ac`](https://github.com/Urigo/accounter-fullstack/commit/2a4a7ac9d6e532a231939c93ff45292daa15bbd7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - "With Open Issues" in the charges filter: a switch beside "With Open Documents" that keeps only the
  charges with an unresolved issue on the charge itself or on any of its documents or transactions. It
  is kept in the URL, shown as a chip and counted with the other completeness filters, and combines
  with the period and every other filter.

- [#5675](https://github.com/Urigo/accounter-fullstack/pull/5675) [`4fd9d55`](https://github.com/Urigo/accounter-fullstack/commit/4fd9d5504ca2e9c03e2c718ef507aa53feabf91c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Discussions of a document or a transaction outside a charge. On All Documents, the bank deposits
  screen and the balance report's transactions, each row has the discussions counter, and pressing it
  opens a dialog with that item's discussions: the same list with its "Open" and "All" tabs, the reply
  boxes and the resolve, reopen, change kind, edit and remove actions as in a charge's Discussions
  section, and a composer fixed to the item, with the note or issue toggle. This is how a document in
  no charge is discussed. The dialog fetches the discussions when it opens, and after any change reads
  them, and the row's counter, again.

- [#5671](https://github.com/Urigo/accounter-fullstack/pull/5671) [`e113c15`](https://github.com/Urigo/accounter-fullstack/commit/e113c15b9e51f4f286fac01f831dc32a176b6471) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Start and reply to discussions on a charge. The Discussions section is now on every expanded charge,
  with a composer that starts a note or an issue on the charge or on one of its documents or
  transactions, and a reply box under each discussion. The charge's details are read again after
  each change.

- [#6010](https://github.com/Urigo/accounter-fullstack/pull/6010) [`0b9e213`](https://github.com/Urigo/accounter-fullstack/commit/0b9e2135eaf812391693c31cd5ea4d3aa2aa583f) Thanks [@Urigo](https://github.com/Urigo)! - Charge matches suggest fewer and better candidates, and say why. A suggestion now names what it has
  in common with the charge (the amount, the business, a document number in the payment details, the
  dates), shown as badges next to the score. Candidates with too little in common, and documents of
  the other direction (a supplier's invoice for money received), are no longer suggested. A card
  payment in one currency is matched to an invoice in another at the day's exchange rate, and a
  proforma number quoted by the payer counts even when the charge already holds the invoice. The
  awaiting-match queue leaves out charges that never need a document (card company debits, bank
  deposits, securities trades, transfers between own accounts) and charges that already hold an
  invoice. Finding matches loads only the charges that can be a match.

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

- [#5662](https://github.com/Urigo/accounter-fullstack/pull/5662) [`c060cd7`](https://github.com/Urigo/accounter-fullstack/commit/c060cd7480e41f09259bd97e0ec5e06b9b3a63ff) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Classification screen's IRS codes tab now lists sort codes too, so you can drag a sort code onto an IRS code to set its default IRS code, and the entities that inherit it move with it.

- [#4790](https://github.com/Urigo/accounter-fullstack/pull/4790) [`46435ea`](https://github.com/Urigo/accounter-fullstack/commit/46435ea8cf97c481682b8c921fe54273d31b79c1) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a CPI linkage calculator page (Reports → CPI Linkage Calculator, `/reports/cpi-calculator`),
  built on the `priceIndexLinkage` and `priceIndexValues` queries. It links an amount between two
  dates by the "known" index (Income Tax Ordinance s.88) or the index for a month on each side, shows
  the linked amount, linkage difference, change and both index values (including cross-base values),
  and charts the monthly CPI over the range. The calculation is kept in the URL, so it can be shared.

- [#5220](https://github.com/Urigo/accounter-fullstack/pull/5220) [`e05bd7d`](https://github.com/Urigo/accounter-fullstack/commit/e05bd7d309ffee083626f8c51b0ea95f06f99e82) Thanks [@Urigo](https://github.com/Urigo)! - Add a super-admin-only "Create Tenant" screen (`/admin/create-tenant`, linked from the user menu)
  that calls `bootstrapNewClient` and shows the owner's invitation link with a copy button. The
  invitation-acceptance screen now shows why acceptance failed (wrong account, unverified email,
  expired or already-used invitation) and offers to sign out when another account is needed. The
  welcome screen tells a signed-in user with a pending invitation to open their invitation link
  instead of asking them to verify their email.

- [#4772](https://github.com/Urigo/accounter-fullstack/pull/4772) [`593ec81`](https://github.com/Urigo/accounter-fullstack/commit/593ec810870358bee0d9d0b5806e03bd32ee735b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Deel integration card lets the user choose the business that represents Deel in the books —
  optionally when connecting, and later via "Set business" / "Change business" — shows the current
  one, and flags when none is set.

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

- [#5235](https://github.com/Urigo/accounter-fullstack/pull/5235) [`90a11a1`](https://github.com/Urigo/accounter-fullstack/commit/90a11a13b03ca055aa699306d299d6cf31e12d2b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Print the depreciation report as Tax Authority form 1342 (יא): a Hebrew, right-to-left HTML replica
  of the official form on a landscape A4 page, rendered from the server's `form1342` model, with the
  accountant's footer (column instructions, notes key, representative and generation stamp). The
  table's header rows repeat on every printed page, and the total depreciation box stays on the page
  of the last row. A "Print form 1342 / PDF" button ("הדפסת טופס 1342 / PDF" in Hebrew) replaces the
  screenshot-based PDF export on this report, and "Save as PDF" defaults to
  `1342_depreciation_<year>`. Printing is verified in Chromium-based browsers (Chrome, Edge).

- [#5238](https://github.com/Urigo/accounter-fullstack/pull/5238) [`3088d17`](https://github.com/Urigo/accounter-fullstack/commit/3088d17bcd0398e30c346b7c7e5155e880b62155) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The depreciation report gains an "Export form 1342 (XLSX)" button ("ייצוא טופס 1342 (XLSX)" in
  Hebrew) next to the print button. It generates the form 1342 workbook for the filters on screen,
  fresh on every click, and downloads it as `1342_depreciation_<year>.xlsx`; a failure shows a toast.
  The base64 decoding the SHAAM 6111 download used is now a shared `base64ToBytes` helper.

- [#5232](https://github.com/Urigo/accounter-fullstack/pull/5232) [`fbebacd`](https://github.com/Urigo/accounter-fullstack/commit/fbebacd4a16ad19232dbb75817818bf5c0ebd503) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Hebrew/English toggle on the depreciation report screen, with form 1342 wording and an RTL layout.

- [#5008](https://github.com/Urigo/accounter-fullstack/pull/5008) [`77e60ca`](https://github.com/Urigo/accounter-fullstack/commit/77e60ca91878cac5752e0db31ba9c6f5b2f9c259) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Links in dynamic-report comments are now clickable: an `http://` or `https://` URL in a message
  opens in a new tab. Comments are still shown as plain text: other schemes such as `javascript:` stay
  text, and punctuation or a closing bracket right after a URL is not part of the link. The
  last-message preview in the discussions list stays plain text, since clicking it already opens the
  thread.

- [#5643](https://github.com/Urigo/accounter-fullstack/pull/5643) [`1edda6a`](https://github.com/Urigo/accounter-fullstack/commit/1edda6a49af24fb2cc7914141e1652b12d0b22f7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Dynamic report: IRS codes layer.** A new "IRS codes" switch in the toolbar (off by default,
    kept in the URL as `?irs=1`) adds a column with each entity's IRS code to both trees. A branch
    shows the code its entities share, or how many different codes it holds and how many entities
    have none, so a misclassified branch stands out.
  - The code of a business or a tax category can be changed right from the report: the column is a
    searchable picker that saves to the entity straight away. It is not part of the template, so it
    never makes the draft dirty. Personal entities are shown read-only.

- [#5645](https://github.com/Urigo/accounter-fullstack/pull/5645) [`0827532`](https://github.com/Urigo/accounter-fullstack/commit/0827532de5b601275e15969d8b7b1e0f5c1a83ad) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Dynamic report: sort codes layer.** A "Sort codes" switch in the toolbar (off by default, kept
    in the URL as `?sortcodes=1`) adds a column with each entity's sort code to both trees, next to
    the IRS codes column. A branch shows the sort code its entities share, or how many different ones
    it holds and how many entities have none.
  - The sort code of a business or a tax category can be changed right from the report, with a
    searchable picker of the owner's sort codes. It saves to the entity straight away and then
    fetches the report's figures again, so the entity moves to its new sort code's branch in the
    bank. The entity's IRS code is left as it is. Personal entities are shown read-only.

- [#5270](https://github.com/Urigo/accounter-fullstack/pull/5270) [`a5ed89b`](https://github.com/Urigo/accounter-fullstack/commit/a5ed89bcbe02cc816759961a29751b7862b49406) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Owners and accountants can edit a tax category from the Details tab of its page. After saving, the
  page reloads, so the header and the form show what is stored.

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

- [#5275](https://github.com/Urigo/accounter-fullstack/pull/5275) [`9bc672d`](https://github.com/Urigo/accounter-fullstack/commit/9bc672d9b93284713bdb6007d4a2c868b8bbb025) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a Charges tab to the tax category page, listing the charges whose transactions, documents,
  ledger records or misc expenses reference the category, with an "Open in All Charges" link. The
  business page's Charges tab shares the same section, and both pages now reset their tab state when
  you move to another entity. The `byBusinesses` charge filter description now says it matches any
  financial entity on the charge (description only, no schema change).

- [#5277](https://github.com/Urigo/accounter-fullstack/pull/5277) [`9d167f5`](https://github.com/Urigo/accounter-fullstack/commit/9d167f50ac8b3e8ef2e0d5c1b5123e1c54562002) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a Ledger tab to the tax category page. It opens on the current year, and a year picker with an
  "All years" toggle changes the period (`?year=YYYY|all`, kept when a business link is redirected to
  its tax category page). The business page's Ledger tab shares the same section and keeps showing
  all years by default.

- [#5647](https://github.com/Urigo/accounter-fullstack/pull/5647) [`3c736db`](https://github.com/Urigo/accounter-fullstack/commit/3c736dbc6df52c1098d9f2bb352cc281ccca4b33) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Classification screen.** A new screen, `/classification` (in the sidebar under Businesses),
    sorts businesses and tax categories into the IRS code tree (the SHAAM 6111 lines) or into the
    books' sort code tree. Drag entities, one or a selection, from the list of unclassified entities
    onto a code, or from one code to another; each drop saves to the entities straight away, with
    Undo.
  - The IRS tree shows inherited codes (from the sort code's default) apart from an entity's own, and
    collects entities whose code is not a valid 6111 line, so they can be fixed.

- [#5192](https://github.com/Urigo/accounter-fullstack/pull/5192) [`4b63fcc`](https://github.com/Urigo/accounter-fullstack/commit/4b63fcc5dcba97c191c6f45e1ce71b6bd0c87454) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The form 1214 report page (`/reports/1214`) can now edit the year's company details, preparer and
  declarations:
  
  - **Company details**: overrides for the registered name, phone and fax (an allowed prefix and a
    7-digit number), email, occupation, the mailing, business and books addresses and the withholding
    file number. An empty field keeps the value from the books.
  - **Report preparer**: office, contact person, name, profession, licensed dealer number, address and
    phone. Clearing every field removes the preparer.
  - **Declarations**: the 7 required yes/no questions (Yes / No / Not answered), the optional yes/no
    questions and flags, the form 6111 obligation and consolidated report selects, the family company,
    beneficiary enterprise and special year details, and the reportable positions (more than the
    form's 5 can be saved; the report validation flags them). The reportable positions show only
    while declaration 1030 (the company took a reportable position) is answered yes; otherwise they
    are not checked, and saving the declarations clears them.
  
  Each editor saves its own block, shows the server's message when a save is rejected, and refreshes
  the report's validation after saving.

- [#5426](https://github.com/Urigo/accounter-fullstack/pull/5426) [`d58339c`](https://github.com/Urigo/accounter-fullstack/commit/d58339c757b3d4ab60d594ff0e11010b05548038) Thanks [@gilgardosh](https://github.com/gilgardosh)! - New Form 901א screen at `/reports/901a`: the annual notice of an industrial preferred enterprise
  (s.18A of the Law for the Encouragement of Capital Investments), filled in from the books on the
  official one-page A4 form, in Hebrew and right to left, and printable or saved as a PDF. It has a
  year picker, a banner when the form is not required for the year, an issues panel grouped by
  severity (printing with errors asks first), the revenue that sits on no row of the form, and a
  summary of the competitiveness condition. The annual audit's "Generate 901א" link now opens it.

- [#5602](https://github.com/Urigo/accounter-fullstack/pull/5602) [`a32d5eb`](https://github.com/Urigo/accounter-fullstack/commit/a32d5ebb2da2f9160cbbc1be36d5fd02367e6278) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a benefited intangible assets editor under the tax incentives card of the admin business page:
  a table of the business's patents, software and know-how with add, edit and delete (with
  confirmation). Form 973 Part C and Part D read these rows.

- [#5603](https://github.com/Urigo/accounter-fullstack/pull/5603) [`e6ce214`](https://github.com/Urigo/accounter-fullstack/commit/e6ce21481f96fe5d1f3f69ad73a72439172c92db) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The tax incentives section of the admin business page has a field for the year of the venture
  capital investment (form 973, field 4), and the worker profile has an R&D employee setting (form 973
  Part B, row 14).

- [#5609](https://github.com/Urigo/accounter-fullstack/pull/5609) [`569a1c9`](https://github.com/Urigo/accounter-fullstack/commit/569a1c9c74f5be32af983152fddd411e4911dea3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The form 973 profile editor labels the two Part F attribution fields as the inputs of rows 36 and 37
  of a technological enterprise (production: direct production costs plus 10%, or a transfer-pricing
  figure; marketing: a transfer-pricing figure), per year and empty for none.

- [#5610](https://github.com/Urigo/accounter-fullstack/pull/5610) [`c321941`](https://github.com/Urigo/accounter-fullstack/commit/c3219416e8dd6d273d54a624b3cc0135892bb59a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 973 shows Parts B, C and D of a technological enterprise on the report page and in the print
  view, with the crossed-out cells of the paper form: the eligibility grid with the verdict and what
  made the enterprise eligible, the benefited intangible assets, and the R&D grid with the nexus
  ratio. A cell that may print a text (Part B rows 12 and 15) can be set to it. The report page has a
  table of the R&D lines by counterparty and tax category with a per-group classification override
  (set, reset to computed, or clear this year's entry), and the profile editor has the Part D inputs:
  whether R&D by an unrelated party abroad qualifies, and the capitalised knowledge acquisitions, each
  inherited from an earlier year unless this year states its own.
  The table warns when an override also changes other counterparties' lines (a charge shared under
  one tax category) and asks for a confirmation, starts an inherited override from its own members, and
  lists overrides that match no line so they can be removed. Parts A to E print on the first page and
  Part F with the declaration on the second.

- [#5446](https://github.com/Urigo/accounter-fullstack/pull/5446) [`4d58753`](https://github.com/Urigo/accounter-fullstack/commit/4d58753ff6087c4fb1b12c48c2ae68b2ded6d6ec) Thanks [@gilgardosh](https://github.com/gilgardosh)! - New Form 973 page (`screens/reports/form-973-report`): the annual notice of a technological /
  preferred enterprise, filled in from the books and the year's profile on the official form, in
  Hebrew and right to left, on two A4 pages that print or save as a PDF. It shows Part A (identity and
  fields 2 to 7), Part E (activity scope), Part F (taxable income by rate, with the cells the
  paper form crosses out, and the ones the company's regimes cannot fill tinted on screen) and the declaration. Cells that are not computed carry
  an on-screen dot, and clicking any cell opens a small form to override it or clear the override. A
  profile editor sets the year's group figures, Part E baseline, competitive-enterprise and
  regulation 10 answers, declaration signer and Part F attribution; each block is saved whole and
  unchanged blocks are kept. In a year that inherits its Part E baseline from an earlier year, the editor
  prefills the inherited figures and names the source year; editing one saves all four for the year,
  and saving another section leaves the year inheriting. The page has a year picker, a banner when the form is not required, and
  an issues panel (printing with errors, or with Parts B to D left to fill in by hand, asks first). The route and links follow in a separate change.

- [#5447](https://github.com/Urigo/accounter-fullstack/pull/5447) [`78d07ec`](https://github.com/Urigo/accounter-fullstack/commit/78d07ec1a1ad634899c3b2a18fee25fbbb87407b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 973 is reachable: the page opens at `/reports/973` (the year is the `year` query parameter,
  like Form 901א), a "Form 973 Report" link joins the reports in the sidebar, and the annual-audit
  step "Generate Tax Compliance Report" now links to it for the year instead of showing "Not
  available yet".

- [#5964](https://github.com/Urigo/accounter-fullstack/pull/5964) [`fce3917`](https://github.com/Urigo/accounter-fullstack/commit/fce39178dc9a11c7d2abdfe7cd48952d59591ae1) Thanks [@Urigo](https://github.com/Urigo)! - In Hebrew, the errors and warnings the server writes are now shown in Hebrew too: ledger and charge
  errors, failed actions, payroll warnings, and the checks of tax forms and files. The names, dates
  and amounts in them stay as they are. English is unchanged.

- [#5351](https://github.com/Urigo/accounter-fullstack/pull/5351) [`23b3a0d`](https://github.com/Urigo/accounter-fullstack/commit/23b3a0d0bcd9a7e7054eb09e0b47c7b5e805b593) Thanks [@gilgardosh](https://github.com/gilgardosh)! - IRS code inputs (business configuration, new business, tax category, sort code default and batch
  business update) are now searchable selects built from the SHAAM 6111 code lists. Options read
  `name (code)`, can be searched by either, and can be cleared; a stored code outside the lists shows
  as `Unknown (code)`. Tax category, business and sort code tables show IRS codes as `name (code)`.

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

- [#6012](https://github.com/Urigo/accounter-fullstack/pull/6012) [`3c8b776`](https://github.com/Urigo/accounter-fullstack/commit/3c8b7764a7c3d64d1276190c53f02c9701146c26) Thanks [@Urigo](https://github.com/Urigo)! - The landing page says how to get in. A "How to get in" section tells a company how to ask for a
  workspace (an email with the questions already written), tells an invited person where their
  invitation is waiting, and points a developer at the code. The "No workspace yet" screen offers the
  same request, with the address you signed in with already in it. The page also follows the light or
  dark theme, with a switch in its header, has an address for each language (`/` in Hebrew, `/en` in
  English), and gives search engines and link previews a title, a description, a picture and
  structured data for each.

- [#5977](https://github.com/Urigo/accounter-fullstack/pull/5977) [`1fae93e`](https://github.com/Urigo/accounter-fullstack/commit/1fae93e8f2023e64c09b533aaa8cc57af47ce11a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Locking a year (annual audit, step 8) first checks every charge dated up to the lock date and
  refuses while one has no ledger, a ledger that differs from what it would generate now, or a
  generation that fails. The step lists those charges; a written reason locks anyway and is logged.

- [#5355](https://github.com/Urigo/accounter-fullstack/pull/5355) [`4c043b6`](https://github.com/Urigo/accounter-fullstack/commit/4c043b635a2bded641fa7d6293df87d30c04e275) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A ledger error for a financial account with no tax category in a currency it books now names the
  account and its number (`Financial account "Broker" (U1234567) is missing a tax category for USD`)
  instead of its ID. `LedgerValidation` gains `missingFinancialAccountTaxCategories` (the account,
  the currency and the business that owns the account), and the charge errors show a "Set USD tax
  category for Broker" link for each. It opens the owning business's accounts tab with that account's
  edit dialog and a row for the missing currency already added, so only the tax category is left to
  choose. The link is `?tab=accounts&editAccount=<id>&currencies=USD`, read alongside the
  `?newAccount=1` prefill link and dropped from the address once the dialog opens.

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

- [#5954](https://github.com/Urigo/accounter-fullstack/pull/5954) [`234e1e4`](https://github.com/Urigo/accounter-fullstack/commit/234e1e4cdf5c0f24173b72c53d4be903a0317596) Thanks [@Urigo](https://github.com/Urigo)! - Handle Payoneer money that arrives as open charges:
  
  - A Payoneer withdrawal and the bank deposit it arrived as are recognised as one transfer. Each side
    gets the other account's business as its suggested counterparty, and the charge with the other side
    is listed first among the charge's matches, to merge with.
  - An incoming payment whose text names an invoice you issued, of the same amount and currency, gets
    that invoice's customer as its suggested counterparty.
  - The manual automations do both when there is no doubt: a withdrawal and a deposit that fit each
    other only and agree to the cent, the bank's fee included, are merged with both counterparties set,
    and a payment is merged into the charge of the one invoice it names. When several transfers of one
    amount fit, only their counterparties are set, and the run says which are left to merge by hand.
  - Two equal Poalim transfers of one day now get one SWIFT fee each, instead of both fees landing in
    the same charge.

- [#5756](https://github.com/Urigo/accounter-fullstack/pull/5756) [`efc8793`](https://github.com/Urigo/accounter-fullstack/commit/efc8793068a87e1e06f05e338547fddf5171949e) Thanks [@Urigo](https://github.com/Urigo)! - Receipts to Issue: income with no receipt yet, oldest payment first, on a page of its own under
  Documents and as a "to issue" badge in the header. The badge opens the oldest payment's receipt
  preview directly, and each business's next payment is marked, since receipts are numbered in the
  order they are issued. The date sort of charges now goes by the debit date of their main
  transactions, not of a fee line: a SWIFT fee is booked on the day the transfer started, which put
  some payments ahead of earlier ones. A receipt drafted from a charge is dated by its overridden
  debit date where there is one, the date the list sorts by.

- [#5190](https://github.com/Urigo/accounter-fullstack/pull/5190) [`e2d2abb`](https://github.com/Urigo/accounter-fullstack/commit/e2d2abbdf834e4ffb38b28d41780c19bfc346861) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add the form 1214 report page (`/reports/1214?year=`, "Form 1214 Report" in the side menu). It
  reports on the active business for a tax year chosen among the years form 1214 supports (the URL's
  year, else the latest; a URL year form 1214 does not support is named in a notice above the
  report it falls back to): the validation errors and warnings grouped by the report field they are
  about, with each rule ID and spec reference and a link to the section to fix; the shareholders,
  company details, required declarations, related companies, R&D investments and record 1000 amounts
  the report is built from, read-only for now; and a button that downloads the file for SHAAM once
  the report has no errors. The annual audit's step 18 now opens this page for the audited year and
  is marked done by hand, and step 6's "Manage Shareholders" opens its shareholders section in a new tab. Step 6's dead
  "Import Data" action is removed.

- [#5193](https://github.com/Urigo/accounter-fullstack/pull/5193) [`5108dce`](https://github.com/Urigo/accounter-fullstack/commit/5108dce7a7baaec3021af2b29be2a490f82edfc8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The form 1214 page (`/reports/1214`) now edits the rest of the 1214 profile. Related companies and
  R&D investments are edited as tables (the form's limits of 3 and 5 are shown as hints, not
  enforced), with the R&D total that the report sends as code 165. The amounts section shows each
  code's computed value next to its override: add, change or remove overrides (an override of 0 is
  kept and suppresses the code; code 165 always follows the R&D investments). A new "Other details"
  section edits the attachments, a changed bank account, other taxable income, the capital-gains
  appendices summary and a qualifying-company purchase. Each block has its own Save and Cancel, saves
  the whole block, shows the server's validation message as is, and refreshes the report's
  validation afterwards. The validation panel links issues in these blocks to the new section.

- [#5191](https://github.com/Urigo/accounter-fullstack/pull/5191) [`be82319`](https://github.com/Urigo/accounter-fullstack/commit/be82319930a15fe6157b4cf28869435dc3e6a8e7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The form 1214 page (`/reports/1214`) now edits the year's shareholders: ID number, name,
  controlling and material flags, dividend, voting and other rights, salaries, other payments and an
  optional link to the shareholder's business. Rows can be added, removed and reordered (the order is
  the report order), and the whole list is saved at once. The table shows the dividend-rights total
  with a hint when it is not 100%, catches format typos, repeated IDs and more than 99 rows before
  saving, and offers to copy last year's shareholders into a year that has none. Switching the year,
  leaving the page, reloading it or closing the tab with unsaved edits asks first. The business picker
  offers only the active business's own businesses, the only ones a shareholder can be linked to.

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

- [#6018](https://github.com/Urigo/accounter-fullstack/pull/6018) [`eaea936`](https://github.com/Urigo/accounter-fullstack/commit/eaea93622d3b469555e5d8f08ef4d58be53f9625) Thanks [@Urigo](https://github.com/Urigo)! - A company asks for a workspace from inside the app. Someone who signed in and has no workspace
  fills in a short form on the "No workspace yet" screen: the company's name and number, the banks and
  cards it uses, and optionally its accountant. The request is stored with the address they signed in
  with, shows as "Request received", and can be edited until it is answered. Super-admins see the open
  requests in a **Requests** tab of the admin dashboard, with a count. Approving one opens the
  create-tenant form filled from the request, and creating the tenant invites the person who asked:
  the invitation appears on the same screen they sent the request from. Declining one takes an
  optional reason, which the requester reads there before sending a new request. The landing page now
  sends a company to create a login first, and keeps the email for anyone who would rather write.

- [#5944](https://github.com/Urigo/accounter-fullstack/pull/5944) [`ef7ffee`](https://github.com/Urigo/accounter-fullstack/commit/ef7ffeedd26b81e282a61647033cb21b2115589f) Thanks [@Urigo](https://github.com/Urigo)! - The header's deadlines menu also lists the month's salary payments: Israeli salaries by the 1st of
  the next month and, for businesses with Deel connected, Deel salaries by the 23rd of the month.

- [#5853](https://github.com/Urigo/accounter-fullstack/pull/5853) [`0d7d652`](https://github.com/Urigo/accounter-fullstack/commit/0d7d6529835612b34dd3d1389e8100b2651e864f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - **A booked securities fair value charge that no longer matches the current data is now flagged.**
  `annualFinancialCharges` has a new `securitiesFairValueChargeStatus` field. It compares the charge's
  stored ledger with a fresh generation from the current holdings, executions and 31/12 prices, and
  says which securities were added, removed or changed. It also lists the holdings that still have no
  31/12 price, and other holdings that cannot be measured. In the annual audit, step 04 shows such a
  charge as **Out of date** or **Incomplete** instead of done, says what changed and offers to
  regenerate it. After the ledger lock it says the charge can no longer be regenerated. The
  securities year-end prices screen shows the same warning, and checks the charge again after prices
  are saved.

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

- [#5244](https://github.com/Urigo/accounter-fullstack/pull/5244) [`31245bc`](https://github.com/Urigo/accounter-fullstack/commit/31245bc7ff43845e8dd30d20f49042ce5661f96d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Securities holdings can be narrowed to one account. The securities screen and a security's business
  tab gain an account picker: "All accounts" keeps the combined view, and picking one recomputes the
  positions (and, on the business tab, the execution history) from that account's executions only.
  `securityHoldings` and `securityBusinessHistory` take an optional `financialAccountId`, and the new
  `securityAccounts` query and `SecurityBusinessHistory.accounts` list the accounts securities were
  traded in.

- [#4841](https://github.com/Urigo/accounter-fullstack/pull/4841) [`6a8d251`](https://github.com/Urigo/accounter-fullstack/commit/6a8d2511dd05fc6dda0a0fec2795865b838c0678) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add **Reports → Securities Semi-Annual Report** (Income Tax Ordinance s.91(d)): the accountant's
  seven-line letter in Hebrew with English subtitles, the calculation behind it, and appendices of
  every sale and income record. A missing securities expense category can be set from the report's
  issues. _Print / Save PDF_ prints it on A4 under a file name of the report's year and half.

- [#4911](https://github.com/Urigo/accounter-fullstack/pull/4911) [`e3002e6`](https://github.com/Urigo/accounter-fullstack/commit/e3002e696f79c484e075eceb1bc532f4f88a0eb9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A Securities card in the admin business page's Admin tab shows the tenant's whole securities ledger
  configuration in one place: the foreign-securities business, the sort code new securities tax
  categories are created under, and the tax category of every securities key. A business owner or
  accountant can assign, change or clear each setting, or create a missing tax category from its row
  through the quick-fix dialog. Save sends only the changed fields, and a server-side validation
  error is shown in the error toast. The card is hidden from other roles and on other businesses'
  pages.

- [#4669](https://github.com/Urigo/accounter-fullstack/pull/4669) [`e12d29b`](https://github.com/Urigo/accounter-fullstack/commit/e12d29bd67edffd02220d0f45d502c29352c7f08) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A charge's ledger errors now offer a quick-fix for each missing securities tax category (dividend
  and bond interest income, withholding tax, gain/loss from sale of foreign securities): pick an
  existing tax category, or create one under the securities sort code (optionally remembering that
  sort code). The choice is saved for future securities charges and the charge's ledger is
  regenerated with it.

- [#5348](https://github.com/Urigo/accounter-fullstack/pull/5348) [`51b3ff0`](https://github.com/Urigo/accounter-fullstack/commit/51b3ff054d924580624e19bfd3325c46d3867c20) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Split securities holdings into two groups, Marketable and Long-Term Investments, each with its own
  tax categories. Each security has a group (`isTradable`: Marketable when true, the default), set
  from its business page or with the `updateSecurityBusinessTradability` mutation. A securities
  financial account now keeps a Long-Term Investments tax category per currency next to its usual
  (Marketable) one (`CurrencyTaxCategory.nonTradableTaxCategory`, edited in the account dialog), and
  the securities ledger books a Long-Term Investments security's buys, sales and stock dividends under
  it. A missing one gets a quick-fix button in the charge's errors. Set the account's Long-Term
  Investments categories before moving a security there, and regenerate the ledger of its charges
  after changing its group.

- [#5100](https://github.com/Urigo/accounter-fullstack/pull/5100) [`0704737`](https://github.com/Urigo/accounter-fullstack/commit/0704737c549842534b132d2f557216220620227a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - SHAAM 6111: the header is read from where each fact already lives, and unset facts are flagged.
  The industry code, business type and reporting, accounting and bookkeeping methods are new admin
  business fields (business page, admin tab); the currency follows the admin context's local
  currency; IFRS and partnership come from the year's form 1214 declarations (882, 876); the
  software registration number is Accounter's. Only what is the 6111's own (the audit opinion, which
  is required, amounts in thousands, the IFRS option and partnership shares) is stored per business
  and year, and edited on the 6111 header tab. The business description comes from the year's form
  1214 profile, and the file numbers from the company identity.
  
  Tax-adjustment lines 120/130 (depreciation), 182 (financing expenses on tax debts) and 183
  (donations, from a new `donationsTaxCategoryId` admin-context category) are computed alongside the
  gross 190/200 lines. Donations are added back on 183 only: the tax computation leaves them out of
  taxable income until the section 46 credit is computed. Any non-total line takes a manual,
  audit-logged amount through the new `updateShaam6111Settings` mutation, with a warning when that
  moves taxable income (400, 500) away from the tax computation; the never-implemented
  `updateShaam6111` and `shaam6111ByYear` are kept, deprecated. The tax computation uses the reported
  business's admin context and sort codes. Annual audit step 16 can only be marked done once the year's 6111
  validates, and is not ready when the report cannot be computed. The generator right-aligns the
  business description, per the spec. The MCP `accounter_update_admin_context` tool sets the
  donations category too.

- [#5395](https://github.com/Urigo/accounter-fullstack/pull/5395) [`297744a`](https://github.com/Urigo/accounter-fullstack/commit/297744a589c2e1833ec1fbf4d5e8ed0d4fcb7e2d) Thanks [@Urigo](https://github.com/Urigo)! - Super-admin dashboard. The new `adminTenants` query lists every tenant with its country,
  registration date, member count, pending invitations and latest invitation; it refuses anyone who is
  not a super-admin. It reads across tenants by widening the RLS read scope for one transaction, so the
  super-admin is not made a member of any tenant. In the client, a "Super Admin" sidebar link (desktop
  and mobile, super-admins only) opens `/admin`, which lists the tenants and creates new ones from a
  dialog; the "Create Tenant" user-menu item is gone, and `/admin/create-tenant` redirects to the
  dialog. `bootstrapNewClient` now refuses a business name a tenant was already created under: the
  tenant id comes from the name, so the second create used to reuse the first tenant and invite the new
  owner into it.

- [#5974](https://github.com/Urigo/accounter-fullstack/pull/5974) [`857135e`](https://github.com/Urigo/accounter-fullstack/commit/857135e38be596b4439ed5f283f2c2310b584a67) Thanks [@Urigo](https://github.com/Urigo)! - Show the full SWIFT message of a foreign transfer. A transaction that came from one has a "SWIFT"
  button next to its amount, which opens the sender as the bank received it, the references, the
  ordered and settled amounts, the banks on the way, the payment details and the charges. The same
  fields are on `Transaction.swiftTransfer` in the API. The bank scrape already stored them, so
  transfers scraped before this are covered too.

- [#5279](https://github.com/Urigo/accounter-fullstack/pull/5279) [`047fc3b`](https://github.com/Urigo/accounter-fullstack/commit/047fc3be314221dfdca5198a01b299cc0de97ca8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax category page: a Balance tab with the running balance of the current year, and a full-screen
  ledger summary at `/tax-categories/:id/ledger`. The business Balance tab gains the same year filter,
  defaulting to all years.

- [#5280](https://github.com/Urigo/accounter-fullstack/pull/5280) [`2c7358f`](https://github.com/Urigo/accounter-fullstack/commit/2c7358f21ba439e4aef4478f498c3b43b2a2027e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax category page: a Businesses tab listing the businesses whose default is this category, with a
  link into the businesses directory filtered by it.

- [#5269](https://github.com/Urigo/accounter-fullstack/pull/5269) [`f7b153d`](https://github.com/Urigo/accounter-fullstack/commit/f7b153ddf6be216257e04c5db3d79edbbf16b58a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a read-only tax category page at `/tax-categories/:taxCategoryId`, with a header (name, status,
  sort code, IRS code, creation month) and a Details tab. Tax category names on the Tax Categories
  list now link to it.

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

- [#5281](https://github.com/Urigo/accounter-fullstack/pull/5281) [`8f558a9`](https://github.com/Urigo/accounter-fullstack/commit/8f558a96335672e4a2a2cc4be69c744bfc1d7a17) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax category names link to the tax category page on the charges list, the charge matches and the
  financial account cards.

- [#5619](https://github.com/Urigo/accounter-fullstack/pull/5619) [`eaf703d`](https://github.com/Urigo/accounter-fullstack/commit/eaf703d06cb06f065ccc334b259a51a8eea3735b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax categories take a `revalueAtYearEnd` flag (`tax_categories.revalue_at_year_end`, off by
  default). The year-end exchange revaluation charge (`generateRevaluationCharge`) also revalues the
  foreign-currency balance of every flagged tax category of the business, in each currency it holds,
  against the exchange revaluation tax category, as it does the tax categories of the financial
  accounts. It is for balances held with a supplier in foreign currency, such as Deel credits and
  deposits. A flagged tax category that is also an account's is revalued once, as the account's. The
  flag is set on the tax category page and form, shown in the tax categories table, and accepted by
  `insertTaxCategory`, `updateTaxCategory` and the MCP `accounter_create_tax_category` tool. It takes
  effect when the revaluation charge's ledger is generated again.

- [#5481](https://github.com/Urigo/accounter-fullstack/pull/5481) [`98425e0`](https://github.com/Urigo/accounter-fullstack/commit/98425e03a91d1384c16210968463eb409e5d2103) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax category selects now offer to create a missing tax category: when the search text matches none,
  a "Create tax category" item opens the new tax category dialog with its name pre-filled, and the new
  tax category is selected once created. Used in the edit charge form, the new business dialog, the
  business configuration, the businesses batch update, the financial account dialog, the depreciation
  settings and records, and the Deel bookkeeping accounts.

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

- [#5474](https://github.com/Urigo/accounter-fullstack/pull/5474) [`0f5b852`](https://github.com/Urigo/accounter-fullstack/commit/0f5b85294e4e2bffd784bb14e39a36ac201dd10e) Thanks [@Urigo](https://github.com/Urigo)! - A "Transfer Beneficiaries" page (Master Data → Transfer Beneficiaries, `/businesses/transfer-beneficiaries`)
  lists the saved payees of foreign bank transfers with the business each one is. Pick a business
  for a beneficiary that has none, or clear one, and later transfers to it get that business as their
  counterparty. A switch narrows the list to the beneficiaries still without a business.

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

- [#5730](https://github.com/Urigo/accounter-fullstack/pull/5730) [`cca51cc`](https://github.com/Urigo/accounter-fullstack/commit/cca51ccc1b163f91fb9ad9c23b0e8f931d8ea2cf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Vacation and sick days get one meaning per column, and the vacation reserve is rebuilt on them.
  
  - `salaries` records days taken (`vacation_days_taken`, `sickness_days_taken`), days accrued
    (`vacation_days_accrued`, renamed from `added_vacation_days`, and `sickness_days_accrued`), days
    redeemed for pay (`vacation_days_redeemed`) and the true month-end balance, plus the `source` of
    the record (import, payroll engine or manual). The migration turns imported rows' "minus the days
    taken" into days taken, keeps the balances the payroll engine wrote, and records an audit entry
    for every positive value it could not classify.
  - Opening balances per employee (`employee_leave_balances`, `setEmployeeLeaveBalance`,
    `deleteEmployeeLeaveBalance`), entered on the worker page's new Leave balances tab.
  - The payroll engine and the vacation reserve walk the balance forward from the latest known one
    (a recorded balance, an opening balance or the start of work), with the statutory accrual for the
    employee's seniority, job share and week. A monthly employee's start month accrues only its
    employed part, to the half day. An imported month with no leave no longer reads as a balance
    of 0.
  - The reserve values each employee's balance at a full-time day's wage, checked against their
    December salary record (an active employee without one stops the reserve). Monthly staff are
    valued at their regular pay (the employment terms when December is prorated or unpaid), over
    21.67 working days a month for a 5-day week or 25 for a 6-day week; hourly staff at the higher of
    their 3-month and 12-month average hourly pay, times a full day. A business can set the two
    divisors in its admin context (`vacationReserveDivisorFiveDayWeek`,
    `vacationReserveDivisorSixDayWeek`), and can turn on the employer's costs on that pay (Bituach
    Leumi, pension, severance under section 14, training fund) with
    `vacationReserveIncludeEmployerCosts`: derived from each employee's December record, or a flat
    `vacationReserveEmployerCostRate`. They are off by default, so the reserve stays the vacation pay
    alone, as before. A negative balance is floored
    at 0, and one error names every employee whose provision cannot be calculated.
    `vacationReserveSchedule(year)` shows the calculation line by line.
  - The salary record form has separate fields for days accrued, taken, redeemed and the month-end
    balance. `addedVacationDays` is deprecated in favour of `vacationDaysAccrued`.

- [#4610](https://github.com/Urigo/accounter-fullstack/pull/4610) [`915b906`](https://github.com/Urigo/accounter-fullstack/commit/915b906c13b6668d49e94c817914c64a40929ad4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The VAT report summary card now shows the server's `summary`: the month's totals exactly as filed in
  the PCN874 header.
  
  The card used to reduce the report rows itself, with its own definitions: taxable sales included
  zero-VAT rows, "Equipment Inputs" was the pre-VAT amount of property expenses, and the total VAT
  subtracted every expense row, including the entry types the PCN874 header leaves out. It now reads
  `VatReportResult.summary` and computes nothing on its own.
  
  Labels follow the PCN874 meaning of each figure. "Taxable Sales Total" is now "Taxable Sales
  Amount", "Equipment Inputs" is now "Equipment Inputs VAT" (a VAT amount, as filed), and "Total VAT
  Amount" is now "Total VAT", marked as to pay or to receive. The card also shows "Other Inputs VAT"
  and the sales and input record counts, and takes the currency from the server instead of assuming
  ILS.
  
  Expect the numbers to change for some months. That is intended: where the card and the generated
  PCN874 file disagreed, the card now shows what is filed. The summary always covers the whole month,
  so it no longer changes with the charge type filter, and the card says so.

- [#5369](https://github.com/Urigo/accounter-fullstack/pull/5369) [`80a3118`](https://github.com/Urigo/accounter-fullstack/commit/80a31181cfc959657683d80671077041696bcfeb) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Documents tables suggest a zero VAT for a document that has no VAT amount when its counterparty is a
  business outside your locality: the VAT cell shows a highlighted 0 with a confirm button, like the
  counterparty and amount suggestions.

### Patch Changes

- [#4571](https://github.com/Urigo/accounter-fullstack/pull/4571) [`d394530`](https://github.com/Urigo/accounter-fullstack/commit/d394530d88cdc1243de19bd7a804acdc3fb26eac) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.28.2` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.28.2) (from `2.28.0`, in `dependencies`)
    - Updated dependency [`@tanstack/react-table@9.2.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/9.2.5) (from `9.2.4`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.5` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.5) (from `18.0.4`, in `dependencies`)
    - Updated dependency [`react-day-picker@10.0.2` ↗︎](https://www.npmjs.com/package/react-day-picker/v/10.0.2) (from `10.0.1`, in `dependencies`)

- [#4587](https://github.com/Urigo/accounter-fullstack/pull/4587) [`5520c9a`](https://github.com/Urigo/accounter-fullstack/commit/5520c9a303d38e3056183cc194914ac447bf9454) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.49.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.49.0) (from `1.48.0`, in `dependencies`)

- [#4588](https://github.com/Urigo/accounter-fullstack/pull/4588) [`51ad19b`](https://github.com/Urigo/accounter-fullstack/commit/51ad19b3a67265cb64aeae1e1453ac69b73c0eeb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.5.1` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.5.1) (from `2.4.5`, in `dependencies`)

- [#4593](https://github.com/Urigo/accounter-fullstack/pull/4593) [`dc1d52f`](https://github.com/Urigo/accounter-fullstack/commit/dc1d52f91eb54398fc55620a188c8c79760aae4f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.28.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.28.0) (from `2.27.0`, in `dependencies`)

- [#4597](https://github.com/Urigo/accounter-fullstack/pull/4597) [`474239d`](https://github.com/Urigo/accounter-fullstack/commit/474239da1aac5ea507fd5feccddbf603e44fca8d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`pdfjs-dist@6.4.299` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/6.4.299) (from `6.3.289`, in `dependencies`)

- [#4598](https://github.com/Urigo/accounter-fullstack/pull/4598) [`0d4ffe6`](https://github.com/Urigo/accounter-fullstack/commit/0d4ffe68419de4c4fab8e2a2e5c4cb873800ccc6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.34.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.34.0) (from `16.33.0`, in `dependencies`)

- [#4599](https://github.com/Urigo/accounter-fullstack/pull/4599) [`a73eb6a`](https://github.com/Urigo/accounter-fullstack/commit/a73eb6acfe3f61f96f84e1c7967caf4007288109) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.51.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.51.0) (from `1.49.0`, in `dependencies`)

- [#4601](https://github.com/Urigo/accounter-fullstack/pull/4601) [`3743aff`](https://github.com/Urigo/accounter-fullstack/commit/3743aff712cf69e69333bbd4783ea30f1dd1fa97) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-table@9.2.6` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/9.2.6) (from `9.2.5`, in `dependencies`)

- [#4608](https://github.com/Urigo/accounter-fullstack/pull/4608) [`5dda59a`](https://github.com/Urigo/accounter-fullstack/commit/5dda59ac30a23d721d39e36fe80fd64f0df35944) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.52.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.52.0) (from `1.51.0`, in `dependencies`)

- [#4624](https://github.com/Urigo/accounter-fullstack/pull/4624) [`dbf9882`](https://github.com/Urigo/accounter-fullstack/commit/dbf988287aef6cb34dc090923db2d4f35d9e6ced) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`radix-ui@1.7.0` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.7.0) (from `1.6.7`, in `dependencies`)

- [#4634](https://github.com/Urigo/accounter-fullstack/pull/4634) [`9c833a1`](https://github.com/Urigo/accounter-fullstack/commit/9c833a1af7a27d9aa0677e8db3648f061ea98439) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-table@9.2.8` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/9.2.8) (from `9.2.6`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.7` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.7) (from `18.0.5`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.5.2` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.5.2) (from `2.5.1`, in `dependencies`)

- [#4645](https://github.com/Urigo/accounter-fullstack/pull/4645) [`5097b5e`](https://github.com/Urigo/accounter-fullstack/commit/5097b5e719d058a7c84c0fe55a6d099289ec1e68) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@mui/material@9.5.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.5.0) (from `9.4.0`, in `dependencies`)

- [#4650](https://github.com/Urigo/accounter-fullstack/pull/4650) [`17d79c9`](https://github.com/Urigo/accounter-fullstack/commit/17d79c9a794f164297bef2330e87062ce0bc5172) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.55.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.55.0) (from `1.52.0`, in `dependencies`)

- [#4654](https://github.com/Urigo/accounter-fullstack/pull/4654) [`e75b439`](https://github.com/Urigo/accounter-fullstack/commit/e75b43955e8b161cbd859aeb4ef33d546e0ff69e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.35.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.35.0) (from `16.34.0`, in `dependencies`)

- [#4656](https://github.com/Urigo/accounter-fullstack/pull/4656) [`d316b7b`](https://github.com/Urigo/accounter-fullstack/commit/d316b7bc167a0a0a0857ce937578e41510c51f35) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.90.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.90.0) (from `7.89.0`, in `dependencies`)

- [#4663](https://github.com/Urigo/accounter-fullstack/pull/4663) [`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.6.7` ↗︎](https://www.npmjs.com/package/zod/v/4.6.7) (from `4.6.5`, in `dependencies`)

- [#4668](https://github.com/Urigo/accounter-fullstack/pull/4668) [`9666151`](https://github.com/Urigo/accounter-fullstack/commit/966615176f3ba7343ae267d244fd6cf8f21fe034) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`radix-ui@1.8.1` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.8.1) (from `1.7.0`, in `dependencies`)

- [#4683](https://github.com/Urigo/accounter-fullstack/pull/4683) [`088fa89`](https://github.com/Urigo/accounter-fullstack/commit/088fa89321fc57dac3766097a9fd3cdabb2042b9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-table@9.3.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/9.3.1) (from `9.2.8`, in `dependencies`)

- [#4684](https://github.com/Urigo/accounter-fullstack/pull/4684) [`8a9c5be`](https://github.com/Urigo/accounter-fullstack/commit/8a9c5be6042af604d8ca8058aa1a0b0965579cfc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.58.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.58.0) (from `1.55.0`, in `dependencies`)

- [#4694](https://github.com/Urigo/accounter-fullstack/pull/4694) [`eebf9fb`](https://github.com/Urigo/accounter-fullstack/commit/eebf9fb4ff14f444e27f5b80697d046098b16c76) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.57.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.57.0) (from `1.55.0`, in `dependencies`)

- [#4725](https://github.com/Urigo/accounter-fullstack/pull/4725) [`6a5f5b6`](https://github.com/Urigo/accounter-fullstack/commit/6a5f5b68ac675498cc3164ffc960d20c5524623c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@5.9.2` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.9.2) (from `5.9.1`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.8` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.8) (from `18.0.7`, in `dependencies`)
    - Updated dependency [`react@19.3.1` ↗︎](https://www.npmjs.com/package/react/v/19.3.1) (from `19.3.0`, in `dependencies`)
    - Updated dependency [`react-dom@19.3.1` ↗︎](https://www.npmjs.com/package/react-dom/v/19.3.1) (from `19.3.0`, in `dependencies`)

- [#4735](https://github.com/Urigo/accounter-fullstack/pull/4735) [`7f7ba52`](https://github.com/Urigo/accounter-fullstack/commit/7f7ba5207ac712488aa318477d54145e19c67079) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.58.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.58.0) (from `1.57.0`, in `dependencies`)

- [#4739](https://github.com/Urigo/accounter-fullstack/pull/4739) [`e016edf`](https://github.com/Urigo/accounter-fullstack/commit/e016edf873da7b3018c4ab6a1b5e97e3fca3feac) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.61.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.61.0) (from `1.58.0`, in `dependencies`)

- [#4741](https://github.com/Urigo/accounter-fullstack/pull/4741) [`780fb53`](https://github.com/Urigo/accounter-fullstack/commit/780fb535e6bddc17be536b36f5f2cafc27231762) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@6.0.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/6.0.0) (from `5.9.2`, in `dependencies`)

- [#4771](https://github.com/Urigo/accounter-fullstack/pull/4771) [`b13ce9c`](https://github.com/Urigo/accounter-fullstack/commit/b13ce9c11b690909367418625e2307421bae54f2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`chart.js@4.6.1` ↗︎](https://www.npmjs.com/package/chart.js/v/4.6.1) (from `4.5.1`, in `dependencies`)
    - Updated dependency [`react-hook-form@7.91.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.91.0) (from `7.90.0`, in `dependencies`)
    - Updated dependency [`zustand@5.0.16` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.16) (from `5.0.15`, in `dependencies`)

- [#4772](https://github.com/Urigo/accounter-fullstack/pull/4772) [`593ec81`](https://github.com/Urigo/accounter-fullstack/commit/593ec810870358bee0d9d0b5806e03bd32ee735b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`chart.js@4.6.1` ↗︎](https://www.npmjs.com/package/chart.js/v/4.6.1) (from `4.5.1`, in `dependencies`)
    - Updated dependency [`react-hook-form@7.91.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.91.0) (from `7.90.0`, in `dependencies`)
    - Updated dependency [`zustand@5.0.16` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.16) (from `5.0.15`, in `dependencies`)

- [#4773](https://github.com/Urigo/accounter-fullstack/pull/4773) [`f92ab61`](https://github.com/Urigo/accounter-fullstack/commit/f92ab612b56409ed71d733e888b62838b5300fbf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`chart.js@4.6.1` ↗︎](https://www.npmjs.com/package/chart.js/v/4.6.1) (from `4.5.1`, in `dependencies`)
    - Updated dependency [`react-hook-form@7.91.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.91.0) (from `7.90.0`, in `dependencies`)
    - Updated dependency [`zustand@5.0.16` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.16) (from `5.0.15`, in `dependencies`)

- [#4780](https://github.com/Urigo/accounter-fullstack/pull/4780) [`793503f`](https://github.com/Urigo/accounter-fullstack/commit/793503fb68471a79873c86f572509f783230935f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@6.0.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/6.0.0) (from `5.9.2`, in `dependencies`)
    - Updated dependency [`lucide-react@1.61.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.61.0) (from `1.58.0`, in `dependencies`)

- [#4782](https://github.com/Urigo/accounter-fullstack/pull/4782) [`12a3ede`](https://github.com/Urigo/accounter-fullstack/commit/12a3ede0448264b9d8c68d51a7ffb5126297d6bb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zustand@5.0.16` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.16) (from `5.0.15`, in `dependencies`)

- [#4799](https://github.com/Urigo/accounter-fullstack/pull/4799) [`5fef4f2`](https://github.com/Urigo/accounter-fullstack/commit/5fef4f28da8b40d0f4ee44cecf76bd83a32442f3) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`chart.js@4.6.1` ↗︎](https://www.npmjs.com/package/chart.js/v/4.6.1) (from `4.5.1`, in `dependencies`)

- [#4805](https://github.com/Urigo/accounter-fullstack/pull/4805) [`58706cd`](https://github.com/Urigo/accounter-fullstack/commit/58706cdbdb2a69e3c4b0a1f360645216c3314c1c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.91.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.91.0) (from `7.90.0`, in `dependencies`)

- [#4808](https://github.com/Urigo/accounter-fullstack/pull/4808) [`1df0199`](https://github.com/Urigo/accounter-fullstack/commit/1df0199e1c074204e967ac04af3e9dea08dc64cc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`dotenv@18.0.9` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.9) (from `18.0.8`, in `dependencies`)

- [#4815](https://github.com/Urigo/accounter-fullstack/pull/4815) [`087d062`](https://github.com/Urigo/accounter-fullstack/commit/087d062efe00edb37346c3b7938a1d6fc991296b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.36.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.36.0) (from `16.35.0`, in `dependencies`)

- [#4851](https://github.com/Urigo/accounter-fullstack/pull/4851) [`3280ad8`](https://github.com/Urigo/accounter-fullstack/commit/3280ad8df1a6a7002a2a7ce827d6d64fd1dc29e8) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.29.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.29.0) (from `2.28.2`, in `dependencies`)

- [#4852](https://github.com/Urigo/accounter-fullstack/pull/4852) [`01e40b4`](https://github.com/Urigo/accounter-fullstack/commit/01e40b425bc4b3a55cba5a59552995b02d610709) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.62.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.62.0) (from `1.61.0`, in `dependencies`)

- [#4858](https://github.com/Urigo/accounter-fullstack/pull/4858) [`0c9a9e5`](https://github.com/Urigo/accounter-fullstack/commit/0c9a9e5ba46b1cd7e2ba17fd50d1d9b9b0d7d11d) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@7.0.6` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/7.0.6) (from `7.0.5`, in `dependencies`)

- [#4860](https://github.com/Urigo/accounter-fullstack/pull/4860) [`37ac2cf`](https://github.com/Urigo/accounter-fullstack/commit/37ac2cf626f029221150149f3c16b6b76d3a0477) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.29.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.29.0) (from `2.28.2`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.9` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.9) (from `18.0.8`, in `dependencies`)
    - Updated dependency [`lucide-react@1.62.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.62.0) (from `1.61.0`, in `dependencies`)
    - Updated dependency [`simple-icons@16.36.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.36.0) (from `16.35.0`, in `dependencies`)

- [#4874](https://github.com/Urigo/accounter-fullstack/pull/4874) [`1dec193`](https://github.com/Urigo/accounter-fullstack/commit/1dec19379335c45fe21a7d4bd7667921783ac8da) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@6.0.2` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/6.0.2) (from `6.0.0`, in `dependencies`)
    - Updated dependency [`react-router-dom@7.18.5` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.5) (from `7.18.4`, in `dependencies`)

- [#4875](https://github.com/Urigo/accounter-fullstack/pull/4875) [`b924834`](https://github.com/Urigo/accounter-fullstack/commit/b924834c279b90834c839d760f6da1ae9cdcd386) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.66.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.66.0) (from `1.62.0`, in `dependencies`)

- [#4882](https://github.com/Urigo/accounter-fullstack/pull/4882) [`3aa073e`](https://github.com/Urigo/accounter-fullstack/commit/3aa073e5f3aec1d64953283fd5d6f81e4fca4bb7) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.30.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.30.0) (from `2.29.0`, in `dependencies`)

- [#4883](https://github.com/Urigo/accounter-fullstack/pull/4883) [`c0742d5`](https://github.com/Urigo/accounter-fullstack/commit/c0742d56f56db5348862b128d064d53d883a3d05) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.6.0` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.6.0) (from `2.5.2`, in `dependencies`)

- [#4887](https://github.com/Urigo/accounter-fullstack/pull/4887) [`035d6d2`](https://github.com/Urigo/accounter-fullstack/commit/035d6d20b9272fd5d5e631ea22cb597737be75df) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@7.0.5` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/7.0.5) (from `6.0.2`, in `dependencies`)

- [#4889](https://github.com/Urigo/accounter-fullstack/pull/4889) [`f2badae`](https://github.com/Urigo/accounter-fullstack/commit/f2badae18d859d2d43594b5179579664fe32a3c6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`pdfjs-dist@6.5.438` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/6.5.438) (from `6.4.299`, in `dependencies`)

- [#4894](https://github.com/Urigo/accounter-fullstack/pull/4894) [`aceaaf6`](https://github.com/Urigo/accounter-fullstack/commit/aceaaf6e20b5f77623489edd58ce5dc10cde0969) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.30.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.30.0) (from `2.29.0`, in `dependencies`)
    - Updated dependency [`@hookform/resolvers@6.0.2` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/6.0.2) (from `6.0.0`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.6.0` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.6.0) (from `2.5.2`, in `dependencies`)
    - Updated dependency [`lucide-react@1.66.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.66.0) (from `1.62.0`, in `dependencies`)
    - Updated dependency [`react-router-dom@7.18.5` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.5) (from `7.18.4`, in `dependencies`)

- [#4895](https://github.com/Urigo/accounter-fullstack/pull/4895) [`22fa0ec`](https://github.com/Urigo/accounter-fullstack/commit/22fa0ec02054f9286449c18253315fdad8394650) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.30.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.30.0) (from `2.29.0`, in `dependencies`)
    - Updated dependency [`@hookform/resolvers@6.0.2` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/6.0.2) (from `6.0.0`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.6.0` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.6.0) (from `2.5.2`, in `dependencies`)
    - Updated dependency [`lucide-react@1.66.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.66.0) (from `1.62.0`, in `dependencies`)
    - Updated dependency [`react-router-dom@7.18.5` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.5) (from `7.18.4`, in `dependencies`)

- [#4896](https://github.com/Urigo/accounter-fullstack/pull/4896) [`c1a9d43`](https://github.com/Urigo/accounter-fullstack/commit/c1a9d43cc77faa4b88ab8a9b0322d8dfe39c1a97) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.30.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.30.0) (from `2.29.0`, in `dependencies`)
    - Updated dependency [`@hookform/resolvers@6.0.2` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/6.0.2) (from `6.0.0`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.6.0` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.6.0) (from `2.5.2`, in `dependencies`)
    - Updated dependency [`lucide-react@1.66.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.66.0) (from `1.62.0`, in `dependencies`)
    - Updated dependency [`react-router-dom@7.18.5` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.5) (from `7.18.4`, in `dependencies`)

- [#4900](https://github.com/Urigo/accounter-fullstack/pull/4900) [`3215f80`](https://github.com/Urigo/accounter-fullstack/commit/3215f80bcd749eb68768c5722d772d8f107275a0) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.67.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.67.0) (from `1.66.0`, in `dependencies`)

- [#4913](https://github.com/Urigo/accounter-fullstack/pull/4913) [`0331df4`](https://github.com/Urigo/accounter-fullstack/commit/0331df4e3289bbce5a5dc236b09732d5ed35a892) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`lucide-react@1.67.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.67.0) (from `1.66.0`, in `dependencies`)

- [#4914](https://github.com/Urigo/accounter-fullstack/pull/4914) [`89ae7a9`](https://github.com/Urigo/accounter-fullstack/commit/89ae7a990e6c9bc2c24843b7c26b7eeb3fdbd404) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`dotenv@18.0.10` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.10) (from `18.0.9`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.6.4` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.6.4) (from `2.6.0`, in `dependencies`)

- [#4915](https://github.com/Urigo/accounter-fullstack/pull/4915) [`5f90cfa`](https://github.com/Urigo/accounter-fullstack/commit/5f90cfad6094a548ca17bebfba12808bdad1f7c6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.68.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.68.0) (from `1.67.0`, in `dependencies`)

- [#4923](https://github.com/Urigo/accounter-fullstack/pull/4923) [`40572a6`](https://github.com/Urigo/accounter-fullstack/commit/40572a61467039821782104d41c45ed10faa2448) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`graphql@16.15.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.15.0) (from `16.14.2`, in `dependencies`)

- [#4930](https://github.com/Urigo/accounter-fullstack/pull/4930) [`5c9ff62`](https://github.com/Urigo/accounter-fullstack/commit/5c9ff62119425f5c30e6ab90f19b60c813e77e10) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zustand@5.1.0` ↗︎](https://www.npmjs.com/package/zustand/v/5.1.0) (from `5.0.16`, in `dependencies`)

- [#4935](https://github.com/Urigo/accounter-fullstack/pull/4935) [`4fe7181`](https://github.com/Urigo/accounter-fullstack/commit/4fe7181fb8242420a8a7dc1d58bfdd3ca2b159e1) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.37.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.37.0) (from `16.36.0`, in `dependencies`)

- [#4940](https://github.com/Urigo/accounter-fullstack/pull/4940) [`b9a2faa`](https://github.com/Urigo/accounter-fullstack/commit/b9a2faa54e5630c31a651f2b33c6e7d7f3a36249) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.73.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.73.0) (from `1.68.0`, in `dependencies`)

- [#4944](https://github.com/Urigo/accounter-fullstack/pull/4944) [`f8c8a19`](https://github.com/Urigo/accounter-fullstack/commit/f8c8a19c958ae9775dae627a2f2ecd34830a98e9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.92.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.92.0) (from `7.91.0`, in `dependencies`)

- [#4949](https://github.com/Urigo/accounter-fullstack/pull/4949) [`42d6431`](https://github.com/Urigo/accounter-fullstack/commit/42d64314848ca0fa680e3c34a015a7ff081b0e60) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@7.0.6` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/7.0.6) (from `7.0.5`, in `dependencies`)

- [#4974](https://github.com/Urigo/accounter-fullstack/pull/4974) [`85a6511`](https://github.com/Urigo/accounter-fullstack/commit/85a6511641c0f0b5d3d7701ec26ae5affc3d0cdc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.38.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.38.0) (from `16.37.0`, in `dependencies`)

- [#4984](https://github.com/Urigo/accounter-fullstack/pull/4984) [`c256a10`](https://github.com/Urigo/accounter-fullstack/commit/c256a10b3ec6d0a493ccaff3c345ae1d6fa827cd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@7.0.7` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/7.0.7) (from `7.0.6`, in `dependencies`)

- [#5010](https://github.com/Urigo/accounter-fullstack/pull/5010) [`922bfe5`](https://github.com/Urigo/accounter-fullstack/commit/922bfe5d08ba573620287df3f3243e4a098ece57) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.74.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.74.0) (from `1.73.0`, in `dependencies`)

- [#5040](https://github.com/Urigo/accounter-fullstack/pull/5040) [`8feadb5`](https://github.com/Urigo/accounter-fullstack/commit/8feadb5300b7ea7d53faa9dafc61d650d5ad7dd8) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`recharts@3.11.0` ↗︎](https://www.npmjs.com/package/recharts/v/3.11.0) (from `3.10.1`, in `dependencies`)

- [#5089](https://github.com/Urigo/accounter-fullstack/pull/5089) [`5f1019d`](https://github.com/Urigo/accounter-fullstack/commit/5f1019dc4824e63e9151fc5f2d629f4aa38b4e15) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.76.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.76.0) (from `1.74.0`, in `dependencies`)

- [#5111](https://github.com/Urigo/accounter-fullstack/pull/5111) [`eae42de`](https://github.com/Urigo/accounter-fullstack/commit/eae42de930fa83503321b4249e3de71e9ef7824f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@7.0.8` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/7.0.8) (from `7.0.7`, in `dependencies`)
    - Updated dependency [`react-router-dom@7.18.6` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.6) (from `7.18.5`, in `dependencies`)
    - Updated dependency [`simple-icons@16.38.1` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.38.1) (from `16.38.0`, in `dependencies`)
    - Updated dependency [`tailwind-merge@3.7.1` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.7.1) (from `3.7.0`, in `dependencies`)

- [#5142](https://github.com/Urigo/accounter-fullstack/pull/5142) [`fe76576`](https://github.com/Urigo/accounter-fullstack/commit/fe7657671017d45ae72f16f7589c0bb9e711fa19) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.77.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.77.0) (from `1.76.0`, in `dependencies`)

- [#5147](https://github.com/Urigo/accounter-fullstack/pull/5147) [`b560142`](https://github.com/Urigo/accounter-fullstack/commit/b5601427788b465196b5da6ea47660c20f626a1a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@mui/material@9.6.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.6.0) (from `9.5.0`, in `dependencies`)

- [#5154](https://github.com/Urigo/accounter-fullstack/pull/5154) [`9901e99`](https://github.com/Urigo/accounter-fullstack/commit/9901e994992d150d991480fad7d6768dba30af79) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.78.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.78.0) (from `1.77.0`, in `dependencies`)

- [#5167](https://github.com/Urigo/accounter-fullstack/pull/5167) [`2009156`](https://github.com/Urigo/accounter-fullstack/commit/2009156c7a94719917dfb24f36bc62ef52726e27) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.79.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.79.0) (from `1.78.0`, in `dependencies`)

- [#5179](https://github.com/Urigo/accounter-fullstack/pull/5179) [`2d2c7ea`](https://github.com/Urigo/accounter-fullstack/commit/2d2c7ea6cd46a067cffd118dc58048c4e9dd7ae2) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Added dependency [`@urql/exchange-graphcache@9.0.2` ↗︎](https://www.npmjs.com/package/@urql/exchange-graphcache/v/9.0.2) (to `dependencies`)
    - Added dependency [`wonka@6.3.6` ↗︎](https://www.npmjs.com/package/wonka/v/6.3.6) (to `dependencies`)

- [#5226](https://github.com/Urigo/accounter-fullstack/pull/5226) [`fbabe11`](https://github.com/Urigo/accounter-fullstack/commit/fbabe118302cbbf96ca2b26f8cda64f3155ab924) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.39.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.39.0) (from `16.38.1`, in `dependencies`)

- [#5283](https://github.com/Urigo/accounter-fullstack/pull/5283) [`ff2afb7`](https://github.com/Urigo/accounter-fullstack/commit/ff2afb7293da3931b1334965f098cebb866dace0) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.85.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.85.0) (from `1.79.0`, in `dependencies`)

- [#5293](https://github.com/Urigo/accounter-fullstack/pull/5293) [`d16ce04`](https://github.com/Urigo/accounter-fullstack/commit/d16ce0482d2fd3facb68fd4c596c3865b2df3f29) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.31.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.31.0) (from `2.30.0`, in `dependencies`)

- [#5300](https://github.com/Urigo/accounter-fullstack/pull/5300) [`5da569c`](https://github.com/Urigo/accounter-fullstack/commit/5da569cd43365a104fe595c432ff0abe5be2ef53) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.88.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.88.0) (from `1.85.0`, in `dependencies`)

- [#5343](https://github.com/Urigo/accounter-fullstack/pull/5343) [`03b5933`](https://github.com/Urigo/accounter-fullstack/commit/03b593392b6719010076423f38e569fa7b1749b7) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Added dependency [`meros@1.3.2` ↗︎](https://www.npmjs.com/package/meros/v/1.3.2) (to `dependencies`)
    - Added dependency [`react-relay@21.0.1` ↗︎](https://www.npmjs.com/package/react-relay/v/21.0.1) (to `dependencies`)
    - Added dependency [`relay-runtime@21.0.1` ↗︎](https://www.npmjs.com/package/relay-runtime/v/21.0.1) (to `dependencies`)

- [#5344](https://github.com/Urigo/accounter-fullstack/pull/5344) [`c729459`](https://github.com/Urigo/accounter-fullstack/commit/c7294598f485a5c0a9fccd620ef22147773fbf60) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Removed dependency [`@urql/exchange-graphcache@9.0.2` ↗︎](https://www.npmjs.com/package/@urql/exchange-graphcache/v/9.0.2) (from `dependencies`)

- [#5351](https://github.com/Urigo/accounter-fullstack/pull/5351) [`23b3a0d`](https://github.com/Urigo/accounter-fullstack/commit/23b3a0d0bcd9a7e7054eb09e0b47c7b5e805b593) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`@accounter/shaam6111-generator@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/shaam6111-generator/v/workspace:^) (to `dependencies`)

- [#5389](https://github.com/Urigo/accounter-fullstack/pull/5389) [`37eeaa3`](https://github.com/Urigo/accounter-fullstack/commit/37eeaa3769acf4577cc9430264e5a47e2493ce96) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`urql@5.0.5` ↗︎](https://www.npmjs.com/package/urql/v/5.0.5) (from `5.0.4`, in `dependencies`)

- [#5397](https://github.com/Urigo/accounter-fullstack/pull/5397) [`9450bf9`](https://github.com/Urigo/accounter-fullstack/commit/9450bf9d4cacf4413e5e80e1a8ca30199caf111a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.93.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.93.0) (from `7.92.0`, in `dependencies`)

- [#5463](https://github.com/Urigo/accounter-fullstack/pull/5463) [`883f29a`](https://github.com/Urigo/accounter-fullstack/commit/883f29a85fc101a6417516c757d32a057f373742) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.40.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.40.0) (from `16.39.0`, in `dependencies`)

- [#5531](https://github.com/Urigo/accounter-fullstack/pull/5531) [`a4e15e4`](https://github.com/Urigo/accounter-fullstack/commit/a4e15e4954232bb67eeb0bcf92d502267403f9dc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.89.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.89.0) (from `1.88.0`, in `dependencies`)

- [#5595](https://github.com/Urigo/accounter-fullstack/pull/5595) [`48ac8ff`](https://github.com/Urigo/accounter-fullstack/commit/48ac8ffea69b3b2945f76b8368f852760f3743c2) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.90.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.90.0) (from `1.89.0`, in `dependencies`)

- [#5642](https://github.com/Urigo/accounter-fullstack/pull/5642) [`a0eaacb`](https://github.com/Urigo/accounter-fullstack/commit/a0eaacbb28e8e2f6fccb5570998cdc24f2a52280) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.41.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.41.0) (from `16.40.0`, in `dependencies`)

- [#5669](https://github.com/Urigo/accounter-fullstack/pull/5669) [`328d309`](https://github.com/Urigo/accounter-fullstack/commit/328d309e1c20bfd62b89e4a47767cd61e95b1511) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.91.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.91.0) (from `1.90.0`, in `dependencies`)

- [#5721](https://github.com/Urigo/accounter-fullstack/pull/5721) [`48be3de`](https://github.com/Urigo/accounter-fullstack/commit/48be3de47090c1a57ff3f669e80ecfbd041d0804) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Removed dependency [`@emotion/react@11.14.0` ↗︎](https://www.npmjs.com/package/@emotion/react/v/11.14.0) (from `dependencies`)
    - Removed dependency [`@emotion/styled@11.14.1` ↗︎](https://www.npmjs.com/package/@emotion/styled/v/11.14.1) (from `dependencies`)
    - Removed dependency [`@minoru/react-dnd-treeview@3.5.4` ↗︎](https://www.npmjs.com/package/@minoru/react-dnd-treeview/v/3.5.4) (from `dependencies`)
    - Removed dependency [`@mui/material@9.6.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.6.0) (from `dependencies`)
    - Removed dependency [`@mui/x-charts@8.29.3` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/8.29.3) (from `dependencies`)
    - Removed dependency [`csv-parse@7.0.3` ↗︎](https://www.npmjs.com/package/csv-parse/v/7.0.3) (from `dependencies`)
    - Removed dependency [`react-dnd@16.0.1` ↗︎](https://www.npmjs.com/package/react-dnd/v/16.0.1) (from `dependencies`)

- [#5727](https://github.com/Urigo/accounter-fullstack/pull/5727) [`cf728de`](https://github.com/Urigo/accounter-fullstack/commit/cf728deba1c8c09e2ccc8340d66420d57a378835) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.92.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.92.0) (from `1.91.0`, in `dependencies`)

- [#5804](https://github.com/Urigo/accounter-fullstack/pull/5804) [`66e1307`](https://github.com/Urigo/accounter-fullstack/commit/66e1307cc57173c044d6a4c08067ed86d1af1049) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Added dependency [`@fontsource-variable/frank-ruhl-libre@5.3.1` ↗︎](https://www.npmjs.com/package/@fontsource-variable/frank-ruhl-libre/v/5.3.1) (to `dependencies`)
    - Added dependency [`@fontsource-variable/noto-sans-hebrew@5.3.1` ↗︎](https://www.npmjs.com/package/@fontsource-variable/noto-sans-hebrew/v/5.3.1) (to `dependencies`)

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Added dependency [`dequal@2.0.3` ↗︎](https://www.npmjs.com/package/dequal/v/2.0.3) (to `dependencies`)
    - Removed dependency [`deep-equal@2.2.3` ↗︎](https://www.npmjs.com/package/deep-equal/v/2.2.3) (from `dependencies`)

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Added dependency [`dequal@2.0.3` ↗︎](https://www.npmjs.com/package/dequal/v/2.0.3) (to `dependencies`)
    - Removed dependency [`deep-equal@2.2.3` ↗︎](https://www.npmjs.com/package/deep-equal/v/2.2.3) (from `dependencies`)
    - Removed dependency [`dotenv@18.0.10` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.10) (from `dependencies`)

- [#5835](https://github.com/Urigo/accounter-fullstack/pull/5835) [`716a9cd`](https://github.com/Urigo/accounter-fullstack/commit/716a9cda9b0aba3e05bd83322aa2ea6b62641a78) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.32.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.32.0) (from `2.31.0`, in `dependencies`)

- [#5913](https://github.com/Urigo/accounter-fullstack/pull/5913) [`b961e88`](https://github.com/Urigo/accounter-fullstack/commit/b961e8877f2ab85a3b8bcae6b05520621b8935fc) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Added dependency [`react-router@8.5.5` ↗︎](https://www.npmjs.com/package/react-router/v/8.5.5) (to `dependencies`)
    - Removed dependency [`react-router-dom@7.18.6` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.6) (from `dependencies`)

- [#5924](https://github.com/Urigo/accounter-fullstack/pull/5924) [`2679c4f`](https://github.com/Urigo/accounter-fullstack/commit/2679c4f228fdce6f9dd4bb620b25c53946bafb4a) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`graphql@17.1.0` ↗︎](https://www.npmjs.com/package/graphql/v/17.1.0) (from `16.15.0`, in `dependencies`)

- [#5929](https://github.com/Urigo/accounter-fullstack/pull/5929) [`1a60ad0`](https://github.com/Urigo/accounter-fullstack/commit/1a60ad076d08daf28dfb435687ef6628d4d86727) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop@4.0.2` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/4.0.2) (from `4.0.0`, in `dependencies`)
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop-hitbox@3.0.1` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/3.0.1) (from `3.0.0`, in `dependencies`)
    - Updated dependency [`@hookform/resolvers@7.0.24` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/7.0.24) (from `7.0.8`, in `dependencies`)
    - Updated dependency [`@tanstack/react-table@9.3.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/9.3.3) (from `9.3.1`, in `dependencies`)
    - Updated dependency [`chart.js@4.6.3` ↗︎](https://www.npmjs.com/package/chart.js/v/4.6.3) (from `4.6.1`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.6.8` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.6.8) (from `2.6.4`, in `dependencies`)
    - Updated dependency [`lucide-react@1.94.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.94.0) (from `1.92.0`, in `dependencies`)
    - Updated dependency [`radix-ui@1.9.1` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.9.1) (from `1.8.1`, in `dependencies`)
    - Updated dependency [`react-day-picker@10.0.3` ↗︎](https://www.npmjs.com/package/react-day-picker/v/10.0.3) (from `10.0.2`, in `dependencies`)
    - Updated dependency [`react-error-boundary@6.1.7` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.1.7) (from `6.1.6`, in `dependencies`)
    - Updated dependency [`react-hook-form@7.94.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.94.0) (from `7.93.0`, in `dependencies`)
    - Updated dependency [`recharts@3.11.3` ↗︎](https://www.npmjs.com/package/recharts/v/3.11.3) (from `3.11.0`, in `dependencies`)
    - Updated dependency [`tailwind-merge@3.7.3` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.7.3) (from `3.7.1`, in `dependencies`)

- [#5931](https://github.com/Urigo/accounter-fullstack/pull/5931) [`6888765`](https://github.com/Urigo/accounter-fullstack/commit/68887653f35b3c24b1845c4967431ce2760e1c82) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Removed dependency [`iconv-lite@0.7.3` ↗︎](https://www.npmjs.com/package/iconv-lite/v/0.7.3) (from `dependencies`)

- [#5410](https://github.com/Urigo/accounter-fullstack/pull/5410) [`0104078`](https://github.com/Urigo/accounter-fullstack/commit/0104078e6727781a69415c26a8b206f7e8c6b910) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The account dialog refuses the same currency twice, and "Add Currency" starts the new row on a
  currency the account doesn't list yet. Since creating an account saves its currencies, a repeated
  one failed the whole create with only "Failed to create financial account".

- [#5460](https://github.com/Urigo/accounter-fullstack/pull/5460) [`058e1cf`](https://github.com/Urigo/accounter-fullstack/commit/058e1cfd29c7c94eac19918f243078a9a18fddfd) Thanks [@Urigo](https://github.com/Urigo)! - The charges tables show a charge's accountant status as three side-by-side segments (approved,
  pending, unapproved) with the current one coloured, so any other status is set with one click
  instead of opening a menu first.

- [#5506](https://github.com/Urigo/accounter-fullstack/pull/5506) [`b9fe6ac`](https://github.com/Urigo/accounter-fullstack/commit/b9fe6ac610194deeb101c601ccb0d446091c10fb) Thanks [@Urigo](https://github.com/Urigo)! - AI assistants with a shell can now attach a PDF or image from their own disk without sending the
  file through the conversation. The new `createDocumentUploadTarget` mutation returns a short-lived,
  signed upload for one file and a ready `curl` command; once the file is uploaded, its address is
  passed to `batchUploadDocumentsFromUrls`, which attaches the stored file to the charge (with OCR, as
  before) instead of storing it a second time. An uploaded file can only be attached by the business
  it was uploaded for. The assistant instructions now point to this for any file larger than a few KB.

- [#5569](https://github.com/Urigo/accounter-fullstack/pull/5569) [`f875da9`](https://github.com/Urigo/accounter-fullstack/commit/f875da9913bc3c1fe331e9971213fcebf10cad16) Thanks [@Urigo](https://github.com/Urigo)! - Agent feedback now has a page: super admins get an "Agent Feedback" link in the sidebar, badged
  with the count of new notes, that lists what agents sent through `accounter_feedback` for every
  business the viewer belongs to and lets them acknowledge, close, dismiss or reopen each note.
  `AgentFeedback` gains `businessId`, the business a note was sent for, so a status change can be
  sent to that business.

- [#5970](https://github.com/Urigo/accounter-fullstack/pull/5970) [`a983abb`](https://github.com/Urigo/accounter-fullstack/commit/a983abb71948fff1f20b32a9de6e785146e76f18) Thanks [@Urigo](https://github.com/Urigo)! - Fix the mutations that agents reported as broken or missing:
  
  - **Business trips**: `deleteBusinessTripExpense` works for an expense paid by a transaction, runs in
    one transaction and also removes car rental details. `uncategorizePartialBusinessTripExpense`
    removes only the named transaction, and the expense with its last one. `updateBusinessTrip` now
    updates the trip (its input has a new required `id`). A fully matched fee no longer shows as
    uncategorized, and the errors of the trip summary name the expense they are about.
  - **Contracts**: `createContract` works without `operationsLimit`, and deactivates the contracts it
    replaces in the same transaction.
  - **Agents** can now undo the categorization of a trip expense, edit a trip and set whether a security
    is tradable, and the new catalog operation `businessTripOpenItems` lists what a trip still misses.

- [#5484](https://github.com/Urigo/accounter-fullstack/pull/5484) [`1e220fa`](https://github.com/Urigo/accounter-fullstack/commit/1e220fabb0179e409551a1a1f6c9cca1dd6c890d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - All Charges: the "Showing X of Y charges" count moves to the filters bar, left of the CSV download,
  so it stays on screen as the list scrolls, with or without a selection.

- [#5343](https://github.com/Urigo/accounter-fullstack/pull/5343) [`03b5933`](https://github.com/Urigo/accounter-fullstack/commit/03b593392b6719010076423f38e569fa7b1749b7) Thanks [@Urigo](https://github.com/Urigo)! - The All Charges screen reads the server through Relay, and its list loads as it is scrolled: the
  first 30 charges show, and the next 30 load when the end of the list comes into view. The pager and
  the page number in the URL are gone; an old link that carries one opens the start of the list. A
  filter shown a moment ago comes back as it was left, without a request. Every other screen still
  uses urql.

- [#5394](https://github.com/Urigo/accounter-fullstack/pull/5394) [`a8042c0`](https://github.com/Urigo/accounter-fullstack/commit/a8042c02e8e6a50b1c1755594c2946f65126a792) Thanks [@Urigo](https://github.com/Urigo)! - All Charges: the filters and the expand-all toggle move from the footer to a toolbar above the
  list, with a chip per applied filter. Selected charges get a bar with merge, regenerate ledger and
  change tags. In the charges table, the records cell becomes small counters that name themselves
  on hover, a missing counterparty becomes a "Set counterparty" button, and the VAT is a line under
  the amount instead of a column of its own.
  
  Files dropped anywhere on a charge row (or its open details) upload to that charge, not only on
  the records cell, and the row is outlined while files are dragged over it. The filter chips load
  only the lists the applied filter refers to, and the batch tags dialog loads the tags once it is
  opened, so All Charges sends one GraphQL request fewer on load than before.
  
  Charges show sooner. React holds a component that suspended until 300 ms after the last fallback it
  showed, so the rows and every screen behind a lazily loaded route waited for that. All Charges now
  reads its query and the rows' deferred parts from the store without suspending, and routes load
  their screens the same way. The rows render as a transition, in slices, so the page stays
  responsive while they do. A charge's details, opened alone or with expand all, show as soon as
  they arrive too, opening or selecting a row renders only that row, and a page opened at All Charges downloads the screen's code alongside the app's
  own instead of after it. The missing-info filter gets a Select all.
  
  Charge rows are about half as tall (107 → 57 px with typical data): tags are single-line pills
  with their parent path on hover, the row's actions sit side by side, the checkbox sits beside the
  accountant status, the type icon is smaller and the date range is one short line. The list sits on
  white, unticked checkboxes have a darker border, and selected rows are tinted blue.

- [#5450](https://github.com/Urigo/accounter-fullstack/pull/5450) [`978da2a`](https://github.com/Urigo/accounter-fullstack/commit/978da2ad1c4442aac8d6eba0f1e74b8c40cad16d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - All Charges: the filters bar and the table's column header stay pinned to the top of the page as
  the list scrolls. While any charges are selected, the selection bar is pinned between them.
  
  The filters bar now holds the CSV download, beside the expand-all toggle, which is an icon with an
  "Expand all charges" tooltip. The "Tax Category / Trip" column of the charges table is renamed
  "Classification".
  
  The page content starts right under the app header instead of 24px below it, on every screen, with
  less space above the breadcrumbs and between them and the page title.

- [#5004](https://github.com/Urigo/accounter-fullstack/pull/5004) [`275b0d0`](https://github.com/Urigo/accounter-fullstack/commit/275b0d04b8abdb158553afc8f9140ad2803ef554) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Annual audit workflow: the dynamic report actions (Balance Sheet, Profit and Loss, Create Dynamic
  Report Template) now open in a new browser tab instead of replacing the workflow screen.

- [#5096](https://github.com/Urigo/accounter-fullstack/pull/5096) [`4d5ba86`](https://github.com/Urigo/accounter-fullstack/commit/4d5ba86a6d01a92bc48d13f2b1bebb4fd51d15ab) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Annual audit workflow: current tax is never negative. In a loss year the tax-expense charge books
  no tax entry (it used to book the absolute value of the negative tax as an expense and a liability),
  step 4 still finds the ledger-less tax charge, and the tax report shows tax 0 with the taxable loss.
  New `TaxReportYear.taxableLoss` and `TaxReportYear.mixedRateLoss` fields; the report warns when
  regular-rate and preferred-rate (sort code 991) incomes have opposite signs.

- [#5422](https://github.com/Urigo/accounter-fullstack/pull/5422) [`b56799c`](https://github.com/Urigo/accounter-fullstack/commit/b56799c9788c82dc1be852b74dab1a94f190bef2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Annual audit: the links in the steps are now built from `ROUTES` with the audited year, and a link
  whose screen doesn't exist yet (973, 901א, the dividend report, the tax-expense comparison, signing
  and filing) is shown disabled with a "Not available yet" hint instead of leading to the 404 page.
  Adds `ROUTES.REPORTS.FORM_901A(year)`; its screen comes later.

- [#5082](https://github.com/Urigo/accounter-fullstack/pull/5082) [`e3ca840`](https://github.com/Urigo/accounter-fullstack/commit/e3ca84039e7015d4dd1443e81c95913053bd2119) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Annual audit step 1 (Validate All Charges) no longer reports "1 need attention" when the charge
  counts were never fetched. With a manual override saved, the counts are not loaded automatically,
  so the step now shows "Not checked" until Revalidate or Refresh is pressed; Refresh was also stuck
  disabled in that state. "Review Charges" opens the filtered charges list in a new tab.

- [#5613](https://github.com/Urigo/accounter-fullstack/pull/5613) [`acdb57d`](https://github.com/Urigo/accounter-fullstack/commit/acdb57dc152f2f3437f47413fea48557483af103) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The annual audit workflow has a new step, 5a "Validate Tax Categories & Business Codes", that links
  to the tax categories and businesses screens to review each one's sort code and IRS code before the
  year-end reports, and can be marked as done.

- [#5419](https://github.com/Urigo/accounter-fullstack/pull/5419) [`a58b7b9`](https://github.com/Urigo/accounter-fullstack/commit/a58b7b922b4026dfa0a4b592b670d36c9c356cb6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the Annual Revenue report amounts. Revenue is now taken from the income side of the ledger, so
  VAT is no longer included in domestic revenue, and it uses exactly the Profit & Loss "Revenue" line
  (sort codes 800 and 810, ledger records by invoice date) so the report total equals P&L revenue.
  Revenue that cannot be attributed to a single customer is no longer dropped: it is returned as
  `unattributedRecords` and shown in an "Unattributed" group on the screen, and counted in the total.
  The numbers shown on the Annual Revenue screen change accordingly.

- [#5310](https://github.com/Urigo/accounter-fullstack/pull/5310) [`119e9e8`](https://github.com/Urigo/accounter-fullstack/commit/119e9e870422da98896336d2c2baf537ec2207fc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank deposits: a deposit timeline warning that the server reports both on the deposit and on one of
  its events is shown once instead of twice.

- [#5311](https://github.com/Urigo/accounter-fullstack/pull/5311) [`284342f`](https://github.com/Urigo/accounter-fullstack/commit/284342f33039a6814d96653fe5578b533f1282b8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Bank deposits table: list an event's capitalized interest, tax and revaluation rows right after
  the event's transfer, instead of before it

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

- [#5748](https://github.com/Urigo/accounter-fullstack/pull/5748) [`74d7fb5`](https://github.com/Urigo/accounter-fullstack/commit/74d7fb5feec740dd3f53c08662fef6686a87b84e) Thanks [@Urigo](https://github.com/Urigo)! - The admin and client tabs of the business page (security, contracts, integrations, financial
  accounts, the admin settings and the email ingestion cards) load through Relay.

- [#5748](https://github.com/Urigo/accounter-fullstack/pull/5748) [`74d7fb5`](https://github.com/Urigo/accounter-fullstack/commit/74d7fb5feec740dd3f53c08662fef6686a87b84e) Thanks [@Urigo](https://github.com/Urigo)! - The Charges tab of the business and tax category pages is the All Charges list, filtered to the
  entity: it loads more as it is scrolled, and its rows expand into the charge's details.

- [#5276](https://github.com/Urigo/accounter-fullstack/pull/5276) [`3655295`](https://github.com/Urigo/accounter-fullstack/commit/36552954eb2f5095933467cc6ce32a02159e8f99) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The business Ledger tab now reads `ledgerRecordsByFilters` instead of
  `ledgerRecordsByFinancialEntity`. It also lists the records where the business sits in the second
  credit account (`credit_entity2`), which the old query never matched, and is scoped to the
  businesses in the active read scope. The tab is now capped at 10,000 records, listed oldest first,
  and a notice says so when the list stops at that cap (newer records may be missing).
  `ledgerRecordsByFinancialEntity` is deprecated in favour of `ledgerRecordsByFilters`; its behaviour
  is unchanged.

- [#5796](https://github.com/Urigo/accounter-fullstack/pull/5796) [`472207c`](https://github.com/Urigo/accounter-fullstack/commit/472207cc1f1a1fd1f65920bd4a1fb8060915b590) Thanks [@Urigo](https://github.com/Urigo)! - The business page sends its requests sooner on a cold load. The tab named in the URL starts its
  data with the user context this browser read last, instead of waiting for a new one. The Contact
  and Config tabs start their lookup lists (countries; tags, tax categories and, in a single-business
  scope, sort codes) beside the page query. `index.html` preconnects to the GraphQL API and Auth0.

- [#5748](https://github.com/Urigo/accounter-fullstack/pull/5748) [`74d7fb5`](https://github.com/Urigo/accounter-fullstack/commit/74d7fb5feec740dd3f53c08662fef6686a87b84e) Thanks [@Urigo](https://github.com/Urigo)! - The business and tax category pages declare their data in Relay fragments and queries beside the
  components that read it, instead of Relay copies of urql queries. Businesses and tax categories
  implement `Node`, so `node(id:)` fetches them, and the charges filter narrows to the given
  businesses before it builds a charge's summary. Pointing at a tab of either page fetches its data,
  so it opens without waiting.

- [#5748](https://github.com/Urigo/accounter-fullstack/pull/5748) [`74d7fb5`](https://github.com/Urigo/accounter-fullstack/commit/74d7fb5feec740dd3f53c08662fef6686a87b84e) Thanks [@Urigo](https://github.com/Urigo)! - The business page and the tax category page load and refresh their data through Relay's store,
  from Relay copies of their urql queries.

- [#5265](https://github.com/Urigo/accounter-fullstack/pull/5265) [`8ed4cb5`](https://github.com/Urigo/accounter-fullstack/commit/8ed4cb50f81bcbec912b473d36b8e4ef604daf94) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The business page now shows changes right after they are saved: it re-runs the route's loader
  instead of refetching a query the screen never rendered. Switching tabs no longer re-fetches the
  business, because the route skips reloading when only the `?tab=` search parameter changes
  (`shouldRevalidateEntityScreen`).

- [#5754](https://github.com/Urigo/accounter-fullstack/pull/5754) [`0640a58`](https://github.com/Urigo/accounter-fullstack/commit/0640a58406042921c9e6ebf2bec4d58b216aa22f) Thanks [@Urigo](https://github.com/Urigo)! - Business and tax category pages start sooner and send fewer requests:
  
  - The loaders import only the page's query, and start the screen's code alongside it.
  - The page query waits for the sign-in token instead of going out without one and being sent again.
  - The user context is read from the root route, at the same time as the page, instead of after it.
  - Lists that rarely change (countries, businesses, tags, tax categories, sort codes and the business's
    year range) are kept for five minutes and cleared by any mutation; the transaction counterparty
    picker reads all businesses only when it is shown.
  - The Ledger and Balance tab prefetch reads the year range as well, so a click sends nothing.
  - The Charges tab and the Charts tab load their code when they are opened or prefetched, not with
    the page.
  - The user provider takes a user context that is already there on its first render.

- [#5750](https://github.com/Urigo/accounter-fullstack/pull/5750) [`e50a832`](https://github.com/Urigo/accounter-fullstack/commit/e50a8329a94e9d0e533151595cf880510e46351b) Thanks [@Urigo](https://github.com/Urigo)! - The business page's Transactions and Documents tabs read less. Transactions no longer reads each
  transaction a second time to resolve its fields. Documents lists 50 documents with a "Show more"
  button instead of up to 1,000, and fetches the Green Invoice originals of a business's issued
  documents with a few client searches instead of one request per document.

- [#5748](https://github.com/Urigo/accounter-fullstack/pull/5748) [`74d7fb5`](https://github.com/Urigo/accounter-fullstack/commit/74d7fb5feec740dd3f53c08662fef6686a87b84e) Thanks [@Urigo](https://github.com/Urigo)! - The Transactions, Documents, Ledger and Balance tabs of the business and tax category pages load
  through Relay, so a tab opened again shows at once from the store.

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

- [#4764](https://github.com/Urigo/accounter-fullstack/pull/4764) [`c659e6f`](https://github.com/Urigo/accounter-fullstack/commit/c659e6f3188c39a255c85c3a02c112b3dcf9234a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Approving a transaction's suggested counterparty (or creating a new business for it) in a charge's
  transactions table now refetches the charge, instead of leaving it stale until the page reloads.

- [#5346](https://github.com/Urigo/accounter-fullstack/pull/5346) [`6fcd459`](https://github.com/Urigo/accounter-fullstack/commit/6fcd45905c38679a6cf304cae5d76015429e3aa4) Thanks [@Urigo](https://github.com/Urigo)! - On the All Charges screen, the details under an expanded row are read through Relay. Details that
  were opened before show at once when the row is opened again, and are brought up to date in the
  background. After an action in the details they update in place, without the sections collapsing.
  With every row expanded, one request brings the details of each 30 rows as they load.

- [#5668](https://github.com/Urigo/accounter-fullstack/pull/5668) [`51ab493`](https://github.com/Urigo/accounter-fullstack/commit/51ab49366aa716c318fe4801bc8ce83ece4e96d2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A Discussions section in a charge's details, read-only: the charge's own discussions and those on
  its documents and transactions, each naming the item it is on (or the deleted document it came
  from), with its kind and state, under "Open" and "All" tabs. Messages show their links, links to
  other charges and mentions, and mark edited, removed and assistant-written messages. The section
  appears only on a charge that has discussions, and fetches them only then.

- [#4848](https://github.com/Urigo/accounter-fullstack/pull/4848) [`ed47597`](https://github.com/Urigo/accounter-fullstack/commit/ed47597d0495b170b217b2f8e9772df5ad4a548c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Charge mutations now return the charge's new state, not just its id. `updateCharge`,
  `batchUpdateCharges`, `mergeCharges` and `batchUpdateChargesTags` select the charges table row's
  eagerly-loaded fields (the new `ChargeMutationResultFields` fragment), a prerequisite for the
  normalized client cache. `mergeCharges` also stops responding with the base charge as it was loaded
  before the update and merge, which showed the pre-merge description, approval and type whenever the
  approval wasn't degraded.

- [#5164](https://github.com/Urigo/accounter-fullstack/pull/5164) [`89ed57c`](https://github.com/Urigo/accounter-fullstack/commit/89ed57c0b80960e25d0f54a11754331645b7d033) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Charges screen: a charge now refreshes once a document upload to it finishes. Dropping files on a
  row's "More info" cell refetches the row. After a drop or an action from the row's actions menu, the
  expansion refreshes too, including in expand-all mode, where the row refetch used to leave the
  batched expansion stale. This also covers a row collapsed while expand-all is on, so it shows the
  new documents once expanded again. The "Upload Documents" modal, the upload form and the payroll
  upload refresh only after something was actually uploaded. A failed upload no longer triggers a
  refresh, and a failed payroll upload keeps its form open.

- [#5459](https://github.com/Urigo/accounter-fullstack/pull/5459) [`d4ca340`](https://github.com/Urigo/accounter-fullstack/commit/d4ca3405bcb626d1dfad7f1df6788a176a2ab3e2) Thanks [@Urigo](https://github.com/Urigo)! - Open and close a charge's details by clicking anywhere on its row in the charges lists, not only on
  the expand button. Clicks on the row's buttons, links, checkbox and other controls, clicks in menus
  opened from the row, and selecting text still leave it as it is.

- [#5510](https://github.com/Urigo/accounter-fullstack/pull/5510) [`a5e02fd`](https://github.com/Urigo/accounter-fullstack/commit/a5e02fdbfdfebe91eb459c05e6618e22bb1f07b4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - All Charges: every control of a charge row (select, expand, accountant status, actions menu) now
  sits in one cluster at the row's start, instead of split between both ends of the row, so working
  down the list no longer crosses the table on every row. The expand toggle is a compact chevron and
  a single button with an accessible label (it was a button nested in a button).

- [#4795](https://github.com/Urigo/accounter-fullstack/pull/4795) [`fec829a`](https://github.com/Urigo/accounter-fullstack/commit/fec829a0a24a5802bed25f2a9631110a7039d502) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The charge's Foreign Securities panel now falls back to the security's business when the bank's
  reference list has no entry for its key. That happens for securities closed out before the list was
  scraped, such as a redeemed bond. The panel shows the business's name, symbol and descriptor badges
  instead of a "not found" message, and leads with the ISIN in both cases. The security's name links
  straight to its business's Security tab. The panel and the Security tab now share one heading
  component, so the two show a security the same way.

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

- [#4665](https://github.com/Urigo/accounter-fullstack/pull/4665) [`f762f79`](https://github.com/Urigo/accounter-fullstack/commit/f762f7986dcd7735b18c3d3c1aa18a2ad87098b7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix back / forward and "Clear all" on the charges and documents pages.
  
  - **Back / forward** now restore the filter on All Charges, Missing Info, Ledger Validation,
    Accountant Approvals and Documents, and on the two paginated charges screens (All Charges and
    Missing Info) the page along with it. Before, going back after paging or re-filtering left the
    list where it was, and could push a stale entry that wiped the forward history.
  - **One history entry per change.** Applying a filter used to add two entries (one for the filter,
    one for resetting the page), and Accountant Approvals added one just for being opened.
  - **"Clear all" and "Reset" in the charges filters** now clear what they show. A dialog opened over
    an applied filter used to keep fields like owners and the date range in the form state, so Apply
    sent them again.
  - Filters in the URL are validated when the page reads them, so a stale or hand-edited link falls
    back to no filter instead of failing the query.
  
  On All Charges, Ledger Validation and Documents, going back to an entry with no filter shows the
  unfiltered state again instead of the previous filter's results. On Documents this includes
  "Clear", which now empties the list instead of loading every document, the same as opening the page
  without a filter.

- [#5165](https://github.com/Urigo/accounter-fullstack/pull/5165) [`c5c0c97`](https://github.com/Urigo/accounter-fullstack/commit/c5c0c9751e15b3e645e6c41df41cb08ab906deef) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Charges filters: a date range or owner the user cleared stays cleared when the filters dialog is
  reopened, including after a reload or from a shared link. Before, the dialog filled the default
  last-year range and the admin-business owner back in, so applying again quietly re-limited the
  results. The defaults now only seed a fresh visit with no filter applied, and "Reset" still restores
  them.

- [#5179](https://github.com/Urigo/accounter-fullstack/pull/5179) [`2d2c7ea`](https://github.com/Urigo/accounter-fullstack/commit/2d2c7ea6cd46a067cffd118dc58048c4e9dd7ae2) Thanks [@Urigo](https://github.com/Urigo)! - The All Charges list now keeps its charges in a normalized client cache (urql Graphcache), so a row
  shows an edit from the save's own result. Setting the accountant status or accepting suggested tags
  no longer refetches the row. Only the charges-list operations go through the cache; every other
  screen behaves as before. Each charges-table cell has its own GraphQL fragment, and charge mutations
  return those fragments.

- [#5120](https://github.com/Urigo/accounter-fullstack/pull/5120) [`b44a348`](https://github.com/Urigo/accounter-fullstack/commit/b44a348797daf565f5772891190285c0d99a9b6a) Thanks [@Urigo](https://github.com/Urigo)! - All Charges shows its first rows sooner on a cold load: a route loader starts the list query as soon
  as the app has a token, instead of waiting for the lazy screen to mount (about 300 ms later, because
  React holds a resolved Suspense boundary back), and the screen takes over the request in flight.

- [#4891](https://github.com/Urigo/accounter-fullstack/pull/4891) [`0d935fc`](https://github.com/Urigo/accounter-fullstack/commit/0d935fcdfa9741bfacade44df6bf6da58dc6d259) Thanks [@Urigo](https://github.com/Urigo)! - Keep the All Charges table inside the page: counterparty, description, tag, tax-category and
  business-trip cells now let a long unbroken token wrap (`overflow-wrap: anywhere`). Since securities
  charges started showing the security business as their counterparty, names such as
  `ISHARES_CORE_MSCI_WORLD_UCITS_ETF_...` could not break, the column grew to the token's width, and
  the table scrolled sideways instead of fitting the pane.

- [#4902](https://github.com/Urigo/accounter-fullstack/pull/4902) [`286d957`](https://github.com/Urigo/accounter-fullstack/commit/286d957665158780441d8dd24fd1636b545a2fed) Thanks [@Urigo](https://github.com/Urigo)! - Stop the Tax Category and Business Trip columns in the All Charges table from being squeezed to a
  few letters per line. They no longer break words anywhere (the Tags column got the same fix
  earlier). Only the counterparty and description cells keep the break-anywhere rule now, with a
  floor width so ordinary names still wrap at spaces and only a long unbroken token breaks inside.

- [#5962](https://github.com/Urigo/accounter-fullstack/pull/5962) [`cfaac76`](https://github.com/Urigo/accounter-fullstack/commit/cfaac7663c26407de2f3a900a252a37d291b2260) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Classification screen: when the ledger lock refuses businesses in a move, only the businesses it
  names stay where they were and the rest of their chunk of 25 is saved. The message stays on screen
  until closed, and when several calls are refused it gives the one date to reopen the ledger to
  that lets all of them through.

- [#5715](https://github.com/Urigo/accounter-fullstack/pull/5715) [`231bdf3`](https://github.com/Urigo/accounter-fullstack/commit/231bdf3553026d419f8e80a1d020c060d9ac3e46) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Classification screen can show only the businesses and tax categories used in a year, with the
  same "used in year" picker as the tax categories and businesses screens. An entity is used in a year
  when it appears in a ledger record (by invoice date), a transaction (by event date), a document (by
  its date) or a misc expense (by invoice date) of that year. The year is kept in the URL, and sort
  codes are listed whatever the year. `allFinancialEntities` takes the same filter as a `usedInYear`
  argument.

- [#5721](https://github.com/Urigo/accounter-fullstack/pull/5721) [`48be3de`](https://github.com/Urigo/accounter-fullstack/commit/48be3de47090c1a57ff3f669e80ecfbd041d0804) Thanks [@Urigo](https://github.com/Urigo)! - Draw the monthly income / expense chart with recharts, as the other charts are, and drop
  `@mui/x-charts` with the `@mui/material` and Emotion packages it needed. Remove `react-dnd`,
  `@minoru/react-dnd-treeview` and `csv-parse`, which nothing imports.

- [#4987](https://github.com/Urigo/accounter-fullstack/pull/4987) [`2d48c61`](https://github.com/Urigo/accounter-fullstack/commit/2d48c611b20de424673338da08ef5a867f883175) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `packages/client/.env.template` now documents every environment variable the client reads, and
  `build-env.ts` is the single map from each one to the `import.meta.env.VITE_*` name it is inlined
  as (the built bundle is unchanged). Client-only variables (`AUTH0_FRONTEND_CLIENT_ID`, `GRAPHQL_URL`)
  moved out of the root template; shared ones (`AUTH0_DOMAIN`, `AUTH0_AUDIENCE`) stay in the root
  `.env` and are commented out in the client template so a copied `.env` no longer shadows them. A
  test keeps the map, the template and `vite-env.d.ts` in sync.

- [#5961](https://github.com/Urigo/accounter-fullstack/pull/5961) [`78f430f`](https://github.com/Urigo/accounter-fullstack/commit/78f430f24b910a4a24fadde740f0f30dd3f64e5b) Thanks [@Urigo](https://github.com/Urigo)! - When a file of the app was saved wrongly by the browser during a deploy, download it again before
  reloading, so the "New Version Available" screen no longer stays for hours.

- [#5621](https://github.com/Urigo/accounter-fullstack/pull/5621) [`5cc578c`](https://github.com/Urigo/accounter-fullstack/commit/5cc578c14d8aec91d8ee5c7c2d4c72a0e4543e3b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A tab opened before a client deploy no longer stops at "Unexpected Error" when it opens a screen
  for the first time. The new build renames its chunks, so the old names fail to load; the client now
  recognizes that failure and reloads the page once to pick up the new build, and shows "New Version
  Available" with a reload button if it still fails.

- [#5931](https://github.com/Urigo/accounter-fullstack/pull/5931) [`6888765`](https://github.com/Urigo/accounter-fullstack/commit/68887653f35b3c24b1845c4967431ce2760e1c82) Thanks [@Urigo](https://github.com/Urigo)! - The client no longer ships Node.js polyfills. They were there only for `iconv-lite`, which encoded
  the two uniform format files as ISO-8859-8; a small encoder built on the browser's own code page
  does that now. This also removes `elliptic`, which has an open security advisory and no fix, from the
  dependency tree.

- [#4894](https://github.com/Urigo/accounter-fullstack/pull/4894) [`aceaaf6`](https://github.com/Urigo/accounter-fullstack/commit/aceaaf6e20b5f77623489edd58ce5dc10cde0969) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Searchable selects (`ComboBox`, the currency picker and `MultiSelect`) now match case-insensitively
  on option labels and descriptions only (no longer fuzzy-matching internal ids), rank prefix matches
  first, and scroll back to the top of the list as you type. Results keep a stable order: equally good
  matches stay in the original list order regardless of earlier searches, and clearing the search
  restores the full list in its original order. While searching, `MultiSelect` hides "Select All",
  since it would also select options hidden by the search. In `NegatableMultiSelect`, "Select All" /
  "Select all visible" is now a toggle: its checkbox is checked when every visible option is
  selected, unchecks as soon as one of them is, and clicking it again deselects all visible options.
  Financial entities are sorted case-insensitively.

- [#4860](https://github.com/Urigo/accounter-fullstack/pull/4860) [`37ac2cf`](https://github.com/Urigo/accounter-fullstack/commit/37ac2cf626f029221150149f3c16b6b76d3a0477) Thanks [@Urigo](https://github.com/Urigo)! - Make the unit of a contract's operations limit obvious. The field was labelled "Operations Limit"
  with placeholder `500` and no unit, so a 30B-a-month plan was easy to enter as `30000` (millions)
  when the column stores the full count. The edit dialog now reads "Operations limit (operations /
  month)" with a `30,000,000,000` placeholder (shown for a new contract, since a zero value now
  renders as an empty field), a live "= 30B operations a month. The full number, not millions."
  description, and a non-blocking hint when the value is under a million. The contracts table column
  is headed "Operations / month"; it and the client's contracts section show the compact form (`30B`,
  `600M`) with the exact number in a tooltip, through a shared `formatCompactNumber` helper. No schema
  change.

- [#5963](https://github.com/Urigo/accounter-fullstack/pull/5963) [`9036431`](https://github.com/Urigo/accounter-fullstack/commit/903643183cc7d503c5a1f2966e131d61aaeb7249) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A conversion charge's bank rate and official rate are now given the same way round, so "Difference
  from Official" compares like with like. `ConversionCharge.eventRate` is expressed from the currency
  sold to the currency bought, as `officialRate` already was: the bank's reported rate is inverted
  when the bank quoted the pair the other way (buying a foreign currency with the local one). The
  charge page shows both rates in the direction of the conversion ("1 ₪ = 0.25 €" when shekels were
  sold for euros).

- [#5321](https://github.com/Urigo/accounter-fullstack/pull/5321) [`658c203`](https://github.com/Urigo/accounter-fullstack/commit/658c203fcc2eaed7142c9d7f2dbbcdbdadd6cc9d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Entity detail pages: a missing entity (an unknown business, tax category or charge id) or a failed
  request now shows its error inside the dashboard, with the sidebar and header still in place,
  instead of on a bare full-screen page.

- [#4907](https://github.com/Urigo/accounter-fullstack/pull/4907) [`fca5e5d`](https://github.com/Urigo/accounter-fullstack/commit/fca5e5d463fe40d06ff7571e83a8ed382f1f17b0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Block accidental repeats of every client mutation where a repeat does harm, not only
  `IssueMonthlyDocuments`. A repeat with identical variables, while the first call is in flight or
  within 20 seconds of it settling, is no longer sent. The guard now covers mutations that create
  records (documents, uploads, charges, deposits, business-trip expenses, tags, businesses, accounts,
  contracts, misc expenses, API keys, report comments), reach an external service (issuing and
  closing documents, invitations, Green Invoice and Deel sync) or run paid OCR. Updates, toggles and
  deletes are left unguarded.
  
  The guard is now kept after every failure, `CommonError` included: resolvers commonly report a
  failure that happened after an upload, an OCR call or a first insert as a `CommonError`. A hook can
  opt back into lifting it with `dedupe: { liftOnCommonError: true }` when its resolver fails before
  any side effect. The guard resets on a business-scope switch and on logout, since most mutations
  take their owner from the request scope rather than their variables.
  
  The guard moved to `helpers/mutation-dedupe.ts` (`claimMutationCall`, `MUTATION_DEDUPE_WINDOW_MS`)
  so hooks that call `useMutation` directly can use it too. It now keys files by identity, so two
  different uploads with otherwise identical variables are no longer treated as duplicates.

- [#4999](https://github.com/Urigo/accounter-fullstack/pull/4999) [`7df3f6e`](https://github.com/Urigo/accounter-fullstack/commit/7df3f6e7cba0282711f13f291e6488b14b1957fb) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `runCronJobs` now pulls Deel documents as its last step (`FETCH_DEEL_DOCUMENTS`), streaming a
  `DeelChargeSynced` event for each charge that got Deel invoices. A business without Deel
  credentials gets the new `NOT_CONFIGURED` step state instead of a failure, and running the step
  last means a Deel error never blocks the other automations. A failed step's error now includes its
  underlying cause when that cause is meant for users; database and validation errors stay in the
  server logs.

- [#5000](https://github.com/Urigo/accounter-fullstack/pull/5000) [`9d8d549`](https://github.com/Urigo/accounter-fullstack/commit/9d8d549f2e3eb36c9b58eeed1d34ed2f6e4494a8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Manual Automations screen shows the Deel pull as its fourth step. A "Deel documents pulled"
  card lists each charge that got Deel invoices: a link to the charge, its date and amount, how many
  invoices it got, and whether the run created it or updated an existing one. When Deel isn't
  connected, the card says so and links to the Admin Config tab. The run summary also counts the
  pulled Deel charges, except for a business without Deel.

- [#5319](https://github.com/Urigo/accounter-fullstack/pull/5319) [`524e65b`](https://github.com/Urigo/accounter-fullstack/commit/524e65ba5703658e72dc0c6125e76ec94a08f00f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Deel sync no longer fails with "Inconsistent contract info" when a Deel fee row shares a worker's
  contract ID and comes before the worker's own row. Fee rows, and rows without a contractor
  identifier, are now skipped wherever they appear, and only the contract details that get stored
  (contractor ID, name and start date) are compared. Deel's new `ic_contract_fees` rows are treated as
  fees, so they are no longer linked to the worker's contract. When the details do disagree, the error
  shows both versions field by field, marks the fields that differ, and names the invoice each came
  from. Manual automation step errors now keep their line breaks.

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

- [#5899](https://github.com/Urigo/accounter-fullstack/pull/5899) [`8684bc8`](https://github.com/Urigo/accounter-fullstack/commit/8684bc8dd2eb31725ec0856c72df607fe89d7102) Thanks [@Urigo](https://github.com/Urigo)! - The Deel sync no longer asks for a fee invoice of 0 to be booked by hand while Deel has not issued
  its receipt yet. Deel issues the receipt of the prepaid credits it used later, and the sync that
  records that receipt books those credits itself, so booking them by hand meanwhile booked them
  twice. Such an invoice is now reported as a note, and a manual automation step's notes show apart
  from its errors, in a neutral box, without marking the step as completed with errors. A fee invoice
  of 0 on a receipt an earlier sync recorded is still reported for booking by hand.

- [#5458](https://github.com/Urigo/accounter-fullstack/pull/5458) [`132d8be`](https://github.com/Urigo/accounter-fullstack/commit/132d8beae6fdb8aeff1c908fb88eb4fe5a0ce009) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The suggested name of a new deposit created from a charge now dates the deposit from the earliest
  money put into a deposit (a negative amount) on the same account and currency whose charge is not
  assigned to any deposit yet, when that is earlier than the charge itself. A deposit is often opened
  before the charge it is created from, e.g. when that charge is a top-up or the withdrawal.
  `RelevantDepositsResult` gains `suggestedOpenDate`.

- [#5132](https://github.com/Urigo/accounter-fullstack/pull/5132) [`9d29ddc`](https://github.com/Urigo/accounter-fullstack/commit/9d29ddc9dba8d34100aed2efc874f04fa255e540) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Depreciation report: disposal columns (disposed cost and depreciation, proceeds, gain/loss) and a
  "Disposals During the Year" table for sales and write-offs; cost refunds shown as a cost correction,
  with refunded-cost and depreciation-correction columns and a "Cost Refunds During the Year" table;
  closing figures net of both; fully depreciated assets stay on the report until they are disposed of,
  and assets in categories that are not depreciated (0%) are left out.

- [#5133](https://github.com/Urigo/accounter-fullstack/pull/5133) [`622b395`](https://github.com/Urigo/accounter-fullstack/commit/622b395515e8441f081f5ff0dd9b5d1eff96a695) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Record asset disposals and cost refunds from the client: a "Dispose / refund" action on each
  depreciation record and a "Record asset disposal / refund" charge action. A sale or write-off shows a
  live preview of accumulated depreciation, net book value and gain or loss. A supplier cost refund is
  a cost correction: it takes a refund amount and a mode ("From activation", the default, or "From
  refund date"), has no proceeds, and previews the cost reduction, the depreciation correction, and
  the new cost and book value. The asset and the sale/refund charge list disposals and cost refunds
  (with their mode and correction) separately. A depreciation settings card sets the depreciation,
  disposal gain/loss and depreciation correction (ordinary income) tax categories, and 0% categories
  are labelled "not depreciated".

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

- [#5139](https://github.com/Urigo/accounter-fullstack/pull/5139) [`c153648`](https://github.com/Urigo/accounter-fullstack/commit/c1536480becf605d87c59ca31f6fce7791ae8a12) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a charge link button to each row of the depreciation report

- [#5242](https://github.com/Urigo/accounter-fullstack/pull/5242) [`b93a7c6`](https://github.com/Urigo/accounter-fullstack/commit/b93a7c69d7606a5c00f11525964786f8fbb90003) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Depreciation report: the statutory depreciation rate (on asset rows and category rows) shows one
  decimal, like the claimed rate, so 12.5% no longer displays as 13%.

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

- [#5919](https://github.com/Urigo/accounter-fullstack/pull/5919) [`3a8378f`](https://github.com/Urigo/accounter-fullstack/commit/3a8378f5344d6c7ad9fca7406b78c4df5310e886) Thanks [@Urigo](https://github.com/Urigo)! - Fixes in issuing documents:
  
  - A receipt's payment line is dated by the transaction's overridden debit date, as the receipt is.
  - The draft of a charge no longer fails when Green Invoice does not return one of the charge's open
    documents: it is skipped (and still linked), and the draft falls back to the payments.
  - Issuing from a client's contract on the business page no longer adds local VAT for a client
    abroad: the VAT type is deduced against the owner's locality, as in the monthly batch.
  - A contract invoice's line is taxed by the client's business, as the document is: local VAT for a
    local client, none for a client abroad. The monthly batch used to mark every line exempt. Both
    ways of drafting a contract invoice now make the same draft.
  - A credit invoice for an invoice-receipt keeps the name of the document it credits in its remarks
    ("Credit Note for Invoice / Receipt N", not "Invoice / Credit Note N").

- [#5448](https://github.com/Urigo/accounter-fullstack/pull/5448) [`bf8b5d4`](https://github.com/Urigo/accounter-fullstack/commit/bf8b5d426b56c4c6214809f3cf1409ea9c498082) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Escape closes the document preview panel while focus is inside it, or while nothing outside it has
  been clicked since it opened. Clicking elsewhere hands Escape back to the page; clicking inside the
  panel takes it again. When the preview was opened from a dialog or drawer, the first Escape closes
  only the preview.

- [#5492](https://github.com/Urigo/accounter-fullstack/pull/5492) [`25e55f2`](https://github.com/Urigo/accounter-fullstack/commit/25e55f2afbcf9dab54961345d05ddb47fef830ce) Thanks [@Urigo](https://github.com/Urigo)! - The document preview shows every page of a document, one under the other, not only the first.
  Zooming with a trackpad pinch or Ctrl/⌘ + wheel now zooms at the pointer, so moving the pointer
  while zooming steers across the page; Safari's pinch zooms too.

- [#5694](https://github.com/Urigo/accounter-fullstack/pull/5694) [`c6d3019`](https://github.com/Urigo/accounter-fullstack/commit/c6d30197d964db20c4262ec965f4d1dc4726717e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - In the dynamic report, pressing Enter in the name field of the Add New Branch, Rename Branch, Rename
  Template and Save as New Template dialogs now submits the dialog. Before, Enter did nothing and the
  button had to be clicked. Escape still closes them without saving.

- [#5451](https://github.com/Urigo/accounter-fullstack/pull/5451) [`d094f42`](https://github.com/Urigo/accounter-fullstack/commit/d094f4275b6f0ee5aa03de42b7b1dab7acab17e1) Thanks [@gilgardosh](https://github.com/gilgardosh)! - In the dynamic report, a financial entity's name on a leaf row now links to its page, opening in a
  new tab: the tax category page for a tax category, the business page for anything else. Ghost rows
  (entities that left the report since the baseline) stay plain text.

- [#5005](https://github.com/Urigo/accounter-fullstack/pull/5005) [`e97fb08`](https://github.com/Urigo/accounter-fullstack/commit/e97fb087868aa03c9d5f37eb11862cb5ceea39ab) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report: an expanded leaf's ledger records are now filtered by the report's period and owner,
  so they add up to the leaf's figure. In every ledger-records table, sorting by Date descending now
  fully reverses the chronological order (same-day records included), so the running balance column
  reads in order in both directions; the records array is also no longer sorted in place in urql's
  cache.

- [#5015](https://github.com/Urigo/accounter-fullstack/pull/5015) [`c658851`](https://github.com/Urigo/accounter-fullstack/commit/c658851c145854b9c8d972e5eaa55177eaa2f0e0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fit the dynamic report's expanded leaf transactions table to the report panel. The report tree sizes
  itself to its widest content, which included the table at its unwrapped width, so the whole tree
  scrolled sideways and the Reference and Details columns never wrapped. The table now takes the
  panel's width, and its columns wrap. If the table still can't fit, only the table scrolls
  sideways, not the tree.

- [#5016](https://github.com/Urigo/accounter-fullstack/pull/5016) [`b69c1b3`](https://github.com/Urigo/accounter-fullstack/commit/b69c1b339f2108ef22aaeabeb081f840b59ecbb7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report: when no snapshot matches the period on screen exactly, the "Compare to" baseline
  now defaults to a prior snapshot covering the same kind of period — last year's profit and loss for
  a P&L view, last year's balance sheet for a balance sheet view — before falling back to the newest
  snapshot.

- [#5946](https://github.com/Urigo/accounter-fullstack/pull/5946) [`27d0e3c`](https://github.com/Urigo/accounter-fullstack/commit/27d0e3cc17161d4ce22291f8ba11567627e21a87) Thanks [@Urigo](https://github.com/Urigo)! - Load the dialogs that edit a charge, a document, a transaction, a salary record, a tax category and
  a sort code through Relay

- [#5935](https://github.com/Urigo/accounter-fullstack/pull/5935) [`332a948`](https://github.com/Urigo/accounter-fullstack/commit/332a94825a0f4461b13b281d6591a6b261c2cb76) Thanks [@Urigo](https://github.com/Urigo)! - Fix the edit document dialog hiding the date, parties and amounts of a financial document when it is
  opened again

- [#5955](https://github.com/Urigo/accounter-fullstack/pull/5955) [`98f7ec0`](https://github.com/Urigo/accounter-fullstack/commit/98f7ec0e76317b9b247423f9608e3a9ac93c5533) Thanks [@Urigo](https://github.com/Urigo)! - Redesign the forms that edit a charge, a document, a transaction, a salary record, a tax category
  and a sort code, and the ones that add a document or a salary record. The larger ones open in a side
  panel with labelled sections and Save always in view, and a document's scan sits beside its fields.
  A form stays open when saving fails, and asks before closing over unsaved changes. Adding a salary
  record without touching the prefilled month works again.

- [#5567](https://github.com/Urigo/accounter-fullstack/pull/5567) [`2e26424`](https://github.com/Urigo/accounter-fullstack/commit/2e26424a7f296ed4fdd333d5a927ca57b22f153d) Thanks [@Urigo](https://github.com/Urigo)! - The business's email log now says when an email could not be read (malformed, or too large) instead
  of reporting it as an email with no attachments, names the attachments skipped for not being a PDF
  or an image (a spreadsheet, a Word file), and shows which supplier the email was recognised as.

- [#5325](https://github.com/Urigo/accounter-fullstack/pull/5325) [`a5d2c8d`](https://github.com/Urigo/accounter-fullstack/commit/a5d2c8d36a59c6c625af9b9a5cbb06582e6b92d9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Entity detail pages: the breadcrumb of a business or tax category page now names the open tab
  (e.g. "Tax Categories › Ledger") instead of a static "Details", and the balance tab's full-screen
  ledger button is a single labelled link ("Open full-screen ledger") rather than a button nested
  inside a link.

- [#5268](https://github.com/Urigo/accounter-fullstack/pull/5268) [`1e7e483`](https://github.com/Urigo/accounter-fullstack/commit/1e7e4836b4aa14c5f5f8316314c8f048843a81f3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Render the business page header through a shared, presentational `EntityPageHeader`, so other
  entity pages can reuse it. The business header looks the same.

- [#5267](https://github.com/Urigo/accounter-fullstack/pull/5267) [`a668026`](https://github.com/Urigo/accounter-fullstack/commit/a668026ebd7c8fea10c04192f628b5633847f8b8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Extract the business page's header, tab strip and tab content into a shared `EntityPageLayout`, so
  other entity pages can reuse it. The tab strip's column count now follows the number of visible
  tabs.

- [#5266](https://github.com/Urigo/accounter-fullstack/pull/5266) [`83ac320`](https://github.com/Urigo/accounter-fullstack/commit/83ac320d35f24d2f0a447e0aa4bdd3a29b483606) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Extract the detail-page tab state into a shared `useEntityTab` hook. The business page now falls
  back to the Contact tab for an unknown or unavailable `?tab=` value, and switching tabs keeps the
  other search params.

- [#5507](https://github.com/Urigo/accounter-fullstack/pull/5507) [`cc1a0fa`](https://github.com/Urigo/accounter-fullstack/commit/cc1a0fa6fa35297c45635a3ee2bc32c63e0aad7c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The year filter of the Ledger and Balance sections, on the business and tax category pages, now
  offers the business's years (from the year it started using Accounter to the current year) instead
  of 1900–2999. A year in the URL outside that range still opens and stays listed. A section can
  widen or narrow the range, e.g. to show future years.

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - Load `.env` files with Node's own parser (`util.parseEnv`) instead of the `dotenv` package.
  
  - **server, client build, migrations, MCP server, email gateway, seeds and test harness:** a small
    shared loader (`packages/migrations/src/env-files.ts`, copied into the packages that cannot import
    it) keeps dotenv's rules: files are read in order, a missing file is skipped, a variable that is
    already set is never overridden, and the earlier file wins. It returns what the files define, which
    the database guards read to refuse a per-command opt-in written into `.env`. It also ignores the
    `;` comment lines of the repo's templates, which Node's parser alone would turn into variables.
  - **No more load diagnostics:** the server's dotenv debug output and the gateway's `DOTENV_DEBUG` are
    gone; loading prints nothing.

- [#5978](https://github.com/Urigo/accounter-fullstack/pull/5978) [`448ac9f`](https://github.com/Urigo/accounter-fullstack/commit/448ac9fabfa04fdbbc2a098454651178d4a6c7ea) Thanks [@Urigo](https://github.com/Urigo)! - The manual automations now merge equal Payoneer withdrawals with their bank deposits. When several
  withdrawals of one amount, on one day, arrived as deposits of one amount, on one day, nothing tells
  which deposit is which, and the books are the same either way. They are paired in the order of their
  references, and a note of the step says so. When their bank fees all landed on one deposit, each
  deposit gets one first. Transfers that differ in anything the books record are still left for a
  person to merge.

- [#5485](https://github.com/Urigo/accounter-fullstack/pull/5485) [`6191a94`](https://github.com/Urigo/accounter-fullstack/commit/6191a940512570f0fe8b1213df00e07c7d4bf659) Thanks [@Urigo](https://github.com/Urigo)! - Flag a charge with the "Invoice-Payment currency difference" switch on whose main transactions paid
  its main documents at a rate more than 2% away from the official exchange rate of the payment's
  date. `Ledger.exchangeRateGaps` returns that rate against the official one and the gap in percent,
  from the same documents and transactions metadata the currency-difference check uses, and the
  charge's errors card lists it when it is over the threshold. Charges with the switch off have none.
  The conversion charge drawer also shows how far the bank's rate is from the official one, in
  percent, and opens by default.

- [#6000](https://github.com/Urigo/accounter-fullstack/pull/6000) [`df1f8b4`](https://github.com/Urigo/accounter-fullstack/commit/df1f8b463f14991d0eaa7a5c7ebc9d21cace6b22) Thanks [@Urigo](https://github.com/Urigo)! - A charge made only of fee transactions no longer asks for a counterparty in its row. While its fees
  have no counterparty, the row suggests the one the fees get (the bank, or Swift) and sets it on
  them in one click. After that it offers the booking on the general fees tax category, the same fix
  the opened charge offers.

- [#5838](https://github.com/Urigo/accounter-fullstack/pull/5838) [`0ffae12`](https://github.com/Urigo/accounter-fullstack/commit/0ffae1269285ed82126e0538ade8af405580aae6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - **Year-end financial charges are generated once per period.** The generate mutations
  (`generateRevaluationCharge`, `generateBankDepositsRevaluationCharge`, `generateTaxExpensesCharge`,
  `generateDepreciationCharge`, `generateRecoveryReserveCharge`, `generateVacationReserveCharge` and
  `generateSecuritiesFairValueCharge`) now refuse a charge the business already has for the period,
  with `extensions.code` `FINANCIAL_CHARGE_ALREADY_EXISTS` and the existing charge's id, and create
  nothing. The period is the year, or the date for an exchange revaluation. The lookup and the insert
  run in one transaction under an advisory lock, so two concurrent requests cannot both create it.
  `annualFinancialCharges` uses the same lookup, so it now also reports a charge without a ledger.
  `generateFinancialCharges`, which had no resolver, now creates only the year's missing charges. In
  the annual audit, step 04 explains a refused duplicate, links to the existing charge and refreshes.

- [#5272](https://github.com/Urigo/accounter-fullstack/pull/5272) [`86d3ed9`](https://github.com/Urigo/accounter-fullstack/commit/86d3ed9b0a741a3ca4fade34bc0d3228f41ddde3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a type-aware `FinancialEntityLink`. The All Charges counterparty column and the ledger account
  cells now link a tax category to its own page (`/tax-categories/:id`) instead of the business page.

- [#5969](https://github.com/Urigo/accounter-fullstack/pull/5969) [`40130bc`](https://github.com/Urigo/accounter-fullstack/commit/40130bcf98be0440963fb4d03da138dddb5a3f2d) Thanks [@Urigo](https://github.com/Urigo)! - Show the refusal to set type `FINANCIAL` on a charge with bank transactions in Hebrew

- [#4720](https://github.com/Urigo/accounter-fullstack/pull/4720) [`5fa4a10`](https://github.com/Urigo/accounter-fullstack/commit/5fa4a102aa9fed02d7a67df831fcc4bd81216eea) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the page becoming unclickable after closing a drawer (edit charge, insert document, edit
  document, document image) opened from the charge or document actions menu. The menus are now
  non-modal, so the drawer no longer restores a stale `pointer-events: none` on `<body>` when it
  closes.

- [#5429](https://github.com/Urigo/accounter-fullstack/pull/5429) [`ed9c708`](https://github.com/Urigo/accounter-fullstack/commit/ed9c708c3ecf835c8685b79ec41558883dc642ab) Thanks [@Urigo](https://github.com/Urigo)! - The first bundle every screen loads is down from 1.92 MB to 0.93 MB. Code that is only needed after
  a click now loads when it is first needed: the follow-ups review dialog, the Sync Documents, Balance
  Charge and Uniform Format files dialogs, the business picker's search list, and the All Charges
  filter schema (with `zod`). The unused MUI theme wrapper and `deep-equal` are gone from the root of
  the app.

- [#5528](https://github.com/Urigo/accounter-fullstack/pull/5528) [`69d94b7`](https://github.com/Urigo/accounter-fullstack/commit/69d94b792632b6831fd92ef06ffb896d1acb3fa3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The tax year select of form 1214 now lists the business's years, from the year it started using
  Accounter to the current year. A year form 1214 cannot be generated for is shown disabled, with the
  reason (no form 1214 layout for that year yet, or the tax year not over yet). A linked year that
  cannot be picked falls back to the latest available year, and the notice now says why.

- [#5612](https://github.com/Urigo/accounter-fullstack/pull/5612) [`d4d5634`](https://github.com/Urigo/accounter-fullstack/commit/d4d5634fb414cafcc8f94881ba873709a02fd41f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The form 973 profile editor has an EN | עב switch, the one the depreciation report has. In Hebrew
  the dialog reads right to left, and its blocks, fields, hints, notes and errors name the parts, rows
  and fields of form 973 as the form does. An error on screen follows the language when it is
  switched, and the editor keeps the language picked while the page is open.

- [#5701](https://github.com/Urigo/accounter-fullstack/pull/5701) [`cda57c0`](https://github.com/Urigo/accounter-fullstack/commit/cda57c0ca033d92909d9f1d4f7fa75c016709899) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A charge made only of fee transactions (a fee charged and refunded, or a lone fee) whose type is not
  set now offers, in its expanded details, a one-click fix: book it as a common charge on the general
  fees tax category and regenerate its ledger, which clears its missing counterparty and documents.
  The server exposes the suggestion as `Charge.generalFeesSuggestion`.

- [#5924](https://github.com/Urigo/accounter-fullstack/pull/5924) [`2679c4f`](https://github.com/Urigo/accounter-fullstack/commit/2679c4f228fdce6f9dd4bb620b25c53946bafb4a) Thanks [@Urigo](https://github.com/Urigo)! - Move to graphql 17. Responses are the same; the wording of some validation and variable errors is
  graphql 17's (for example `Argument "Query.node(id:)" of type "ID!" is required, but it was not
  provided.`). `@accounter/green-invoice-graphql` now depends on graphql 17.1.0.

- [#5331](https://github.com/Urigo/accounter-fullstack/pull/5331) [`0d05d19`](https://github.com/Urigo/accounter-fullstack/commit/0d05d19477c836bb25b21253406b053f1ccaa31f) Thanks [@Urigo](https://github.com/Urigo)! - A production build now loads each GraphQL document with the screen that uses it instead of with the
  entry chunk. The JavaScript every page loads first shrinks from about 2.4 MB to 1.5 MB before
  compression (482 KB to 440 KB gzipped), and a cold load of All Charges from 2.9 MB to 2.3 MB. The
  dev server is unchanged.

- [#4896](https://github.com/Urigo/accounter-fullstack/pull/4896) [`c1a9d43`](https://github.com/Urigo/accounter-fullstack/commit/c1a9d43cc77faa4b88ab8a9b0322d8dfe39c1a97) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Guard against issuing the same monthly documents twice:
  
  - `ConfirmationModal` runs `onConfirm` at most once per opening. A double-click on Confirm while
    the dialog played its exit animation used to run the action twice.
  - `useApiMutation` takes an opt-in `dedupe: { windowMs }` option. A repeat of the mutation with
    identical variables is blocked, with a warning toast, while the first call is in flight and for
    `windowMs` after it settles. The guard lifts at once only when the resolver returns a
    `CommonError`. It is kept after any other failure (network or GraphQL error, an empty response,
    or a result `select` rejects), since the mutation may have run, fully or partly.
  - `IssueMonthlyDocuments` uses a 20-second window, and its Issue buttons are disabled while
    issuing.

- [#5639](https://github.com/Urigo/accounter-fullstack/pull/5639) [`e042737`](https://github.com/Urigo/accounter-fullstack/commit/e04273717b133ed63bbc48c40e5feffe4713dce6) Thanks [@Urigo](https://github.com/Urigo)! - The header shows the business scope (and switches it), the number of charges to fix, how recently
  each account's transactions were imported (`FinancialAccount.lastImportedAt`), the next filing
  deadline, a ⌘K command palette and an environment badge outside production.

- [#5512](https://github.com/Urigo/accounter-fullstack/pull/5512) [`07b1ab3`](https://github.com/Urigo/accounter-fullstack/commit/07b1ab39a6b9f73ab92d12dcd6ed8a93a3b727c3) Thanks [@Urigo](https://github.com/Urigo)! - Manual automations: a bank address proposed for a business can now be ignored, so it is not offered again for that business. The business address review table now wraps its text instead of scrolling sideways.

- [#5482](https://github.com/Urigo/accounter-fullstack/pull/5482) [`d3caade`](https://github.com/Urigo/accounter-fullstack/commit/d3caade0f214d9379bc453fabffe614a5a3e175b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The IRS code input no longer offers summary codes: the totals and subtotals of the SHAAM 6111
  lists (e.g. 7000, 7100, 8888, 6666, 1000, 370, 500), which the report computes from other codes, so
  no sort code, tax category or business should carry one. A summary code that is already assigned
  stays visible in the input under its name, marked as not assignable, until it is changed.

- [#5553](https://github.com/Urigo/accounter-fullstack/pull/5553) [`e73a104`](https://github.com/Urigo/accounter-fullstack/commit/e73a1040a981e7440528f0acc0e39d6266b18635) Thanks [@Urigo](https://github.com/Urigo)! - The Issue Document page sets the document's VAT type from the client you pick, the same way drafts
  do: EXEMPT for a client abroad, MIXED for a local client that charges VAT. It used to stay on
  DEFAULT, so an invoice to a client abroad got local VAT added. New field
  `Client.defaultDocumentVatType`.

- [#5514](https://github.com/Urigo/accounter-fullstack/pull/5514) [`c652638`](https://github.com/Urigo/accounter-fullstack/commit/c652638aad61b9ada875afee0e20038b737ad546) Thanks [@Urigo](https://github.com/Urigo)! - The issue-document page takes a charge in its URL: `/documents/issue-document?chargeId=<id>` opens
  the issue dialog with that charge's draft filled in, the same draft as the charge's Issue Document
  action. Nothing is issued until it is confirmed in the dialog.

- [#6021](https://github.com/Urigo/accounter-fullstack/pull/6021) [`092ebbe`](https://github.com/Urigo/accounter-fullstack/commit/092ebbedf73389506a0025b216a8a2de6ded8ae2) Thanks [@Urigo](https://github.com/Urigo)! - The landing page shows the app itself: All Charges with a charge open under the hero, the monthly
  VAT report in the tax forms section, a payroll month in the payroll section and a customer's page
  under the feature list. Each picture is in the page's language and theme, loads when it is reached,
  and says that the books in it belong to a demo company.
  
  The demo seed now loads that company: a year of invented books for a small software company, with
  customers in three currencies, suppliers, a credit card, four employees with a payroll run for every
  month, VAT payments that match each month's documents, and a few charges left to fix.
  `yarn workspace @accounter/client screenshots` retakes the pictures from it.

- [#5804](https://github.com/Urigo/accounter-fullstack/pull/5804) [`66e1307`](https://github.com/Urigo/accounter-fullstack/commit/66e1307cc57173c044d6a4c08067ed86d1af1049) Thanks [@Urigo](https://github.com/Urigo)! - The public landing page is rebuilt on the Honeycomb design tokens and fonts, with new sections for
  payroll, AI agents and the roadmap, and copy that matches what the product does today.

- [#5755](https://github.com/Urigo/accounter-fullstack/pull/5755) [`52eecc7`](https://github.com/Urigo/accounter-fullstack/commit/52eecc79824553013cad694f184db883bfcaafb9) Thanks [@Urigo](https://github.com/Urigo)! - Business and tax category pages opened on a tab (`?tab=charges`, `ledger`, `balance`, and on a
  business `transactions` and `documents`) start that tab's data from the route loader, beside the
  page query, instead of after the page has rendered.

- [#5749](https://github.com/Urigo/accounter-fullstack/pull/5749) [`457eb0c`](https://github.com/Urigo/accounter-fullstack/commit/457eb0cc5aa97d69aef299c8c0d9251e2ed89c8a) Thanks [@Urigo](https://github.com/Urigo)! - The header and sidebar load on their own instead of with the app's first download, which shrinks
  it by about 15%. Their counts and badges (missing info, sync status, open issues, agent feedback,
  memberships) are read only once the page's own requests are done.

- [#5496](https://github.com/Urigo/accounter-fullstack/pull/5496) [`a8d4b1e`](https://github.com/Urigo/accounter-fullstack/commit/a8d4b1e0a30a491394372260631e19ebf9bbeaf5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Charges screen, ledger diff: when generating the ledger again would remove a record's debit or
  credit account, the account cell now strikes the current account through and marks it as removed.
  It used to show the account unmarked on a row highlighted as changed.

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

- [#5965](https://github.com/Urigo/accounter-fullstack/pull/5965) [`d9c84a4`](https://github.com/Urigo/accounter-fullstack/commit/d9c84a43b6e321fa1f96e40685dd27f1cc1a35e4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A charge with ledger records frozen by the ledger lock is no longer closed. Regenerating its ledger
  keeps the frozen records and posts what changed as new records dated the day after the lock date: a
  reversal of each frozen record the generation no longer produces, and each record no frozen one
  books. Ledger validation and `chargesWithLedgerChanges` report such a charge as DIFF when a
  regeneration would post a correction, and the charge view offers Regenerate for it.

- [#5971](https://github.com/Urigo/accounter-fullstack/pull/5971) [`5a294ca`](https://github.com/Urigo/accounter-fullstack/commit/5a294ca2df4fc4087756bdc0421448f838dfe758) Thanks [@Urigo](https://github.com/Urigo)! - Read the ledger of a charge correctly while several businesses are in scope: its stored records are
  returned whichever business owns it, its status is the new `NOT_CHECKED` instead of a false `INVALID`
  when the request works in another business, and regenerating it is refused there instead of using the
  wrong business's settings

- [#5007](https://github.com/Urigo/accounter-fullstack/pull/5007) [`babf5ff`](https://github.com/Urigo/accounter-fullstack/commit/babf5ffc103d1e5c7d74c282d2abae5890a279ec) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Wrap the Reference and Details columns of the business ledger transactions table (the table shown
  when expanding a leaf in the dynamic report, and on the Business Ledger, Trial Balance and business
  Balance views) instead of keeping each on one line. Details wraps between words; Reference may break
  anywhere. In the dynamic report the expanded table now fits its row, so the horizontal scrollbar is
  only needed for unusually wide tables.

- [#5324](https://github.com/Urigo/accounter-fullstack/pull/5324) [`152b530`](https://github.com/Urigo/accounter-fullstack/commit/152b530d208b77e54765b7a7acf5974dab1b5e16) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `ledgerRecordsByFilters` takes an optional `newestFirst` filter. It orders by invoice date, value
  date and id descending, so when more records match than `limit`, the oldest are the ones left out.
  The default order is unchanged. The business and tax category Ledger tabs now ask for newest first,
  so a capped view drops the oldest records instead of the newest. The tab still shows them oldest
  first, and its truncation notice now says that older records may be missing.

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

- [#6023](https://github.com/Urigo/accounter-fullstack/pull/6023) [`1104a4a`](https://github.com/Urigo/accounter-fullstack/commit/1104a4aedb948cc68fd24c227ac7fea13364c8be) Thanks [@Urigo](https://github.com/Urigo)! - The sign-in screen offers "Create a login" to someone who has none yet. It opens the sign-up form,
  and a new login lands on the screen the workspace request is sent from. Before, the screen said that
  workspaces are opened by invitation and sent newcomers to the landing page, which sent them back to
  create a login. Its first line now also covers someone who has a login and is still waiting for a
  workspace: "the email address you use for Accounter, or the one you were invited with".

- [#6022](https://github.com/Urigo/accounter-fullstack/pull/6022) [`a33501d`](https://github.com/Urigo/accounter-fullstack/commit/a33501d95e7e98ec62898c223580ef40abdf4dc3) Thanks [@Urigo](https://github.com/Urigo)! - The sign-in screen says who can sign in, and where everyone else should go. It used to ask for "your
  Auth0 account", the name of the sign-in provider, and said nothing about invitations. It now asks
  for the email address of your workspace or of your invitation, and a visitor without a workspace
  gets a link to the part of the landing page that says how to get one. That link, and any other link
  to a section of the landing page, now opens at that section instead of the top of the page. The logo
  beside the form is visible in the light theme.

- [#5024](https://github.com/Urigo/accounter-fullstack/pull/5024) [`dfb2a41`](https://github.com/Urigo/accounter-fullstack/commit/dfb2a41c11e7cffe2f0b982c71fd6263e0182c19) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Show **Manual Automations** in the user menu only to business owners, the only role the server
  lets run them. A non-owner who opens the screen directly sees an explanation instead of a run
  button that would fail with a permission error.

- [#5716](https://github.com/Urigo/accounter-fullstack/pull/5716) [`7d72da6`](https://github.com/Urigo/accounter-fullstack/commit/7d72da6cae5a15d3345aa236e18e257a5c82760f) Thanks [@Urigo](https://github.com/Urigo)! - Manual automations merge a Bank Hapoalim transfer fee that came with a reference of its own into the
  charge of the same-day transfer it was charged for. The transfer is picked by its kind (to another
  account, to another bank): the step learns what each kind costs from the fees already matched, and
  merges a day only when its fees and transfers pair up one to one. Voucher payments are left out:
  the bank charges them no transfer fee.

- [#5371](https://github.com/Urigo/accounter-fullstack/pull/5371) [`4eaa0c3`](https://github.com/Urigo/accounter-fullstack/commit/4eaa0c384e30a9eb43dbb8157aa4224e9d5213e1) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The accounts tab opens the "New Account" dialog from `?newAccount=1` link params (type, number,
  bank, branch, currencies, name), then drops them from the address. Creating an account now saves
  the currencies and tax categories entered in the dialog; before, they were silently dropped and
  had to be added by editing the account.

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

- [#5524](https://github.com/Urigo/accounter-fullstack/pull/5524) [`c8ab7c9`](https://github.com/Urigo/accounter-fullstack/commit/c8ab7c902706d8fab4505445f03342fb20704563) Thanks [@gilgardosh](https://github.com/gilgardosh)! - On the charges screen, approving a transaction's counterparty other than the suggested one now
  offers to add the transaction description (editable) to that business's auto-match phrases, then
  continues to the similar-transactions dialog.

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

- [#6009](https://github.com/Urigo/accounter-fullstack/pull/6009) [`b6ebf17`](https://github.com/Urigo/accounter-fullstack/commit/b6ebf1797e01261bd9e9016f7f728fc57fdda7f3) Thanks [@Urigo](https://github.com/Urigo)! - The monthly income and expense chart counts what the balance report counts: transfers between the
  business's own accounts are left out, except for their fees, and every transaction is dated the same
  way in both. `Query.transactionsForBalanceReport`, `Query.balanceReportTransactions` and
  `BalanceTransactions` are removed; use `balanceReport { transactions }`.

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - Fixes found when linting moved to Oxlint:
  
  - Server: the Deel and Green Invoice clients no longer inject the environment, which neither read.
  - Client: the trial balance report no longer writes a default sort code into the query result it
    groups.
  - Poalim scraper: the bank app's `window.bnhpApp` is declared on `Window`, and the Leumi login
    options are passed without a needless spread.

- [#5593](https://github.com/Urigo/accounter-fullstack/pull/5593) [`aa8a445`](https://github.com/Urigo/accounter-fullstack/commit/aa8a44516d8ae81638d6bc3f173a99972aee0873) Thanks [@Urigo](https://github.com/Urigo)! - A salary charge with no salary records gets its month's payroll automatically when that payroll
  pays exactly what the charge paid: generating the charge's ledger finalizes the month's approved
  run onto it, or a run Accounter calculates for it. When they differ, nothing is written and the
  charge page shows the calculated payroll against the payments. The payroll check now matches
  salary and funds batch transfers, leaves bank fees out, allows a shekel of rounding per employee
  on totals, and understands income tax paid every two months, in the check and in the salary
  ledger.

- [#5631](https://github.com/Urigo/accounter-fullstack/pull/5631) [`976c114`](https://github.com/Urigo/accounter-fullstack/commit/976c114d5a353b781ad73b5ec02ee3bb621a9344) Thanks [@Urigo](https://github.com/Urigo)! - The payroll month screen and the payroll audit link to the month's salary charge
  (`payrollMonthSalaryCharges`, `PayrollAuditFinding.salaryCharge`).

- [#5902](https://github.com/Urigo/accounter-fullstack/pull/5902) [`58b6319`](https://github.com/Urigo/accounter-fullstack/commit/58b631978eea5ecc3ea0921cad38bdf323c0e623) Thanks [@Urigo](https://github.com/Urigo)! - Employees log vacation, sick and reserve-duty days one at a time on My payroll (a date or a range,
  whole or half days), and the month's totals add up by themselves for the owner's approval. A month
  paid through salary records now counts as closed, so the page moves on to the current month.

- [#6025](https://github.com/Urigo/accounter-fullstack/pull/6025) [`e191d7b`](https://github.com/Urigo/accounter-fullstack/commit/e191d7b18834af9b2a61a259d9d6d36990a749a2) Thanks [@Urigo](https://github.com/Urigo)! - Form 106 covers the whole year: months that were not paid through a payroll run are taken from their
  salary records, with the tax, contributions and deposits as recorded.
  
  Form 101 claims children in the section the form gives the parent: section 7 for a married woman and
  for a single parent who receives the child allowance, section 8 for every other parent. Section 5
  (a spouse without income) is no longer ticked from the tax profile, since it also needs the spouse
  to be of retirement age, disabled or blind.
  
  When the employer's deduction file number is not set, downloading a form says what is missing and
  who sets it.

- [#5633](https://github.com/Urigo/accounter-fullstack/pull/5633) [`87e2e88`](https://github.com/Urigo/accounter-fullstack/commit/87e2e88365b2df0628a6f56854f15b5cfa794983) Thanks [@Urigo](https://github.com/Urigo)! - Payroll and salary screens pick months from the app's month picker instead of a native month
  input, whose year could not be typed: each partial year moved the screen.

- [#5620](https://github.com/Urigo/accounter-fullstack/pull/5620) [`bc35730`](https://github.com/Urigo/accounter-fullstack/commit/bc357305ae8d4e0a44dc00a74336e8066906aeff) Thanks [@Urigo](https://github.com/Urigo)! - Payroll cases found reviewing a year of payslips against salary records:
  
  - Salary records hold reserve duty pay (תגמולי מילואים), part of the gross and the salary expense,
    and voluntary deductions (ניכויי רשות, e.g. an advance repaid), which the payroll check subtracts
    from the expected transfer. Finalized payroll runs fill both instead of folding reserve duty into
    the base salary or warning about the deductions.
  - The payroll audit flags a month whose salary records repeat the previous month's field for field.
  - A salary charge suggests only the expenses it can have refunded: of employees it paid beyond their
    net, no larger than that extra, and from the year before the salary's month.

- [#5471](https://github.com/Urigo/accounter-fullstack/pull/5471) [`3a972cd`](https://github.com/Urigo/accounter-fullstack/commit/3a972cd11b605b85ad49e2774305bcebf7725fed) Thanks [@Urigo](https://github.com/Urigo)! - The saved beneficiaries of a Poalim account's foreign transfers are scraped
  (`getForeignTransferBeneficiaries`), uploaded (`uploadPoalimForeignTransferBeneficiaries`) and
  kept in `poalim_foreign_transfer_beneficiaries`, each with the business it is. That business is
  set by a person (`setBankTransferBeneficiaryBusiness`, listed by `bankTransferBeneficiaries`), or
  by the manual automations once every assigned transfer to the beneficiary agrees on one. A
  transfer to a saved beneficiary with a business gets that business as its counterparty first, as
  the new `SAVED_BENEFICIARY` match reason.

- [#5347](https://github.com/Urigo/accounter-fullstack/pull/5347) [`0622d5f`](https://github.com/Urigo/accounter-fullstack/commit/0622d5f334cd0c7ee5e677b62037ac9bdd8b14ea) Thanks [@Urigo](https://github.com/Urigo)! - On the All Charges screen, the details of a charge are fetched as the pointer heads for its row (or
  rests on it, or the keyboard reaches it), so they are usually there when the row is opened. Opening
  a row whose details were fetched in the last 30 seconds sends no request.

- [#5356](https://github.com/Urigo/accounter-fullstack/pull/5356) [`d814fb4`](https://github.com/Urigo/accounter-fullstack/commit/d814fb41f3b85dc639b091e7db5ee2d48cffbfe4) Thanks [@Urigo](https://github.com/Urigo)! - `accounterPrefetchStats()` in the browser console reports how the prefetch of charge details on
  the All Charges screen is doing: how many opened rows had been prefetched, how many prefetches went
  unused, and how long before the opening they started.

- [#5428](https://github.com/Urigo/accounter-fullstack/pull/5428) [`b209457`](https://github.com/Urigo/accounter-fullstack/commit/b209457a4acafe348b93e2c27f312821a182b04c) Thanks [@Urigo](https://github.com/Urigo)! - The document preview is a wide panel on the right instead of a narrow drawer. The scan fits the
  panel's width, the panel is resized by dragging its left edge (the width is remembered), and the scan
  is zoomed with the buttons or Ctrl/⌘ + wheel and panned by dragging it. The page behind it stays
  usable, so a document can be edited while its scan is open.
  
  Applying a suggested description or tags no longer opens a full-screen "similar charges" dialog
  that had to be answered on the spot. The similar charges are checked in the background and offered
  as a follow-up: a toast with a Review button, and an entry in the Follow-ups inbox (the bell in the
  header) that stays until it is applied or dismissed. Closing a review keeps the follow-up. The inbox
  also lists the latest error and warning messages, so a toast that disappeared can still be read.

- [#4840](https://github.com/Urigo/accounter-fullstack/pull/4840) [`b13136f`](https://github.com/Urigo/accounter-fullstack/commit/b13136f01527a7f58502330f3922fc860cdb178a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Leave the app's chrome (header, sidebar, footer, breadcrumbs, toasts) out of printed pages, and
  print on A4 with a 12mm margin. A page that prints a document of its own can also leave its title
  row out (`PageLayout`'s `hideHeaderInPrint`) and name the PDF (`usePrintDocumentTitle`).

- [#5729](https://github.com/Urigo/accounter-fullstack/pull/5729) [`e674c05`](https://github.com/Urigo/accounter-fullstack/commit/e674c05c528af8d6d315f2f4fe39b375f01a19e3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The profit and loss report keeps its report year and reference years in the URL
  (`/reports/profit-and-loss?year=2024&referenceYear=2022&referenceYear=2023`), like the tax report,
  so a report can be shared, reloaded or linked to with its years already selected. Links to the old
  `/reports/profit-and-loss/:year` form redirect to the new one.

- [#5356](https://github.com/Urigo/accounter-fullstack/pull/5356) [`d814fb4`](https://github.com/Urigo/accounter-fullstack/commit/d814fb41f3b85dc639b091e7db5ee2d48cffbfe4) Thanks [@Urigo](https://github.com/Urigo)! - What generating a charge's ledger again would change now comes as `LedgerValidation.proposedRecords`,
  a list of `ProposedLedgerRecord`. A proposed record has no `id`; `replacesRecordId` names the stored
  record it would take the place of, and is null for a record that would be added.
  `LedgerValidation.differences` still works and is deprecated: its records carry the ids of the
  stored records, not ids of their own. The ledger table reads the new field.

- [#5913](https://github.com/Urigo/accounter-fullstack/pull/5913) [`b961e88`](https://github.com/Urigo/accounter-fullstack/commit/b961e8877f2ab85a3b8bcae6b05520621b8935fc) Thanks [@Urigo](https://github.com/Urigo)! - Move to React Router 8. Everything is imported from `react-router` (and `RouterProvider` from
  `react-router/dom`), since v8 drops the `react-router-dom` package. Breadcrumbs and page titles read
  a route's data from `loaderData`, which replaces `data` on a route match.

- [#5911](https://github.com/Urigo/accounter-fullstack/pull/5911) [`7b7795f`](https://github.com/Urigo/accounter-fullstack/commit/7b7795f61f39f26536c2d097fda04f4d6368dc94) Thanks [@Urigo](https://github.com/Urigo)! - Receipts per payment: an income charge paid in parts (several transfers, on different days) can get
  a receipt for each payment as it arrives, so receipts stay numbered in the order the money came in.
  
  - `ChargeMetadata.paymentsAwaitingReceipt` lists the payments of a charge that no receipt covers
    yet. The owner's receipts are matched to them per currency: a receipt of a payment's amount
    (before or after its SWIFT fee) covers that payment, and the rest cover the oldest payments first.
  - The new `ChargeFilter.withPaymentsAwaitingReceipt` finds income with such a payment: income with
    no receipt, and income that has a receipt for some of its payments but not all.
  - The receipt draft of a charge, and of a document, covers only the payments still waiting, dated
    by them. A charge whose invoice was closed by an earlier receipt gets a receipt, not an
    invoice-receipt.
  - The Receipts to Issue queue and its header badge use the new filter, order by the payment still
    waiting, and show what is left of a charge paid in parts. The charge page keeps its issue button
    until every payment has its receipt. All Charges offers the filter under missing data.

- [#4913](https://github.com/Urigo/accounter-fullstack/pull/4913) [`0331df4`](https://github.com/Urigo/accounter-fullstack/commit/0331df4e3289bbce5a5dc236b09732d5ed35a892) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The side navigation is regrouped by task, ordered from daily bookkeeping to year-end work: Charges,
  Documents, Operations (Bank Deposits, Salaries, Business Trips, Securities), Tax & Filings (VAT,
  Tax, Tax Ruling Compliance, Shaam 6111, Securities Semi-Annual, Generate Uniform Files, CPI Linkage
  Calculator), Reports (financial statements and ledgers, now including Business Ledger), Charts,
  Year-End Closing (formerly Workflows: Annual Audit, Validate Reports, Accountant Approvals) and
  Master Data (formerly Financial Entities: Businesses, Contracts, Tax Categories, Sort Codes, Tags).
  Every link has its own icon, so the collapsed sidebar is readable. "Issue Documents" is renamed
  "Issue Monthly Documents" in the menu, page title and breadcrumb. Routes are unchanged.

- [#6001](https://github.com/Urigo/accounter-fullstack/pull/6001) [`12089c7`](https://github.com/Urigo/accounter-fullstack/commit/12089c76f829c17f956a46452fe1b849fd0b9393) Thanks [@Urigo](https://github.com/Urigo)! - Read the user context, the header's counts and the lists the pickers offer through Relay. All
  Charges, the business and tax category pages, the VAT report and the balance report now load without
  a request through urql. A list is kept once for the whole app and read again after a save.

- [#5476](https://github.com/Urigo/accounter-fullstack/pull/5476) [`370397a`](https://github.com/Urigo/accounter-fullstack/commit/370397a96a40331a1a38205a443f93c4a3796c7d) Thanks [@Urigo](https://github.com/Urigo)! - The Relay network layer reads `@defer` responses from GraphQL Yoga 6. It asks for the newer
  incremental delivery format (`incrementalSpec=v0.2`) and hands Relay each deferred fragment whole
  once it and all its pieces are complete, instead of the separate entries Yoga 6 sends for the parts
  of a fragment inside an object already sent, which Relay dropped. Responses in the older format, as
  GraphQL Yoga 5 sends them, pass through as before.

- [#6028](https://github.com/Urigo/accounter-fullstack/pull/6028) [`7f31567`](https://github.com/Urigo/accounter-fullstack/commit/7f3156736f6f52d5a1c2c59d7da1f0e3c81d2064) Thanks [@Urigo](https://github.com/Urigo)! - The payroll screens read the server through Relay: the payroll month and its audit, workers and a
  worker's page, pensions, salaries, an employee's own payroll, and the payroll and refunds of a
  salary charge. The salaries screen says so when its records could not be loaded, where it said there
  were none.

- [#6019](https://github.com/Urigo/accounter-fullstack/pull/6019) [`114b9fb`](https://github.com/Urigo/accounter-fullstack/commit/114b9fbadd66751353d5c689738f2e3c79cd9f24) Thanks [@Urigo](https://github.com/Urigo)! - Every report reads the server through Relay: tax, profit and loss, trial balance, dynamic report,
  yearly ledger, corporate tax ruling compliance, depreciation, annual revenue, 6111, 1214, 901a, 973,
  IRS codes, securities, the VAT file check, the price index calculator and the accountant approvals.
  A year whose report could not be loaded shows the error, where it could show the previous year's
  figures.

- [#6011](https://github.com/Urigo/accounter-fullstack/pull/6011) [`5cc9bc8`](https://github.com/Urigo/accounter-fullstack/commit/5cc9bc8abb68149cf6f1d12188618cddf6cd0562) Thanks [@Urigo](https://github.com/Urigo)! - Save through Relay on every screen. An edit that hands back what it changed repaints it everywhere it
  is shown without reading it again, and a save that fails reports the same errors as before.

- [#5759](https://github.com/Urigo/accounter-fullstack/pull/5759) [`7f37b9c`](https://github.com/Urigo/accounter-fullstack/commit/7f37b9c210121a182efdea558f91a0bb1682d1e2) Thanks [@Urigo](https://github.com/Urigo)! - The Relay screens note what they fetched under one key, built from the query and Relay's form of its
  variables. A prefetch, a route loader and the tab that reads their data can no longer disagree on
  whether a request already went out.

- [#6004](https://github.com/Urigo/accounter-fullstack/pull/6004) [`c35a044`](https://github.com/Urigo/accounter-fullstack/commit/c35a0442b35bc4d896a18f075d685ad1e2b50e1d) Thanks [@Urigo](https://github.com/Urigo)! - Read the sections of an opened charge and the dialogs around it through Relay: discussions, matches,
  bank deposit, depreciation and disposals, the merge form, similar charges, delete confirmations,
  document drafts and the charges CSV. A document draft, a delete confirmation and the similar charges
  ask the server each time they open.
  
  Opening a bank deposit no longer breaks the page while several businesses are selected.

- [#5915](https://github.com/Urigo/accounter-fullstack/pull/5915) [`3613dc7`](https://github.com/Urigo/accounter-fullstack/commit/3613dc753068d0c21a0be2de34387cf0f477b83c) Thanks [@Urigo](https://github.com/Urigo)! - Route loaders start a screen's Relay query through one shared helper. Opening the VAT monthly report
  with a business in its URL no longer sends the report's query when there is no session.

- [#5274](https://github.com/Urigo/accounter-fullstack/pull/5274) [`acc5c51`](https://github.com/Urigo/accounter-fullstack/commit/acc5c5116af0d5843a10f0c67f1dc43965ab85a5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Link a tax category to its own page (`/tax-categories/:id`) in the business ledger (business name and
  counter account, including the trial-balance expanded rows), the charge matches table and the VAT
  monthly report, instead of the business page.

- [#5001](https://github.com/Urigo/accounter-fullstack/pull/5001) [`3568934`](https://github.com/Urigo/accounter-fullstack/commit/3568934a9b396292336726ee3a89ebb7d8be6eda) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Remove the "Pull Deel Documents" item from the user menu. Deel documents are now pulled as a step
  of Manual Automations, which shows each charge the pull created or updated.
  
  This narrows who can pull Deel documents from the app: Manual Automations runs `runCronJobs`, which
  is limited to business owners, so accountants no longer have a way to trigger the pull from the UI.
  `fetchDeelDocuments`, which still accepts accountants, is deprecated in favour of `runCronJobs`.

- [#5912](https://github.com/Urigo/accounter-fullstack/pull/5912) [`b75b078`](https://github.com/Urigo/accounter-fullstack/commit/b75b078a9e9733e69c1b8046541fa046d21f6534) Thanks [@Urigo](https://github.com/Urigo)! - Remove dependencies that nothing imports: `basic-auth`, `bcrypt`, `inline-css`, `json-bigint-patch`,
  `@whatwg-node/fetch` and `@whatwg-node/promise-helpers` from the server, and `autoprefixer` from the
  client. No behaviour changes.

- [#5344](https://github.com/Urigo/accounter-fullstack/pull/5344) [`c729459`](https://github.com/Urigo/accounter-fullstack/commit/c7294598f485a5c0a9fccd620ef22147773fbf60) Thanks [@Urigo](https://github.com/Urigo)! - Removed the urql version of the All Charges screen, its route loader and the normalized cache that
  only it used, now that the screen reads through Relay. No screen changes.

- [#4997](https://github.com/Urigo/accounter-fullstack/pull/4997) [`ee01185`](https://github.com/Urigo/accounter-fullstack/commit/ee0118512f352aa1807790995d9e43f6dc270e24) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The "Cron Jobs" screen is renamed "Manual Automations", since nothing schedules these jobs: they
  run only when triggered from the screen. The user-menu item, page title, breadcrumb and run button
  follow the new name, the menu item gets a short tooltip describing what it does, and the route
  moves from `/charges/cron-jobs` to `/charges/manual-automations`.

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

- [#5897](https://github.com/Urigo/accounter-fullstack/pull/5897) [`8c3867c`](https://github.com/Urigo/accounter-fullstack/commit/8c3867cff39c4b03269739145e472f4185a0f1bf) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 1214 for tax year 2025: the profile has the new declaration 1103 (section 6 of the temporary
  order on undistributed profits), and "company of few members (62A)" (1032) is answered yes or no. A
  2025 report asks for that answer when it is missing; a 2024 report leaves field 1103 out.

- [#5894](https://github.com/Urigo/accounter-fullstack/pull/5894) [`4d72231`](https://github.com/Urigo/accounter-fullstack/commit/4d72231c0bf3d0824b7d1895e84d29db51bb27bc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The form 1214 report's declarations show, under each English label, the Hebrew sentence printed in
  part A of form 1214 (for example "החברה ישמה בדוחותיה הכספיים תקני דיווח בינלאומיים (IFRS) ו/או
  תקני חשבונאות ישראלים המבוססים עליהם") instead of the SHAAM file layout's field name ("סימון תקנים
  חשבונאים"). 833 and 1064, which have no item on the printed form, keep the layout's name.

- [#6020](https://github.com/Urigo/accounter-fullstack/pull/6020) [`f532a98`](https://github.com/Urigo/accounter-fullstack/commit/f532a98fad34ea5eb99bb361c65544884eec7551) Thanks [@Urigo](https://github.com/Urigo)! - Excel downloads for the yearly ledger, the profit and loss report, the tax report, the salary cost
  per employee and dynamic reports, for sending to an accountant or a tax consultant. The ledger file
  has account IDs, every counter account and a sheet of the financial charges' entries; the dynamic
  report file also lists the accounts with a balance that the report leaves out. The dynamic report's
  CSV now shows Hebrew names correctly in Excel.

- [#5527](https://github.com/Urigo/accounter-fullstack/pull/5527) [`709d12d`](https://github.com/Urigo/accounter-fullstack/commit/709d12dc7cc062631ce586bec3866961cd04a4f0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The year pickers of the reports now offer the business's years, from the year it started using
  Accounter to the current year, instead of fixed bounds (2010, 2000 or 2020 to now): tax report,
  profit & loss, corporate-tax-ruling compliance, yearly ledger, annual revenue, SHAAM 6111 (closed
  years only, as before), form 901A, securities semi-annual and the annual audit. The depreciation
  report also accepts up to 50 years past the current one, for projecting the depreciation of the
  assets held today. A year already selected (e.g. from the URL) stays listed outside the range.

- [#5171](https://github.com/Urigo/accounter-fullstack/pull/5171) [`c2ef001`](https://github.com/Urigo/accounter-fullstack/commit/c2ef0012fe9a4cf399e8611d2315f5c42fa943c9) Thanks [@Urigo](https://github.com/Urigo)! - Read the user context again when it goes out of date, instead of keeping the one from the page
  load until a reload. Changing the business scope now re-reads it for the new scope (the read scope,
  default currency, ledger lock and the other single-business fields), behind the loader, as dev
  auth already did. A user who accepts an invitation gets their memberships as the app opens.

- [#5349](https://github.com/Urigo/accounter-fullstack/pull/5349) [`7547d6c`](https://github.com/Urigo/accounter-fullstack/commit/7547d6c946988fa06e3d6f97959270d899ddd8b6) Thanks [@Urigo](https://github.com/Urigo)! - On the All Charges screen, setting a charge's accountant status or accepting its suggested tags
  updates the row from the save's own result, without reading the charge again.

- [#5616](https://github.com/Urigo/accounter-fullstack/pull/5616) [`773e985`](https://github.com/Urigo/accounter-fullstack/commit/773e9856cd1c293406d674736145121cac5ccc50) Thanks [@Urigo](https://github.com/Urigo)! - Expenses refunded to an employee with a salary (החזר הוצאות): a salary charge can record which
  expense charges its transfers refunded, per employee. The salary charge page lists each employee's
  expenses still owed by other charges and records one as refunded there. With the link, the payroll
  check expects the net salary plus the refund, the salary ledger splits the batch by it and lets the
  employee stay open by exactly the refund, and the expense charge lets the employee stay open. A
  payroll run's refund lines are linked automatically when the employee's open expenses come to them.

- [#5358](https://github.com/Urigo/accounter-fullstack/pull/5358) [`59b2149`](https://github.com/Urigo/accounter-fullstack/commit/59b2149433fa1c928b5b4511809c00dd898048c5) Thanks [@Urigo](https://github.com/Urigo)! - Fixes the details under a row on the All Charges screen showing "Error fetching extended
  information for this charge" after the suggested tags of a charge were accepted. It affected the
  open details of every charge of the same type until the page was reloaded.

- [#5905](https://github.com/Urigo/accounter-fullstack/pull/5905) [`3897411`](https://github.com/Urigo/accounter-fullstack/commit/38974115d2757979e743900b24fe2b6caffc78b4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The annual tax computation treats the realized result of securities sales (the gain, the loss and
  the exchange rate part of each) as a capital result, whatever sort code its tax categories are on:
  
  - It always counts with the income taxed at the regular rate, never with the business income.
  - A capital loss is offset only against the securities dividends and interest of the same year
    (foreign dividends and bond interest), not against interest on bank deposits or any other income.
  - What is left of it is carried forward against capital gains only. The year-end tax charge books
    its deferred tax asset apart, and a later year uses it only against its tax on a capital gain.
  
  The tax report shows the capital loss offset in the year (`capitalLossOffset`) and the capital loss
  carried forward (`capitalLoss`). Regenerate the tax charge of a year with securities sales to apply
  it.

- [#5901](https://github.com/Urigo/accounter-fullstack/pull/5901) [`1042043`](https://github.com/Urigo/accounter-fullstack/commit/1042043471cde7a8c657ff4db7a91534496c6f86) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A securities action whose event date is not the day the bank moved its cash is booked in two steps,
  through a new securities clearing account (חשבון מעבר):
  
  - On the event date (trade, redemption or payment date, or a date corrected by hand), at that day's
    rate: the securities, income or withheld-tax lines against the clearing account. A sale or
    redemption revaluation is booked on the same date.
  - On the bank's date, at the bank row's own rate: the bank against the clearing account, for what
    the bank moved.
  - Also on the bank's date: an exchange-difference entry to the general exchange rate account
    (`exchangeRateTaxCategoryId`), for what the rate moved in between, so the clearing account nets
    out.
  
  An action whose cash moved on its event date keeps its single entry, and a trade in the local
  currency is split by its dates with no exchange-difference entry. A cancelled buy is booked on the
  date of the buy it cancels, so the two still net out there. A cancelled dividend or interest
  payment, a dividend in kind and the bank's separate fee rows are booked as before.
  
  The clearing account is a new securities tax category, `FOREIGN_SECURITIES_CLEARING` ("Foreign
  securities clearing account"), set under the business's securities settings. Until it is set, a
  charge that needs it keeps its single entry and is flagged with the missing category. Existing
  ledgers are not changed until they are regenerated.

- [#5840](https://github.com/Urigo/accounter-fullstack/pull/5840) [`ebeb08f`](https://github.com/Urigo/accounter-fullstack/commit/ebeb08f3d215c57105d1a4ab72381855b61fa59a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The securities executions table, on a charge and on a security's page, has an Event Date column:
  the date the ledger and the capital gain price the execution at, with a badge when it is not the
  trade date (payment, redemption, value or distribution date, or a date corrected by hand). Its
  pencil opens a dialog to correct the date with a note, to confirm a flagged date by saving it
  unchanged, or to go back to the bank's date. An execution in the locked period shows a lock instead.

- [#5836](https://github.com/Urigo/accounter-fullstack/pull/5836) [`f7e7f9d`](https://github.com/Urigo/accounter-fullstack/commit/f7e7f9d7245bd73fd6804835bb1581fa06530fbc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Securities follow-ups to the fund series exchange and the same-day reversed buy:
  
  - The cost of a holding (`SecurityPosition.costBasis`) takes the lots a fund series exchange
    brought over from the old series, so a new series shows the original purchase cost rather than
    units of unknown cost. The security page and the holdings table now say how many units have no
    known cost, instead of showing them as costing nothing.
  - A cash-less unit removal from a new series is costed, and checked by the ledger, at the old
    series' lots.
  - The securities semi-annual report and split detection leave out an unflagged sale that undoes a
    buy of the same day, with that buy, as the FIFO cost basis already does.

- [#5843](https://github.com/Urigo/accounter-fullstack/pull/5843) [`e01c9b0`](https://github.com/Urigo/accounter-fullstack/commit/e01c9b053a1bc47d773ffee7a317296cf310a4fd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The year-end exchange revaluation books the currency revaluation of the foreign securities
  account's tax categories (Long-Term Investments included) to a new securities tax category,
  `FOREIGN_SECURITIES_EXCHANGE_REVALUATION`, instead of the general exchange revaluation one. The tax
  report and the annual form leave it out of taxable income, as they do the securities fair value
  charge. Until the key is set, the revaluation stays on the general tax category and the charge
  reports the missing key. Existing revaluation charges need to be regenerated to apply it, once the
  year is checked not to be locked. Regenerate them before the year is locked: a securities
  revaluation left on the general tax category in a locked year is reversed into the new one, so the
  first open year after it needs a manual check of the securities accounts' revaluation.

- [#5719](https://github.com/Urigo/accounter-fullstack/pull/5719) [`88e1dde`](https://github.com/Urigo/accounter-fullstack/commit/88e1dde5a9865518922e7e9f56df23ea241e4e31) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Securities: a holding now reports what the units it holds cost (`SecurityPosition.costBasis`),
  first in, first out over the security's whole history, the same figure the ledger and capital
  gains use. It counts a dividend in kind at its gross value, which `totalBought` and `averageCost`
  (both "paid for" figures, now described as such) leave out. A sale the bank books, unflagged, on
  the same day as a buy of exactly its units and amount is now paired with that buy before FIFO, so
  the lots left are the buys that were not reversed and the reversing sale gains nothing. The
  security page and the holdings table show the new cost as "Cost of holding".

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

- [#5842](https://github.com/Urigo/accounter-fullstack/pull/5842) [`eeed022`](https://github.com/Urigo/accounter-fullstack/commit/eeed022644e5e8a836c0094a02c57bc984375529) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Securities: a correction of the tax withheld on a dividend or interest payment (the bank cancels
  the payment and pays it again, both posted on one day under the original payment's trade date) is
  now gathered into one charge. A new manual automation step, `MERGE_DIVIDEND_CORRECTION_CHARGES`,
  puts the cancellation, the re-payment and the commission movements of both (the refund and the new
  commission) into one charge and flags the refund as a fee. A correction once merged into the
  original payment's charge is moved out of it, into a new charge when there is none to keep; a
  correction whose charges hold anything else is reported, not changed. Pairing a cancelled dividend
  now takes the payment posted before it over the one posted with it, so the original is the one
  cancelled and the re-payment stands. In such a charge the ledger prices the cancellation at the
  re-payment's rate with no error, so the income cancels out and what is left is the change in the
  tax withheld. The manual automations page shows the new step, and its "charges merged" summary now
  also counts the bank transfer fee merges. See `docs/operations/securities-withholding-corrections.md`.

- [#5900](https://github.com/Urigo/accounter-fullstack/pull/5900) [`97344cf`](https://github.com/Urigo/accounter-fullstack/commit/97344cf994c6fc74c05e931001ac92e3081e224a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The Security tab of a security business can download its execution history as a CSV: one line per
  execution of the account picked, with raw amounts, their currencies and the matched charge id.

- [#5449](https://github.com/Urigo/accounter-fullstack/pull/5449) [`a0f1666`](https://github.com/Urigo/accounter-fullstack/commit/a0f16665532ed485ad5d2db578bcfe5e5fd01061) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The SHAAM 6111 report keeps the selected business in the URL (`?businessId=`), as it already does
  the year, so a report can be shared, reloaded or linked to with its business already selected.

- [#5981](https://github.com/Urigo/accounter-fullstack/pull/5981) [`a32ae34`](https://github.com/Urigo/accounter-fullstack/commit/a32ae34685bb2720ecd003a152b6a1bd60643dff) Thanks [@gilgardosh](https://github.com/gilgardosh)! - SHAAM 6111: manual tax-adjustment amounts that move taxable income (lines 400, 500) away from the
  tax computation now block the file instead of only warning, line 510 follows the manual change of
  line 500, and the file is refused whenever the report has a blocking issue of its own.

- [#5032](https://github.com/Urigo/accounter-fullstack/pull/5032) [`6079400`](https://github.com/Urigo/accounter-fullstack/commit/60794001e8e8b94352e5bf65266d6b51f02a98b9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - SHAAM 6111 screen: the validation issues are listed above the report, and "הורד קובץ" downloads
  the file for SHAAM (disabled while blocking issues remain). The Save button, which did nothing, is
  removed.

- [#5026](https://github.com/Urigo/accounter-fullstack/pull/5026) [`635bb54`](https://github.com/Urigo/accounter-fullstack/commit/635bb5482f141bee6aba2ac3db54b19aba74ed0c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - SHAAM 6111 screen: every closed tax year can be selected (2025 included), and the year comes from
  the URL (`?year=`), so annual workflow step 16 opens the year being closed. The comparison year
  (`?referenceYear=`) is now fetched and shown, and the business type shows in the header tab.

- [#4657](https://github.com/Urigo/accounter-fullstack/pull/4657) [`f60c513`](https://github.com/Urigo/accounter-fullstack/commit/f60c5131d9f6cd86cfe3daa37d20752ca91b2f1a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix back / forward on the businesses page filter. Going back to the entry the page was loaded on now
  restores that entry's filter; it used to keep showing the newer one. Opening a link whose filter is
  spelled differently from the page's own (another key order, `null` values, an invalid parameter) now
  tidies the URL in place instead of adding a duplicate history entry.
  
  The URL filter handling behind it is now shared, so other pages can adopt it: `decodeFilters` next
  to `encodeFilters`, `normalizeFilter` / `areFiltersEqual` for comparing filters regardless of key
  order or unset values, and a `useUrlFilterState(param, schema)` hook.

- [#5255](https://github.com/Urigo/accounter-fullstack/pull/5255) [`acd0e2b`](https://github.com/Urigo/accounter-fullstack/commit/acd0e2bfa3a947649b80208463649f959b46bda4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The sheet's close button sits on the logical end side (`end-4`), so in a right-to-left sheet it no
  longer covers the first field. Nothing changes in left-to-right sheets.

- [#4991](https://github.com/Urigo/accounter-fullstack/pull/4991) [`68c8a29`](https://github.com/Urigo/accounter-fullstack/commit/68c8a29e203bc394e4b65a572599412af3fe2d03) Thanks [@Urigo](https://github.com/Urigo)! - Make the Similar Charges dialog (shown after changing a charge's description or tags, or a
  business's defaults) wide enough for its table. It was capped at 900px, so the right-hand columns
  were cut off; it now takes the table's width up to the window width and scrolls sideways only
  beyond that. The "Approve selected" button no longer sits under the close button.

- [#5953](https://github.com/Urigo/accounter-fullstack/pull/5953) [`03f09c2`](https://github.com/Urigo/accounter-fullstack/commit/03f09c25cec836459918115663dd9930a47bbdbc) Thanks [@Urigo](https://github.com/Urigo)! - The similar transactions dialog fits its window: long bank descriptions wrap instead of pushing the
  dates and the approve button out of view, and the approve button stays visible while the list
  scrolls.

- [#5733](https://github.com/Urigo/accounter-fullstack/pull/5733) [`d4d1cc5`](https://github.com/Urigo/accounter-fullstack/commit/d4d1cc57b52205a50d50ef89ebee6c03bfd3ef1b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The tax computation no longer hard-codes sort codes 931, 990, 991, 945 and 922. Each sort code now
  has a **tax treatment** (`sort_codes.tax_treatment`, `SortCode.taxTreatment`): `RESERVES`,
  `NONTAXABLE_LINKAGE`, `REGULAR_RATE_INCOME`, `BUSINESS_TRIPS` or `NON_DEDUCTIBLE_RND`. The tax
  report, the tax-expense charge and SHAAM 6111 apply each treatment to the tenant's sort codes that
  have it, and a treatment no sort code has is not applied.
  
  - The migration gives every existing tenant the treatment the server applied by number (931
    `RESERVES`, 990 `NONTAXABLE_LINKAGE`, 991 `REGULAR_RATE_INCOME`, 945 `BUSINESS_TRIPS`, 922
    `NON_DEDUCTIBLE_RND`), so results do not change.
  - A new sort code (`addSortCode`, SHAAM import) gets the treatment of its key in the standard chart
    unless one is given; `addSortCode(taxTreatment: null)` adds it without one.
  - `updateSortCode` sets or clears it (`fields.taxTreatment`, null clears).
  - The Sort Codes screen shows the treatment, and the Edit Sort Code dialog changes it.

- [#4731](https://github.com/Urigo/accounter-fullstack/pull/4731) [`71db49d`](https://github.com/Urigo/accounter-fullstack/commit/71db49dcfb3630fbe9765bcea0c082224da1e0b3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Foreign-securities ledgers now book withheld tax to a local or a foreign tax category, by the
  issuer's country (as the income line already does): `SecuritiesTaxCategoryKey`
  `DIVIDEND_WITHHOLDING_TAX` and `BOND_WITHHOLDING_TAX` are replaced by
  `FOREIGN_`/`LOCAL_DIVIDEND_WITHHOLDING_TAX` and `FOREIGN_`/`LOCAL_BOND_WITHHOLDING_TAX`. A migration
  moves the tax category already set for each to its foreign key; the local ones start unset and are
  asked for from the charge's ledger errors. Stored ledger records are not changed — regenerating a
  charge's ledger suggests the new split.

- [#5930](https://github.com/Urigo/accounter-fullstack/pull/5930) [`96223a3`](https://github.com/Urigo/accounter-fullstack/commit/96223a30416b65cfc3b118d3c4279596bec4ef22) Thanks [@Urigo](https://github.com/Urigo)! - `yarn storybook:build` works again: Storybook no longer uses the Vite plugins that only concern the
  app's own page.

- [#5948](https://github.com/Urigo/accounter-fullstack/pull/5948) [`b341b65`](https://github.com/Urigo/accounter-fullstack/commit/b341b651f8e243443e2b5c7e01920424654ea003) Thanks [@Urigo](https://github.com/Urigo)! - Lint with all of Oxlint's correctness rules, in test files too. On the way, the server's leftover
  `console.log` calls became structured log lines without names or descriptions, and the client stopped
  printing the financial account form's values to the browser console.

- [#5455](https://github.com/Urigo/accounter-fullstack/pull/5455) [`de4310f`](https://github.com/Urigo/accounter-fullstack/commit/de4310f14f53dcd3b1f4b921bfbad1bc81fe77a6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The charge's Bank Deposit tab now pre-fills the name of a new deposit as
  `{currency}-{date} ({accountNumber})` (e.g. `ILS-2026-01-01 (123456)`), from the charge's
  transactions: their currency, the earliest debit date and the account number.

- [#5967](https://github.com/Urigo/accounter-fullstack/pull/5967) [`bbdca71`](https://github.com/Urigo/accounter-fullstack/commit/bbdca71acc6c2a2693cb40fccb0d6b0028cfb088) Thanks [@gilgardosh](https://github.com/gilgardosh)! - An invoice, invoice-receipt or credit invoice of a local business with no VAT stored now gets a VAT
  suggestion in the documents table: the VAT included in its amount at the rate of its date (amount /
  1.18 × 0.18 today), confirmed with one click. `DocumentSuggestions.vat` carries it; it is null for a
  foreign counterparty and for an invoice issued by an exempt dealer.

- [#5843](https://github.com/Urigo/accounter-fullstack/pull/5843) [`e01c9b0`](https://github.com/Urigo/accounter-fullstack/commit/e01c9b053a1bc47d773ffee7a317296cf310a4fd) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Setting a missing tax category from a charge's ledger errors (a securities tax category or an admin
  context one) no longer regenerates the charge's ledger. The dialog saves the setting and refetches
  the charge; its ledger section shows what the setting changes, and the user regenerates the ledger
  from there.

- [#5264](https://github.com/Urigo/accounter-fullstack/pull/5264) [`0c93589`](https://github.com/Urigo/accounter-fullstack/commit/0c935895084cab307aa43f262f0642b4a17b983b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The tax category edit form now opens with the category's stored "Tax excluded" and "Active" state
  instead of always showing "Tax excluded" off, and the edit modal gains an Active switch. The form is
  extracted as `TaxCategoryForm`, and the modal shows an error instead of crashing when the category
  cannot be loaded.

- [#5271](https://github.com/Urigo/accounter-fullstack/pull/5271) [`8ecca8a`](https://github.com/Urigo/accounter-fullstack/commit/8ecca8a34401650c45add1442dde13ca9d804194) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix tax category links that opened the business page and failed: a tax category id at
  `/businesses/:id` now redirects to its tax category page, and a business id at
  `/tax-categories/:id` redirects to the business page.

- [#5322](https://github.com/Urigo/accounter-fullstack/pull/5322) [`282b2d2`](https://github.com/Urigo/accounter-fullstack/commit/282b2d2394cc3703ff5890812892cd9e4d113880) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Internal cleanups with no change in behaviour: the business page reads only its route loader's data,
  the membership-role lookup is shared, cell tests use a shared `renderWithRouter` helper, and
  `FinancialEntityRef & { name: string }` has a `NamedFinancialEntityRef` alias.

- [#5444](https://github.com/Urigo/accounter-fullstack/pull/5444) [`33f1f5a`](https://github.com/Urigo/accounter-fullstack/commit/33f1f5a2068b26e337fd39c580feaab876f3907a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Extract the printable official-form building blocks of the Form 901א screen into a shared kit
  (`screens/reports/tax-form-print-kit`): the A4 right-to-left sheet and its primitives, the issues
  panel, the year/company controls and the print page shell. Form 901א now uses it; nothing changes
  for its users. Form 973 will print with the same kit.

- [#5904](https://github.com/Urigo/accounter-fullstack/pull/5904) [`0e6d5e2`](https://github.com/Urigo/accounter-fullstack/commit/0e6d5e2160ea345ca0629ca1914632f0346707a8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - When a business has two tax rates (a preferred rate and the regular rate), the tax report and the
  year-end tax charge now settle each rate's income apart, following the accountant's ruling: the tax
  is each rate on its own profit, and a loss in one is never offset against the other, neither its
  income nor its tax. A year can therefore have both a tax to pay and a loss to carry forward. With
  one rate nothing changes.
  
  - The tax report shows the loss of each rate (`taxableIncomeLoss`, `specialTaxableIncomeLoss`).
  - The unrealized securities fair value and currency revaluation no longer count in the sort code
    991 income. They were taken out of the profit on the other income's side, which moved them from
    one rate to the other.
  - The tax charge books a deferred tax asset per rate (the loss at its own rate) and marks each
    record with its rate, so a carried loss lowers only the tax of the income it came from. Deferred
    tax records booked before this stay usable against either. Regenerate the tax charge of a year
    with two rates to apply it.

- [#5950](https://github.com/Urigo/accounter-fullstack/pull/5950) [`1232ff8`](https://github.com/Urigo/accounter-fullstack/commit/1232ff8fcf9ea6647cc34f9c6937710d07d1886d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The tax report shows a subtotal row, "Adjusted Profit for Tax Purposes", above Taxable Income: the
  profit before tax plus every adjustment, before the income taxed at the special rate is taken out.
  `TaxReportYear` has a new `adjustedProfit` field for it.

- [#5952](https://github.com/Urigo/accounter-fullstack/pull/5952) [`cef4b27`](https://github.com/Urigo/accounter-fullstack/commit/cef4b27f67df15f7272182ad1ecc2d0bbb417b54) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The annual tax computation treats securities expenses and foreign tax as the accountant does.
  Trading fees and investment management are part of the capital gain or loss of securities sales,
  and no longer lower other income such as deposit interest. Foreign tax withheld on foreign dividends
  and bond interest is credited against the tax on that income, and the income it covers is kept out
  of the capital loss offset. The tax report shows the credit on a new row,
  `TaxReportYear.foreignTaxCredit`; `annualTaxExpense` stays before the credit.

- [#5488](https://github.com/Urigo/accounter-fullstack/pull/5488) [`67cfd73`](https://github.com/Urigo/accounter-fullstack/commit/67cfd73a93a8ff94208bbf22d4af24aa6c179f4b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The tax report keeps its report year and reference years in the URL
  (`/reports/tax?year=2024&referenceYear=2022&referenceYear=2023`), so a report can be shared,
  reloaded or linked to with its years already selected. Links to the old `/reports/tax/:year` form
  redirect to the new one.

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

- [#5323](https://github.com/Urigo/accounter-fullstack/pull/5323) [`07d7e59`](https://github.com/Urigo/accounter-fullstack/commit/07d7e591c85780416eef23c1e439c13dfeaaa378) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix nested `<button>` elements where a tooltip trigger wrapped a button: the merge-charges, CSV
  download, close-document and issue-document buttons now merge the tooltip trigger onto the button
  (`asChild`). The merge and CSV buttons show their tooltip through a wrapping span, so it still
  appears while the button is disabled.

- [#5273](https://github.com/Urigo/accounter-fullstack/pull/5273) [`b480a02`](https://github.com/Urigo/accounter-fullstack/commit/b480a029cc539fb9e1de8475fc8aefb3ade88f40) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Link a tax category to its own page (`/tax-categories/:id`) in the counterparty cells of the
  transactions table and in the creditor and debtor cells of the documents table, including suggested
  counterparties, instead of the business page.

- [#5477](https://github.com/Urigo/accounter-fullstack/pull/5477) [`048f634`](https://github.com/Urigo/accounter-fullstack/commit/048f634a99532b96187b1c7755535afbdb7a3bc1) Thanks [@Urigo](https://github.com/Urigo)! - The manual automations step that fills business details from bank transfer orders now replaces the
  placeholder country (GAB) with the bank's, also on businesses that already have an address. A typed
  address or a real country that differs from the bank's is no longer skipped silently: the run shows
  the business's details next to the bank's, with a Replace button that applies the bank's. Building
  numbers lose the zeros the bank pads them with.

- [#5813](https://github.com/Urigo/accounter-fullstack/pull/5813) [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235) Thanks [@Urigo](https://github.com/Urigo)! - Build with TypeScript 7.1 (`tsc` 7.1.2). The emitted JavaScript is unchanged apart from where a few
  comments land; declaration files differ only in union member order and quote style.

- [#5629](https://github.com/Urigo/accounter-fullstack/pull/5629) [`fed2603`](https://github.com/Urigo/accounter-fullstack/commit/fed2603a73793d0a259d969d5ebb064c989bfd6f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The question before leaving unsaved edits is now the app's own dialog ("Keep editing" / "Discard
  changes") instead of the browser's plain `confirm` box, for navigation within the app, tab switches
  and the year selects of the 1214 report and securities year-end prices. Reloading or closing the tab
  still gets the browser's own prompt: browsers do not let a page restyle it.

- [#5618](https://github.com/Urigo/accounter-fullstack/pull/5618) [`241e5b3`](https://github.com/Urigo/accounter-fullstack/commit/241e5b34d6ef475b65f7407c315b2d5a8eb930be) Thanks [@gilgardosh](https://github.com/gilgardosh)! - More screens warn before unsaved edits are lost: a business's contact info, configuration and admin
  settings, a tax category's details, a payroll worker's profile, terms, tax profile and funds, the
  employee's days card, securities year-end prices and the annual audit approvals. Switching tabs
  (and back or forward between them) now asks too, since an inactive tab drops its form. The question
  is asked by one blocker in the root layout, so several guarded forms on one page are all covered.

- [#5617](https://github.com/Urigo/accounter-fullstack/pull/5617) [`937ad27`](https://github.com/Urigo/accounter-fullstack/commit/937ad2724eb13eb71f5cdeefb5e0520410d697a5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The dynamic report now warns before unsaved changes are lost: moving to another page asks first, and
  reloading or closing the tab gets the browser's prompt. The guard is a shared hook,
  `useUnsavedChangesGuard`, that the 1214 report now uses too.

- [#5934](https://github.com/Urigo/accounter-fullstack/pull/5934) [`220b741`](https://github.com/Urigo/accounter-fullstack/commit/220b741e26705b4bc2fb28b49e07a202d8dff0a7) Thanks [@Urigo](https://github.com/Urigo)! - Ask the API for `application/json` first, so its answers reach the browser compressed. Large lists
  and charts download several times less data.

- [#5640](https://github.com/Urigo/accounter-fullstack/pull/5640) [`608267c`](https://github.com/Urigo/accounter-fullstack/commit/608267c0602f6ef51758c48839a1154f3355974e) Thanks [@Urigo](https://github.com/Urigo)! - Stop deferred (`@defer`) urql queries from logging an uncaught
  `AbortError: signal is aborted without reason` when they end mid-stream. The client now aborts a
  request one task after urql does, so urql's own cleanup closes the response before the abort errors
  it.

- [#5614](https://github.com/Urigo/accounter-fullstack/pull/5614) [`17da792`](https://github.com/Urigo/accounter-fullstack/commit/17da792968249da87dcf4243ebbf23b270df0d31) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The tax categories and businesses screens can be narrowed to what one year's ledger uses: a debit or
  credit entity of a ledger record whose invoice date falls in that year, as the yearly reports count
  it. The server takes it as `taxCategories(usedInYear:)` and `BusinessFilter.usedInYear`, and
  `accounter_list_businesses` as `usedInYear`. The tax categories screen has a "Used in" year select,
  the businesses filter dialog a "Used in year" field, both kept in the URL, and the annual audit's
  step 5a links to both, filtered to the audited year.

- [#5166](https://github.com/Urigo/accounter-fullstack/pull/5166) [`9720d91`](https://github.com/Urigo/accounter-fullstack/commit/9720d91ed1404e8dc12c380dbb5f889ef22c187d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The business scope picker in the user menu no longer closes the menu on every business toggle. The
  selection is applied once, when the picker or the menu closes, and only if it changed, so selecting
  several businesses takes one data refresh instead of one per click. `MultiSelect` gains an optional
  `onOpenChange` callback.

- [#5983](https://github.com/Urigo/accounter-fullstack/pull/5983) [`d3b90d3`](https://github.com/Urigo/accounter-fullstack/commit/d3b90d3247db2e31ea13cf36c70bf93b78a7ea9b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The VAT report no longer fails or silently drops a document it cannot compute. A document with no
  VAT rate for its date, no exchange rate, no counterparty, no charge, or on a property charge without
  depreciation records is set aside with its reason, for the whole month under any filter, and is
  returned as `VatReportResult.incompleteDocuments`. The summary shows an alert listing them, the
  PCN874 file is refused with the reason, and the agent catalog operations return
  the list.

- [#5799](https://github.com/Urigo/accounter-fullstack/pull/5799) [`574ed69`](https://github.com/Urigo/accounter-fullstack/commit/574ed6996aebb18f1d13acd834d0021d67c63645) Thanks [@Urigo](https://github.com/Urigo)! - VAT monthly report: the month in the URL with previous and next buttons, a filing status with the
  charges to fix first and a "Generate PCN874 file" button, search and an "only not approved" switch
  across every list, and business trips and the other charges fetched only when their section opens.
  The other charges come in three groups by approval and ledger (`differentMonthDoc(group:)`,
  `differentMonthDocGroups`), and the report computes only the parts a query asks for.

- [#5983](https://github.com/Urigo/accounter-fullstack/pull/5983) [`d3b90d3`](https://github.com/Urigo/accounter-fullstack/commit/d3b90d3247db2e31ea13cf36c70bf93b78a7ea9b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The VAT report's "VAT ₪" column is no longer empty for an expense document in a foreign currency: it
  shows the document's VAT converted to shekels, with the VAT in the document currency under it.

- [#5763](https://github.com/Urigo/accounter-fullstack/pull/5763) [`72d7908`](https://github.com/Urigo/accounter-fullstack/commit/72d7908c4d5f3c06776af012689366de7ab11163) Thanks [@Urigo](https://github.com/Urigo)! - The VAT monthly report reads and saves through Relay alone: one page query with a co-located fragment
  per part, the All Charges rows for its charge lists, and Relay mutations for every edit its rows,
  header and batch actions make. The route loader starts the report's query beside the screen's code.
  `VatReportRecord` gains `id` and `charge`, so its records have a store identity of their own and an
  accountant status edit shows on every row of the charge without a request.

- [#5892](https://github.com/Urigo/accounter-fullstack/pull/5892) [`e711d69`](https://github.com/Urigo/accounter-fullstack/commit/e711d69f3bfab7fe83be8693c3bae1bd59674e6d) Thanks [@Urigo](https://github.com/Urigo)! - VAT report income and expense rows use the All Charges row controls: the segmented accountant
  approval, the charge actions menu, and opening the charge under the row (also by clicking anywhere
  on the row that is not a control). The expenses list is now titled "Deductible expenses". Escape
  closes the document preview after a click elsewhere on the page, unless a text field or a dialog
  outside it has focus.

- [#5807](https://github.com/Urigo/accounter-fullstack/pull/5807) [`784cecb`](https://github.com/Urigo/accounter-fullstack/commit/784cecb75c0798eb8966c30b242dc6c0fe092fe7) Thanks [@Urigo](https://github.com/Urigo)! - VAT monthly report: one compact line per document. The record type is a small badge with its name
  on hover, the document a thumbnail that opens the same preview as All Charges, and expenses show
  every shekel amount in the order of the tax authority's input VAT table, with a warning when a
  regular input invoice has no VAT number or an invoice is missing a required allocation number. The
  Detailed/Summarized switch is gone.

- [#5803](https://github.com/Urigo/accounter-fullstack/pull/5803) [`1c88dd5`](https://github.com/Urigo/accounter-fullstack/commit/1c88dd58b10a647b6f5d25561cc7c3fe4a250570) Thanks [@Urigo](https://github.com/Urigo)! - VAT monthly report:
  
  - `chargesType` works as described: INCOME keeps only the income list, EXPENSE only the expenses
    list (it was inverted).
  - New `vatPayments`: the owner's payments to or refunds from the VAT authority for the month,
    found by a description that names the month.
  - `VatReportRecord.document`; `chargeId`, `documentId` and `chargeAccountantStatus` are deprecated
    in favour of `charge` and `document`.
  - `otherCharges` and `otherChargeGroups` replace `differentMonthDoc` and `differentMonthDocGroups`,
    which are deprecated.
  - The report shows what was paid for the month beside its total, and the previous month on request;
    a charge opens in a side panel over the report; income and expenses share one table; and the
    other-charge groups and their counts are read again after an approval edit.

- [#5983](https://github.com/Urigo/accounter-fullstack/pull/5983) [`d3b90d3`](https://github.com/Urigo/accounter-fullstack/commit/d3b90d3247db2e31ea13cf36c70bf93b78a7ea9b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - A document with neither a date nor a VAT report date override is listed on the VAT report of every
  month without blocking any: `VatReportIncompleteDocument.blocksFiling` is false for it, the summary
  shows it in a notice of its own, and the PCN874 file, the monthly VAT ledger and the VAT charge
  suggestions are no longer refused because of it.

- [#5983](https://github.com/Urigo/accounter-fullstack/pull/5983) [`d3b90d3`](https://github.com/Urigo/accounter-fullstack/commit/d3b90d3247db2e31ea13cf36c70bf93b78a7ea9b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The VAT report now lists three kinds of document it used to leave out without notice, under
  `incompleteDocuments` and on the summary alert: a document with neither a date nor a VAT report date
  override (listed in every month until it has a date), a sale whose VAT amount was never filled in,
  and a sale whose total is zero or negative. The PCN874 file of a month that has one is refused until
  it is fixed.

- [#5628](https://github.com/Urigo/accounter-fullstack/pull/5628) [`19cde9b`](https://github.com/Urigo/accounter-fullstack/commit/19cde9b30599298e1714e7aafedc371e8bfa694c) Thanks [@Urigo](https://github.com/Urigo)! - Invitations show their link to copy and send, since nothing emails them. Inviting a payroll worker
  whose email already signs in to the business links the worker to that login instead of creating an
  invitation it could not accept.

- [#5632](https://github.com/Urigo/accounter-fullstack/pull/5632) [`5f8830a`](https://github.com/Urigo/accounter-fullstack/commit/5f8830a14bf3ab3f625ee42759d0115b10158782) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Each year-end financial charge (revaluation, tax expenses, securities fair value, bank deposits
  revaluation, depreciation, recovery reserve and vacation reserve) now explains how it is
  calculated: what it books, the steps of its calculation, the business's own tax categories and
  businesses it books to (by name, linked to their pages, with an unset one flagged), and links to the
  screens with its inputs. The explanation is in each charge's row in step 4 of the annual audit,
  collapsed by default, and in a "How this charge is calculated" section of the charge's own details,
  on the charge page and in All Charges.

- [#5852](https://github.com/Urigo/accounter-fullstack/pull/5852) [`5bd3c59`](https://github.com/Urigo/accounter-fullstack/commit/5bd3c592ee3def47fe486d7a51400cb56aa3bc4d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - **Year-end financial charges have a registry: one charge per slot and period.** A new table,
  `year_end_financial_charges`, records which charge is a business's year-end charge of each kind
  (revaluation, bank deposits revaluation, tax expenses, depreciation, recovery reserve, vacation
  reserve, securities fair value) and period, with a unique constraint per slot.
  `annualFinancialCharges` reads its slots from it, so a charge's ledger and dates no longer decide
  which slot it fills, and the generate mutations register the charge they create in the same
  transaction. The migration registers every existing charge that is the only one fitting its slot
  (created with the slot's tax category, its description naming the period). A slot with no registered
  charge lists its look-alikes in the new `FinancialChargesGenerationResult.unassignedCharges`, the
  generate mutations refuse to add another, and the new `assignYearEndFinancialCharge` mutation
  registers the one to keep. Annual audit step 4 shows such a slot as "Not assigned", with a View and
  an Assign button for each charge.

- [#5890](https://github.com/Urigo/accounter-fullstack/pull/5890) [`b450a06`](https://github.com/Urigo/accounter-fullstack/commit/b450a06bd8e73e0463770af3f62a77a477df723b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The securities fair value charge and the Securities Year-End Prices screen fall back on the EODHD
  closes. A holding with no price entered is measured at the bank's market price, as before, and when
  the bank has none to use (none stored, too old, unknown currency, or in another currency than the
  holding) at the EODHD close of the last trading day on or before 31/12: the close as traded, never
  the adjusted one, in the holding's currency, at most 7 days old (14 for a fund's NAV). A close is
  not used for a bond, when a split was booked soon after it, while the bank's price may be missing a
  split, before EODHD was asked for the closes up to 31/12, or for a year that is not over. The ledger entry names the listing and the trading day it was measured at.
  
  The screen shows where each price comes from and its date (entered, bank, EODHD listing), and points
  out an EODHD close that is more than 1% away from the bank's price of the same day (2% for another
  day; above 5% it asks for the price to be checked and entered). `SecurityYearEndHolding` gains
  `priceSource`, `eodPrice`, `eodPriceDate`, `eodPriceSymbol`, `eodPriceIssue` and
  `priceSourcesDeviation`.

- [#5724](https://github.com/Urigo/accounter-fullstack/pull/5724) [`f90f258`](https://github.com/Urigo/accounter-fullstack/commit/f90f258788f9c1451a0d7f5e7f6fbfaff3eb86db) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The trial balance shows opening and closing balances when its from date is 1 January, so annual
  audit step 10 exports a real year-end trial balance. Balance-sheet accounts open at their balance from the
  records before the from date, and get a row even with no movement in the period. Profit and loss
  accounts (sort codes 800 to 999) open at zero, and their earlier result is a "Retained earnings
  (prior years)" line, so the closing balances total zero. `businessTransactionsSumFromLedgerRecords`
  takes `includeOpeningBalances`, and returns `openingBalance`, `closingBalance` and
  `priorYearsResult`. The CSV adds account IDs and the opening and closing columns, says its balances
  are credit positive, writes empty cells instead of `undefined`, and keeps accounts that had movement
  but close at zero. The on-screen totals count accounts that opened with a balance and closed at
  zero, and the report warns about accounts that carry an opening balance without a sort code.

- [#5734](https://github.com/Urigo/accounter-fullstack/pull/5734) [`8ef2018`](https://github.com/Urigo/accounter-fullstack/commit/8ef2018fa5b13528418f03d8c5c2034e7495aaed) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The yearly ledger report (כרטסת) now opens each account at the right balance. The opening took the
  ledger records dated before 31 December of the previous year, so entries dated that day, where
  year-end revaluations and accruals are booked, were in neither the opening nor the year; it now
  takes everything before 1 January. The opening balances are now limited to the report's business,
  where they used to add up every business in the request's read scope. An account with an opening
  balance and no movement in the year now has a card of its own, so the openings of all the cards add
  up to zero; the screen shows it with a "No movements in the year" row. `LedgerProvider`'s
  `getLedgerBalanceToDate(date)` is replaced by `getLedgerBalancesBeforeDate({ beforeDate, ownerId })`.

- [#5940](https://github.com/Urigo/accounter-fullstack/pull/5940) [`02d7f43`](https://github.com/Urigo/accounter-fullstack/commit/02d7f4390c2bb2ec16c612f2bc146d0eeb7bef54) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Yearly ledger report (כרטסת): profit and loss accounts (sort codes 800 to 999) now open the year at
  zero, as on the year-end trial balance. Their result from the earlier years is one line, "Retained
  earnings (prior years)" (`YearlyLedgerReport.priorYearsResult`), shown after the last card on screen
  and in the CSV, so the opening balances still add up to zero. Until now every income and expense
  card opened with its balance from all the earlier years. Balance-sheet accounts are unchanged: they
  open where they closed the year before. An account with no sort code is carried forward as a
  balance-sheet account and the screen lists such accounts, as the trial balance does.
- Updated dependencies [[`b614910`](https://github.com/Urigo/accounter-fullstack/commit/b614910b987cc59885ece1001e15df401f9ef75d), [`9f8a50e`](https://github.com/Urigo/accounter-fullstack/commit/9f8a50ea38bb95be3b823902d3d71eda9b870dd6), [`0704737`](https://github.com/Urigo/accounter-fullstack/commit/0704737c549842534b132d2f557216220620227a), [`23b3a0d`](https://github.com/Urigo/accounter-fullstack/commit/23b3a0d0bcd9a7e7054eb09e0b47c7b5e805b593), [`3c736db`](https://github.com/Urigo/accounter-fullstack/commit/3c736dbc6df52c1098d9f2bb352cc281ccca4b33), [`d3caade`](https://github.com/Urigo/accounter-fullstack/commit/d3caade0f214d9379bc453fabffe614a5a3e175b), [`aaedde4`](https://github.com/Urigo/accounter-fullstack/commit/aaedde4f33c006636c52536359ecc43f16ef8ae4), [`7c85ab4`](https://github.com/Urigo/accounter-fullstack/commit/7c85ab4a473223d6df6d61051f45283e4090dd2e), [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235)]:
  - @accounter/shaam6111-generator@0.2.0

## 1.0.0

### Major Changes

- [#4478](https://github.com/Urigo/accounter-fullstack/pull/4478) [`b647419`](https://github.com/Urigo/accounter-fullstack/commit/b64741908340d661197b746dc5097e14494b9eb9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Remove Mantine from the client. `@mantine/core`, `@mantine/hooks`, `@mantine/dropzone` and
  `@mantine/carousel` are uninstalled, `MantineProvider` is gone from the root layout, and the
  `font-family`, `line-height` and body colours that its global styles used to supply are now set
  explicitly — in `index.css`, and on the MUI theme's `CssBaseline` overrides, which is the rule that
  wins in the app. `dayjs` goes with it — it was only there for `@mantine/dates`.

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

- [#4176](https://github.com/Urigo/accounter-fullstack/pull/4176) [`c6adb2b`](https://github.com/Urigo/accounter-fullstack/commit/c6adb2b0fb33a9ea0c9d38ce14200561a5898376) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a "Copy Charge Link" action to the charge actions menu. It copies the charge's detail page URL
  (`<origin>/charges/<chargeId>`) to the clipboard, making the link previously only reachable from the
  edit-charge modal header available directly from the menu.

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

- [#4578](https://github.com/Urigo/accounter-fullstack/pull/4578) [`aa00f57`](https://github.com/Urigo/accounter-fullstack/commit/aa00f5741af6299f6deb54cedf9daef628bc0704) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add comment threads to the dynamic report. Any report row can carry a discussion, opened from a
  comments column next to the approval status, where branches also flag open threads below them; a
  **Discussions · N open** toolbar button lists every thread as Open, Resolved or Not in report and
  reveals the row it belongs to. Threads can be resolved and reopened, and authors can edit or delete
  their own messages. Posting takes effect immediately, outside Save and on locked templates, and a
  template's threads are shared across periods, with a chip on messages written for another period or
  owner.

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

- [#4258](https://github.com/Urigo/accounter-fullstack/pull/4258) [`b643366`](https://github.com/Urigo/accounter-fullstack/commit/b643366f71472ad52545a476a61caa909976fb1c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Offer securities, and only securities, as the counterparty of a foreign-securities trade.
  
  The main transaction of a securities charge settles against the security it traded, so the picker
  that appears when it has no counterparty yet now lists the tenant's security businesses plus the
  general foreign-securities business — the fallback for a trade whose security cannot be told — rather
  than the whole business directory, where the right answer is a needle in a haystack and a wrong one
  is one click away. Each option carries its ISIN, which is what tells two share classes of one issuer
  apart.
  
  The fee row is the bank's and keeps the full list, matching what the suggestion resolver does on the
  server.
  
  The rule is decided client-side from what the charge already knows, so `chargeType` — typed as the
  shared `ChargeType` union rather than a bare string, since it is compared against typename literals —
  is threaded from `charge-extended-info` through `ChargeTransactionsTable` and `TransactionsTable`
  onto the row, the same way `enableEdit` and `enableChargeLink` are. The other `TransactionsTable`
  callers pass no charge type and are unaffected: `useGetSecurityBusinesses` takes a `pause` flag, so a
  plain transactions table does not run the securities query once per row for a list it never shows.
  
  `UserContext.foreignSecuritiesBusinessId` is read through the user provider for that fallback option,
  and `useGetSecurityBusinesses` is the securities-scoped counterpart of `useGetAdminBusinesses`.
  
  The suggestion itself needs no client change: the cell already pre-seeds the select from
  `missingInfoSuggestions`, which now resolves the security named in the trade's description.

- [#4293](https://github.com/Urigo/accounter-fullstack/pull/4293) [`5b39fa4`](https://github.com/Urigo/accounter-fullstack/commit/5b39fa4c51023859ab97f9b91cac9a9b88b6dc70) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add a public landing page at `/`.
  
  Logged-out visitors now get a static marketing page describing what Accounter does — how data is
  collected and matched, the feature set, the integrations, the Israeli compliance formats and the MCP
  connector — with a "Log in" button that goes straight to Auth0 for returning users and a
  "Request access" button for leads. Anyone with a session is redirected into the app instead.
  
  The Auth0 redirect itself moved into a shared `useLogin` hook, so the landing page and the login
  screen ask for the same audience, scopes and callback URL.
  
  The route tree changed to make room for it: the protected subtree is now a pathless layout route, so
  `/` belongs to the landing page, and `ROUTES.APP_HOME` (`/charges`) is the new destination for
  everything that means "send the user into the app" — post-login, post-invitation, the error
  boundary's home links and the dashboard logo.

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

- [#3738](https://github.com/Urigo/accounter-fullstack/pull/3738) [`670f7cc`](https://github.com/Urigo/accounter-fullstack/commit/670f7cc2bd58c04da5dd151e4878382916700a8e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.1.1` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.1.1) (from `2.0.4`, in `dependencies`)

- [#3752](https://github.com/Urigo/accounter-fullstack/pull/3752) [`d8c66d8`](https://github.com/Urigo/accounter-fullstack/commit/d8c66d8d62a2c1d4e66c93a05936ea8d6200b40e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@mui/material@9.1.2` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.1.2) (from `9.1.1`, in `dependencies`)

- [#3756](https://github.com/Urigo/accounter-fullstack/pull/3756) [`490027a`](https://github.com/Urigo/accounter-fullstack/commit/490027a8b4e38a09cc92f802f0808ac46749a213) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`recharts@3.9.0` ↗︎](https://www.npmjs.com/package/recharts/v/3.9.0) (from `3.8.1`, in `dependencies`)

- [#3762](https://github.com/Urigo/accounter-fullstack/pull/3762) [`50ca939`](https://github.com/Urigo/accounter-fullstack/commit/50ca939661d9eb5b31e134c54d12015e524fac1c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@mui/material@9.1.2` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.1.2) (from `9.1.1`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.1.1` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.1.1) (from `2.0.4`, in `dependencies`)

- [#3767](https://github.com/Urigo/accounter-fullstack/pull/3767) [`a82d2ac`](https://github.com/Urigo/accounter-fullstack/commit/a82d2ac553d553453b905a1f76e935c944957710) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.2.0` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.2.0) (from `2.1.1`, in `dependencies`)

- [#3768](https://github.com/Urigo/accounter-fullstack/pull/3768) [`7a7dc71`](https://github.com/Urigo/accounter-fullstack/commit/7a7dc71ba2dc9a660f150340f2352704d571f367) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-query@5.101.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.101.1) (from `5.101.0`, in `dependencies`)

- [#3788](https://github.com/Urigo/accounter-fullstack/pull/3788) [`fb88ebd`](https://github.com/Urigo/accounter-fullstack/commit/fb88ebd891a2d5a9a9b0f2f020f951d878898b93) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`pdfjs-dist@6.1.200` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/6.1.200) (from `6.0.227`, in `dependencies`)

- [#3789](https://github.com/Urigo/accounter-fullstack/pull/3789) [`e26256c`](https://github.com/Urigo/accounter-fullstack/commit/e26256c2e4cd3ba51042446a4617b996d49a9e0c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-query@5.101.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.101.2) (from `5.101.1`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.2.1` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.2.1) (from `2.2.0`, in `dependencies`)
    - Updated dependency [`radix-ui@1.6.1` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.6.1) (from `1.6.0`, in `dependencies`)
    - Updated dependency [`react-router-dom@7.18.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.1) (from `7.18.0`, in `dependencies`)
    - Updated dependency [`recharts@3.9.1` ↗︎](https://www.npmjs.com/package/recharts/v/3.9.1) (from `3.9.0`, in `dependencies`)

- [#3796](https://github.com/Urigo/accounter-fullstack/pull/3796) [`82f3633`](https://github.com/Urigo/accounter-fullstack/commit/82f3633115db06acd7ec3cbf7aabde918c190594) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.22.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.22.0) (from `1.21.0`, in `dependencies`)

- [#3820](https://github.com/Urigo/accounter-fullstack/pull/3820) [`ad67ff7`](https://github.com/Urigo/accounter-fullstack/commit/ad67ff7e50482f14cfd6cc1d5e19b8b725a8f327) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.23.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.23.0) (from `1.22.0`, in `dependencies`)

- [#3823](https://github.com/Urigo/accounter-fullstack/pull/3823) [`ae69959`](https://github.com/Urigo/accounter-fullstack/commit/ae69959ae45007553e075c4a6689d5cfbb800e14) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.20.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.20.0) (from `2.19.0`, in `dependencies`)

- [#3831](https://github.com/Urigo/accounter-fullstack/pull/3831) [`79f7a7b`](https://github.com/Urigo/accounter-fullstack/commit/79f7a7bde26b7572f562976b6e737703f7e0fdbb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@mui/material@9.2.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.2.0) (from `9.1.2`, in `dependencies`)

- [#3834](https://github.com/Urigo/accounter-fullstack/pull/3834) [`77222b7`](https://github.com/Urigo/accounter-fullstack/commit/77222b7052ffb094db5df5c9065ed93e9dc21bf2) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@mui/x-charts@8.29.2` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/8.29.2) (from `8.29.0`, in `dependencies`)
    - Updated dependency [`csv-parse@7.0.1` ↗︎](https://www.npmjs.com/package/csv-parse/v/7.0.1) (from `7.0.0`, in `dependencies`)

- [#3836](https://github.com/Urigo/accounter-fullstack/pull/3836) [`059b638`](https://github.com/Urigo/accounter-fullstack/commit/059b638702116701a5a0062a7ac3a58a28eeb004) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@mui/material@9.2.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.2.0) (from `9.1.2`, in `dependencies`)
    - Updated dependency [`@mui/x-charts@8.29.2` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/8.29.2) (from `8.29.0`, in `dependencies`)
    - Updated dependency [`csv-parse@7.0.1` ↗︎](https://www.npmjs.com/package/csv-parse/v/7.0.1) (from `7.0.0`, in `dependencies`)
    - Updated dependency [`react-hook-form@7.81.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.81.0) (from `7.80.0`, in `dependencies`)

- [#3839](https://github.com/Urigo/accounter-fullstack/pull/3839) [`61c5093`](https://github.com/Urigo/accounter-fullstack/commit/61c509329fd5c72ee14ab6875042cfc575fc75df) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.81.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.81.0) (from `7.80.0`, in `dependencies`)

- [#3846](https://github.com/Urigo/accounter-fullstack/pull/3846) [`d382eb2`](https://github.com/Urigo/accounter-fullstack/commit/d382eb20cf27b76ef80d235080bead1ba66b1e77) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.2.3` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.2.3) (from `2.2.1`, in `dependencies`)
    - Updated dependency [`iconv-lite@0.7.3` ↗︎](https://www.npmjs.com/package/iconv-lite/v/0.7.3) (from `0.7.2`, in `dependencies`)
    - Updated dependency [`radix-ui@1.6.2` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.6.2) (from `1.6.1`, in `dependencies`)
    - Updated dependency [`recharts@3.9.2` ↗︎](https://www.npmjs.com/package/recharts/v/3.9.2) (from `3.9.1`, in `dependencies`)

- [#3873](https://github.com/Urigo/accounter-fullstack/pull/3873) [`246b1e4`](https://github.com/Urigo/accounter-fullstack/commit/246b1e4d41a6424c4b9f251ff0b8cf36c774ab30) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.21.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.21.0) (from `2.20.0`, in `dependencies`)
    - Updated dependency [`lucide-react@1.24.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.24.0) (from `1.23.0`, in `dependencies`)

- [#3905](https://github.com/Urigo/accounter-fullstack/pull/3905) [`58c6a77`](https://github.com/Urigo/accounter-fullstack/commit/58c6a77fc5ec4592e6474705b39fbf746216a261) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.24.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.24.0) (from `1.23.0`, in `dependencies`)

- [#3908](https://github.com/Urigo/accounter-fullstack/pull/3908) [`c26475a`](https://github.com/Urigo/accounter-fullstack/commit/c26475abb02712c7f70fa29d8167acda7816394e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.21.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.21.0) (from `2.20.0`, in `dependencies`)

- [#3913](https://github.com/Urigo/accounter-fullstack/pull/3913) [`6d29a1e`](https://github.com/Urigo/accounter-fullstack/commit/6d29a1ecfc84e1519165e7775aaa90ed3cb4071f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.2.4` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.2.4) (from `2.2.3`, in `dependencies`)

- [#3956](https://github.com/Urigo/accounter-fullstack/pull/3956) [`7253a34`](https://github.com/Urigo/accounter-fullstack/commit/7253a34f8cdb183774b3b2befb59b86655101d48) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.22.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.22.0) (from `2.21.0`, in `dependencies`)

- [#3957](https://github.com/Urigo/accounter-fullstack/pull/3957) [`e8f8f41`](https://github.com/Urigo/accounter-fullstack/commit/e8f8f41325fa6e73835c6eec40619e6ec338332d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.25.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.25.0) (from `1.24.0`, in `dependencies`)

- [#3961](https://github.com/Urigo/accounter-fullstack/pull/3961) [`a77d758`](https://github.com/Urigo/accounter-fullstack/commit/a77d758d5e9e98491b5759a7cc421b28af54d61f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`radix-ui@1.6.4` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.6.4) (from `1.6.2`, in `dependencies`)
    - Updated dependency [`react-hook-form@7.82.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.82.0) (from `7.81.0`, in `dependencies`)

- [#3964](https://github.com/Urigo/accounter-fullstack/pull/3964) [`49cd281`](https://github.com/Urigo/accounter-fullstack/commit/49cd281e9aa63832cd1eda409472d6074ad83ba4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.22.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.22.0) (from `2.21.0`, in `dependencies`)
    - Updated dependency [`lucide-react@1.25.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.25.0) (from `1.24.0`, in `dependencies`)

- [#3965](https://github.com/Urigo/accounter-fullstack/pull/3965) [`24cb271`](https://github.com/Urigo/accounter-fullstack/commit/24cb271b6c7a62d1e97e6e591fdf0c9bf4863e95) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`radix-ui@1.6.4` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.6.4) (from `1.6.2`, in `dependencies`)

- [#3994](https://github.com/Urigo/accounter-fullstack/pull/3994) [`00640e4`](https://github.com/Urigo/accounter-fullstack/commit/00640e4e32f47b98a8b327a31a1147e22f2476c6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`recharts@3.10.0` ↗︎](https://www.npmjs.com/package/recharts/v/3.10.0) (from `3.9.2`, in `dependencies`)

- [#4001](https://github.com/Urigo/accounter-fullstack/pull/4001) [`8b13737`](https://github.com/Urigo/accounter-fullstack/commit/8b1373701b717dd6662a9c5acff99f69b7b0cc87) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.3.1` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.3.1) (from `2.2.4`, in `dependencies`)

- [#4007](https://github.com/Urigo/accounter-fullstack/pull/4007) [`a549838`](https://github.com/Urigo/accounter-fullstack/commit/a549838ec8d2b909dadb73115171949065b6e842) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-query@5.101.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.101.4) (from `5.101.2`, in `dependencies`)

- [#4032](https://github.com/Urigo/accounter-fullstack/pull/4032) [`206a64d`](https://github.com/Urigo/accounter-fullstack/commit/206a64d6b79b04c0e41d0882f17adcaefae1c7b0) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.26.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.26.0) (from `1.25.0`, in `dependencies`)

- [#4038](https://github.com/Urigo/accounter-fullstack/pull/4038) [`5b65ac1`](https://github.com/Urigo/accounter-fullstack/commit/5b65ac145be12ad3f8084a66285b89390180866c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@5.5.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.5.1) (from `5.4.0`, in `dependencies`)

- [#4042](https://github.com/Urigo/accounter-fullstack/pull/4042) [`a71f169`](https://github.com/Urigo/accounter-fullstack/commit/a71f16930752deda421e7a8cd280e2ba1c42a79f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.22.1` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.22.1) (from `2.22.0`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.3.2` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.3.2) (from `2.3.1`, in `dependencies`)
    - Updated dependency [`radix-ui@1.6.7` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.6.7) (from `1.6.4`, in `dependencies`)
    - Updated dependency [`react@19.2.8` ↗︎](https://www.npmjs.com/package/react/v/19.2.8) (from `19.2.7`, in `dependencies`)
    - Updated dependency [`react-dom@19.2.8` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.8) (from `19.2.7`, in `dependencies`)
    - Updated dependency [`react-router-dom@7.18.2` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.2) (from `7.18.1`, in `dependencies`)
    - Updated dependency [`recharts@3.10.1` ↗︎](https://www.npmjs.com/package/recharts/v/3.10.1) (from `3.10.0`, in `dependencies`)

- [#4044](https://github.com/Urigo/accounter-fullstack/pull/4044) [`e9f7fe1`](https://github.com/Urigo/accounter-fullstack/commit/e9f7fe1c9e9bf8cbdfcd32081897071ff6bef977) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.27.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.27.0) (from `1.26.0`, in `dependencies`)

- [#4045](https://github.com/Urigo/accounter-fullstack/pull/4045) [`5c96f85`](https://github.com/Urigo/accounter-fullstack/commit/5c96f859d40e7a74a439a0b4fce4078fdf60b35a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.83.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.83.0) (from `7.82.0`, in `dependencies`)

- [#4057](https://github.com/Urigo/accounter-fullstack/pull/4057) [`9d7b4ff`](https://github.com/Urigo/accounter-fullstack/commit/9d7b4ff93bcbd19146aca8a6957625632ad1a53d) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`pdfjs-dist@6.2.108` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/6.2.108) (from `6.1.200`, in `dependencies`)

- [#4066](https://github.com/Urigo/accounter-fullstack/pull/4066) [`3910f54`](https://github.com/Urigo/accounter-fullstack/commit/3910f548f6da8ec4130878766853ec326df37b94) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.3.3` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.3.3) (from `2.3.2`, in `dependencies`)

- [#4081](https://github.com/Urigo/accounter-fullstack/pull/4081) [`f899b37`](https://github.com/Urigo/accounter-fullstack/commit/f899b37a1561ef168398d122f214d9802178707d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.3.3` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.3.3) (from `2.3.2`, in `dependencies`)
    - Updated dependency [`pdfjs-dist@6.2.108` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/6.2.108) (from `6.1.200`, in `dependencies`)

- [#4098](https://github.com/Urigo/accounter-fullstack/pull/4098) [`c003a52`](https://github.com/Urigo/accounter-fullstack/commit/c003a522c943cfee101cc8fbc3c7f3eb89fd5472) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@5.7.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.7.1) (from `5.5.1`, in `dependencies`)

- [#4099](https://github.com/Urigo/accounter-fullstack/pull/4099) [`58acb05`](https://github.com/Urigo/accounter-fullstack/commit/58acb0544ebb8b2defc62cf1984c496062ac2244) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.28.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.28.0) (from `1.27.0`, in `dependencies`)

- [#4158](https://github.com/Urigo/accounter-fullstack/pull/4158) [`0eecab7`](https://github.com/Urigo/accounter-fullstack/commit/0eecab7494be64aa5c84cc9152ed5a0eb01bd992) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.85.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.85.0) (from `7.83.0`, in `dependencies`)

- [#4101](https://github.com/Urigo/accounter-fullstack/pull/4101) [`0e724c3`](https://github.com/Urigo/accounter-fullstack/commit/0e724c318b801b9ec616732cc1391da8915946c6) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`csv-parse@7.0.2` ↗︎](https://www.npmjs.com/package/csv-parse/v/7.0.2) (from `7.0.1`, in `dependencies`)

- [#4120](https://github.com/Urigo/accounter-fullstack/pull/4120) [`73316d3`](https://github.com/Urigo/accounter-fullstack/commit/73316d3a7704b22a493d5357097a283baf3567ea) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop@2.0.2` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/2.0.2) (from `2.0.1`, in `dependencies`)
    - Updated dependency [`@auth0/auth0-react@2.23.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.23.0) (from `2.22.1`, in `dependencies`)
    - Updated dependency [`@mui/material@9.3.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.3.0) (from `9.2.0`, in `dependencies`)
    - Updated dependency [`@tanstack/react-table@9.0.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/9.0.0) (from `8.21.3`, in `dependencies`)
    - Updated dependency [`lucide-react@1.29.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.29.0) (from `1.28.0`, in `dependencies`)

- [#4121](https://github.com/Urigo/accounter-fullstack/pull/4121) [`b28d745`](https://github.com/Urigo/accounter-fullstack/commit/b28d745456f135d952437ca5ad7056f6188aae33) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`csv-parse@7.0.2` ↗︎](https://www.npmjs.com/package/csv-parse/v/7.0.2) (from `7.0.1`, in `dependencies`)

- [#4136](https://github.com/Urigo/accounter-fullstack/pull/4136) [`7aa2e20`](https://github.com/Urigo/accounter-fullstack/commit/7aa2e20c4f81eeebc3ae737ab9d055b445a5fa87) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.23.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.23.0) (from `2.22.1`, in `dependencies`)

- [#4137](https://github.com/Urigo/accounter-fullstack/pull/4137) [`27b3a39`](https://github.com/Urigo/accounter-fullstack/commit/27b3a3937693e45eec85cb4ffa3b9f9f0a13eb59) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@mui/material@9.3.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.3.0) (from `9.2.0`, in `dependencies`)

- [#4145](https://github.com/Urigo/accounter-fullstack/pull/4145) [`e8120c7`](https://github.com/Urigo/accounter-fullstack/commit/e8120c7d3a92dd0dd1a22926b6e3f5d66e70e4c7) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.23.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.23.0) (from `2.22.1`, in `dependencies`)
    - Updated dependency [`lucide-react@1.29.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.29.0) (from `1.28.0`, in `dependencies`)

- [#4146](https://github.com/Urigo/accounter-fullstack/pull/4146) [`4b3cddc`](https://github.com/Urigo/accounter-fullstack/commit/4b3cddc633e8bcd1e4bf352623b8d59ecf0971e5) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop@2.0.2` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/2.0.2) (from `2.0.1`, in `dependencies`)

- [#4148](https://github.com/Urigo/accounter-fullstack/pull/4148) [`9a60c20`](https://github.com/Urigo/accounter-fullstack/commit/9a60c204f59ad4bf5a41a77a6241e6e9bde179bc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.30.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.30.0) (from `1.29.0`, in `dependencies`)

- [#4149](https://github.com/Urigo/accounter-fullstack/pull/4149) [`40e131e`](https://github.com/Urigo/accounter-fullstack/commit/40e131ea47520879f220c4c7bec2f0b58a52d729) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@mui/material@9.3.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.3.1) (from `9.3.0`, in `dependencies`)
    - Updated dependency [`sonner@2.0.8` ↗︎](https://www.npmjs.com/package/sonner/v/2.0.8) (from `2.0.7`, in `dependencies`)

- [#4153](https://github.com/Urigo/accounter-fullstack/pull/4153) [`c6fb70c`](https://github.com/Urigo/accounter-fullstack/commit/c6fb70c8d3fdec83873ddf6027c1656dbae4e9dc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-table@9.1.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/9.1.2) (from `9.0.0`, in `dependencies`)

- [#4158](https://github.com/Urigo/accounter-fullstack/pull/4158) [`0eecab7`](https://github.com/Urigo/accounter-fullstack/commit/0eecab7494be64aa5c84cc9152ed5a0eb01bd992) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.85.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.85.0) (from `7.83.0`, in `dependencies`)

- [#4160](https://github.com/Urigo/accounter-fullstack/pull/4160) [`b3a6f3b`](https://github.com/Urigo/accounter-fullstack/commit/b3a6f3b49c935c7f768ded8c943d4bb1654f6dcc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.31.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.31.0) (from `1.30.0`, in `dependencies`)

- [#4186](https://github.com/Urigo/accounter-fullstack/pull/4186) [`fb25933`](https://github.com/Urigo/accounter-fullstack/commit/fb2593373f08e759fa83177bf4c0e16ccb4289d7) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.31.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.31.0) (from `1.30.0`, in `dependencies`)

- [#4193](https://github.com/Urigo/accounter-fullstack/pull/4193) [`3b50f07`](https://github.com/Urigo/accounter-fullstack/commit/3b50f074a76e5a47de77d09e4f8fa362e51d7827) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop@3.1.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/3.1.0) (from `3.0.0`, in `dependencies`)
    - Updated dependency [`@tanstack/react-query@5.102.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.102.4) (from `5.102.3`, in `dependencies`)
    - Updated dependency [`react-hook-form@7.87.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.87.0) (from `7.86.0`, in `dependencies`)
    - Updated dependency [`simple-icons@16.29.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.29.0) (from `16.28.0`, in `dependencies`)

- [#4195](https://github.com/Urigo/accounter-fullstack/pull/4195) [`eded88e`](https://github.com/Urigo/accounter-fullstack/commit/eded88e8f456134a6cba8556fba2bfb649a8ef5c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.24.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.24.0) (from `2.23.0`, in `dependencies`)

- [#4200](https://github.com/Urigo/accounter-fullstack/pull/4200) [`d6e2cfb`](https://github.com/Urigo/accounter-fullstack/commit/d6e2cfbecb411a7a57e72e6f68236bf4546e32b0) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.3.7` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.3.7) (from `2.3.3`, in `dependencies`)
    - Updated dependency [`zustand@5.0.15` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.15) (from `5.0.14`, in `dependencies`)

- [#4208](https://github.com/Urigo/accounter-fullstack/pull/4208) [`796da11`](https://github.com/Urigo/accounter-fullstack/commit/796da117704e108c93fb01c20af01f1c245b7c84) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@5.8.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.8.0) (from `5.7.1`, in `dependencies`)

- [#4209](https://github.com/Urigo/accounter-fullstack/pull/4209) [`34d4c12`](https://github.com/Urigo/accounter-fullstack/commit/34d4c126f017b92d02b56de4b473f3075baa1996) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop@3.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/3.0.0) (from `2.0.2`, in `dependencies`)
    - Updated dependency [`@hookform/resolvers@5.8.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.8.0) (from `5.7.1`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.3.7` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.3.7) (from `2.3.3`, in `dependencies`)
    - Updated dependency [`zustand@5.0.15` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.15) (from `5.0.14`, in `dependencies`)

- [#4220](https://github.com/Urigo/accounter-fullstack/pull/4220) [`1d95ca7`](https://github.com/Urigo/accounter-fullstack/commit/1d95ca77fdad87d23b441ff7ca0e69b83035d0e8) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop@3.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/3.0.0) (from `2.0.2`, in `dependencies`)

- [#4223](https://github.com/Urigo/accounter-fullstack/pull/4223) [`03bd74b`](https://github.com/Urigo/accounter-fullstack/commit/03bd74b93b62390c955bacc8f2e2ffdf5e3507b7) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@hookform/resolvers@5.9.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.9.0) (from `5.8.0`, in `dependencies`)

- [#4224](https://github.com/Urigo/accounter-fullstack/pull/4224) [`5566b76`](https://github.com/Urigo/accounter-fullstack/commit/5566b76657adf61b6306a24708d9fead83618ccd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.24.1` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.24.1) (from `2.24.0`, in `dependencies`)
    - Updated dependency [`@hookform/resolvers@5.9.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.9.1) (from `5.9.0`, in `dependencies`)
    - Updated dependency [`@mui/x-charts@8.29.3` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/8.29.3) (from `8.29.2`, in `dependencies`)
    - Updated dependency [`@tanstack/react-query@5.102.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.102.3) (from `5.102.0`, in `dependencies`)
    - Updated dependency [`dayjs@1.11.23` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.23) (from `1.11.21`, in `dependencies`)
    - Updated dependency [`react-error-boundary@6.1.3` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.1.3) (from `6.1.2`, in `dependencies`)

- [#4227](https://github.com/Urigo/accounter-fullstack/pull/4227) [`d25957a`](https://github.com/Urigo/accounter-fullstack/commit/d25957ad153df1c69df518afe4f7652d2cff3c43) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop-hitbox@2.1.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/2.1.0) (from `2.0.0`, in `dependencies`)

- [#4243](https://github.com/Urigo/accounter-fullstack/pull/4243) [`23134e4`](https://github.com/Urigo/accounter-fullstack/commit/23134e4f69f64b797bbdc4a078e088cd4886fe84) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.32.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.32.0) (from `1.31.0`, in `dependencies`)

- [#4253](https://github.com/Urigo/accounter-fullstack/pull/4253) [`223a6f6`](https://github.com/Urigo/accounter-fullstack/commit/223a6f6ee9c10ff5fd1bd514d0bed0fb5d3a78c5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop-hitbox@2.1.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/2.1.0) (from `2.0.0`, in `dependencies`)
    - Updated dependency [`lucide-react@1.32.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.32.0) (from `1.31.0`, in `dependencies`)

- [#4263](https://github.com/Urigo/accounter-fullstack/pull/4263) [`028e999`](https://github.com/Urigo/accounter-fullstack/commit/028e999b58a21f7a26842a5cb0946474c1550568) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.33.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.33.0) (from `1.32.0`, in `dependencies`)

- [#4272](https://github.com/Urigo/accounter-fullstack/pull/4272) [`24056ed`](https://github.com/Urigo/accounter-fullstack/commit/24056edcc56b2df061ddff60947c2c56787ca2c1) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`urql@5.0.4` ↗︎](https://www.npmjs.com/package/urql/v/5.0.4) (from `5.0.3`, in `dependencies`)

- [#4273](https://github.com/Urigo/accounter-fullstack/pull/4273) [`e88958e`](https://github.com/Urigo/accounter-fullstack/commit/e88958eb0bdbc7c9d1f4b90a9f3ba1cddfe5ba42) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.86.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.86.0) (from `7.85.0`, in `dependencies`)

- [#4275](https://github.com/Urigo/accounter-fullstack/pull/4275) [`6895aeb`](https://github.com/Urigo/accounter-fullstack/commit/6895aeb7ad17ddfbdc999ef7fac8d9a28710126b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-query@5.102.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.102.0) (from `5.101.4`, in `dependencies`)

- [#4280](https://github.com/Urigo/accounter-fullstack/pull/4280) [`ad9c4f0`](https://github.com/Urigo/accounter-fullstack/commit/ad9c4f0f139f5197c9e39f1fb3ab145431e881db) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.4.0` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.4.0) (from `2.3.7`, in `dependencies`)

- [#4286](https://github.com/Urigo/accounter-fullstack/pull/4286) [`8f7925e`](https://github.com/Urigo/accounter-fullstack/commit/8f7925eb0b256d0aeb3d821d25cd0211ebf7850e) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.34.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.34.0) (from `1.33.0`, in `dependencies`)

- [#4289](https://github.com/Urigo/accounter-fullstack/pull/4289) [`4e0a883`](https://github.com/Urigo/accounter-fullstack/commit/4e0a88388b7a4cec23636473010dcb4a54672800) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.24.1` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.24.1) (from `2.24.0`, in `dependencies`)
    - Updated dependency [`@hookform/resolvers@5.9.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.9.1) (from `5.9.0`, in `dependencies`)
    - Updated dependency [`@mui/x-charts@8.29.3` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/8.29.3) (from `8.29.2`, in `dependencies`)
    - Updated dependency [`@tanstack/react-query@5.102.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.102.3) (from `5.102.0`, in `dependencies`)
    - Updated dependency [`dayjs@1.11.23` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.23) (from `1.11.21`, in `dependencies`)
    - Updated dependency [`lucide-react@1.34.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.34.0) (from `1.33.0`, in `dependencies`)
    - Updated dependency [`react-error-boundary@6.1.3` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.1.3) (from `6.1.2`, in `dependencies`)

- [#4294](https://github.com/Urigo/accounter-fullstack/pull/4294) [`760f2de`](https://github.com/Urigo/accounter-fullstack/commit/760f2de650ff72625c93e22745717c2cdc6d031b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-query@5.102.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.102.4) (from `5.102.3`, in `dependencies`)

- [#4298](https://github.com/Urigo/accounter-fullstack/pull/4298) [`e168e14`](https://github.com/Urigo/accounter-fullstack/commit/e168e148a12b8754eefd855883a2029adb6bf52b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-table@9.2.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/9.2.3) (from `9.1.2`, in `dependencies`)

- [#4311](https://github.com/Urigo/accounter-fullstack/pull/4311) [`a5b6608`](https://github.com/Urigo/accounter-fullstack/commit/a5b66084a85e50b443f0ad3ad7dcd625a7a4146b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@mui/material@9.4.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.4.0) (from `9.3.1`, in `dependencies`)

- [#4312](https://github.com/Urigo/accounter-fullstack/pull/4312) [`a72f3e4`](https://github.com/Urigo/accounter-fullstack/commit/a72f3e4ddf83ab7f042d023d8e4b48e787f5f147) Thanks [@Urigo](https://github.com/Urigo)! - dependencies updates:
    - Added dependency [`simple-icons@16.28.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.28.0) (to `dependencies`)

- [#4313](https://github.com/Urigo/accounter-fullstack/pull/4313) [`c0e8d3e`](https://github.com/Urigo/accounter-fullstack/commit/c0e8d3effc917fc2f686c2b0203adb39eeda9712) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.35.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.35.0) (from `1.34.0`, in `dependencies`)

- [#4314](https://github.com/Urigo/accounter-fullstack/pull/4314) [`af3d19b`](https://github.com/Urigo/accounter-fullstack/commit/af3d19b71a9a3ef20c5753738ec16871223b74a9) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.5.1` ↗︎](https://www.npmjs.com/package/zod/v/4.5.1) (from `4.4.3`, in `dependencies`)

- [#4317](https://github.com/Urigo/accounter-fullstack/pull/4317) [`a8bbb75`](https://github.com/Urigo/accounter-fullstack/commit/a8bbb7576fbe7dd4cfd585f676073c4d846b3855) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`pdfjs-dist@6.3.289` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/6.3.289) (from `6.2.108`, in `dependencies`)

- [#4318](https://github.com/Urigo/accounter-fullstack/pull/4318) [`1bfa0f3`](https://github.com/Urigo/accounter-fullstack/commit/1bfa0f3622f1d2f59017b4f9f7dab4e1ac790492) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop@3.1.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/3.1.0) (from `3.0.0`, in `dependencies`)

- [#4319](https://github.com/Urigo/accounter-fullstack/pull/4319) [`c934d46`](https://github.com/Urigo/accounter-fullstack/commit/c934d4638c978760c99481552122da76ba7211c7) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop-hitbox@2.2.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/2.2.0) (from `2.1.0`, in `dependencies`)

- [#4320](https://github.com/Urigo/accounter-fullstack/pull/4320) [`c8d9ad4`](https://github.com/Urigo/accounter-fullstack/commit/c8d9ad41ef28797538b2a512650eed47280560ce) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.87.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.87.0) (from `7.86.0`, in `dependencies`)

- [#4321](https://github.com/Urigo/accounter-fullstack/pull/4321) [`5f93689`](https://github.com/Urigo/accounter-fullstack/commit/5f93689e0d358d13cba887befe1cfbdef8e5f16f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.29.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.29.0) (from `16.28.0`, in `dependencies`)

- [#4322](https://github.com/Urigo/accounter-fullstack/pull/4322) [`f665dc2`](https://github.com/Urigo/accounter-fullstack/commit/f665dc23fe4d57418063c635b9e109b903a86c5f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.37.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.37.0) (from `1.35.0`, in `dependencies`)

- [#4324](https://github.com/Urigo/accounter-fullstack/pull/4324) [`03ad844`](https://github.com/Urigo/accounter-fullstack/commit/03ad844f400281551dda48dc8ff563083b00cceb) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@tanstack/react-query@5.102.8` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.102.8) (from `5.102.4`, in `dependencies`)
    - Updated dependency [`@tanstack/react-table@9.2.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/9.2.4) (from `9.2.3`, in `dependencies`)
    - Updated dependency [`react-error-boundary@6.1.4` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.1.4) (from `6.1.3`, in `dependencies`)
    - Updated dependency [`react-router-dom@7.18.3` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.3) (from `7.18.2`, in `dependencies`)
    - Updated dependency [`zod@4.5.4` ↗︎](https://www.npmjs.com/package/zod/v/4.5.4) (from `4.5.1`, in `dependencies`)

- [#4325](https://github.com/Urigo/accounter-fullstack/pull/4325) [`69c9e1f`](https://github.com/Urigo/accounter-fullstack/commit/69c9e1f859e7d5e12f70fcf4267d15e1a01d45aa) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.38.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.38.0) (from `1.37.0`, in `dependencies`)

- [#4340](https://github.com/Urigo/accounter-fullstack/pull/4340) [`51f5248`](https://github.com/Urigo/accounter-fullstack/commit/51f524852b890ec717cb6807c4c7f2f8d24dce72) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`lucide-react@1.38.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.38.0) (from `1.37.0`, in `dependencies`)

- [#4361](https://github.com/Urigo/accounter-fullstack/pull/4361) [`642b93f`](https://github.com/Urigo/accounter-fullstack/commit/642b93f27147c5cdce4bc637e3b8de60a52e62ad) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.39.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.39.0) (from `1.38.0`, in `dependencies`)

- [#4375](https://github.com/Urigo/accounter-fullstack/pull/4375) [`3650111`](https://github.com/Urigo/accounter-fullstack/commit/36501110521467d9485214011a9cfa53aad6e6fd) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.4.2` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.4.2) (from `2.4.0`, in `dependencies`)
    - Updated dependency [`react-error-boundary@6.1.5` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.1.5) (from `6.1.4`, in `dependencies`)

- [#4376](https://github.com/Urigo/accounter-fullstack/pull/4376) [`0252ba5`](https://github.com/Urigo/accounter-fullstack/commit/0252ba508509a933ae7eb34213f2b705d2dd752a) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.40.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.40.0) (from `1.39.0`, in `dependencies`)

- [#4390](https://github.com/Urigo/accounter-fullstack/pull/4390) [`551fa2a`](https://github.com/Urigo/accounter-fullstack/commit/551fa2ac51934eba9e3ed5132f1eb15087fdec8c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.30.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.30.0) (from `16.29.0`, in `dependencies`)

- [#4397](https://github.com/Urigo/accounter-fullstack/pull/4397) [`ce85029`](https://github.com/Urigo/accounter-fullstack/commit/ce850294ac304e4debbbd960114fdd7a39823399) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.42.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.42.0) (from `1.40.0`, in `dependencies`)

- [#4406](https://github.com/Urigo/accounter-fullstack/pull/4406) [`93430f9`](https://github.com/Urigo/accounter-fullstack/commit/93430f923a0da84c81a357960bfa6eb197b7e066) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.43.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.43.0) (from `1.42.0`, in `dependencies`)

- [#4407](https://github.com/Urigo/accounter-fullstack/pull/4407) [`18906e6`](https://github.com/Urigo/accounter-fullstack/commit/18906e6fec4acef2f8c2f6bdf4a6f023aefbcb11) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Removed dependency [`@mantine/dates@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/dates/v/6.0.22) (from `dependencies`)

- [#4409](https://github.com/Urigo/accounter-fullstack/pull/4409) [`20c8139`](https://github.com/Urigo/accounter-fullstack/commit/20c813980c7beb8e5d33bd4a075e1b01fed1424a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Removed dependency [`@mantine/dates@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/dates/v/6.0.22) (from `dependencies`)

- [#4420](https://github.com/Urigo/accounter-fullstack/pull/4420) [`4afbdb9`](https://github.com/Urigo/accounter-fullstack/commit/4afbdb9617b5cb93baa3006c82e9cfad538e8541) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`html2canvas-pro@2.4.2` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.4.2) (from `2.4.0`, in `dependencies`)
    - Updated dependency [`lucide-react@1.42.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.42.0) (from `1.40.0`, in `dependencies`)
    - Updated dependency [`react-error-boundary@6.1.5` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.1.5) (from `6.1.4`, in `dependencies`)
    - Removed dependency [`@mantine/dates@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/dates/v/6.0.22) (from `dependencies`)

- [#4423](https://github.com/Urigo/accounter-fullstack/pull/4423) [`9ff43b2`](https://github.com/Urigo/accounter-fullstack/commit/9ff43b22aced3631119ee2d1e1af514412353c59) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`lucide-react@1.43.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.43.0) (from `1.42.0`, in `dependencies`)

- [#4425](https://github.com/Urigo/accounter-fullstack/pull/4425) [`c9cc7ce`](https://github.com/Urigo/accounter-fullstack/commit/c9cc7ce19a86a853e0b5229dc843d92409c8cf64) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`lucide-react@1.43.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.43.0) (from `1.42.0`, in `dependencies`)

- [#4426](https://github.com/Urigo/accounter-fullstack/pull/4426) [`00b059f`](https://github.com/Urigo/accounter-fullstack/commit/00b059f5f06bc2b0e07cf18b7954b9c04b417f19) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4427](https://github.com/Urigo/accounter-fullstack/pull/4427) [`64890c1`](https://github.com/Urigo/accounter-fullstack/commit/64890c122c16e66bca3ad8508ff05c893d03427f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react@19.3.0` ↗︎](https://www.npmjs.com/package/react/v/19.3.0) (from `19.2.8`, in `dependencies`)
    - Updated dependency [`react-dom@19.3.0` ↗︎](https://www.npmjs.com/package/react-dom/v/19.3.0) (from `19.2.8`, in `dependencies`)

- [#4430](https://github.com/Urigo/accounter-fullstack/pull/4430) [`f23589c`](https://github.com/Urigo/accounter-fullstack/commit/f23589c9056d367bfe289d9627af2e8ddbb060c2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`lucide-react@1.43.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.43.0) (from `1.42.0`, in `dependencies`)

- [#4432](https://github.com/Urigo/accounter-fullstack/pull/4432) [`c238feb`](https://github.com/Urigo/accounter-fullstack/commit/c238feb9c189c112416709034470110f21bbf804) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.44.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.44.0) (from `1.43.0`, in `dependencies`)

- [#4439](https://github.com/Urigo/accounter-fullstack/pull/4439) [`c515d1f`](https://github.com/Urigo/accounter-fullstack/commit/c515d1fb3ea5e8ce2da20160887543bdcd92c97d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`react@19.3.0` ↗︎](https://www.npmjs.com/package/react/v/19.3.0) (from `19.2.8`, in `dependencies`)
    - Updated dependency [`react-dom@19.3.0` ↗︎](https://www.npmjs.com/package/react-dom/v/19.3.0) (from `19.2.8`, in `dependencies`)

- [#4447](https://github.com/Urigo/accounter-fullstack/pull/4447) [`8e0535d`](https://github.com/Urigo/accounter-fullstack/commit/8e0535d95847abd54de17868a6bd839e07977704) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Removed dependency [`@tanstack/react-query@5.102.8` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.102.8) (from `dependencies`)

- [#4449](https://github.com/Urigo/accounter-fullstack/pull/4449) [`aace354`](https://github.com/Urigo/accounter-fullstack/commit/aace354a9d1e99be9c2bd4f73da381ab08f625fc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`@urql/exchange-retry@2.0.0` ↗︎](https://www.npmjs.com/package/@urql/exchange-retry/v/2.0.0) (to `dependencies`)

- [#4454](https://github.com/Urigo/accounter-fullstack/pull/4454) [`11c67d0`](https://github.com/Urigo/accounter-fullstack/commit/11c67d0ce6314d7aa49bc804d8e38ee69bbbe169) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.88.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.88.0) (from `7.87.0`, in `dependencies`)

- [#4455](https://github.com/Urigo/accounter-fullstack/pull/4455) [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`lucide-react@1.45.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.45.0) (from `1.43.0`, in `dependencies`)
    - Updated dependency [`react-hook-form@7.88.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.88.0) (from `7.87.0`, in `dependencies`)
    - Updated dependency [`simple-icons@16.31.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.31.0) (from `16.30.0`, in `dependencies`)
    - Updated dependency [`tailwind-merge@3.7.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.7.0) (from `3.6.0`, in `dependencies`)
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)
    - Added dependency [`@urql/exchange-retry@2.0.0` ↗︎](https://www.npmjs.com/package/@urql/exchange-retry/v/2.0.0) (to `dependencies`)
    - Removed dependency [`@tanstack/react-query@5.102.8` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.102.8) (from `dependencies`)

- [#4459](https://github.com/Urigo/accounter-fullstack/pull/4459) [`6d82529`](https://github.com/Urigo/accounter-fullstack/commit/6d8252907ff648582a1385480c1c720064529ccc) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`tailwind-merge@3.7.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.7.0) (from `3.6.0`, in `dependencies`)

- [#4460](https://github.com/Urigo/accounter-fullstack/pull/4460) [`a2779e5`](https://github.com/Urigo/accounter-fullstack/commit/a2779e5cff3cd8ef095fa3fd68b75d612859c70b) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.31.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.31.0) (from `16.30.0`, in `dependencies`)

- [#4464](https://github.com/Urigo/accounter-fullstack/pull/4464) [`c3de6f7`](https://github.com/Urigo/accounter-fullstack/commit/c3de6f768605d7b69b8e2ea84b170d7f726ce3de) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop-hitbox@2.2.1` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/2.2.1) (from `2.2.0`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.4.3` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.4.3) (from `2.4.2`, in `dependencies`)

- [#4465](https://github.com/Urigo/accounter-fullstack/pull/4465) [`d94c720`](https://github.com/Urigo/accounter-fullstack/commit/d94c720c68da071da032f77fd0eedcbb34433c70) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.45.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.45.0) (from `1.44.0`, in `dependencies`)

- [#4467](https://github.com/Urigo/accounter-fullstack/pull/4467) [`95a88a5`](https://github.com/Urigo/accounter-fullstack/commit/95a88a5ca3c1d3f0ecf5d5662baed90a3a0a3306) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`lucide-react@1.45.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.45.0) (from `1.44.0`, in `dependencies`)
    - Updated dependency [`zod@4.6.5` ↗︎](https://www.npmjs.com/package/zod/v/4.6.5) (from `4.5.4`, in `dependencies`)

- [#4469](https://github.com/Urigo/accounter-fullstack/pull/4469) [`612d9b9`](https://github.com/Urigo/accounter-fullstack/commit/612d9b90261b38548ec13d9ae6144386bcb8dcae) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.46.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.46.0) (from `1.45.0`, in `dependencies`)

- [#4470](https://github.com/Urigo/accounter-fullstack/pull/4470) [`0790e5c`](https://github.com/Urigo/accounter-fullstack/commit/0790e5cf945afc3cb71a954b17196c0f6cc77807) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.27.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.27.0) (from `2.24.1`, in `dependencies`)
    - Updated dependency [`simple-icons@16.32.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.32.0) (from `16.31.0`, in `dependencies`)

- [#4478](https://github.com/Urigo/accounter-fullstack/pull/4478) [`b647419`](https://github.com/Urigo/accounter-fullstack/commit/b64741908340d661197b746dc5097e14494b9eb9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Removed dependency [`@mantine/carousel@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/carousel/v/6.0.22) (from `dependencies`)
    - Removed dependency [`@mantine/core@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/core/v/6.0.22) (from `dependencies`)
    - Removed dependency [`@mantine/dropzone@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/dropzone/v/6.0.22) (from `dependencies`)
    - Removed dependency [`@mantine/hooks@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/hooks/v/6.0.22) (from `dependencies`)
    - Removed dependency [`dayjs@1.11.23` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.23) (from `dependencies`)

- [#4503](https://github.com/Urigo/accounter-fullstack/pull/4503) [`6dc346b`](https://github.com/Urigo/accounter-fullstack/commit/6dc346bee5790ba18dd5e3fe295f59a7a3435874) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@auth0/auth0-react@2.27.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.27.0) (from `2.24.1`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.2` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.2) (from `17.4.2`, in `dependencies`)

- [#4506](https://github.com/Urigo/accounter-fullstack/pull/4506) [`372917c`](https://github.com/Urigo/accounter-fullstack/commit/372917cf9944a136b5623cc566a7f9e2f88e6cfe) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.32.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.32.0) (from `16.31.0`, in `dependencies`)

- [#4511](https://github.com/Urigo/accounter-fullstack/pull/4511) [`9652252`](https://github.com/Urigo/accounter-fullstack/commit/9652252f58fb02b15f61591c75052f26e23a7b0f) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop-hitbox@2.2.2` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/2.2.2) (from `2.2.1`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.3` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.3) (from `18.0.2`, in `dependencies`)
    - Updated dependency [`html2canvas-pro@2.4.5` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.4.5) (from `2.4.3`, in `dependencies`)
    - Updated dependency [`react-error-boundary@6.1.6` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.1.6) (from `6.1.5`, in `dependencies`)
    - Updated dependency [`react-router-dom@7.18.4` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.4) (from `7.18.3`, in `dependencies`)

- [#4512](https://github.com/Urigo/accounter-fullstack/pull/4512) [`d2cfd2c`](https://github.com/Urigo/accounter-fullstack/commit/d2cfd2c043306a37a454e9392bb75b110160ce18) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.47.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.47.0) (from `1.46.0`, in `dependencies`)

- [#4527](https://github.com/Urigo/accounter-fullstack/pull/4527) [`374a028`](https://github.com/Urigo/accounter-fullstack/commit/374a028a69237cdf3e7ee0dc0131440e2b99bd1e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`lucide-react@1.48.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.48.0) (from `1.47.0`, in `dependencies`)

- [#4542](https://github.com/Urigo/accounter-fullstack/pull/4542) [`da7a1ef`](https://github.com/Urigo/accounter-fullstack/commit/da7a1ef7e82caf37b1e67d09bf28bf494857f135) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`lucide-react@1.48.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.48.0) (from `1.47.0`, in `dependencies`)

- [#4546](https://github.com/Urigo/accounter-fullstack/pull/4546) [`1d14be2`](https://github.com/Urigo/accounter-fullstack/commit/1d14be24e6db0e7b0023d582234729f7b176eb77) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`csv-parse@7.0.3` ↗︎](https://www.npmjs.com/package/csv-parse/v/7.0.3) (from `7.0.2`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.4` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.4) (from `18.0.3`, in `dependencies`)

- [#4548](https://github.com/Urigo/accounter-fullstack/pull/4548) [`4a7eef4`](https://github.com/Urigo/accounter-fullstack/commit/4a7eef40fc3b2f30660b605769fb981fee4f4ce9) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop@4.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/4.0.0) (from `3.1.0`, in `dependencies`)
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop-hitbox@3.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/3.0.0) (from `2.2.2`, in `dependencies`)
    - Updated dependency [`lucide-react@1.48.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.48.0) (from `1.47.0`, in `dependencies`)
    - Updated dependency [`react-hook-form@7.89.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.89.0) (from `7.88.0`, in `dependencies`)

- [#4549](https://github.com/Urigo/accounter-fullstack/pull/4549) [`5dae560`](https://github.com/Urigo/accounter-fullstack/commit/5dae5603d3376928b9c1c9963e673e429881d506) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`react-hook-form@7.89.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.89.0) (from `7.88.0`, in `dependencies`)

- [#4554](https://github.com/Urigo/accounter-fullstack/pull/4554) [`718ea6b`](https://github.com/Urigo/accounter-fullstack/commit/718ea6bb349ec28cc4323e7a6adee6e2dc392cda) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop@4.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/4.0.0) (from `3.1.0`, in `dependencies`)
    - Updated dependency [`@atlaskit/pragmatic-drag-and-drop-hitbox@3.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/3.0.0) (from `2.2.2`, in `dependencies`)

- [#4555](https://github.com/Urigo/accounter-fullstack/pull/4555) [`6c2a5d2`](https://github.com/Urigo/accounter-fullstack/commit/6c2a5d214be3dd17d874d7ba730bd6f8c35dc10c) Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
    - Updated dependency [`simple-icons@16.33.0` ↗︎](https://www.npmjs.com/package/simple-icons/v/16.33.0) (from `16.32.0`, in `dependencies`)

- [#4567](https://github.com/Urigo/accounter-fullstack/pull/4567) [`178871a`](https://github.com/Urigo/accounter-fullstack/commit/178871a5d6c78306057b5eb77fdf5e88176f16ae) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Updated dependency [`csv-parse@7.0.3` ↗︎](https://www.npmjs.com/package/csv-parse/v/7.0.3) (from `7.0.2`, in `dependencies`)
    - Updated dependency [`dotenv@18.0.4` ↗︎](https://www.npmjs.com/package/dotenv/v/18.0.4) (from `18.0.3`, in `dependencies`)

- [#4527](https://github.com/Urigo/accounter-fullstack/pull/4527) [`374a028`](https://github.com/Urigo/accounter-fullstack/commit/374a028a69237cdf3e7ee0dc0131440e2b99bd1e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Split the accountant-status dropdown into a presentational `AccountantStatusMenu` (value, onChange,
  disabled, optional tooltip and a compact size, with a neutral placeholder for a missing status) and
  the existing `UpdateAccountantStatus` mutation wrapper, which now renders it with unchanged
  behaviour. The dynamic report's approval column will reuse the menu.

- [#4492](https://github.com/Urigo/accounter-fullstack/pull/4492) [`ba7d07b`](https://github.com/Urigo/accounter-fullstack/commit/ba7d07be5d5cd43233148c42c7ebe34f4f4196d3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace the loading spinner with the animated Accounter logo — an abacus whose beads slide along
  their rods.
  
  It ships in two shapes, both from `components/ui/accounter-spinner.tsx`, because a loader has to fit
  the hole it sits in. `AccounterSpinner` is the full abacus, for slots that are roughly square: a
  whole route, a dialog, a card. `AccounterBarSpinner` is the same idea flattened to one rod with three
  beads (10:3), for slots that are wide and short: an overlay over a table, a full-width panel, a
  placeholder where a row of data is about to appear. Each of the ~35 page, table and panel loaders
  moved to whichever shape matches its container, and the full-screen loader now shows the animated
  logo on its own rather than a static wordmark above a spinning `Loader2`.
  
  Both take their colour from `currentColor` and resize with the usual utilities. The motion is SMIL
  rather than CSS, so the same markup also animates when the standalone assets
  (`public/icons/accounter-loader.svg` and `accounter-loader-bar.svg`) are used outside React. SMIL
  ignores `prefers-reduced-motion`, so the components drop the `animateTransform` elements and render
  the beads at rest when that is set.
  
  The drawing is not a straight copy of the logo: each frame post is now a single pill-shaped `rect`
  instead of a bar, two circles and a white masking rectangle stacked on top. The geometry is
  identical, but nothing paints white any more, so a loader no longer assumes the surface behind it is
  white.
  
  Inline spinners inside buttons and table cells stay on lucide's `Spinner` — the abacus is unreadable
  below ~40px. One of them was wrong before this change: the print-to-PDF icon button rendered a 40px
  spinner inside a 30px button, and now uses the 20px one that matches its `Printer` icon.

- [#4279](https://github.com/Urigo/accounter-fullstack/pull/4279) [`42e0182`](https://github.com/Urigo/accounter-fullstack/commit/42e01828793f614621c94f996e70ff3dc98bb31d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Activate the shadcn colour tokens, which have been compiling to nothing since the Tailwind v4
  migration.
  
  `components.json` declared `cssVariables: false` and pointed `tailwind.config.cjs` — a file that does
  not exist anywhere in the monorepo. It was deleted during the v3 → v4 migration and the theme layer
  was never ported to v4's CSS-first `@theme`, so `--color-card`, `--color-muted-foreground`,
  `--color-destructive` and the rest were never registered and Tailwind never generated the utilities
  that reference them. Roughly 380 usages across ~100 files were inert: `text-muted-foreground`,
  `bg-card`, `border-border` and `text-destructive` each emitted **zero** rules into the bundle, so
  secondary text rendered as full-strength body colour, `bg-muted`/`bg-accent`/`bg-card` were
  transparent, and error text rendered black instead of red.
  
  `src/index.css` now defines the full token set in `@theme` on shadcn's `gray` base, with `.dark`
  overrides in `@layer base`. Values are literal `oklch()` rather than `var(--color-gray-500)`
  references, because Tailwind v4 only emits the default palette variables it sees used — referencing
  one that happens to be unused elsewhere would resolve to nothing. Tokens that stood in for an
  existing default were given that default's value, so classes which were previously no-ops stay
  visually unchanged: `--color-background`/`--color-card` are white (already the page background),
  `--color-foreground` is gray-950 (already the inherited text colour), and `--color-border` is gray-200
  to match the `border-color` compatibility rule already in the base layer. The visible changes are the
  genuinely broken cases — muted text now reads gray-500, `text-destructive` reads red-600, and
  `bg-muted`/`bg-accent`/`bg-secondary` gain their light tint.
  
  Also fixes `business/client/charts-section.tsx`, which set its axis ticks with
  `hsl(var(--muted-foreground))`. That is v3 syntax: the v4 token is `--color-muted-foreground` and
  holds a colour rather than an HSL triplet, so the `hsl()` wrapper produced an invalid value and the
  ticks fell back to Recharts' default. Its `hsl(var(--chart-N))` siblings are correct and unchanged —
  the `--chart-*` family really is stored as triplets.
  
  Dark mode remains inert: `next-themes` is installed but no `ThemeProvider` is mounted, so nothing ever
  puts `.dark` on an ancestor. The overrides are defined so the ~425 `dark:` utilities already in the
  codebase are correct when that switch is eventually wired.

- [#4470](https://github.com/Urigo/accounter-fullstack/pull/4470) [`0790e5c`](https://github.com/Urigo/accounter-fullstack/commit/0790e5cf945afc3cb71a954b17196c0f6cc77807) Thanks [@renovate](https://github.com/apps/renovate)! - Treat an absent Auth0 access token as "unauthenticated" instead of letting it break the build.
  
  `@auth0/auth0-react` 2.27.0 stopped declaring its own overloads for `getAccessTokenSilently` and now
  aliases it to `Auth0Client['getTokenSilently']`, which `@auth0/auth0-spa-js` 2.27.0 widened from
  `Promise<string>` to `Promise<string | undefined>`. The token bridge in `src/index.tsx` fed that
  result straight into the urql provider's `{ status: 'token'; token: string }` resolution, so the
  client build failed to typecheck on the bump.
  
  The widening tracks a real new runtime case rather than a stricter type: `_getTokenSilently` returns
  `undefined` when the ID token's `session_expiry` claim has passed — the SDK clears the local session
  and gives back nothing instead of rejecting. That is the same dead end as the `login_required` /
  `invalid_grant` / `missing_refresh_token` errors the provider already classifies, so it now resolves
  to `{ status: 'unauthenticated' }`. `refreshAuth` reacts by dropping the bearer token and offering
  in-place re-authentication, where reporting an error would have shown a misleading network failure
  and left the user stuck on an unrenewable session.
  
  The callback moved out of `src/index.tsx` — which renders on import and so was untestable — into
  `createAuth0AccessTokenProvider` in `src/lib/auth0-token-provider.ts`, with unit tests covering each
  outcome. Behaviour is otherwise unchanged; the provider types in `src/providers/urql.tsx` are now
  exported so the factory shares them rather than restating the shape.

- [#3930](https://github.com/Urigo/accounter-fullstack/pull/3930) [`06bc329`](https://github.com/Urigo/accounter-fullstack/commit/06bc329d5004555ecee18f6e46dc3b7a3bda6665) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix a crash in the transactions balance report when a period's per-currency breakdown includes a
  crypto currency. Crypto currencies (`USDC`, `ETH`, `GRT`) are not valid ISO 4217 codes, so
  `getCurrencyFormatter` threw `RangeError: Invalid currency code` when building an
  `Intl.NumberFormat` with `style: 'currency'`. The formatter now falls back to decimal formatting
  with the currency symbol as a prefix for non-fiat currencies (placing the minus sign before the
  symbol for negatives, matching fiat notation), leaving fiat currency formatting unchanged.

- [#4508](https://github.com/Urigo/accounter-fullstack/pull/4508) [`da5171d`](https://github.com/Urigo/accounter-fullstack/commit/da5171dde6ef4bbabfc1b654d72525a6180a7403) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the balance report dropping transactions that have no `debit_date`. Both `debit_date_override`
  and `debit_date` are nullable, so a transaction carrying only a `debit_timestamp` or an `event_date`
  got a NULL `month`/`year` and was then filtered out by the outer `debit_date BETWEEN` — missing from
  every period bucket rather than landing in the wrong one. The date now falls back through
  `debit_timestamp` and `event_date`, and the exchange-rate lateral join uses that same coalesced date
  instead of the raw `t.debit_date`, which had been ignoring `debit_date_override` (converting
  overridden transactions at the pre-override day's rate) and leaving `amount_usd` NULL for date-less
  ones. On the client, the screen drops a stray `console.log` and the grouping memo now depends on the
  `filter` object itself rather than a hand-enumerated list of its fields.

- [#3932](https://github.com/Urigo/accounter-fullstack/pull/3932) [`7a637a5`](https://github.com/Urigo/accounter-fullstack/commit/7a637a58914d8c7c47bba8749a82078779a00755) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the Bank Deposits screen "blinking" when reassigning a transaction, without losing the update.
  
  Previously, reassigning a transaction refetched `AllDeposits`, and the loading gate replaced the
  whole table on every refetch — unmounting and remounting the expanded transaction sub-tables, which
  is what actually refreshed their data (the urql client has no cache exchange, so mutations don't
  invalidate queries). This caused a jarring full-screen blink.
  
  Now the loading gates only replace the table on the initial load (`fetching && !data`), and derived
  rows are wrapped in a new `useStableValue` hook so the view updates only when data actually changes.
  To keep the data correct without the remount, a reassign bumps a token that every mounted deposit
  transaction table observes and re-executes its own query for — so the reassigned row leaves the
  source deposit and appears under the target deposit, and both deposits' balances refresh, with no
  blink.

- [#4276](https://github.com/Urigo/accounter-fullstack/pull/4276) [`314638c`](https://github.com/Urigo/accounter-fullstack/commit/314638cf070104b049251fbba2bd3e07bd7765c4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace the free-text tax category and sort code inputs in the businesses batch-update dialog with
  searchable selects.
  
  Tax category previously required pasting a raw UUID; it now uses a `ComboBox` populated from
  `useGetTaxCategories()`, matching the Country picker in the same dialog. Sort code previously was a
  numeric text input; it now uses the shared `SortCodeSelect`, scoped to the active business from
  `UserContext`. Since a selected sort code is always a valid key, the numeric-format guard now only
  applies to the IRS code field.
  
  `SortCodeSelect` option labels changed from `key - name` to `name (key)` (searchable by both name
  and key), which also applies to its other usages in the business configurations section and the tax
  category form.

- [#4413](https://github.com/Urigo/accounter-fullstack/pull/4413) [`0fab25c`](https://github.com/Urigo/accounter-fullstack/commit/0fab25c7919b38be84effc12e8e51e5fd61fdc61) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Surface wildcard support in the business "Email Addresses" recognition field.
  
  Business recognition emails (`suggestion_data.emails`) already accept wildcard patterns such as
  `*@cloudflare.com`, for suppliers that send each invoice from a unique address — both the write-side
  schema and the email-ingestion issuer lookup support it — but nothing in the UI said so.
  
  An info icon next to the "Email Addresses" label now carries a tooltip explaining the `*` semantics,
  the concrete example, and the concrete-label requirement that rejects an over-broad pattern like
  `*@*.com`.
  
  The entry input also moves from `type="email"` to `type="text"`. A valid wildcard entry may carry `*`
  in the domain (e.g. `*@*.cloudflare.com`), which fails the browser's built-in email constraint
  validation — so while the input sat inside the form, it blocked saving the very patterns the tooltip
  now advertises.

- [#4441](https://github.com/Urigo/accounter-fullstack/pull/4441) [`6c1736a`](https://github.com/Urigo/accounter-fullstack/commit/6c1736a3f8573074752db01d93867ebc96d4bf37) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace the free-text country field in the "Add Accommodation Expense" modal with the searchable
  `ComboBox`, matching the country picker already used by the issue-document client form.
  
  Options are built once at module scope from the `CountryCode` enum in `helpers/countries.ts`, so the
  label is the country name and the submitted value is the ISO alpha-3 code the
  `AddBusinessTripAccommodationsExpenseInput.country` field expects. Previously any typed string was
  sent through, including values the server could not resolve to a country.

- [#4371](https://github.com/Urigo/accounter-fullstack/pull/4371) [`2ddda26`](https://github.com/Urigo/accounter-fullstack/commit/2ddda268a1d0a2da2c8bcde2a3b67085e215a340) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Persist the businesses table's column selection, sorting and row selection.
  
  Column visibility and sorting were plain component state, so both were lost on a page refresh. Row
  selection had two separate problems: it lived in the component, so navigating away from the screen
  and back dropped it, and `selectedIds` was derived from the *filtered* rows, so a row selected under
  one filter disappeared from the batch-action buttons as soon as the filters changed.
  
  Column visibility and sorting now persist to `localStorage` and survive a refresh. Stored values are
  revived defensively, since an entry may have been written by an older build: sorting is accepted only
  when every entry has the `{ id, desc }` shape, and column visibility is merged over the current
  defaults so a column added since the value was stored keeps its default rather than disappearing.
  
  Row selection is instead kept in a module-level store — it survives navigation and filter changes,
  but a page refresh starts from a clean slate (`sessionStorage` would have survived the refresh too).
  `selectedIds` now derives from the unfiltered row set, so a selection made under one filter is still
  there after the filter changes; ids of rows that no longer exist drop out on their own.
  
  Adds two reusable hooks for this: `usePersistentState` (`useState` mirrored to `localStorage`, with a
  `revive` callback to validate and merge a stored value, and re-hydration when the storage key
  changes) and `useEphemeralState` (`useState` backed by a module-level store, surviving unmount but
  not a page load). Both guard every storage access, so a disabled or full `localStorage` degrades to
  the fallback instead of crashing the screen.

- [#4564](https://github.com/Urigo/accounter-fullstack/pull/4564) [`10e54a2`](https://github.com/Urigo/accounter-fullstack/commit/10e54a2a5d4b28773023d07cbdf4912110607564) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Surface a charge's depreciation records outside the actions menu. `ChargeMetadata` gains a
  `depreciationRecordsCount` field (batched through the existing depreciation-by-charge DataLoader).
  The charge extended info shows an optional "Depreciation" section, open by default, when the charge
  has depreciation records, and the charges table "More Info" cell shows a `Depreciation: {count}`
  tag next to the misc expenses one. The `Depreciation` component now refetches its records after an
  add, edit or delete, since the urql client has no cache to invalidate them.

- [#3937](https://github.com/Urigo/accounter-fullstack/pull/3937) [`5232f8e`](https://github.com/Urigo/accounter-fullstack/commit/5232f8e1620b6ae09fb0763b2810cf147305577e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Reduce the "blinking" in the charge extended-info panel (and its sub-components) when something is
  updated via `onExtendedChange`. Applying the same insights as the bank-deposits and charges-table
  fixes:
  
  - `charge-extended-info.tsx`: the top loader now only shows on the initial load (`fetching && !charge`)
    instead of on every refetch. The `@defer` `FetchCharge` query is re-executed with
    `network-only`, and its result is merged over the previously loaded charge — a re-executed deferred
    query delivers its non-deferred fields first and streams the deferred fragments in later patches, so
    merging keeps the already-loaded accordion sections rendering their last data until each fresh patch
    arrives, instead of every section collapsing and re-expanding. The rendered charge is also wrapped
    in `useStableValue` so descendants re-render only on real changes.
  - `extended-info/charge-matches.tsx`: gate the loader on `fetching && !data` so the matches table
    stays visible during background refetches.
  - `extended-info/bank-deposit.tsx`: show the full-section loader only on the initial load; during
    background refetches and create/assign mutations the current content stays visible (mutation
    progress is already surfaced via the inline button states).

- [#3978](https://github.com/Urigo/accounter-fullstack/pull/3978) [`3d59810`](https://github.com/Urigo/accounter-fullstack/commit/3d59810880c5e60d06074b2b71c401808cb736c7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Charge Matching screen: allow selecting a base charge from the queue sidebar. Clicking an entry pins
  that charge as the active item under review, so you can jump ahead to an upcoming base charge or
  revisit one you skipped instead of only ever seeing the first pending charge. Already-matched entries
  are disabled since they are merged on the backend.

- [#3977](https://github.com/Urigo/accounter-fullstack/pull/3977) [`7f0196d`](https://github.com/Urigo/accounter-fullstack/commit/7f0196d291b0ff1971c437ebb9deb6bf9c58212c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Persist the Charge Matching screen filters (mode, from/to dates, business and sort-by) in the URL
  query string, so the current selection survives a page refresh and can be shared via link. Filter
  updates are merged into the existing query params, preserving any unrelated params already in the
  URL.

- [#4239](https://github.com/Urigo/accounter-fullstack/pull/4239) [`250e05f`](https://github.com/Urigo/accounter-fullstack/commit/250e05f4a2e0be8c78e9301745385db5a8ebd5be) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Make every charge action refresh its row in the charges table.
  
  Editing a charge, confirming a suggested description or tags, or acting on its documents and
  transactions frequently left the row showing pre-action data until the page was reloaded. The row's
  own refetch plumbing was sound — `ChargeRow` threads its refetch onto `row.original.onChange` and
  re-threads it whenever `updateCharge` swaps the row object — so the breakage was in the action paths
  that were meant to call it.
  
  The main culprit was `SimilarChargesByIdModal`, which carried the "charge changed" callback for the
  two most common edits: description and tags, both from the table cells and from the Edit Charge
  drawer. It never reset its own `open` state when it closed itself, so a repeat action on the same
  mounted host set an already-`true` state, nothing re-rendered, and the callback never fired. When it
  did fire it could fire several times for one action. Every close path now routes through
  `onOpenChange` and `onClose` runs at most once per open; the query re-runs per open instead of
  replaying a previous result, and the dialog no longer flips between controlled and uncontrolled while
  that query is in flight. On top of that, the mutation hosts now report the change as soon as it
  lands rather than deferring it to that dialog, capturing the criteria it compares against at action
  time so the follow-up survives the row refresh.
  
  Several actions had no refresh callback wired at all and now do: closing a document, issuing a
  document (from the actions menu, the expanded panel, and the documents table), assigning a charge to
  a bank deposit, and unlinking a transaction. Issuing a document from the actions menu additionally
  passed `onDone`, which hands the draft back to the caller *instead of* issuing it — the button read
  "Accept Changes" and no document was ever created. It now uses a new `onIssued` callback that fires
  once the mutation succeeds. Every one of these reports the change only on success, so a failed
  request no longer dismisses a form or refreshes the host as though it had worked.
  
  Two supporting fixes: `InsertDocument` closed its modal before the insert resolved, and
  `ChargesTable` re-derived its rows whenever the `data` prop changed identity. Callers commonly build
  that array inline (`data={charge ? [charge] : []}`, `data={list.filter(...).map(...)}`), so a row
  that had just been refreshed could revert to the list query's stale values on the next render; the
  prop is now stabilized by content.

- [#3940](https://github.com/Urigo/accounter-fullstack/pull/3940) [`18bda6a`](https://github.com/Urigo/accounter-fullstack/commit/18bda6a2905c3c87fb9a4574a0c5cb85abb1fb2e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Collapse an expanded charge row automatically when its accountant approval status is set to
  `APPROVED` from the charges table.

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

- [#4332](https://github.com/Urigo/accounter-fullstack/pull/4332) [`3d140d9`](https://github.com/Urigo/accounter-fullstack/commit/3d140d9cf2e1872b42af6ea59d9eb218a1586bca) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix charges filter fields re-rendering the values they were just cleared of.
  
  Reported against the entities section: apply a filter with one or more financial entities, reopen
  the modal, remove every selected entity — and the picker repopulates with the entities that were
  just removed. Applying from there filtered *without* them, so the form was showing one thing and
  submitting another.
  
  `FormField` is shadcn's wrapper around react-hook-form's `Controller`, which resolves the rendered
  value as `get(_formValues, name, X)`, where `X` is the value the field held when it mounted and
  `get` falls back to `X` whenever the stored value is `undefined`. Every field in this modal clears
  itself to exactly that `undefined` — an empty array is not "unset": `JSON.stringify` keeps `[]`, so
  it would churn the URL and light up the trigger badge. Clearing a field therefore re-armed the
  fallback and re-rendered the value the modal opened with, while the form state — and so the applied
  filter — correctly held nothing. It only bit on a second visit, because on a first visit the
  mount-time value is empty too.
  
  The displayed value now comes from a new `useFilterValue` — `useWatch` with no `defaultValue`,
  which carries no such fallback — rather than from the controller. The form's `undefined`
  representation is unchanged, so `formValuesToFilter`, the active-filter counts and the URL encoding
  are untouched.
  
  The same fallback sat under every other field in the modal, all fixed here: financial accounts,
  tags, owners, business trips, charge types, accountant status, the two free-text inputs, both dates
  and the nine completeness switches. It also defeated **Reset** and **Clear all**, which call
  `form.reset()` and so write the same `undefined` — any field holding a value when the modal opened
  kept displaying it after the reset.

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

- [#3937](https://github.com/Urigo/accounter-fullstack/pull/3937) [`5232f8e`](https://github.com/Urigo/accounter-fullstack/commit/5232f8e1620b6ae09fb0763b2810cf147305577e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Reduce the "blinking" on the All Charges screen when data is refetched. Applying the same insights as
  the bank deposits fix:
  
  - The loading spinner now only replaces the table on the initial load (`fetching && !data`) instead
    of on every background refetch, so changing filters or pages no longer blanks out the whole table —
    the current results stay visible until the new data arrives. During those refetches a
    `LoadingOverlay` dims the table with a spinner so it's still clear the charges are being reloaded.
  - The charge nodes are wrapped in the shared `useStableValue` hook, so the table and its rows keep a
    stable reference and only re-render (and reset per-row state) when the data actually changed.
  - Filter refetches are issued with `{ requestPolicy: 'network-only' }` to make the intent explicit.
  - The filters-bar effect now depends only on the page count it actually consumes, instead of the
    whole query result and `fetching`, so it isn't rebuilt on every refetch.
  
  Per-charge edits were already scoped to their own row query and are unaffected.

- [#4181](https://github.com/Urigo/accounter-fullstack/pull/4181) [`a1b8dac`](https://github.com/Urigo/accounter-fullstack/commit/a1b8dacffd6c60c52977db0fe3300f6705488a89) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Remove a charge's row from the charges table after it is deleted. Deleting from the charge actions
  menu previously triggered the row's refetch, which failed because the charge no longer existed and
  left the stale row in the table. The menu now reports a successful deletion separately, and the
  table drops the charge from its rows and from the row selection.

- [#4162](https://github.com/Urigo/accounter-fullstack/pull/4162) [`7d8e233`](https://github.com/Urigo/accounter-fullstack/commit/7d8e233861233ef048fe3099f0cf102e3d491ae5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Keep expanded charges open across data refreshes in the charges table. Editing a document from a
  charge's extended info (e.g. picking a creditor) refetches the charge, and TanStack Table v9 treated
  the new `data` array as a row-structure change and reset the expanded state — collapsing every open
  charge on the screen.
  
  Deleting or unlinking a document from the edit-document modal now also refreshes the owning charge,
  so the documents table reflects the change immediately.

- [#4424](https://github.com/Urigo/accounter-fullstack/pull/4424) [`c559e0f`](https://github.com/Urigo/accounter-fullstack/commit/c559e0f375c99b1559172389e74e2f4cf434504b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Clear both warnings from the client build, one of which was pointing at a real regression.
  
  `vite.config.ts` used `__dirname`, which does not exist under `configLoader: 'native'` — the loader
  Vite plans to make the default, since it loads the config as real ESM. Replaced with
  `import.meta.dirname`.
  
  The chunk-size warning turned out to be worth chasing. Attributing the built bundle back to its
  sources showed the initial page load pulling **3933 kB of JS across 23 preloaded chunks**, because
  three heavy dependencies were reachable from the eagerly-rendered layout:
  
  - `layout/user-nav.tsx` — always mounted, it is the header — imported `ConfirmationModal`,
    `LogoutButton`, `SyncDocumentsModal` and `Tooltip` from the `components/common` barrel. That
    barrel re-exports `buttons/`, `modals/` and `documents/`, so those four small components dragged
    the entire barrel graph — pdfjs-dist, jsPDF, pako, html2canvas — into a 1452 kB shared chunk that
    was `modulepreload`ed on first paint. Now deep imports, as is the barrel import in
    `common/modals/balance-charge-modal.tsx`.
  - `common/modals/uniform-format-files-modal.tsx` imported `iconv-lite` at module scope purely to
    encode a file the user has to click for, pulling iconv plus the `readable-stream` / `buffer` /
    `util` / `string_decoder` polyfills into the entry chunk. Now imported on demand.
  - `common/buttons/print-to-pdf-button.tsx` and `common/documents/issue-document/pdf-viewer.tsx`
    imported `react-to-pdf` and `pdfjs-dist` statically although both only run on user action. Now
    dynamically imported; `pdf-viewer` merges its worker-setup and document-load effects and guards
    the resolved document against an unmounted component.
  
  Entry chunk 710 kB → 357 kB, the shared `common` chunk 1452 kB → 298 kB, and total eager JS
  3933 kB → 2150 kB. jsPDF (651 kB), pdf.js (457 kB) and iconv (355 kB) moved to on-demand chunks that
  never reach the initial load.
  
  Two chunks still exceed Vite's 500 kB default, so `build.chunkSizeWarningLimit` is set to 900 with a
  comment recording why — low enough to still flag a genuine regression:
  
  - the generated GraphQL documents, 820 kB raw but 47 kB gzipped, since document ASTs compress about
    17:1. It is a single generated module and cannot be split; shrinking it means moving codegen to
    `documentMode: 'string'`, which trades bundle size for runtime GraphQL parsing.
  - the lazy jsPDF + html2canvas bundle, 651 kB, which no longer loads up front.
  
  `user-menu.test.tsx` mocked the barrel module, so its mocks were repointed at the same deep paths.

- [#4403](https://github.com/Urigo/accounter-fullstack/pull/4403) [`92253f4`](https://github.com/Urigo/accounter-fullstack/commit/92253f4c0244808bbf5e72922bb036ae8176b5ec) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Give the client a CI safety net: run its tests and its Storybook on every client PR.
  
  Client-only pull requests previously ran lint, Prettier and GraphQL validation and nothing else.
  `server-tests.yml` is the only workflow invoking vitest and its `paths` filter covers just
  `packages/server`, `packages/migrations` and `packages/email-ingestion-gateway`; `pr.yml`'s
  `compile` job runs for forked PRs only. So the client's 44 test files were exercised only when an
  unrelated server PR happened to trigger that workflow, or after merge to `main` — and
  `storybook:build` never ran in CI at all, leaving a broken story to be caught by `tsc` on `main`.
  
  Running client tests on their own was also impossible: `scripts/vitest-global-setup.ts` calls
  `assertLocalDatabase()` and connects to Postgres, and it was declared on every vitest project
  including `unit`, so a pure client test still required a database.
  
  - New `client` vitest project that declares no `globalSetup`, so it runs with no Postgres, and sets
    `environment: 'happy-dom'` at the project level (the ~27 per-file `@vitest-environment` pragmas
    are now redundant and can be dropped separately). The root-level `globalSetup` is removed — it
    applied to every project; each database-backed project (`unit`, `integration`, `demo-seed`)
    already declared it individually. `packages/client/**` is excluded from `unit` so its tests do
    not run twice, and `yarn test` / `test:integration` now name `--project client` explicitly so
    nothing loses coverage. Added `yarn test:client`.
  - `.storybook/` is now typechecked and linted. It was excluded from `packages/client/tsconfig.json`'s
    `include` and matched `'**/.storybook/'` in the ESLint ignore list, so the config the stories
    depend on was covered by neither. (TypeScript's wildcard include does not descend into
    dot-directories by name alone, hence the explicit `.storybook/**/*` glob.)
  - `src/__tests__/stories.test.tsx` mounts every story via portable stories (`composeStories`), so a
    story that stops compiling or throws on render now fails CI. Storybook's own
    `@storybook/addon-vitest` would normally cover this in a real browser with a11y assertions, but as
    of 10.6.0 it peer-requires vitest `^3 || ^4` and this repo is on vitest 5; revisit when it
    supports 5.
  - Added `@storybook/addon-a11y` for the accessibility panel, and moved the `MantineProvider`, urql,
    `UserContext` and router wrappers out of individual stories into `.storybook/preview.tsx`. Stories
    needing a specific route set `parameters.router.initialEntries` — react-router throws on a nested
    `<Router>`, which the new story test caught immediately.
  
  The matching `client-tests.yml` workflow — which would run these on every PR touching
  `packages/client/**` — is not included here: pushing `.github/workflows/**` needs a GitHub token
  with `workflow` scope. Until it is added, the client tests run through `yarn test` and
  `yarn test:integration` rather than on a client-path trigger.

- [#4491](https://github.com/Urigo/accounter-fullstack/pull/4491) [`d2cccb6`](https://github.com/Urigo/accounter-fullstack/commit/d2cccb68dd91a5420b633a00cc00052bef83f58c) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Record two testing gotchas in `packages/client/CLAUDE.md`, both found the hard way during the urql
  quick-wins sequence.
  
  **A green `yarn test:client` does not mean the package builds.** `build` is `tsc && vite build`, and
  `tsc` type-checks the tests that vitest runs happily — an untyped `vi.fn()` factory makes
  `.mock.calls[0][0]` an empty tuple, which vitest ignores and `tsc` rejects. Worse, the failing `tsc`
  skips `vite build` silently, so a stale `dist` stays on disk and anything inspecting the bundle reads
  the previous build's output.
  
  **A green run does not prove a test still exists.** A restack dropped an entire feature commit; the
  suite stayed green because the commit's tests were dropped with it, and 19 passing quietly became 17
  passing.
  
  Documentation only.

- [#4539](https://github.com/Urigo/accounter-fullstack/pull/4539) [`9bdb7d9`](https://github.com/Urigo/accounter-fullstack/commit/9bdb7d9b0a3901030bb3ed2ba751f1443026b067) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the Cloudflare Pages deploy by migrating off the removed `cloudflare/pages-action`.
  
  Cloudflare deprecated and then deleted the `cloudflare/pages-action` repository, so the runner can no
  longer resolve the action and the `Publish Client to Cloudflare Pages` job fails during
  `Prepare all required actions`, before any step runs. The pinned SHA does not help: an action is
  resolved by repository first, and that repository is gone.
  
  The publish step now uses `cloudflare/wrangler-action` running `wrangler pages deploy`. `wrangler` is
  pinned as an exact devDependency of the client, matching the version `email-ingestion-gateway`
  already uses, so the action reuses the workspace installation instead of installing one into a Yarn
  Berry workspace during CI.

- [#4229](https://github.com/Urigo/accounter-fullstack/pull/4229) [`5c4d131`](https://github.com/Urigo/accounter-fullstack/commit/5c4d13116903b3eed260b445f813946237bd3359) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Collapse a charge's expanded row when its accountant approval status is changed from the charges
  table

- [#4584](https://github.com/Urigo/accounter-fullstack/pull/4584) [`25dddc1`](https://github.com/Urigo/accounter-fullstack/commit/25dddc114e723e43915c8428e51c63063d9464dc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - `CurrencyInput` is now a single field: the currency picker sits inside the amount field's border
  and shows only the currency symbol, with the amount right-aligned next to it, while its dropdown
  lists each currency's symbol, name and code (all searchable). The issue-document payment and income
  rows and the contract dialog now use it instead of a separate amount input and currency select.

- [#4030](https://github.com/Urigo/accounter-fullstack/pull/4030) [`72e1632`](https://github.com/Urigo/accounter-fullstack/commit/72e16322da219cbc9fdf7d059f7bd5b1fb91926d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Extracted `missingInfoSuggestions` into a dedicated `ChargesTableSuggestionsFields` fragment.
  - Applied `@defer` to the suggestions fragment spread inside `ChargeForChargesTableFields`.
  - Updated `convertChargeFragmentToTableRow` to read suggestions via `getFragmentData` and handle the
    deferred (initially-absent) fields safely.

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

- [#3931](https://github.com/Urigo/accounter-fullstack/pull/3931) [`3cf9ff4`](https://github.com/Urigo/accounter-fullstack/commit/3cf9ff4854f33178de6979dbfc557389cf352572) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Show the deposit name instead of its ID in the Reassign Transaction dialog's target deposit
  selection. The currency is now rendered conditionally so no empty parentheses appear when a deposit
  has no currency.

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

- [#4308](https://github.com/Urigo/accounter-fullstack/pull/4308) [`2d4e294`](https://github.com/Urigo/accounter-fullstack/commit/2d4e2942191c3e32d5018674a85e62f4c1ae9c00) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add "Copy Document ID", "Unlink Document" and "Delete Document" to the documents table's actions
  menu, so the table offers the same actions as the edit-document modal's top bar. Unlink is disabled
  for a document that is not linked to a charge, and both destructive actions keep their confirmation
  dialog and the charge-deleted handling.

- [#4292](https://github.com/Urigo/accounter-fullstack/pull/4292) [`7d6ae4d`](https://github.com/Urigo/accounter-fullstack/commit/7d6ae4da1061f650013c0ce7bee36b72769b9949) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Rebuild the All Documents screen on the shared documents table.
  
  The screen maintained its own column set that was strictly weaker than the shared table: it never
  fetched `documentType`, `description`, `remarks`, `allocationNumber`, `missingInfoSuggestions` or
  `issuedDocumentInfo`, so none of the missing-data indicators worked; it rendered an inline thumbnail
  per row; it had no edit affordance and no way to reach the containing charge; and its image modal was
  unreachable dead code.
  
  - Added `DocumentActionsMenu`, a per-row dropdown modelled on `ChargeActionsMenu`: edit the document,
    view its image, open its file and — opt-in per host — open or copy a link to its charge. It
    replaces the stacked `edit` column for every consumer of the shared table, and the close / issue
    actions for OPEN issued documents move into it unchanged.
  - Extracted the duplicated image preview into `DocumentImageDrawer`, reused by the files cell, the
    edit-document form and the new menu. `CloseDocumentButton` gained optional controlled
    `open`/`setOpen` props so a menu item can drive it.
  - Split the shared table into a `useDocumentsTable` hook (fragment unmasking, `@defer` merging, row
    callbacks, table instance) and the presentational `DocumentsDataTable`, so a screen can host its
    own pagination and column-visibility controls while still rendering the shared rows.
    `DocumentsTable` keeps its API; the unused `limited` prop became `columnIds`.
  - The screen now selects `TableDocumentsRowFields` and drops its bespoke columns, including the
    nested related-transactions table (superseded by "Open Charge") and the dead image modal. The
    upload and edit modals moved out of the fetching branch so a refetch no longer unmounts them.
  - Exposed the filters the server already supported: document type, invalid documents
    (`missingInfo`), missing counterparty and free text. Blank free text is dropped on submit, and the
    flag switches are controlled so "Clear" resets them.

- [#3937](https://github.com/Urigo/accounter-fullstack/pull/3937) [`5232f8e`](https://github.com/Urigo/accounter-fullstack/commit/5232f8e1620b6ae09fb0763b2810cf147305577e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop the documents table (reused under the charge extended-info panel) from "blinking" when a
  document is updated. The document row fields are fetched under a `@defer` fragment, so on a refetch
  each document streams back id-first and its other fields (amount, vat, …) arrive in later patches —
  which briefly rendered the rows with empty cells before the data refilled. The table now merges each
  incoming document's present fields over the version currently shown (matched by id), so every cell
  keeps its current value until the real data replaces it, and bails out of re-rendering when nothing
  changed.

- [#4534](https://github.com/Urigo/accounter-fullstack/pull/4534) [`c60f59a`](https://github.com/Urigo/accounter-fullstack/commit/c60f59a621f3ab39304a20ddd36778d91d5243e7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report toolbar now shows approval progress for the report's counted leaves, e.g.
  "124 / 150 approved · 6 pending", next to the baseline picker when a template is loaded.

- [#4534](https://github.com/Urigo/accounter-fullstack/pull/4534) [`c60f59a`](https://github.com/Urigo/accounter-fullstack/commit/c60f59a621f3ab39304a20ddd36778d91d5243e7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report approvals: final verification and cleanup. Types that were exported but used only
  inside their own module are now module-private: `IncomingLeafApproval` and `StampApprovalsParams`
  in the server's approval stamping helper, `ApprovalSnapshotLike` in the client's approval utils,
  and `BaselineScope` in the client's baseline utils. Behaviour is unchanged.

- [#4527](https://github.com/Urigo/accounter-fullstack/pull/4527) [`374a028`](https://github.com/Urigo/accounter-fullstack/commit/374a028a69237cdf3e7ee0dc0131440e2b99bd1e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report: a branch's accountant status is now a dropdown too. Choosing a status stages it for
  every visible financial-entity leaf in the branch's subtree, nested branches included; hidden leaves
  are skipped. Branch statuses are disabled under the same rules as leaf statuses.

- [#4523](https://github.com/Urigo/accounter-fullstack/pull/4523) [`fd1c8bb`](https://github.com/Urigo/accounter-fullstack/commit/fd1c8bb51e0b326c4758e3f7ffb7ff3884b18a5a) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The dynamic report's default diff baseline is now the newest snapshot saved for the period and owner
  on screen, not simply the newest snapshot. `DynamicReportSnapshotMeta` exposes `scopeOwnerId` so the
  client can make that match, and the baseline picker's "Last save" label marks the chosen snapshot
  instead of the first item in the list. When no snapshot matches, the newest one is still used and
  the diff stays suspended, as before.

- [#4534](https://github.com/Urigo/accounter-fullstack/pull/4534) [`c60f59a`](https://github.com/Urigo/accounter-fullstack/commit/c60f59a621f3ab39304a20ddd36778d91d5243e7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The dynamic report CSV export now has a Status column: each leaf row carries its effective approval
  status and each branch row its derived status (empty when the branch has no counted leaves). The
  CSV row building moved into a tested `buildReportCsv` util; the other columns are unchanged.

- [#4527](https://github.com/Urigo/accounter-fullstack/pull/4527) [`374a028`](https://github.com/Urigo/accounter-fullstack/commit/374a028a69237cdf3e7ee0dc0131440e2b99bd1e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report: changing the period, owner or pinned baseline while review statuses are staged now asks the user to confirm discarding them. Confirming clears the staged statuses and applies the change; cancelling leaves everything as it was. Staged structural edits are kept either way.

- [#4577](https://github.com/Urigo/accounter-fullstack/pull/4577) [`ecad0e3`](https://github.com/Urigo/accounter-fullstack/commit/ecad0e3be18c2661dcef5f40b6d0bf16e2fa68f0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Prepare the dynamic report for more per-row layers, with no user-visible change: a generic `rollup`
  helper now backs the sum and approval-count walks, tree rows take one `RowAnnotations` object and
  render a shared `RowTrailing` end, the baseline/diff and approval logic moved into `useBaselineDiff`
  and `useApprovalLayer`, and the Needs review overlay is a composable `RowVisibility`. Also fixes a
  sort-code branch being duplicated under one id when dragged between the bank and the report while
  the other tree already held it: it now merges into the existing branch.

- [#4534](https://github.com/Urigo/accounter-fullstack/pull/4534) [`c60f59a`](https://github.com/Urigo/accounter-fullstack/commit/c60f59a621f3ab39304a20ddd36778d91d5243e7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report: add a "Needs review" toolbar switch, persisted as `?review=1`, that filters the
  report tree to non-approved leaves and their ancestors, force-expanded on screen. Branch sums stay
  unfiltered, and the template's saved expansion state is never changed by the filter.

- [#4527](https://github.com/Urigo/accounter-fullstack/pull/4527) [`374a028`](https://github.com/Urigo/accounter-fullstack/commit/374a028a69237cdf3e7ee0dc0131440e2b99bd1e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report: Resave and Save review now send every counted leaf's status, so staged
  approval changes are saved and stamped by the server. The staged changes clear once the save
  succeeds and stay staged if it fails. Save as new and Duplicate still send no statuses. While an
  older baseline is pinned, the save takes its statuses from the newest save rather than from the
  older one on screen.

- [#4527](https://github.com/Urigo/accounter-fullstack/pull/4527) [`374a028`](https://github.com/Urigo/accounter-fullstack/commit/374a028a69237cdf3e7ee0dc0131440e2b99bd1e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - The dynamic report tree now shows each report row's accountant status. A leaf shows the status
  stored in the comparable baseline snapshot, with who set it and when; a stored approval whose ledger
  records have changed since reads as pending. A branch shows the worst status of its visible leaves,
  with the counts in its tooltip. Bank rows and removed (ghost) rows show no status.

- [#4522](https://github.com/Urigo/accounter-fullstack/pull/4522) [`38ca5fb`](https://github.com/Urigo/accounter-fullstack/commit/38ca5fb828fb2e50285b4bb0dcce4610a36e7a0b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report leaves now carry the entity's ledger fingerprint (runtime-only, never saved in the
  template), and the baseline diff gains a `records` change kind: a leaf whose ledger records changed
  while its total stayed the same is marked "edited" with the tooltip "Ledger records changed — total
  unchanged". Legacy snapshots without fingerprints show no such marker. Effect 2's value patch is
  extracted into a tested `patchLeafValues` helper that also refreshes fingerprints.

- [#4527](https://github.com/Urigo/accounter-fullstack/pull/4527) [`374a028`](https://github.com/Urigo/accounter-fullstack/commit/374a028a69237cdf3e7ee0dc0131440e2b99bd1e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report: a "Save review" action replaces the locked-only "Capture baseline" menu item. It
  writes a snapshot only (with the staged accountant statuses) and never touches the template row, so
  it is available on locked templates and, whenever staged statuses are the only unsaved change, on
  unlocked templates too — both in the template menu and as a primary button next to the "Unsaved
  changes" indicator. Resave still saves structure and statuses together.

- [#4521](https://github.com/Urigo/accounter-fullstack/pull/4521) [`cf8efc3`](https://github.com/Urigo/accounter-fullstack/commit/cf8efc30d3ddf3de3ff9ebec4bfd0545ef8176c5) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report snapshots now store a ledger fingerprint next to every value they store: one per
  entity with ledger activity in the period, whether or not that entity is placed in the report.
  `DynamicReportSnapshotValueInput` now requires a `fingerprint`, which the client copies from each
  business sum's `ledgerFingerprint`; this is a breaking input change, and this client is its only
  caller. `DynamicReportSnapshotValue.fingerprint` returns the stored value, or null for snapshots
  saved before fingerprints existed.

- [#4527](https://github.com/Urigo/accounter-fullstack/pull/4527) [`374a028`](https://github.com/Urigo/accounter-fullstack/commit/374a028a69237cdf3e7ee0dc0131440e2b99bd1e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Dynamic report: leaf accountant statuses in the report tree can now be changed. A change is staged
  as an unsaved edit: it updates the leaf and its branches' derived statuses, marks the report as
  having unsaved changes, and is asked about when switching template. Toggles are disabled, with a
  tooltip saying why, when no saved template is loaded, while an older baseline is pinned, and while
  the report data loads. Staged statuses are cleared on template switch and after Save as new, and
  are saved by Resave and Save review.

- [#4380](https://github.com/Urigo/accounter-fullstack/pull/4380) [`475a456`](https://github.com/Urigo/accounter-fullstack/commit/475a45617e6fcaaa8ac898f8ded20879802ea6a2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Make the counterparty field in the edit-transaction form searchable, and offer businesses rather
  than all financial entities.
  
  The field was a plain `Select`, so picking a counterparty meant scrolling the entire list (its
  placeholder literally read "Scroll to see all options"). It now uses the same `ComboBox` the other
  business pickers use — the creditor/debtor fields in the misc-expense form and the debtor/creditor
  fields in the document form — which has a filter input over the options.
  
  Its options now come from `useGetBusinesses` instead of `useGetFinancialEntities`, matching the
  transactions table's own counterparty cell. `allFinancialEntities` also returns tax categories,
  which are never a valid transaction counterparty, so they were only noise in the list.
  
  `ComboBox` resolves the portal container itself, so the explicit `usePortalContainer` wiring the
  `Select` needed to stay clickable inside `PopUpDrawer` is gone from this form.

- [#3896](https://github.com/Urigo/accounter-fullstack/pull/3896) [`36f8d49`](https://github.com/Urigo/accounter-fullstack/commit/36f8d49c1fff95afea466a23b33eba7c0db004a8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **GraphQL schema**: `ReportCommentarySubRecord` gains a `ledgerRecords: [LedgerRecord!]!` field,
    so the details are delegated to the client. This applies to both the Profit & Loss and Tax
    reports, which share these commentary types.
  - **Client**: `ReportSubCommentaryRow` gains a per-entity `ToggleExpansionButton` that expands into
    the existing `LedgerTable` component (no ledger diff view in this report).

- [#3924](https://github.com/Urigo/accounter-fullstack/pull/3924) [`54d27de`](https://github.com/Urigo/accounter-fullstack/commit/54d27ded68bed447769851bf490a16fc97e864cb) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix empty `generalContacts` handling for businesses. When inserting a business without any general
  contacts, an empty string was stored as the business email, which later parsed into `['']` (an
  invalid email) and triggered a validation error when editing the business. The insert modal now
  stores `undefined` instead of an empty string, and the edit form filters out empty entries when
  parsing the stored email.

- [#4003](https://github.com/Urigo/accounter-fullstack/pull/4003) [`b2010b7`](https://github.com/Urigo/accounter-fullstack/commit/b2010b78275bb38e882b91ad935acdc734db6a2e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix a spurious "Error fetching extended information for this charge" flash in the charge expansion
  panel. The rendered `charge` is committed to state in an effect one render after `fetching` flips to
  `false` and the fetched data arrives, so the error gate briefly saw `!fetching && !charge` as true.
  The error is now also gated on `incomingCharge` (the synchronous derivation of the fetched data),
  suppressing the flash during that one-render gap while still surfacing genuine "no data" errors.

- [#3925](https://github.com/Urigo/accounter-fullstack/pull/3925) [`547e405`](https://github.com/Urigo/accounter-fullstack/commit/547e40567b02e0e16a7f6d3cfdbf12fe5ae819b6) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix ComboBox search input being unclickable inside PopUpDrawer (e.g. the Creditor/Debtor selects in
  the Edit Document modal). The drawer's underlying Radix Dialog is always modal and traps focus, so
  the popover — portaled to `document.body` — could not be focused. PopUpDrawer now exposes its content
  element via a portal-container context, and ComboBox portals its popover into it when present while
  keeping the default `document.body` portaling everywhere else.

- [#4048](https://github.com/Urigo/accounter-fullstack/pull/4048) [`1755df4`](https://github.com/Urigo/accounter-fullstack/commit/1755df4dd5347272a16d69fd9f091ca95ca5be01) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix form inputs being unusable inside `PopUpDrawer` (e.g. the Edit Charge, Edit Transaction and Edit
  Document modals). The drawer's underlying Radix Dialog is always modal and traps focus, so overlays
  portaled to `document.body` could not be focused and clicking them was treated as an "outside"
  interaction that closed the drawer.
  
  Following the same portal-container approach already used by `ComboBox`, these inputs now portal
  their overlays into the drawer's content element when one is present (and keep the default
  `document.body` portaling everywhere else):
  
  - `MultiSelect` — the tags input's options list and search were unclickable and clicking outside the
    options closed the drawer (fixes [#4040](https://github.com/urigo/accounter-fullstack/issues/4040)); its overflow tooltip now portals into the layer too.
  - `DatePickerInput` — the calendar's day buttons could not be clicked and closed the drawer.
  - Currency inputs (`CurrencyCodeInput` / currency search) — the currency select and search popover.
  - The financial-entity / document-type `Select`s in the Edit Transaction and document field forms.
  
  The shared `Select` and `Tooltip` UI primitives now accept an optional `container` prop to enable
  this.

- [#4455](https://github.com/Urigo/accounter-fullstack/pull/4455) [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the tax categories table snapping back to page 1 immediately after clicking next page.
  
  TanStack resets the page index to `0` whenever a row model recomputes
  (`table_autoResetPageIndex`). With pagination controlled by the URL, that reset arrived as a second
  `onPaginationChange` right after the user's own, so the page flashed and reverted — and took the
  `page` query param with it. A fresh `data` identity from urql is enough to trigger it, so it fired on
  essentially every paging click. `autoResetPageIndex` is now off: the page index belongs to the URL,
  and the one reset worth having (on sort change) is explicit.

- [#4394](https://github.com/Urigo/accounter-fullstack/pull/4394) [`181500c`](https://github.com/Urigo/accounter-fullstack/commit/181500cf347787ed96c845abfe7c60840b585426) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Drop the duplicate transactions table from the charge's Foreign Securities accordion tab.
  
  Each security block rendered a "Bank transactions" table listing the charge transactions carrying
  that security's key — the same rows the charge's own Transactions accordion tab already shows, just
  without the editing affordances. The tab now shows only what is specific to it: the security's
  reference details and the matched "Portfolio activity" executions.
  
  `ForeignSecuritiesChargeInfo` no longer selects `securities.transactions`, so the charge query stops
  resolving those transactions as well. `ChargeSecurity.transactions` stays in the schema — the
  executions matcher still needs the underlying transaction ids server-side, and the field remains
  available to other API consumers.

- [#4434](https://github.com/Urigo/accounter-fullstack/pull/4434) [`5fa527f`](https://github.com/Urigo/accounter-fullstack/commit/5fa527f1ec0a956b70706a71e4e2c63b840d5f06) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Extract the shared mutation-hook boilerplate into a generic `useApiMutation`.
  
  Every GraphQL mutation hook in the client repeated the same body: a `toast.loading` while the
  mutation was in flight, `handleCommonErrors` on the response, a `toast.success` on the way out, and
  a `console.error` plus a long-lived `toast.error` in the catch — around 60 lines per hook, of which
  only the document, the notification texts and the returned field actually differed.
  
  `useApiMutation` owns that flow once. A hook now declares what varies and re-exposes the returned
  `execute` under its domain name, so components keep consuming a purpose-named hook:
  
  ```ts
  const { fetching, execute } = useApiMutation({
    document: AddTagDocument,
    notificationId: variables => `addTag-${variables.tagName}`,
    loadingMessage: 'Adding tag',
    errorMessage: variables => `Error adding new tag [${variables.tagName}]`,
    successToast: (_result, variables) => ({
      description: `"${variables.tagName}" tag was successfully added`,
    }),
  });
  ```
  
  Beyond those, it takes `commonErrorPath` (the `handleCommonErrors` discriminator, which also
  excludes `CommonError` from the type handed on), `select` to shape what `execute` resolves to —
  throwing from it rejects a response the server reported as unsuccessful — `onSuccess` for side
  effects such as refreshing a cache, and `successToast: false` / `errorToast` / `errorDescription`
  for the flows that notify differently. Each message is either a constant or derived from the
  variables, and the success toast may also be derived from the result. `execute` is referentially
  stable, so it can go straight into a dependency array even though the options object and its
  callbacks are re-created on every render.
  
  All 95 single-document mutation hooks now use it. `useCronJobs` (three chained mutations in one
  flow) and `useGenerateFinancialCharge` (a switch over six documents) keep their own bodies — neither
  is the one-document shape the hook abstracts.
  
  Behaviour is preserved per hook, down to the notification texts, toast ids and durations, with these
  deliberate exceptions:
  
  - `useLedgerLock` reported "Payroll file added" on success. Locking the ledger has nothing to do with
    payroll — a copy/paste message that predates this change — so it now says "Ledger records were
    locked".
  - `useFetchDeelDocuments` no longer dismisses its own error toast. The `toast.dismiss` there only ran
    when `handleCommonErrors` had just raised an error toast under the same id, so the error was wiped
    before it could be read. It was unreachable on success because `fetchDeelDocuments` is a non-null
    list, so even an empty result is truthy.
  - `useIssueMonthlyDocuments` no longer overwrites the server's own message. When
    `handleCommonErrors` reported a specific failure, the hook used to immediately replace that toast,
    under the same id, with the generic "Error issuing monthly documents".
  - `useInsertSalaryRecord` validates its input before raising the loading toast rather than after, so
    a rejected input no longer flashes a spinner first.
  - The two batch-upload hooks declare the document type they actually resolve to instead of casting it
    to the mutation's raw union, and report their per-file failures after the success toast rather than
    before — sonner stacks newest first, so the failure notice belongs on top.
  - Two hooks widened a `void` return to the value they already had in hand:
    `useCreditShareholdersBusinessTripTnS` to `number | void` (the count it reports in its own toast)
    and `useAssignChargeToDeposit` to `string | void` (the deposit id). No caller reads either.
  - Failures now log the caught error as its own `console.error` argument instead of interpolating it
    into the message, so the stack survives.

- [#4476](https://github.com/Urigo/accounter-fullstack/pull/4476) [`9441a50`](https://github.com/Urigo/accounter-fullstack/commit/9441a502c122c6b8cfd4c3563a51a8f183eae3c8) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `Table`, `Paper`, `Text` and `Mark` in the business ledger and the shared
  `AccounterTable` with `ui/table`, `ui/card` and Tailwind.

- [#4467](https://github.com/Urigo/accounter-fullstack/pull/4467) [`95a88a5`](https://github.com/Urigo/accounter-fullstack/commit/95a88a5ca3c1d3f0ecf5d5662baed90a3a0a3306) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `Table`, `Paper`, `Text` and `Progress` across the reports screens with
  `ui/table`, `ui/card`, Tailwind and a new `ui/segmented-progress` component. `reports/` no longer
  imports Mantine.

- [#4569](https://github.com/Urigo/accounter-fullstack/pull/4569) [`40544fa`](https://github.com/Urigo/accounter-fullstack/commit/40544face55652618b4a0277ff953212018ecca0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Issue-document payment form: the Payment Type select no longer overflows onto the Amount input

- [#4474](https://github.com/Urigo/accounter-fullstack/pull/4474) [`64e8d35`](https://github.com/Urigo/accounter-fullstack/commit/64e8d3538db4e9eea23d50ef1bde87fd78f10f30) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `Loader`, `FileInput`, `Image`, `Input` and `Modal` across `common/forms/` and
  `common/modals/` with the Accounter abacus loaders, native file inputs, `ui/input` and `PopUpModal`.

- [#4565](https://github.com/Urigo/accounter-fullstack/pull/4565) [`1a1cea4`](https://github.com/Urigo/accounter-fullstack/commit/1a1cea47e4ca4cbaae00e4b9473e094c4f6a3b92) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the Ledger Validation page crashing (`Cannot read properties of undefined (reading 'map')`)
  when a charge fails on the server mid-stream: a late deferred `metadata` patch could turn its
  `null` charge into a partial object, which is now filtered out instead of reaching the charges
  table.

- [#4410](https://github.com/Urigo/accounter-fullstack/pull/4410) [`f10493b`](https://github.com/Urigo/accounter-fullstack/commit/f10493b68204e243599aec6fc650e30e7a9d890d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's display primitives — `Text`, `Group`, `ThemeIcon`, `Mark`, `Progress` and the last
  `Loader` — with plain Tailwind and shadcn equivalents, clearing Mantine from six files.
  
  These have no state or behaviour, so each is a direct markup substitution rather than a component
  swap:
  
  - `Text` → `<div>` with `text-xs` / `text-sm`. Mantine v6's `Text` renders a `div`, not a `span`, so
    the replacement keeps it block-level — using a `span` would have run the tag name and its path
    together on one line in the tag cells.
  - `Group` → `flex items-center gap-4`.
  - `ThemeIcon radius="xl" size="xl"` → an `inline-flex size-11 … rounded-full` span. Mantine's `xl`
    size is 44px, which is `size-11`.
  - `Mark` → the native `<mark>` element with an explicit `bg-green-200` / `bg-red-200`.
  - `Progress` → `ui/progress.tsx`. Mantine's version renders its own `label`; the shadcn one does
    not, so the percentage is now a sibling `span`.
  
  Files cleared: `charges/cells/{tags,type}.tsx`, `charge-matches/cells/{tags,type}.tsx`,
  `business-ledger/business-ledger-single.tsx`, `charges-ledger-validation.tsx`. That makes
  `components/charge-matches` Mantine-free, so it joins the ESLint rule's `error` list.
  
  Mantine imports: 101 → 95, across 94 → 88 files.

- [#4405](https://github.com/Urigo/accounter-fullstack/pull/4405) [`b42ff67`](https://github.com/Urigo/accounter-fullstack/commit/b42ff67762e2cdf40d1acf6283ac1445499ac43d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `Indicator`, `Overlay`, `LoadingOverlay`, `SimpleGrid`, `Loader` and `Image` with
  local Tailwind primitives — the first component cluster of the Mantine removal.
  
  Two new primitives fill genuine gaps in shadcn's catalogue and live in `components/ui/` as
  first-class components rather than compatibility shims:
  
  - `ui/indicator.tsx` — the status dot used on table cells and filter buttons. Mantine's usage was
    near-identical at all 21 call sites (`inline`, `size`, `disabled`, `color`, `processing`), so the
    swap was mechanical. Mantine's `processing` ripple becomes `animate-pulse`; the `zIndex="auto"`
    plumbing every call site carried is dropped, as the new dot needs no stacking override.
  - `ui/overlay.tsx` — `Overlay` and `LoadingOverlay`, the scrim veiling a form while a mutation runs.
    Mantine's default appearance was a 60% white wash, matched here so this is not also a visual
    change. `LoadingOverlay`'s prop is now `blur` rather than `overlayBlur`.
  
  Four wrappers were reimplemented in Tailwind, so their consumers were untouched:
  
  - `common/simple-grid.tsx` — Mantine v6's `breakpoints` array is max-width based (desktop-first)
    while Tailwind's variants are min-width based, so the ladder is inverted rather than translated.
    Mantine's own thresholds are kept (≤600 → 1, 601–900 → 2, 901–980 → 3, >980 → `cols`) via
    arbitrary `min-[…]` variants, so this is not also a layout change. One deliberate difference:
    Mantine applied those breakpoints regardless of `cols`, so a `cols={1}` grid still rendered 3
    columns between 901px and 980px; each tier is now capped at `cols`. Column classes are spelled
    out per count because Tailwind only emits utilities it finds as literals. The three files that
    imported Mantine's `SimpleGrid` directly rather than through this wrapper now use it too, so
    Mantine's grid is gone entirely.
  - `common/loaders/loader.tsx` — Mantine's `variant="dots"` loader has no lucide equivalent, so
    `AccounterLoader` now uses the house `Spinner`. **This is a deliberate, visible change** to the
    full-page loading animation.
  - `common/icon.tsx` — Mantine `Image` becomes a plain `<img>`, and now carries an `alt`.
  - `common/divider.tsx` — deleted. `AccounterDivider` had no consumers anywhere.
  
  Also adds stories for both new primitives.
  
  Mantine imports: 124 → 102, across 117 → 95 files.

- [#4407](https://github.com/Urigo/accounter-fullstack/pull/4407) [`18906e6`](https://github.com/Urigo/accounter-fullstack/commit/18906e6fec4acef2f8c2f6bdf4a6f023aefbcb11) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `MonthPickerInput` and `YearPickerInput` with local Tailwind pickers, removing
  `@mantine/dates` entirely.
  
  Unlike the previous cluster, there was nothing to swap to: `ui/calendar.tsx` wraps react-day-picker,
  which selects **days** and has no month-only or year-only mode. So this adds the two grids:
  
  - `ui/period-picker.tsx` — `MonthPicker` (twelve months, year navigation) and `YearPicker` (a page of
    twelve years, page navigation), plus the `startOfMonth` / `startOfYear` normalisers.
  - `common/inputs/period-picker-input.tsx` — the input-and-popover shell both pickers share. It
    mirrors `date-picker-input.tsx`, including the `usePortalContainer` handling, without which the
    grid is unusable inside a `PopUpDrawer` (the popover would portal outside the drawer's focus
    scope). `common/inputs/{month,year}-picker-input.tsx` are thin wrappers over it.
  
  All three Mantine selection modes are carried over as a discriminated union on `type`: single,
  `multiple` (the reference-years filters) and `range` (the salaries filter). Values stay as `Date`
  rather than the `TimelessDateString` used by `DatePickerInput`, because every call site already
  thinks in `Date` — converting at the boundary would have rewritten a dozen unrelated handlers.
  
  Behavioural notes:
  
  - **Six `onChange` handlers were silently unsound and are now fixed.** They were typed
    `(date: Date) => void` and dereferenced `date.getFullYear()` immediately; Mantine's own typings
    admitted `null` when the field is cleared, so each was a latent crash. The new props type is
    `(value: Date | null) => void`, which surfaced all six at compile time — they now guard.
  - The field is **read-only**: a month or year is quicker to click than to type, and free text would
    need a separate parser per granularity. `DatePickerInput` remains typeable.
  - `popoverProps={{ withinPortal: true }}` is dropped from all 14 call sites — that was Mantine
    portal plumbing, and `usePortalContainer` handles it now. `numberOfColumns={2}` is dropped too:
    the month grid always shows one year.
  
  Date bounds are compared at each grid's own granularity: `YearPicker` collapses `minDate`/`maxDate`
  with `startOfYear`, `MonthPicker` with `startOfMonth`. Using month granularity for both would have
  disabled the year 2010 for a `minDate` of 15 June 2010, even though that year still contains
  selectable dates. Covered by `ui/__tests__/period-picker.test.tsx`.
  
  Mantine imports: 91 → 77, across 84 → 76 files. `@mantine/dates` is uninstalled; `@mantine/core`,
  `@mantine/dropzone` and `@mantine/carousel` remain.

- [#4414](https://github.com/Urigo/accounter-fullstack/pull/4414) [`34a4f76`](https://github.com/Urigo/accounter-fullstack/commit/34a4f7698297d9516ff98da2e5a725300588e4d0) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `NumberInput` with the local `common/inputs/number-input.tsx` across all 33 call
  sites, including the shared `CurrencyInput` and `ChargeSpreadInput`.
  
  `modify-document-fields.tsx` already used the local component, so this brings the rest in line. Two
  props were added to it for parity, since Mantine rendered both and the `common/forms` call sites
  depend on them: `label` (above the field) and `error` (below it, wired to `aria-describedby`). When
  neither is given the component renders exactly the markup it did before, so existing call sites that
  supply their own `FormLabel`/`FormMessage` are untouched.
  
  Prop translation:
  
  - `precision={n}` → `decimalScale={n}` **plus `fixedDecimalScale`**, since bare Mantine `precision`
    pads to a fixed number of decimals.
  - `precision={n}` + `removeTrailingZeros` → `decimalScale={n}` alone. `removeTrailingZeros` has no
    direct equivalent because it is exactly the absence of `fixedDecimalScale` — getting this backwards
    would have padded every currency field with trailing zeros.
  - `rightSection="%"` → `suffix="%"`. Every use was a unit string, which is what NumericFormat calls a
    suffix.
  - `hideControls` needed no change; the local component already had it.
  
  `common/inputs/currency-input.tsx` and `common/inputs/charge-spread-input.tsx` are now Mantine-free.
  The remaining touched files keep other Mantine imports (`Text`, `Select`, `Modal`, `Loader`) that
  belong to later clusters.
  
  `CurrencyInput` also stops aligning its two halves with a magic spacer. The currency select
  carried `mt-6`, sized to the height of Mantine's label inside the number field; swapping the field
  changed that height and left the amount input and the select on different baselines. The label and
  error now live on the `CurrencyInput` wrapper, so the two controls are direct flex siblings and line
  up by construction, whatever the label does.
  
  Mantine imports: 77 → 75, across 76 → 74 files.

- [#4408](https://github.com/Urigo/accounter-fullstack/pull/4408) [`f797868`](https://github.com/Urigo/accounter-fullstack/commit/f797868972a37ddbb8f35133aab85d3a6b7efe11) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `Modal` with the shadcn `Dialog` behind `PopUpModal`, migrating all twelve filter
  dialogs plus three screens that used Mantine's `Modal` directly.
  
  `common/modals/modal.tsx` now wraps `ui/dialog.tsx`. Because every `*-filters.tsx` screen goes
  through this wrapper, one file change moves all twelve; the three direct users
  (`charges/charge-actions-menu.tsx` with two dialogs, `common/modals/edit-tag-modal.tsx`,
  `common/merge-businesses/index.tsx`) now go through it too, which clears Mantine from those files
  entirely.
  
  Notes:
  
  - **Dismissal was the risk, and is preserved.** `withCloseButton` defaults to `false`, so most
    filter dialogs offer no visible close control and rely on Escape and outside-click — both of which
    Radix's `Dialog` provides. The prop maps onto `DialogContent`'s existing `showCloseButton`.
  - **Radix requires an accessible name.** No call site passes a title, and an unnamed dialog makes
    Radix warn at runtime, so the wrapper renders an `sr-only` header when no `title` is given.
  - `modalSize` is kept and translated from Mantine's size vocabulary to a max-width class
    (`xl` → `sm:max-w-3xl`, `auto`/`fit-content` → `sm:max-w-fit`). Three filter dialogs use `xl`.
  - The wrapper gains `children`, `onClick` and `description`. `children` was previously declared but
    never rendered — the three newly-migrated files pass children rather than `content`, and
    `charge-actions-menu.tsx` needs `onClick` to stop click-through to the row beneath.
  - Mantine's `centered` and `withinPortal` props are dropped: Radix dialogs are centred and portaled
    by default.
  
  `PopUpModal` takes its body as `children` only — the old wrapper declared both `content` and
  `children`, which were two names for the same slot (and `children` was never actually rendered). All
  thirteen call sites now pass children.
  
  **Nested dialogs restack correctly.** Radix's `DialogContent` sits at `z-1001` while Mantine v6's
  `Modal` defaults far below it, so any Mantine modal opened *from inside* a converted dialog rendered
  behind it. That affected the Depreciation dialog, whose `AddDepreciationRecord` child is a Mantine
  `Modal` — it is now a `PopUpModal` too, and nested Radix dialogs stack by portal order. The same
  applies to Mantine dropdowns portaled to the body: the four `withinPortal` `Select`s under
  `common/depreciation/` now pass `zIndex={1002}`, matching the fix already present in
  `charge-spread-input.tsx`.
  
  The dialog now carries `max-h-[90vh] overflow-y-auto`, matching the 17 other `DialogContent` sites
  that do — several filter forms are taller than the viewport, and Mantine's `Modal` scrolled its body
  by default. `merge-businesses` gains an explicit title so it is not announced as "Filters", and
  `edit-tag-modal`'s title is corrected from "Insert Business Trip" (a pre-existing mislabel) to
  "Edit Tag".
  
  Mantine imports: 101 → 97, across 94 → 90 files. The remaining `Modal` users all sit in
  `business-trip-report/buttons/` and `depreciation/`, which carry other Mantine imports too and
  belong to their own cluster.

- [#4419](https://github.com/Urigo/accounter-fullstack/pull/4419) [`e3a1559`](https://github.com/Urigo/accounter-fullstack/commit/e3a1559df0b2525fd28e530baeab0f2e06d87d64) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `Select` with the existing `ComboBox` across 20 call sites in 11 files.
  
  `ComboBox` already matched Mantine's shape — same `data` / `value` / `onChange` / `error` /
  `placeholder` / `disabled` — and is always searchable, so most of this is prop removal rather than
  translation. Three props were added to it for parity:
  
  - `label`, which Mantine's `Select` rendered itself.
  - `form`, to associate the trigger with a form element rendered outside it (the depreciation rows).
  - `required`, expressed as `aria-required` since the trigger is a `<button>`.
  
  Props dropped, with reasons:
  
  - `maxDropdownHeight` — `ComboBox`'s list sizes itself.
  - `searchable` — `ComboBox` always is.
  - **`withinPortal` and `zIndex={1002}`** — `ComboBox` portals through `usePortalContainer`, so the
    stacking workaround added when the depreciation dialog became a Radix dialog is no longer needed.
    Those were the last `zIndex` overrides in the client.
  - `error` at sites already inside a `FormControl`, where `FormMessage` renders the message and
    `ComboBox` would have duplicated it. The now-unused `fieldState` bindings went with it.
  
  Two call sites needed real changes rather than prop edits:
  
  - `charts/monthly-income-expense/chart-filter.tsx` passed a bare `Currency[]`; `ComboBox` takes
    `{ value, label }`. Its `defaultValue={Currency.Usd}` moved onto the `Controller`, since
    `ComboBox` is controlled and would otherwise have lost the default.
  - `common/forms/edit-charge.tsx` used `rightSection` to place an "insert business trip" modal beside
    the field. `ComboBox` has no such slot, so the modal is now a sibling in a flex row.
  
  `components/charts` is Mantine-free and joins the ESLint rule's `error` list.
  
  `ComboBox`'s standalone error message is also now wired up: the trigger carries `aria-invalid` and
  an `aria-describedby` pointing at the message, matching `NumberInput` and the period pickers. Inside
  `formPart` the surrounding `FormControl` already does this, which is why `error` is not passed there.
  
  `ComboBox`'s trigger is also realigned to match the Mantine `Select` it replaces: the selected
  value sits on the left and the chevron on the right, rather than both centred together.
  
  The trigger already asked for `justify-start`, but never got it. `Trigger` left `className` inside
  `...triggerProps`, spread *after* its own `className` — and both `PopoverTrigger` and
  `DrawerTrigger` pass a `className` down through `asChild`. The trigger's layout classes were
  therefore replaced on every render, and the Button fell back to its base `justify-center`.
  `className` is now destructured and merged with `cn()`, the value renders in a truncating span so a
  long option cannot push the chevron off the edge, and the layout is covered by tests.
  
  Mantine imports: 75 → 68, across 74 → 67 files.

- [#4171](https://github.com/Urigo/accounter-fullstack/pull/4171) [`e5ed85c`](https://github.com/Urigo/accounter-fullstack/commit/e5ed85c03eec9357519a03a7048b26cf2685979f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace the last remaining Mantine button-role components with shadcn equivalents. The charge
  actions menu and the business trip toggle menu now use a shadcn `DropdownMenu` with a ghost icon
  `Button` trigger instead of Mantine's `Menu` + `Burger`, matching the existing
  `ChargesBatchActionsMenu`. Deleting a charge from the menu now opens a controlled
  `ConfirmationModal` rather than wrapping the menu item in a dialog trigger. `ChargeLink` renders a
  router `Link` styled with `Button asChild variant="link"` in place of Mantine's `NavLink`, keeping
  proper link semantics for screen readers, middle-click and context menus.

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

- [#4003](https://github.com/Urigo/accounter-fullstack/pull/4003) [`b2010b7`](https://github.com/Urigo/accounter-fullstack/commit/b2010b78275bb38e882b91ad935acdc734db6a2e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add optional CSV export to the new charges table. When enabled, a download button on the All Charges
  and VAT report missing-info screens exports the currently loaded charges to CSV via a dedicated
  `ChargeForCsvExportFields` fragment and `convertChargesToCsv` serializer. The shared
  `DownloadCSVButton` now tracks a loading state, disables itself and shows a spinner while the export
  file is being prepared, so slow exports can no longer be re-triggered mid-download.

- [#4003](https://github.com/Urigo/accounter-fullstack/pull/4003) [`b2010b7`](https://github.com/Urigo/accounter-fullstack/commit/b2010b78275bb38e882b91ad935acdc734db6a2e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix whole-table "expand all" in the new charges table and load the expanded rows efficiently.
  
  - `new-charges-table.tsx`: the table now accepts an `isAllOpened` prop and drives tanstack-table's
    `expanded` state from it (`true` expands every row, `{}` collapses them). Previously the toolbar's
    expand-all button toggled local `isAllOpened` state that was never passed to the table, so nothing
    happened; per-charge expansion via the row button was unaffected.
  - New `charges-extended-info-loader.tsx`: a `BatchChargesExtendedInfoProvider` that, while expand-all
    is active, hydrates every expanded row's extended info with a single `chargesByIDs` query instead
    of one `FetchCharge` query per row (which was 100 queries for a full 100-row page). Its selection
    set mirrors `FetchCharge`, including the same deferred fragments, so a batched charge is
    interchangeable with a single-charge result.
  - `charge-extended-info.tsx`: consumes the batch loader when it's active (pausing its own per-charge
    query and delegating refetch-on-change to the batch); otherwise behaves exactly as before.
  - Wired `isAllOpened` through the all-charges, missing-info-charges and single-charge screens.

- [#4003](https://github.com/Urigo/accounter-fullstack/pull/4003) [`b2010b7`](https://github.com/Urigo/accounter-fullstack/commit/b2010b78275bb38e882b91ad935acdc734db6a2e) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Introduce a new TanStack-Table-based charges table (`NewChargesTable`) on the All Charges screen,
  rendering charge rows from a single `ChargeForChargesTableFields` fragment split into dedicated cell
  components (amount, counterparty, description, tags, tax category, VAT, business trip, more-info,
  type). The new table is mounted under the existing `LoadingOverlay` + stable `chargeNodes` gating so
  background refetches no longer blink the view.

- [#4477](https://github.com/Urigo/accounter-fullstack/pull/4477) [`595d36e`](https://github.com/Urigo/accounter-fullstack/commit/595d36eb2d69fb421f93f23329540ceb01e42896) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace the last of Mantine's components outside the root layout: `Carousel` (on a new
  `ui/carousel` built on embla), `Dropzone` (native drag-and-drop), `Drawer` (`PopUpDrawer`),
  `Checkbox`, `Card`, `Table`, `Loader`, `Badge` and `Image`.

- [#4435](https://github.com/Urigo/accounter-fullstack/pull/4435) [`a021961`](https://github.com/Urigo/accounter-fullstack/commit/a021961e0b2baa62b36a5e9bf6aca9d7dfeff08b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `Modal`, `Select`, `MultiSelect`, `Loader`, `Grid` and `Text` in the business
  trip report's "add expense" dialogs with `PopUpModal`, `ComboBox`, `NegatableMultiSelect` and
  `LoadingOverlay`.
  
  `ComboBox` now accepts the `ref` and `onBlur` that react-hook-form supplies, restoring touched
  state, `onBlur`-mode validation and error focus for all of its call sites.

- [#4445](https://github.com/Urigo/accounter-fullstack/pull/4445) [`f36bfe9`](https://github.com/Urigo/accounter-fullstack/commit/f36bfe9addeae5e4f123176bb1ea25bb8ca6aefc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `Table`, `Paper`, `Popover`, `Grid`, `List` and `Text` in the business trip
  report's tables with `ui/table`, `ui/card`, `Tooltip` and Tailwind. The subtree no longer imports
  Mantine at all.
  
  `common/tooltip.tsx` now accepts a `ReactNode` for `content` as its type always claimed — React's
  RDFa `content?: string` attribute was narrowing it to strings.

- [#4497](https://github.com/Urigo/accounter-fullstack/pull/4497) [`8d6b65f`](https://github.com/Urigo/accounter-fullstack/commit/8d6b65f8a98f935254dc4c01a39468a61fecd540) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix tables silently truncating to 10 rows, including the VAT report's expenses section
  
  The shared TanStack Table v9 feature set registered a paginated row model for every table, so
  `getRowModel()` returned only TanStack's default page of 10 rows. Tables that never configured
  `initialState.pagination` were capped at ten, and the nine that render no pagination control gave no
  way to reach the rest — the VAT monthly report's expenses and income sections, the similar-charges
  and similar-transactions modals (where the header "select all" checkbox therefore approved only ten
  records), a charge's documents list, charge matches, bank deposits, recent business documents and
  the dynamic-report template manager.
  
  Pagination is now opt-in. `tableFeaturesConfig` registers no paginated row model, so it renders every
  row; tables that page through their rows use the new `paginatedTableFeaturesConfig` alongside a
  pagination control. The all-documents screen, which already had a pagination bar, now opens at a
  deliberate 100 rows per page instead of an accidental 10.

- [#4423](https://github.com/Urigo/accounter-fullstack/pull/4423) [`9ff43b2`](https://github.com/Urigo/accounter-fullstack/commit/9ff43b22aced3631119ee2d1e1af514412353c59) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the `NegatableMultiSelect` option list being unscrollable: its popover is now modal, so a
  list longer than its 300px cap can be scrolled inside a dialog instead of only searched.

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

- [#4477](https://github.com/Urigo/accounter-fullstack/pull/4477) [`595d36e`](https://github.com/Urigo/accounter-fullstack/commit/595d36eb2d69fb421f93f23329540ceb01e42896) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Move the four loading states that were still on lucide's `Spinner` onto the Accounter abacus
  loaders, so every page-, dialog- and panel-level loader in the client matches the convention.
  
  Each one moves to the shape that fits its slot. The charge extended-info panel is a full-width
  placeholder where a stack of accordions is about to appear, so it takes `AccounterBarSpinner`; the
  tags route and the tag dialog both centre their loader above a "Loading tags..." line in a roughly
  square hole, so they take `AccounterSpinner`. The overlay veiling the add-depreciation-record form
  was an `Overlay` with a spinner hand-placed inside it — exactly what `LoadingOverlay` already is, so
  it now uses that instead.
  
  Inline spinners inside buttons, next to file inputs and in table cells are unchanged: the abacus is
  unreadable below ~40px, and lucide's `Spinner` stays the right tool there.

- [#4423](https://github.com/Urigo/accounter-fullstack/pull/4423) [`9ff43b2`](https://github.com/Urigo/accounter-fullstack/commit/9ff43b22aced3631119ee2d1e1af514412353c59) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `MultiSelect` in the business-ledger, salaries, trial-balance and documents
  filter dialogs with the existing `NegatableMultiSelect`, used in its default non-negatable mode.

- [#4395](https://github.com/Urigo/accounter-fullstack/pull/4395) [`10e9307`](https://github.com/Urigo/accounter-fullstack/commit/10e930763bf06f66a43ba4297d6d68cf5002c7d7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Align the securities date formatting with the rest of the app.
  
  `formatSecurityDate` rendered through `toLocaleDateString()` with no locale, which follows the
  browser's, so every securities date read as `m/d/yy` for anyone running en-US instead of the
  `dd/MM/yyyy` used everywhere else. That one helper feeds the Portfolio activity table's trade and
  value dates (both inside a charge and on a security's own business page), the `Last execution` and
  `History since` columns of the securities screen, and the "added up since … last one …" line of the
  business security section. The reference-data `as of` line in a charge's securities panel had the
  same call written out inline, and now goes through the same helper.
  
  Trade, value and settlement dates — like `historyStartDate` and `lastExecutionDate` — are
  `TimelessDate`s, a calendar day with no time of day. `new Date('2024-01-15')` would resolve one to
  UTC midnight and render it as the previous day anywhere west of Greenwich, so those digits are
  reordered as text and only real timestamps (the reference data's `asOfDate`) are parsed into a
  `Date`.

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

- [#4269](https://github.com/Urigo/accounter-fullstack/pull/4269) [`b07ac17`](https://github.com/Urigo/accounter-fullstack/commit/b07ac17737323d7c3db4fbb874aeebc5eaa5daff) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop padding securities quantities and prices to four decimals.
  
  The bank reports quantities and trade prices with four decimal places, but almost all of them are
  trailing zeros — a holding of 100 shares read as `100.0000`. The securities screen, the security
  section on a business page, and the Portfolio activity table inside a charge now render these
  through a single `formatSecurityDecimal` helper that keeps up to four fraction digits without a
  minimum, so `100.0000` shows as `100` and `12.5000` as `12.5` while genuinely fractional ETF and
  mutual-fund values keep every digit they need. Replaces the fixed-precision `formatSecurityNumber`,
  which had no other callers left.

- [#4166](https://github.com/Urigo/accounter-fullstack/pull/4166) [`0948f09`](https://github.com/Urigo/accounter-fullstack/commit/0948f09be16203c03e0b14eb13b83feae1b5e55d) Thanks [@Urigo](https://github.com/Urigo)! - The All Charges screen scrolled sideways: the table forced itself to `max-w-fit` with
  `whitespace-nowrap` on every cell, so it grew to its content width and stretched the page. Expanding
  a charge made it worse — the nested section tables (transactions, documents, ledger) propagated
  their intrinsic width up through the expansion cell

- [#4328](https://github.com/Urigo/accounter-fullstack/pull/4328) [`4698ff7`](https://github.com/Urigo/accounter-fullstack/commit/4698ff7ec8ea6f3cf49d3d9551b390818c34a620) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Refresh every charge a batch update touched, not just the one that was acted on.
  
  Approving suggestions in the similar-charges dialog applies one charge's tags or description to a
  whole set of other charges. The charge the user acted on refreshed correctly — its cell calls the
  row's `onChange` as soon as the mutation lands — but the other approved charges did not, so any of
  them that were rows in the same table kept showing their pre-approval tags and description until the
  page was reloaded.
  
  Nothing could refresh them: a row's refetch is reachable only through its own `row.original.onChange`
  or through the rows currently selected in the table, and the dialog has charge ids, not rows. The
  charges table now carries a charge-id → refresh registry that each row publishes into, and
  `useBatchUpdateCharges` refreshes whichever of the charges the server reports as updated are on
  screen. Ids that aren't rendered are skipped, so callers don't need to know what the table is
  showing, and the hook is a no-op outside one.
  
  This also covers the by-business variant of the dialog, and closes the standing TODO on
  `useBatchUpdateCharges` about updating local data after a change.
  
  One limitation: the registry is per table, so a screen rendering two charges tables refreshes rows
  in the table the dialog was opened from, not the other one.

- [#4475](https://github.com/Urigo/accounter-fullstack/pull/4475) [`fcb2f89`](https://github.com/Urigo/accounter-fullstack/commit/fcb2f89427715b6234e9f9c5fd2695186c4df78b) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `Paper`, `List`, `Text`, `Box`, `Collapse`, `Loader`, `Badge`, `Card`, `Grid` and
  `Group` in the charges screens with `ui/card`, `ui/badge`, `ui/collapsible`, the house spinner and
  Tailwind. Adds `animate-collapsible-down`/`-up` utilities for the collapse animation.

- [#3927](https://github.com/Urigo/accounter-fullstack/pull/3927) [`485dae7`](https://github.com/Urigo/accounter-fullstack/commit/485dae7f363133e7c794bb2a6ae50fe50fef2b9f) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Migrate the tax category sort code selector from Mantine to a reusable shadcn-based
  `SortCodeSelect`. Each option now shows both the sort code key and its name (e.g. `100 - Cash`), and
  the selector is extracted into a general component (`components/common/inputs/sort-code-select.tsx`)
  so it can be reused across forms — it is now also used in the business configurations section.

- [#3923](https://github.com/Urigo/accounter-fullstack/pull/3923) [`9ee7ab8`](https://github.com/Urigo/accounter-fullstack/commit/9ee7ab89299fe08b12a5ac639dc84dfd25a390c7) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Improve `MultiSelect` readability for large selections (closes [#3891](https://github.com/urigo/accounter-fullstack/issues/3891)). The
  collapsed "+N more" badge now shows the hidden selected labels in a tooltip on
  hover/focus, and the dropdown lists checked items at the top when opened (order
  is snapshotted on open so it does not reshuffle while toggling).

- [#4168](https://github.com/Urigo/accounter-fullstack/pull/4168) [`da1560d`](https://github.com/Urigo/accounter-fullstack/commit/da1560d34692138828f5f6dbf89dac41947949fc) Thanks [@Urigo](https://github.com/Urigo)! - Set up Storybook 10 (react-vite) for the client package, with initial stories for the Button UI
  component and the All Charges screen. Stories are wrapped in the app's urql provider pointing at
  `localhost:4000/graphql`, so GraphQL-backed components work against the mock server or a real
  backend. Run it with `yarn workspace @accounter/client storybook`.

- [#3827](https://github.com/Urigo/accounter-fullstack/pull/3827) [`6aad15e`](https://github.com/Urigo/accounter-fullstack/commit/6aad15e71959061590c91cfd9793b41147cb7640) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Refactored the `/businesses` screen to use a robust `@tanstack/react-table` implementation, replacing the previous card list view. This upgrade introduces advanced data management capabilities including grouping, lazy-loading, sorting, client-side filtering, and batch operations.
  
  - **Data Table Migration**: Replaced the `BusinessHeader` card list with a comprehensive data table featuring grouped columns: Core, Main, Categorization, Extension tags, and Suggestion defaults. Added a "Columns" dropdown to toggle column visibility.
  - **Row Selection & Batch Actions**: Implemented row selection to enable merging businesses and a new batch update dialog for bulk-editing shared fields (country, city, zip, sort/IRS codes, tax category, and suggestion descriptions).
  - **Lazy-Loaded Usage Tracking**: Introduced a "Usage" column group tracking transactions, documents, expenses, and ledger records. To optimize performance, the `BusinessesUsage` query is lazy-loaded and only un-pauses when a usage column is rendered or the "unused only" filter is active.
  - **Advanced Filtering & Sorting**: Added sortable headers with custom null-safe comparators. Implemented robust client-side filtering, including toggles for client/admin/inactive flags, free-text code filters, and an "unused only" view.
  - **Guarded Deletion**: Added a per-row delete action that mirrors the server's hard-delete guard; the delete button remains strictly disabled unless the business is completely unused across all metrics.
  - **Architecture & Testing**: Extracted pure, dependency-free row mapping, usage merging, and filtering logic into a dedicated, unit-tested `business-rows.ts` module.

- [#4221](https://github.com/Urigo/accounter-fullstack/pull/4221) [`4b86ada`](https://github.com/Urigo/accounter-fullstack/commit/4b86ada0756f3d4bb594b54fb97e5526b027d108) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the crash ("Minified React error [#185](https://github.com/urigo/accounter-fullstack/issues/185) — Maximum update depth exceeded") that made the tax
  categories and sort codes screens unusable, and that the yearly ledger and all documents screens were
  one step away from hitting.
  
  Every screen that publishes a pagination bar into `FiltersContext` listed the `useTable` handle — and,
  on the tax categories and sort codes screens, `table.getPageOptions()` — in its footer effect's
  dependency array. TanStack Table v9's `useTable` memoizes on the options object literal passed at the
  call site, so it hands back a fresh object on every render, and `getPageOptions()` allocates a fresh
  array on every call. The effect therefore re-ran on every render, and because `setFiltersContext` is
  state owned by the dashboard layout, each run re-rendered the screen — an unbreakable loop.
  
  Those effects now depend on the pagination primitives the bar actually renders from (page index, page
  size, page count) rather than on the per-render handles.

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

- [#4455](https://github.com/Urigo/accounter-fullstack/pull/4455) [`9a977bb`](https://github.com/Urigo/accounter-fullstack/commit/9a977bb1aac8536a381dc2136a856146f8f5f463) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Tax categories screen: bullet the per-category businesses list, open a business in a new tab, and
  keep page, page size and sort order in the URL.
  
  The businesses list had no marker between entries, so a business whose name wrapped to a second line
  read as two businesses. Entries are now bulleted with outside markers, which indents a wrapped line
  under its own first line.
  
  Table state moves from `initialState` to controlled state backed by query params (`page`, `pageSize`,
  `sort`), so a shared link reproduces what the sender was looking at. Params arriving from a pasted
  link are validated: an unoffered page size or an unknown sort column falls back to the default rather
  than rendering a blank pagination select or an unsortable table, and a page past the end lands on the
  last real page.

- [#4566](https://github.com/Urigo/accounter-fullstack/pull/4566) [`5f6c535`](https://github.com/Urigo/accounter-fullstack/commit/5f6c535e6586540b76bc7666d58065738142cf57) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Fix the dynamic report's Template Manager dialog, whose templates table overflowed past the dialog's
  edge: the dialog now actually widens to `2xl` (the base dialog's `sm:max-w-lg` was overriding it),
  the table is kept inside it with horizontal scroll as a fallback, and a long template list scrolls
  within the dialog instead of running off-screen.

- [#4439](https://github.com/Urigo/accounter-fullstack/pull/4439) [`c515d1f`](https://github.com/Urigo/accounter-fullstack/commit/c515d1fb3ea5e8ce2da20160887543bdcd92c97d) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Replace Mantine's `Text`, `List`, `Card`, `Grid`, `Select` and `MultiSelect` in the business trip
  report's row components and header with Tailwind, `ui/card`, `ComboBox` and `NegatableMultiSelect`.

- [#3836](https://github.com/Urigo/accounter-fullstack/pull/3836) [`059b638`](https://github.com/Urigo/accounter-fullstack/commit/059b638702116701a5a0062a7ac3a58a28eeb004) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Extend `batch-update-dialog.tsx`:
    - **Tags** — a `MultiSelect` (via `useGetTags`), merged with the existing description into a
      single `suggestions` input.
    - **Flags** — `isActive`, `isReceiptEnough`, `isDocumentsOptional` (No docs required),
      `optionalVAT` (Is VAT optional) and `exemptDealer` as tri-state selects (**No change / Yes /
      No**). A flag is only sent when the user explicitly picks Yes/No, preserving the "only fields
      you fill in are applied" semantics of batch update.
    - `isFormEmpty` is now derived from the built mutation input so the new controls correctly
      enable/disable the Save button.

- [#3914](https://github.com/Urigo/accounter-fullstack/pull/3914) [`35a6c4d`](https://github.com/Urigo/accounter-fullstack/commit/35a6c4de58fbaea67d466b53403c232270328557) Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Schema updates**: Added `sortCode: Int` field to the `DynamicReportNodeData` GraphQL type and Zod validation schema
  - **GraphQL query**: Updated the dynamic report query to fetch the `sortCode` field from template data
  - **Tests**: Added comprehensive test coverage for parsing and validating sort-code-branch nodes with sortCode fields, plus a test verifying sortCode is read from template data (not derived from UUID IDs)

- [#4449](https://github.com/Urigo/accounter-fullstack/pull/4449) [`aace354`](https://github.com/Urigo/accounter-fullstack/commit/aace354a9d1e99be9c2bd4f73da381ab08f625fc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Make the client's GraphQL endpoint configurable via `GRAPHQL_URL`.
  
  `getUrqlClient` picked its endpoint from a `switch` over `import.meta.env.MODE` with three hardcoded
  URLs, so the only way to point the client somewhere else was to edit the source. That rules out
  preview deploys, branch environments, and running a local client against a non-local backend.
  
  `GRAPHQL_URL` now wins when set, and the per-`MODE` defaults are unchanged otherwise — an existing
  `.env` needs no edit.
  
  It follows the convention already in `vite.config.ts` rather than the more obvious one: env vars are
  declared **unprefixed** in `.env` and mapped into `import.meta.env.VITE_*` through `define`, the same
  way `AUTH0_DOMAIN` becomes `VITE_AUTH0_DOMAIN`. `.env.template` contains no `VITE_` entries at all.
  
  Two details worth keeping: the `define` uses `JSON.stringify(process.env.GRAPHQL_URL ?? '')`, because
  an unset var would otherwise inline the literal `undefined` into the bundle; and the client tests for
  a non-empty trimmed value rather than for the key being defined, because `define` substitutes an
  empty string rather than leaving the key absent.

- [#4447](https://github.com/Urigo/accounter-fullstack/pull/4447) [`8e0535d`](https://github.com/Urigo/accounter-fullstack/commit/8e0535d95847abd54de17868a6bd839e07977704) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Remove the unused `@tanstack/react-query` dependency and its provider.
  
  The package was a declared dependency and a `QueryClientProvider` was mounted at the root of the app,
  configured with `refetchOnWindowFocus: false` and `retry: 1` — but nothing ever used it. The only
  reference anywhere in the repo was the import in `router/layouts/root-layout.tsx` that created and
  mounted it; no file imports `useQuery`, `useMutation` or `useSuspenseQuery` from it. All GraphQL data
  fetching goes through urql.
  
  The provider, the `QueryClient` construction and the dependency are all removed. `UrqlProvider >
  UserProvider` nesting is otherwise unchanged.
  
  `@tanstack/react-table` is a different package and is untouched — it backs every table in the app.

- [#4442](https://github.com/Urigo/accounter-fullstack/pull/4442) [`4ffe162`](https://github.com/Urigo/accounter-fullstack/commit/4ffe16206626bc59c323be81425f05277f92bfe4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Adopt `useQueryErrorToast` across the remaining lookup hooks.
  
  Nine hooks still reported query failures from the hook body, so the toast fired on every render for
  as long as `error` was set and — with no toast id for sonner to recognise repeats by — stacked a new
  notification each time: `useGetTags`, `useGetTaxCategories`, `useGetFinancialEntities`,
  `useGetFinancialAccounts`, `useGetOpenContracts`, `useGetBusinessTrips`, `useGetSortCodes`,
  `useAllCountries` and `useGetAllClients`.
  
  Two more already used an effect and were correct; they are folded in so there is a single pattern,
  and gain the toast id: `useGetAdminBusinesses` and `useGetSecurityBusinesses`.
  
  No toast changes. Each hook's subject noun reproduces its original strings exactly — the conversion
  was applied by a script that parsed `Error fetching <subject>` and `Unable to fetch <subject>` out of
  each site and asserted the two agreed before rewriting, so a hook whose strings had drifted would
  have failed the run rather than being silently renamed. The console call now passes the error as a
  separate argument rather than interpolating it, which is the one deliberate difference.

- [#4447](https://github.com/Urigo/accounter-fullstack/pull/4447) [`8e0535d`](https://github.com/Urigo/accounter-fullstack/commit/8e0535d95847abd54de17868a6bd839e07977704) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Hoist the four in-render `dedupeFragments()` calls in the report screens.
  
  `tax-report`, `profit-and-loss-report`, `corporate-tax-ruling-compliance-report` and
  `vat-monthly-report/pcn-generator` each passed `dedupeFragments(XDocument)` straight into `useQuery`.
  `dedupeFragments` builds a new `DocumentNode` every call, so each render handed urql a fresh object
  that it had to re-print and re-hash before arriving at the same operation key it had last time — and
  the tax report's document is 126 lines.
  
  Each is now a module-scope constant, matching `vat-monthly-report/index.tsx`, which already did this
  and carries a comment explaining why.
  
  Behaviour is unchanged: the operation key was already stable, so no query re-keys or re-fires. This
  only stops the repeated work of deriving it.

- [#4446](https://github.com/Urigo/accounter-fullstack/pull/4446) [`6053673`](https://github.com/Urigo/accounter-fullstack/commit/6053673f5304df01413808972836161d910c3cf2) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Simplify how the charge, business and contracts screens read their route loader data.
  
  All three wrapped `useLoaderData()` in a `try/catch` with an
  `// eslint-disable-next-line react-hooks/rules-of-hooks`, guarding against being rendered outside a
  data router. None of them can be: each is only ever a lazy route element of `createBrowserRouter`,
  and none has a JSX call site anywhere in the app. The guard is now removed and the disable with it.
  
  `contracts.tsx` goes further. Its route declares no loader at all — only `chargeLoader` and
  `businessLoader` exist — so `loaderData` was always `undefined` there and every branch reading it was
  unreachable. The variable, its import and the `|| loaderData` / `!!loaderData` branches are deleted
  rather than rewritten.
  
  `charge.tsx` also drops a mount effect that re-executed a query already unpaused under the identical
  condition. Contrary to what the removal might suggest, this was not costing a second request: urql
  dedupes the re-execution against the still-in-flight operation, which a new test pins down by
  counting the operations a scripted `fetch` actually receives. The effect was redundant, not
  expensive, and the test now guards that the count stays at one.
  
  That test is written against `createMemoryRouter` rather than `MemoryRouter`, because
  `useLoaderData` throws outside a data router — which is also why the `try/catch` existed and why it
  is safe to remove only for components that are exclusively route elements.

- [#4444](https://github.com/Urigo/accounter-fullstack/pull/4444) [`a5bb723`](https://github.com/Urigo/accounter-fullstack/commit/a5bb7232b1fcdb392781e743a831935d188e4fc3) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Discard the urql client on logout.
  
  `useLogout` cleared `sessionStorage` and handed off to Auth0, but left the urql client untouched. The
  call that would have fixed it was commented out with a `// TODO: clear URQL cache`, and pointed at
  `urqlClient.resetStore?.()` — an Apollo method that urql does not implement, so uncommenting it would
  have silently done nothing.
  
  `useLogout` now calls `resetUrqlClientAndNotify()`, which drops the singleton and pushes a fresh
  client into the Provider. It runs *before* `logout()`, because that triggers a full-page redirect and
  anything queued behind it may never run.
  
  This has no visible effect today: the redirect tears down module state anyway, and the client holds
  no cache to leak. It stops being harmless the moment a cache exists — a normalized cache surviving a
  logout-then-login inside one page lifetime would serve the previous user's entities to the next one.
  Landing it before `@urql/exchange-graphcache` keeps that from ever being reachable.
  
  `resetUrqlClientAndNotify` is extracted from `setBusinessScope`, which already paired
  `resetUrqlClient()` with the `onClientReset` swap. Both callers need both halves, so they now share
  one function instead of each remembering to make the second call.

- [#4440](https://github.com/Urigo/accounter-fullstack/pull/4440) [`a319971`](https://github.com/Urigo/accounter-fullstack/commit/a3199715fedb6153305206f67292d3fca4ee2026) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Stop showing two error toasts for every failed mutation.
  
  Two independent layers reported the same failure. `handleUrqlError` runs globally as
  `mapExchange({ onResult })` on the urql client and toasted `"Operation Error"` with the raw GraphQL
  message, no toast id, for 5s. Every mutation hook in `src/hooks/` separately ran its result through
  `handleCommonErrors`, which toasts `"Error"` under a stable per-entity id, for 100s, with a close
  button. A failing mutation raised both.
  
  The hook layer's toast is the better one: it names the entity that failed, it is dismissible, and
  its id is the same one the preceding `toast.loading` used, so the loading toast is replaced in place
  instead of being stacked on. `handleUrqlError` now returns early for
  `result.operation?.kind === 'mutation'` and leaves mutation reporting to the hooks.
  
  Queries are unchanged — they have no hook-level equivalent, so the global handler is still their
  only error surface. Network errors are also unchanged for both kinds: that branch stays above the
  new guard, because a mutation that never reached the server is the one case the hook layer cannot
  describe (`handleCommonErrors` can only call it "Error occurred").
  
  Optional chaining is load-bearing: a result with no `operation` at all still toasts, which is what
  the existing `ONBOARDING_REQUIRED` suppression test depends on.

- [#4449](https://github.com/Urigo/accounter-fullstack/pull/4449) [`aace354`](https://github.com/Urigo/accounter-fullstack/commit/aace354a9d1e99be9c2bd4f73da381ab08f625fc) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add `retryExchange` for network failures, and the urql devtools exchange in development.
  
  A single network blip was fatal: the operation failed, a toast appeared, and nothing recovered short
  of the user navigating again. `retryExchange` now retries on `error.networkError` only — never on
  GraphQL errors, which are answers rather than failures and will not change on a second attempt.
  
  Mutations are never retried. That guard is explicit and load-bearing:
  `@urql/exchange-retry` does not exclude mutations on its own, and `retryIf`'s return value is the
  whole decision, so without `operation.kind !== 'mutation'` a write that failed mid-flight would be
  resubmitted. None of our mutations are idempotent.
  
  Placement matters more than it looks. `retryExchange` sits **after** `authExchange` and immediately
  before `fetchExchange`, so `authExchange` observes a single settled result rather than each attempt
  and a retry can never drive `didAuthError`/`refreshAuth`. Two tests pin the ordering and the
  `retryIf` predicate.
  
  `devtoolsExchange` is added first in the chain, behind `import.meta.env.DEV`, so the urql browser
  devtools finally attach during development. A production build was checked to confirm it is
  tree-shaken out.
  
  The chain also gains a comment marking where `cacheExchange` belongs — between the error handler and
  auth — for when normalized caching lands. Nothing occupies that slot today: passing an explicit
  `exchanges` array means urql installs no cache of its own.

- [#4438](https://github.com/Urigo/accounter-fullstack/pull/4438) [`cab1a98`](https://github.com/Urigo/accounter-fullstack/commit/cab1a989e9da557acec0eabc48daa7b3b45e5151) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Correct the Testing section of `packages/client/CLAUDE.md`.
  
  It claimed the package uses jsdom. The vitest `client` project sets `environment: 'happy-dom'`
  (`vitest.config.ts`), and happy-dom is the package's devDependency — jsdom is not installed at all.
  
  Also records two things that are easy to lose an afternoon to: the package has no
  `@testing-library`, so tests render by hand with `createRoot` + `act`; and `yarn generate` must run
  before `yarn test:client`, because `src/gql/` is git-ignored and 16 of the 46 test files fail to
  resolve their generated documents without it.
  
  Documentation only.

- [#4442](https://github.com/Urigo/accounter-fullstack/pull/4442) [`4ffe162`](https://github.com/Urigo/accounter-fullstack/commit/4ffe16206626bc59c323be81425f05277f92bfe4) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Add `useQueryErrorToast`, and stop `useGetBusinesses` from stacking error toasts.
  
  The `use-get-*` lookup hooks reported query failures from the hook body rather than an effect:
  
  ```ts
  if (error) {
    console.error(`Error fetching businesses: ${error}`);
    toast.error('Error', { description: 'Unable to fetch businesses' });
  }
  ```
  
  That runs on every render for as long as `error` is set, not once. With no toast `id`, sonner has no
  way to recognise the repeats, so each render stacked another notification — and React StrictMode
  double-invokes on top of that.
  
  `useQueryErrorToast(error, subject)` moves the report into a `useEffect` keyed on the error and adds
  a `fetch-<subject>` toast id, so a repeat replaces the existing toast instead of piling onto it. Both
  strings and the id derive from the one `subject` argument, so callers cannot drift into describing
  the same query two different ways.
  
  The console line also now passes the error as its own argument rather than interpolating it, so a
  `CombinedError` reaches devtools with its `graphQLErrors` and stack intact instead of being flattened
  into text. The toast the user sees is unchanged.
  
  Wired into `useGetBusinesses` here; the remaining lookup hooks follow in a separate change so this
  one stays reviewable.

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

- [#4287](https://github.com/Urigo/accounter-fullstack/pull/4287) [`a02a961`](https://github.com/Urigo/accounter-fullstack/commit/a02a96155715d03ca42bb4082c0dd9c1ff2e7a08) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Default the VAT monthly report to the previous month instead of the current one.
  
  The current month is still ongoing, so its VAT report is always incomplete — opening the screen on
  it meant every user's first action was stepping the month picker back one. The report now opens on
  the previous month.
  
  The default is shared through a new `getDefaultVatReportMonth` helper in the report's `utils.ts`,
  so the initial filter state, the filter modal's "Clear" reset and the month picker's fallback all
  resolve to the same month. An explicit month in the `vatMonthlyReportFilters` URL param still wins,
  so existing links keep pointing at the month they encode.

- [#4567](https://github.com/Urigo/accounter-fullstack/pull/4567) [`178871a`](https://github.com/Urigo/accounter-fullstack/commit/178871a5d6c78306057b5eb77fdf5e88176f16ae) Thanks [@gilgardosh](https://github.com/gilgardosh)! - VAT monthly report: the Expenses and Income detailed tables now fit the screen width — column
  headers and text cells wrap, and the tables use a more compact font, padding and invoice thumbnail

## 0.0.12

### Patch Changes

- [#3156](https://github.com/Urigo/accounter-fullstack/pull/3156)
  [`9719859`](https://github.com/Urigo/accounter-fullstack/commit/9719859e409c1f82a1ec1bf92b47d57581a206b0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@9.0.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.0.1) (from `9.0.0`, in
    `dependencies`)

- [#3234](https://github.com/Urigo/accounter-fullstack/pull/3234)
  [`7dd206b`](https://github.com/Urigo/accounter-fullstack/commit/7dd206b8d1706736bcca241f87c5e288c22b5809)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.72.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.72.1) (from
    `7.71.2`, in `dependencies`)

- [#3243](https://github.com/Urigo/accounter-fullstack/pull/3243)
  [`cf58692`](https://github.com/Urigo/accounter-fullstack/commit/cf5869226a4551e2cf5969cec0fec3e54c29d844)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.96.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.96.2)
    (from `5.94.5`, in `dependencies`)

- [#3277](https://github.com/Urigo/accounter-fullstack/pull/3277)
  [`a584921`](https://github.com/Urigo/accounter-fullstack/commit/a58492135ab1cac146b0a04885bc968b5c5579e8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv@17.4.1` ↗︎](https://www.npmjs.com/package/dotenv/v/17.4.1) (from
    `17.3.1`, in `dependencies`)

- [#3281](https://github.com/Urigo/accounter-fullstack/pull/3281)
  [`917f31e`](https://github.com/Urigo/accounter-fullstack/commit/917f31e956d267704f6d74fb7f3a22d366062135)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@8.28.2` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/8.28.2) (from `8.28.0`,
    in `dependencies`)

- [`623ed2b`](https://github.com/Urigo/accounter-fullstack/commit/623ed2b39788764e206241a9c3a628dfec25889e)
  Thanks [@renovate[bot]](https://github.com/renovate%5Bbot%5D)! - dependencies updates:
  - Updated dependency [`react@19.2.5` ↗︎](https://www.npmjs.com/package/react/v/19.2.5) (from
    `19.2.4`, in `dependencies`)
  - Updated dependency [`react-dom@19.2.5` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.5)
    (from `19.2.4`, in `dependencies`)

- [#3291](https://github.com/Urigo/accounter-fullstack/pull/3291)
  [`0f1a983`](https://github.com/Urigo/accounter-fullstack/commit/0f1a983134f14b01026daf17b604e5b20ea7e80d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@9.0.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.0.0) (from `7.3.9`, in
    `dependencies`)

- [`73a6623`](https://github.com/Urigo/accounter-fullstack/commit/73a6623d4a16370b289749ffd0ac54e915d46f01)
  Thanks [@renovate[bot]](https://github.com/renovate%5Bbot%5D)! - dependencies updates:
  - Updated dependency [`lucide-react@1.8.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.8.0)
    (from `1.7.0`, in `dependencies`)

- [`d57236c`](https://github.com/Urigo/accounter-fullstack/commit/d57236cb11c1b2901a09b0291a981e2c468ae980)
  Thanks [@renovate[bot]](https://github.com/renovate%5Bbot%5D)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.97.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.97.0)
    (from `5.96.2`, in `dependencies`)

- [`82f07c2`](https://github.com/Urigo/accounter-fullstack/commit/82f07c25cd88fbcef8d29ef3d32230cfce168caa)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`lucide-react@1.8.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.8.0)
    (from `1.7.0`, in `dependencies`)

- [`448d0fa`](https://github.com/Urigo/accounter-fullstack/commit/448d0fa5196f83d31aa45c75c179d6b55eacaf23)
  Thanks [@renovate[bot]](https://github.com/renovate%5Bbot%5D)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.98.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.98.0)
    (from `5.97.0`, in `dependencies`)

- [#3308](https://github.com/Urigo/accounter-fullstack/pull/3308)
  [`5b7796f`](https://github.com/Urigo/accounter-fullstack/commit/5b7796f02da1e2ac460e03c4f0a5d38334807787)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.99.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.99.0)
    (from `5.98.0`, in `dependencies`)

- [#3309](https://github.com/Urigo/accounter-fullstack/pull/3309)
  [`7b2c89c`](https://github.com/Urigo/accounter-fullstack/commit/7b2c89c6b655a4f8337d202aecefc688ec99af14)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv@17.4.2` ↗︎](https://www.npmjs.com/package/dotenv/v/17.4.2) (from
    `17.4.1`, in `dependencies`)

- [#3326](https://github.com/Urigo/accounter-fullstack/pull/3326)
  [`6aa1deb`](https://github.com/Urigo/accounter-fullstack/commit/6aa1deb6b74e02c41974172312663d3c12a959d1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`urql@5.0.2` ↗︎](https://www.npmjs.com/package/urql/v/5.0.2) (from `5.0.1`,
    in `dependencies`)

- [#3331](https://github.com/Urigo/accounter-fullstack/pull/3331)
  [`28718a0`](https://github.com/Urigo/accounter-fullstack/commit/28718a0a0985ebb2a12c6c6dce8301285d420858)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`dotenv@17.4.2` ↗︎](https://www.npmjs.com/package/dotenv/v/17.4.2) (from
    `17.4.1`, in `dependencies`)

- [#3333](https://github.com/Urigo/accounter-fullstack/pull/3333)
  [`a5e6d19`](https://github.com/Urigo/accounter-fullstack/commit/a5e6d19bf96173dde9097985a8df0065b9c3e499)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@auth0/auth0-react@2.16.2` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.16.2) (from
    `2.16.1`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.99.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.99.2)
    (from `5.99.0`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.14.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.14.1) (from
    `7.14.0`, in `dependencies`)

- [#3382](https://github.com/Urigo/accounter-fullstack/pull/3382)
  [`824dd0c`](https://github.com/Urigo/accounter-fullstack/commit/824dd0cad47c1bc8814428ce8c34db803fc5a153)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.73.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.73.1) (from
    `7.72.1`, in `dependencies`)

- [#3384](https://github.com/Urigo/accounter-fullstack/pull/3384)
  [`bc2920d`](https://github.com/Urigo/accounter-fullstack/commit/bc2920d07ce3071c37ad8d3e2d733c9d8414e626)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@atlaskit/pragmatic-drag-and-drop@1.8.1` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/1.8.1)
    (from `1.8.0`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.14.2` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.14.2) (from
    `7.14.1`, in `dependencies`)

- [#3385](https://github.com/Urigo/accounter-fullstack/pull/3385)
  [`ad314b8`](https://github.com/Urigo/accounter-fullstack/commit/ad314b85a198434e55aa302b09cb3581032e8b7e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@atlaskit/pragmatic-drag-and-drop@1.8.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/1.8.0)
    (to `dependencies`)
  - Added dependency
    [`@atlaskit/pragmatic-drag-and-drop-hitbox@1.1.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/1.1.0)
    (to `dependencies`)

- [#3387](https://github.com/Urigo/accounter-fullstack/pull/3387)
  [`46f9fc5`](https://github.com/Urigo/accounter-fullstack/commit/46f9fc5592590a765770592efab440a0374e9bde)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.73.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.73.1) (from
    `7.72.1`, in `dependencies`)

- [#3385](https://github.com/Urigo/accounter-fullstack/pull/3385)
  [`ad314b8`](https://github.com/Urigo/accounter-fullstack/commit/ad314b85a198434e55aa302b09cb3581032e8b7e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@atlaskit/pragmatic-drag-and-drop@1.8.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/1.8.0)
    (to `dependencies`)
  - Added dependency
    [`@atlaskit/pragmatic-drag-and-drop-hitbox@1.1.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/1.1.0)
    (to `dependencies`)

- [#3403](https://github.com/Urigo/accounter-fullstack/pull/3403)
  [`b1174ba`](https://github.com/Urigo/accounter-fullstack/commit/b1174ba5ec608a19d68dcfd5e0f60b702921280e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.100.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.100.5)
    (from `5.99.2`, in `dependencies`)

- [#3404](https://github.com/Urigo/accounter-fullstack/pull/3404)
  [`27d1f7f`](https://github.com/Urigo/accounter-fullstack/commit/27d1f7fef3dd227d1f706d5a77867a3dbd27e3a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@1.11.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.11.0) (from `1.8.0`, in
    `dependencies`)

- [#3407](https://github.com/Urigo/accounter-fullstack/pull/3407)
  [`531e680`](https://github.com/Urigo/accounter-fullstack/commit/531e680ada0e7ce564555874ab143a9ab8b204a7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.74.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.74.0) (from
    `7.73.1`, in `dependencies`)

- [#3423](https://github.com/Urigo/accounter-fullstack/pull/3423)
  [`4ca1251`](https://github.com/Urigo/accounter-fullstack/commit/4ca1251cef59fd23e1304bb8989be2d5f333a663)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@5.7.284` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.7.284)
    (from `5.6.205`, in `dependencies`)

- [#3432](https://github.com/Urigo/accounter-fullstack/pull/3432)
  [`0da7dac`](https://github.com/Urigo/accounter-fullstack/commit/0da7dac9b82b37685b58b02f19c32f06c4bfb636)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@1.12.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.12.0) (from `1.11.0`,
    in `dependencies`)

- [#3434](https://github.com/Urigo/accounter-fullstack/pull/3434)
  [`42e1646`](https://github.com/Urigo/accounter-fullstack/commit/42e1646407fd0c620d4558244770daeb920dc36c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.100.6` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.100.6)
    (from `5.100.5`, in `dependencies`)

- [#3435](https://github.com/Urigo/accounter-fullstack/pull/3435)
  [`16ea9db`](https://github.com/Urigo/accounter-fullstack/commit/16ea9db97e2fb10c50de00e744ea4647af7ebbe3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@1.14.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.14.0) (from `1.12.0`,
    in `dependencies`)

- [#3440](https://github.com/Urigo/accounter-fullstack/pull/3440)
  [`1ad8a10`](https://github.com/Urigo/accounter-fullstack/commit/1ad8a10f3dd92b38c04ccea15b90cc7f9dc43887)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.4.2` ↗︎](https://www.npmjs.com/package/zod/v/4.4.2) (from `4.3.6`, in
    `dependencies`)

- [#3452](https://github.com/Urigo/accounter-fullstack/pull/3452)
  [`32d4f4e`](https://github.com/Urigo/accounter-fullstack/commit/32d4f4e3adbdf17f47f58145eb62798f28c74a3c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.75.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.75.0) (from
    `7.74.0`, in `dependencies`)

- [#3454](https://github.com/Urigo/accounter-fullstack/pull/3454)
  [`0b654ef`](https://github.com/Urigo/accounter-fullstack/commit/0b654ef08495e1632ccc75942d6a1a3142924d9f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.100.9` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.100.9)
    (from `5.100.6`, in `dependencies`)
  - Updated dependency [`react@19.2.6` ↗︎](https://www.npmjs.com/package/react/v/19.2.6) (from
    `19.2.5`, in `dependencies`)
  - Updated dependency [`react-dom@19.2.6` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.6)
    (from `19.2.5`, in `dependencies`)
  - Updated dependency [`zod@4.4.3` ↗︎](https://www.npmjs.com/package/zod/v/4.4.3) (from `4.4.2`, in
    `dependencies`)
  - Updated dependency [`zustand@5.0.13` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.13) (from
    `5.0.12`, in `dependencies`)

- [#3470](https://github.com/Urigo/accounter-fullstack/pull/3470)
  [`dab4337`](https://github.com/Urigo/accounter-fullstack/commit/dab4337ea7597216fe2db795f368733ca2de0a7b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.15.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.15.0) (from
    `7.14.2`, in `dependencies`)

- [#3479](https://github.com/Urigo/accounter-fullstack/pull/3479)
  [`1bf66e2`](https://github.com/Urigo/accounter-fullstack/commit/1bf66e264e8ea2d3c1b75cab8097dc583205cf67)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.14.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.14.0) (from
    `16.13.2`, in `dependencies`)

- [#3483](https://github.com/Urigo/accounter-fullstack/pull/3483)
  [`8ecdc26`](https://github.com/Urigo/accounter-fullstack/commit/8ecdc26a8a49f5a5370e6d7d954420651487adaa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@9.0.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.0.1) (from `9.0.0`, in
    `dependencies`)

- [#3506](https://github.com/Urigo/accounter-fullstack/pull/3506)
  [`b68dc3a`](https://github.com/Urigo/accounter-fullstack/commit/b68dc3ab5b3653de616077734ffa6ae9401d4307)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@10.0.0` ↗︎](https://www.npmjs.com/package/react-day-picker/v/10.0.0) (from
    `9.14.0`, in `dependencies`)

- [#3514](https://github.com/Urigo/accounter-fullstack/pull/3514)
  [`fadcf92`](https://github.com/Urigo/accounter-fullstack/commit/fadcf9265b71fa81492839865bc94b7c41120da7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@3.6.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.6.0) (from `3.5.0`,
    in `dependencies`)

- [#3517](https://github.com/Urigo/accounter-fullstack/pull/3517)
  [`771084b`](https://github.com/Urigo/accounter-fullstack/commit/771084ba04be2aa0cf42904ab5591534b60af680)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.100.10` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.100.10)
    (from `5.100.9`, in `dependencies`)

- [#3536](https://github.com/Urigo/accounter-fullstack/pull/3536)
  [`c4ea865`](https://github.com/Urigo/accounter-fullstack/commit/c4ea865b58cf1d25c32aca53f71b69cff0252504)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@10.0.1` ↗︎](https://www.npmjs.com/package/react-day-picker/v/10.0.1) (from
    `10.0.0`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.15.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.15.1) (from
    `7.15.0`, in `dependencies`)

- [#3537](https://github.com/Urigo/accounter-fullstack/pull/3537)
  [`c624858`](https://github.com/Urigo/accounter-fullstack/commit/c624858b7a671e35c294c33cfb9da2ee811e3383)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@1.16.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.16.0) (from `1.14.0`,
    in `dependencies`)

- [#3543](https://github.com/Urigo/accounter-fullstack/pull/3543)
  [`a8668fc`](https://github.com/Urigo/accounter-fullstack/commit/a8668fc1d6061b15969b7d365ff35349c6dc006a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.76.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.76.0) (from
    `7.75.0`, in `dependencies`)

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
  - Updated dependency
    [`@minoru/react-dnd-treeview@3.5.4` ↗︎](https://www.npmjs.com/package/@minoru/react-dnd-treeview/v/3.5.4)
    (from `3.5.3`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.100.14` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.100.14)
    (from `5.100.10`, in `dependencies`)
  - Updated dependency
    [`html2canvas-pro@2.0.3` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.0.3) (from
    `2.0.2`, in `dependencies`)
  - Updated dependency
    [`react-error-boundary@6.1.2` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.1.2)
    (from `6.1.1`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.76.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.76.1) (from
    `7.76.0`, in `dependencies`)

- [#3557](https://github.com/Urigo/accounter-fullstack/pull/3557)
  [`eae4add`](https://github.com/Urigo/accounter-fullstack/commit/eae4add52b909f2fa6dce1368c69a25edfce19a4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@auth0/auth0-react@2.17.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.17.0) (from
    `2.16.2`, in `dependencies`)

- [#3558](https://github.com/Urigo/accounter-fullstack/pull/3558)
  [`8702c9a`](https://github.com/Urigo/accounter-fullstack/commit/8702c9a99a155a53cad694cfb6f45ebac6f3e33d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@5.4.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.4.0) (from
    `5.2.2`, in `dependencies`)

- [#3559](https://github.com/Urigo/accounter-fullstack/pull/3559)
  [`43b3575`](https://github.com/Urigo/accounter-fullstack/commit/43b3575f981c01e3caafc7170cb30358ed227c3b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.3.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.3.0) (from
    `4.2.1`, in `dependencies`)

- [#3590](https://github.com/Urigo/accounter-fullstack/pull/3590)
  [`17fa7f2`](https://github.com/Urigo/accounter-fullstack/commit/17fa7f20268413cec815c59d55ae6ce46a5c0ea9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dayjs@1.11.21` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.21) (from
    `1.11.20`, in `dependencies`)

- [#3597](https://github.com/Urigo/accounter-fullstack/pull/3597)
  [`6f771a1`](https://github.com/Urigo/accounter-fullstack/commit/6f771a1b9cb28b7ad9e7d474c7e8c3d8d11b4c76)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`html2canvas-pro@2.0.4` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.0.4) (from
    `2.0.3`, in `dependencies`)

- [#3603](https://github.com/Urigo/accounter-fullstack/pull/3603)
  [`cca7787`](https://github.com/Urigo/accounter-fullstack/commit/cca778797ff2252e52bf9dcf0777e2d385ac68d3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.4.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.4.0) (from
    `4.3.0`, in `dependencies`)

- [#3604](https://github.com/Urigo/accounter-fullstack/pull/3604)
  [`b9e1db2`](https://github.com/Urigo/accounter-fullstack/commit/b9e1db2f4b9a2b5efc2fb215765003cc9fafc990)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@1.17.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.17.0) (from `1.16.0`,
    in `dependencies`)

- [#3605](https://github.com/Urigo/accounter-fullstack/pull/3605)
  [`d3305d3`](https://github.com/Urigo/accounter-fullstack/commit/d3305d3bfe8d1a36705b13fbeccbd17a696de82a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.16.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.16.0) (from
    `7.15.1`, in `dependencies`)

- [#3611](https://github.com/Urigo/accounter-fullstack/pull/3611)
  [`5a84528`](https://github.com/Urigo/accounter-fullstack/commit/5a84528933ffacb47128c4c69e5ac91d7bf84b5b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@6.0.227` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/6.0.227)
    (from `5.7.284`, in `dependencies`)

- [#3613](https://github.com/Urigo/accounter-fullstack/pull/3613)
  [`7397aad`](https://github.com/Urigo/accounter-fullstack/commit/7397aad6a9bf7d120218e6a8274a539eb1e76160)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.14.1` ↗︎](https://www.npmjs.com/package/graphql/v/16.14.1) (from
    `16.14.0`, in `dependencies`)
  - Updated dependency [`react@19.2.7` ↗︎](https://www.npmjs.com/package/react/v/19.2.7) (from
    `19.2.6`, in `dependencies`)
  - Updated dependency [`react-dom@19.2.7` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.7)
    (from `19.2.6`, in `dependencies`)
  - Updated dependency [`zustand@5.0.14` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.14) (from
    `5.0.13`, in `dependencies`)

- [#3614](https://github.com/Urigo/accounter-fullstack/pull/3614)
  [`878763e`](https://github.com/Urigo/accounter-fullstack/commit/878763eb168d11768b128a3d6f39cc1021d7069e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.77.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.77.0) (from
    `7.76.1`, in `dependencies`)

- [#3623](https://github.com/Urigo/accounter-fullstack/pull/3623)
  [`c1220d4`](https://github.com/Urigo/accounter-fullstack/commit/c1220d4d1ff1400adeb09acd8107f0014f9d0650)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.101.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.101.0)
    (from `5.100.14`, in `dependencies`)

- [#3624](https://github.com/Urigo/accounter-fullstack/pull/3624)
  [`a7e9144`](https://github.com/Urigo/accounter-fullstack/commit/a7e91441f80b33d8dc526d6e70387e616e454e15)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@atlaskit/pragmatic-drag-and-drop-hitbox@1.2.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/1.2.0)
    (from `1.1.0`, in `dependencies`)

- [#3630](https://github.com/Urigo/accounter-fullstack/pull/3630)
  [`2a68719`](https://github.com/Urigo/accounter-fullstack/commit/2a6871958f64bb0f793e385fb1c69503ebd8e607)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.17.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.17.0) (from
    `7.16.0`, in `dependencies`)

- [#3632](https://github.com/Urigo/accounter-fullstack/pull/3632)
  [`61e06a5`](https://github.com/Urigo/accounter-fullstack/commit/61e06a55dab74be15596b174b2f1f328f27ccfd2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@8.29.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/8.29.0) (from `8.28.2`,
    in `dependencies`)

- [#3633](https://github.com/Urigo/accounter-fullstack/pull/3633)
  [`0ce983c`](https://github.com/Urigo/accounter-fullstack/commit/0ce983c5756bf6a9eae733e992a67862ba10ef81)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`radix-ui@1.5.0` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.5.0) (from
    `1.4.3`, in `dependencies`)

- [#3647](https://github.com/Urigo/accounter-fullstack/pull/3647)
  [`367476c`](https://github.com/Urigo/accounter-fullstack/commit/367476c04addf11e2830b093678004fadb5e57ae)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@6.0.227` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/6.0.227)
    (from `5.7.284`, in `dependencies`)

- [#3648](https://github.com/Urigo/accounter-fullstack/pull/3648)
  [`4c60436`](https://github.com/Urigo/accounter-fullstack/commit/4c604363a0b2477d6702a9aeb025f186fea2f038)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.78.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.78.0) (from
    `7.77.0`, in `dependencies`)

- [#3650](https://github.com/Urigo/accounter-fullstack/pull/3650)
  [`11f3c8c`](https://github.com/Urigo/accounter-fullstack/commit/11f3c8cc08213a022dc309121166fdcd1378d616)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@9.1.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.1.0) (from `9.0.1`, in
    `dependencies`)

- [#3662](https://github.com/Urigo/accounter-fullstack/pull/3662)
  [`ba2ac1a`](https://github.com/Urigo/accounter-fullstack/commit/ba2ac1a6aae3bb17d8d28e37ef496367c8959481)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.14.2` ↗︎](https://www.npmjs.com/package/graphql/v/16.14.2) (from
    `16.14.1`, in `dependencies`)

- [#3667](https://github.com/Urigo/accounter-fullstack/pull/3667)
  [`4b18bd5`](https://github.com/Urigo/accounter-fullstack/commit/4b18bd50d1b68fafc13f0db7afc58d02d483f93f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@auth0/auth0-react@2.18.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.18.0) (from
    `2.17.0`, in `dependencies`)

- [#3683](https://github.com/Urigo/accounter-fullstack/pull/3683)
  [`a19aa30`](https://github.com/Urigo/accounter-fullstack/commit/a19aa3051d2971210a0cc37af71d3db6e3904c0a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@9.1.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/9.1.1) (from `9.1.0`, in
    `dependencies`)

- [#3689](https://github.com/Urigo/accounter-fullstack/pull/3689)
  [`cbbf52c`](https://github.com/Urigo/accounter-fullstack/commit/cbbf52c0d2e46d29b413698ca3fdefca10f516cf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.79.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.79.0) (from
    `7.78.0`, in `dependencies`)

- [#3691](https://github.com/Urigo/accounter-fullstack/pull/3691)
  [`cfe4575`](https://github.com/Urigo/accounter-fullstack/commit/cfe4575d249a35b8c9929b1976d1eb320d05658b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@atlaskit/pragmatic-drag-and-drop-hitbox@2.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/2.0.0)
    (from `1.2.0`, in `dependencies`)
  - Updated dependency
    [`lucide-react@1.20.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.20.0) (from `1.19.0`,
    in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.18.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.0) (from
    `7.17.0`, in `dependencies`)

- [#3695](https://github.com/Urigo/accounter-fullstack/pull/3695)
  [`41fd501`](https://github.com/Urigo/accounter-fullstack/commit/41fd501805da1dc3e918d90b0696089289792edc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@1.18.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.18.0) (from `1.17.0`,
    in `dependencies`)

- [#3707](https://github.com/Urigo/accounter-fullstack/pull/3707)
  [`00eea2b`](https://github.com/Urigo/accounter-fullstack/commit/00eea2bd091574c0ba18b6d75186371ce7e42077)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@atlaskit/pragmatic-drag-and-drop@2.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/2.0.0)
    (from `1.8.1`, in `dependencies`)
  - Updated dependency
    [`@atlaskit/pragmatic-drag-and-drop-hitbox@2.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/2.0.0)
    (from `1.2.0`, in `dependencies`)
  - Updated dependency [`csv-parse@7.0.0` ↗︎](https://www.npmjs.com/package/csv-parse/v/7.0.0) (from
    `6.2.1`, in `dependencies`)
  - Updated dependency
    [`lucide-react@1.20.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.20.0) (from `1.18.0`,
    in `dependencies`)
  - Updated dependency [`radix-ui@1.6.0` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.6.0) (from
    `1.5.0`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.18.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.0) (from
    `7.17.0`, in `dependencies`)
  - Updated dependency [`urql@5.0.3` ↗︎](https://www.npmjs.com/package/urql/v/5.0.3) (from `5.0.2`,
    in `dependencies`)

- [#3708](https://github.com/Urigo/accounter-fullstack/pull/3708)
  [`bc2018e`](https://github.com/Urigo/accounter-fullstack/commit/bc2018ec5d30a39e574dce7bd6d1f478114debb7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`radix-ui@1.6.0` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.6.0) (from
    `1.5.0`, in `dependencies`)

- [#3710](https://github.com/Urigo/accounter-fullstack/pull/3710)
  [`9c0b105`](https://github.com/Urigo/accounter-fullstack/commit/9c0b105eb9c7480ffccd11a7e4671e855ee65c17)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@atlaskit/pragmatic-drag-and-drop@2.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/2.0.0)
    (from `1.8.1`, in `dependencies`)

- [#3711](https://github.com/Urigo/accounter-fullstack/pull/3711)
  [`133c0e8`](https://github.com/Urigo/accounter-fullstack/commit/133c0e8e10805dae50a3941de61c5c3c4ccad870)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@atlaskit/pragmatic-drag-and-drop-hitbox@2.0.0` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop-hitbox/v/2.0.0)
    (from `1.2.0`, in `dependencies`)

- [#3712](https://github.com/Urigo/accounter-fullstack/pull/3712)
  [`22325d9`](https://github.com/Urigo/accounter-fullstack/commit/22325d967fd409f5e225ba0c4fb74c64ddeb1ad7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`csv-parse@7.0.0` ↗︎](https://www.npmjs.com/package/csv-parse/v/7.0.0) (from
    `6.2.1`, in `dependencies`)

- [#3717](https://github.com/Urigo/accounter-fullstack/pull/3717)
  [`38abdc7`](https://github.com/Urigo/accounter-fullstack/commit/38abdc715d5a68f3c1bb8916376722450852d087)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@1.19.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.19.0) (from `1.18.0`,
    in `dependencies`)

- [#3720](https://github.com/Urigo/accounter-fullstack/pull/3720)
  [`452d0ed`](https://github.com/Urigo/accounter-fullstack/commit/452d0ede302ac26f9aad5d76afc53e72d6d99977)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@atlaskit/pragmatic-drag-and-drop@2.0.1` ↗︎](https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop/v/2.0.1)
    (from `2.0.0`, in `dependencies`)

- [#3721](https://github.com/Urigo/accounter-fullstack/pull/3721)
  [`852859c`](https://github.com/Urigo/accounter-fullstack/commit/852859cde334e5abeefb9d8f8bd7f3a1a565782c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.18.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.18.0) (from
    `7.17.0`, in `dependencies`)

- [#3724](https://github.com/Urigo/accounter-fullstack/pull/3724)
  [`ad0993b`](https://github.com/Urigo/accounter-fullstack/commit/ad0993b980cb00e2934ccb105a9924a8387085e8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@1.20.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.20.0) (from `1.19.0`,
    in `dependencies`)

- [#3729](https://github.com/Urigo/accounter-fullstack/pull/3729)
  [`1d1d9fe`](https://github.com/Urigo/accounter-fullstack/commit/1d1d9fee58f991185e77b9832bcc9b81c9bb1b94)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@1.21.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.21.0) (from `1.20.0`,
    in `dependencies`)

- [#3733](https://github.com/Urigo/accounter-fullstack/pull/3733)
  [`6f6e4fb`](https://github.com/Urigo/accounter-fullstack/commit/6f6e4fb9edb8d23e33c02b4f51757c50e2c994f3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@auth0/auth0-react@2.19.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.19.0) (from
    `2.18.0`, in `dependencies`)

- [#3739](https://github.com/Urigo/accounter-fullstack/pull/3739)
  [`ce352ca`](https://github.com/Urigo/accounter-fullstack/commit/ce352cab8ebb4aafe9de09e708cc69307c21fac4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.80.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.80.0) (from
    `7.79.0`, in `dependencies`)

- [#3746](https://github.com/Urigo/accounter-fullstack/pull/3746)
  [`392603a`](https://github.com/Urigo/accounter-fullstack/commit/392603afd771079e8d63fe49af203f32e95d3776)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`html2canvas-pro@2.1.1` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.1.1) (from
    `2.0.4`, in `dependencies`)

- [#3671](https://github.com/Urigo/accounter-fullstack/pull/3671)
  [`3e7cced`](https://github.com/Urigo/accounter-fullstack/commit/3e7cced79523caaf4f18b980f11cdbb6dc39862a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Expose financial accounts filtering in the
  balance report. Added a "Filter Out Financial Accounts" switch (default on) and an editable
  "Financial Accounts Businesses" list to the report filters, so users can include those
  transactions in the report and customize which businesses are treated as financial accounts.

- [#3341](https://github.com/Urigo/accounter-fullstack/pull/3341)
  [`186d218`](https://github.com/Urigo/accounter-fullstack/commit/186d21800e2b4c27983c4e8a28c0e05a84b1d987)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Drop @mantine/hooks

- [#3616](https://github.com/Urigo/accounter-fullstack/pull/3616)
  [`1c90011`](https://github.com/Urigo/accounter-fullstack/commit/1c900116aecf46c79dd45c471ba1082d37fc5a15)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - tracking and displaying maximum dates
  (event, debit, and document dates) alongside minimum dates across charges, ledger records, and
  transactions. It updates the GraphQL schema, helper functions, and the frontend DateCell component
  to display date ranges when they differ.

- [#3314](https://github.com/Urigo/accounter-fullstack/pull/3314)
  [`4e5097c`](https://github.com/Urigo/accounter-fullstack/commit/4e5097c61eef8177206a319820dd2538dc334519)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - renames the Shaam 6111 report directory and
  its corresponding route

- [#3331](https://github.com/Urigo/accounter-fullstack/pull/3331)
  [`28718a0`](https://github.com/Urigo/accounter-fullstack/commit/28718a0a0985ebb2a12c6c6dce8301285d420858)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Annual Audit Steps**: Introduced
  two new annual audit steps: 'Generate Tax Report' (Step 13) and 'Generate Tax Compliance Reports'
  (Step 14), integrating them into the annual audit flow.
  - **Audit Step Refactoring**: Refactored existing annual audit steps (Export Trial Balance and
    Depreciation Report) and the newly added steps to use a new generic `StepWithLink` component and
    a `useAnnualAuditStep` custom hook. This significantly reduces code duplication and centralizes
    status management logic for audit steps.
  - **PDF Export Functionality**: Added 'Print to PDF' buttons to the Corporate Tax Ruling
    Compliance Report and Tax Report pages, allowing users to easily export these reports.

- [#3691](https://github.com/Urigo/accounter-fullstack/pull/3691)
  [`cfe4575`](https://github.com/Urigo/accounter-fullstack/commit/cfe4575d249a35b8c9929b1976d1eb320d05658b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Backend Schema**: Extended the GraphQL
  schema to support `listBusinessUsers`, `listInvitations`, `removeBusinessUser`, and
  `revokeInvitation`.
  - **Frontend UI Implementation**: Scaffolded the new 'Access Management' dashboard with tabbed
    views for API Keys, Invitations, and Users. Integrated data tables, Zod-validated forms, and
    confirmation modals for destructive actions.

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

- [#3591](https://github.com/Urigo/accounter-fullstack/pull/3591)
  [`c4fabc7`](https://github.com/Urigo/accounter-fullstack/commit/c4fabc77f760bb222fd560e05254a1b0dc1bd3a9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Multi-Business Tenancy Foundation**:
  Implemented a foundational shift from a single-business model to a request-level business scope
  model, enabling multi-business reads while maintaining strict single-business write targeting.
  - **GraphQL Contract Hard-Cut**: Replaced the legacy `adminBusinessId` field in `userContext` with
    a robust `memberships` and `activeReadScope` structure, requiring a hard-cut migration of
    server-side consumers.

- [#3342](https://github.com/Urigo/accounter-fullstack/pull/3342)
  [`d39777f`](https://github.com/Urigo/accounter-fullstack/commit/d39777f56ce603f3270c3cc9095e585044859f4a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Replaced Custom Tags Input**: The
  custom `TagsInput` component has been removed and replaced with a more generic `MultiSelect`
  component for tag selection within the charge edit form.
  - **Standardized Form Field Handling**: Form fields for 'Tax Category Override', 'Business Trip',
    'Tags', and 'Charge Type' now consistently use `FormField` from `react-hook-form` along with
    `FormItem`, `FormLabel`, `FormControl`, and `FormMessage` components.

- [#3330](https://github.com/Urigo/accounter-fullstack/pull/3330)
  [`6557915`](https://github.com/Urigo/accounter-fullstack/commit/6557915a9be166ab3959525adfcfe75c90ccf1b7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Annual Audit Steps**: Implemented
  Step 10 (Export Trial Balance) and Step 11 (Depreciation Report) into the annual audit workflow.
  - **Shared Logic Abstraction**: Introduced a reusable hook `useSetAnnualAuditStepStatus` to
    centralize status update logic and added utility functions for depreciation report filters.
  - **Enhanced Reporting**: Added PDF printing capabilities to the depreciation report and updated
    routing to support dynamic filter parameters.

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

- [#3545](https://github.com/Urigo/accounter-fullstack/pull/3545)
  [`89cd003`](https://github.com/Urigo/accounter-fullstack/commit/89cd003eb5fc0a59184bb9c3518dd81423217c70)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - new `useUpdateDeposit` hook wrapping the
  mutation with loading toasts; unified `DepositDialog` component that handles both create and edit
  modes; bank-deposits screen wired up with a **New Deposit** button in the header and a per-row
  **edit icon** in the table. "Close Deposit" lives inside the edit dialog as a destructive button
  that immediately closes with today's date; "Re-open Deposit" appears instead when the deposit is
  already closed — avoids cluttering the table with a third action column while keeping the
  operation discoverable.

- [#3317](https://github.com/Urigo/accounter-fullstack/pull/3317)
  [`9a2e63f`](https://github.com/Urigo/accounter-fullstack/commit/9a2e63feb0769e4ddc776ec8584031c5fbfcabea)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Opening Balance Step Activation**:
  Implemented the logic and UI for the 'Opening Balance' step in the annual audit flow, including
  user type classification (New, Migrating, Continuing).
  - **Backend Integration**: Added a new GraphQL query to fetch the opening balance status and a
    mutation to save accountant approvals for this step.
  - **UI Components**: Introduced new UI components, including an 'ApprovalControl' for status
    updates and an 'Alert' component for displaying configuration or status information.

- [#3566](https://github.com/Urigo/accounter-fullstack/pull/3566)
  [`e6c8ed0`](https://github.com/Urigo/accounter-fullstack/commit/e6c8ed03ec43c35dfb9c19264b4de0f770d6f8c3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Classify refresh-token failures
  correctly.** New `isReauthRequiredAuth0Error` helper treats `invalid_grant` and
  `missing_refresh_token` (alongside `login_required`/`invalid_token`) as session-expiry, returning
  `{ status: 'unauthenticated' }`. Genuine network/transient errors stay `error`.
  - **In-place re-authentication.** A new `SessionExpiryDialog` shows "Session expired — Sign in to
    continue", re-authenticates via `loginWithPopup()`, and lets `refreshAuth` resume the queued
    request(s) with the fresh token — no lost page state.
  - **Robust fallback.** A small `reauth-coordinator` bridges the framework-agnostic urql singleton
    to the React modal (single-flight, so N concurrent failed ops share one prompt). When no handler
    is registered (route loaders before React mounts) or the popup is blocked/declined, it falls
    back to the existing full-page `/login?reauth=1` redirect.

- [#3544](https://github.com/Urigo/accounter-fullstack/pull/3544)
  [`812a10b`](https://github.com/Urigo/accounter-fullstack/commit/812a10bcd7338ac01e8146239b0cfffa5425bdfe)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Click propagation fix**: Removed the
  charge row `onClick` functionality as the row component contains multiple internal buttons,
  resulting in an unstable behaviour
  - **DateTimePicker replacement**: Removed Mantine's `DateTimePicker` and replaced it with a new
    `DateTimePickerInput` component built on shadcn primitives. It supports manual text entry in
    `YYYY-MM-DD HH:mm:ss` format (with inline validation), a calendar popup to pick the date, and
    HH/MM/SS spinners for the time — matching the original `withSeconds` behaviour
  - **Searchable currency select**: Replaced Mantine's `Select` in `CurrencyInput` with a
    `Popover` + shadcn `Command` component, so users can type a currency code to filter the list
    instead of scrolling through all currencies

- [#3339](https://github.com/Urigo/accounter-fullstack/pull/3339)
  [`5057743`](https://github.com/Urigo/accounter-fullstack/commit/5057743d3cd508ebf4d3d21f77c5a2db131daee2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Date Picker Input Refactoring**: The
  `DatePickerInput` component has been significantly refactored to improve its internal state
  management, ensuring proper propagation of selected dates and correct display upon reopening the
  calendar. It now uses `InputGroup` components for better structure and accessibility.
  - **Standardized Form Field Usage**: Across numerous components, date input fields and other form
    elements have been migrated to use `shadcn/ui`'s `FormItem`, `FormLabel`, `FormControl`, and
    `FormMessage` components. This standardizes form rendering, enhances accessibility, and improves
    maintainability.
  - **Consolidated Date Picker Component**: The custom `DatePickerInput` component has been moved
    and is now consistently used across various forms, replacing previous implementations that
    sometimes relied on `@mantine/dates` directly. This centralizes date input logic and styling.

- [#3385](https://github.com/Urigo/accounter-fullstack/pull/3385)
  [`ad314b8`](https://github.com/Urigo/accounter-fullstack/commit/ad314b85a198434e55aa302b09cb3581032e8b7e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Legacy Template Migration**:
  Implemented an in-memory migration helper to automatically convert legacy templates to the new
  explicit-leaf format upon loading.
  - **Drag-and-Drop Engine**: Replaced the legacy DnD stack with Pragmatic Drag and Drop, enabling
    robust tree-item hitboxes and cross-tree movement.
  - **Tree Data Model**: Refactored the report tree to treat financial entities as explicit leaf
    nodes, ensuring consistent state management and single-presence enforcement.
  - **UI/UX Enhancements**: Added a dirty-state confirmation dialog, URL-based filter persistence,
    and a dedicated CSV export feature for the report tree.

- [#3595](https://github.com/Urigo/accounter-fullstack/pull/3595)
  [`ff84f71`](https://github.com/Urigo/accounter-fullstack/commit/ff84f71ad6e3c5e5f002f4d906154a423c0df70b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **Business Scope Selection UI**: Added a
  multi-select component to the user navigation menu, allowing users to manage and switch between
  different business scopes.
  - **Urql Client Integration**: Implemented a persistent business scope mechanism in the Urql
    client, ensuring that API requests are correctly scoped with the selected business IDs via
    headers.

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

- [#2607](https://github.com/Urigo/accounter-fullstack/pull/2607)
  [`c0ee00c`](https://github.com/Urigo/accounter-fullstack/commit/c0ee00c3c5d0c9b206577f406dc6902bbc7375a4)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Comprehensive Test Coverage**: Added a
  new, extensive test suite for the `relevantDataPicker` utility function, ensuring its reliability
  and correctness.
  - **Edge Case Validation**: The tests cover a wide array of scenarios including nested objects,
    arrays, null/undefined values, primitive types, and specific handling for fields like
    'formatted' within financial objects (e.g., `localCurrencyAmount`, `originalAmount`,
    `withholdingTax`, `vat`, `amount`, `defaultIrsCode`, `irsCode`).
  - **Robustness Assurance**: The new test suite validates that the `relevantDataPicker` function
    correctly identifies and extracts only 'dirty' fields from complex data structures, improving
    data integrity and reducing unnecessary data submissions.

- [#3598](https://github.com/Urigo/accounter-fullstack/pull/3598)
  [`df97c5a`](https://github.com/Urigo/accounter-fullstack/commit/df97c5a07c23befddb48404ffc592f68fc70b828)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **API and Data Loader Refactoring**:
  Refactored `SortCodesProvider` and associated GraphQL resolvers to support multi-tenant lookups by
  `ownerId`, replacing single-key lookups with composite key loaders.
  - **Frontend Integration**: Updated various UI components and modals to pass `ownerId` context
    when fetching and editing sort codes, ensuring data consistency across different business
    contexts.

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

## 0.0.11

### Patch Changes

- [#2066](https://github.com/Urigo/accounter-fullstack/pull/2066)
  [`d4a0f8b`](https://github.com/Urigo/accounter-fullstack/commit/d4a0f8be2ef98dd36f9e9d079736a637149911ab)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@8.28.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/8.28.0) (from `7.29.1`,
    in `dependencies`)

- [#3034](https://github.com/Urigo/accounter-fullstack/pull/3034)
  [`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.28` ↗︎](https://www.npmjs.com/package/zod/v/3.25.28) (from
    `3.25.14`, in `dependencies`)
  - Updated dependency [`zustand@5.0.5` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.5) (from
    `5.0.4`, in `dependencies`)

- [#2233](https://github.com/Urigo/accounter-fullstack/pull/2233)
  [`70d6e09`](https://github.com/Urigo/accounter-fullstack/commit/70d6e0930f48ba1dbdda1cbd762a9d0937a521dd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`recharts@3.8.0` ↗︎](https://www.npmjs.com/package/recharts/v/3.8.0) (from
    `2.15.4`, in `dependencies`)

- [#2954](https://github.com/Urigo/accounter-fullstack/pull/2954)
  [`79fef66`](https://github.com/Urigo/accounter-fullstack/commit/79fef668ca7a7f2b2411ae5f5d4d0bdc5bb2fa2b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.20` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.20)
    (from `5.90.19`, in `dependencies`)
  - Updated dependency
    [`html2canvas-pro@1.6.6` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/1.6.6) (from
    `1.6.5`, in `dependencies`)
  - Updated dependency [`zod@4.3.6` ↗︎](https://www.npmjs.com/package/zod/v/4.3.6) (from `4.3.5`, in
    `dependencies`)

- [#2961](https://github.com/Urigo/accounter-fullstack/pull/2961)
  [`ec845a7`](https://github.com/Urigo/accounter-fullstack/commit/ec845a705ca5e1a5992c5899055d18ebe561ae3e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.563.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.563.0) (from
    `0.562.0`, in `dependencies`)

- [#2963](https://github.com/Urigo/accounter-fullstack/pull/2963)
  [`e528d48`](https://github.com/Urigo/accounter-fullstack/commit/e528d48225c7b9bf6b620bcfa970c226a7c4e754)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.13.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.13.0) (from
    `7.12.0`, in `dependencies`)

- [#2978](https://github.com/Urigo/accounter-fullstack/pull/2978)
  [`8f6d661`](https://github.com/Urigo/accounter-fullstack/commit/8f6d66108bd088388673e7cd53d1c1016d03c762)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`react@19.2.4` ↗︎](https://www.npmjs.com/package/react/v/19.2.4) (from
    `19.2.3`, in `dependencies`)
  - Updated dependency [`react-dom@19.2.4` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.4)
    (from `19.2.3`, in `dependencies`)

- [#2982](https://github.com/Urigo/accounter-fullstack/pull/2982)
  [`859a42a`](https://github.com/Urigo/accounter-fullstack/commit/859a42a4fd67574f9c45d5f721f83e2df93b921e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`dotenv@17.2.4` ↗︎](https://www.npmjs.com/package/dotenv/v/17.2.4) (from
    `17.2.3`, in `dependencies`)
  - Updated dependency
    [`react-day-picker@9.13.1` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.13.1) (from
    `9.13.0`, in `dependencies`)

- [#2988](https://github.com/Urigo/accounter-fullstack/pull/2988)
  [`3c2df4f`](https://github.com/Urigo/accounter-fullstack/commit/3c2df4f4cb79ec90fc5cfe372f7cede5e56f27e7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@5.4.624` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.4.624)
    (from `5.4.530`, in `dependencies`)
  - Updated dependency [`zustand@5.0.11` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.11) (from
    `5.0.10`, in `dependencies`)

- [#2995](https://github.com/Urigo/accounter-fullstack/pull/2995)
  [`48b4897`](https://github.com/Urigo/accounter-fullstack/commit/48b48977e7bd74a58b49e984ca2d1a257614890a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`react-to-pdf@3.1.0` ↗︎](https://www.npmjs.com/package/react-to-pdf/v/3.1.0)
    (from `3.0.0`, in `dependencies`)

- [#2999](https://github.com/Urigo/accounter-fullstack/pull/2999)
  [`1f9675e`](https://github.com/Urigo/accounter-fullstack/commit/1f9675e5ae7e516770b7a052a79bbcfcd758b748)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@5.4.624` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.4.624)
    (from `5.4.530`, in `dependencies`)
  - Updated dependency [`zustand@5.0.11` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.11) (from
    `5.0.10`, in `dependencies`)

- [#3025](https://github.com/Urigo/accounter-fullstack/pull/3025)
  [`0b5b2ea`](https://github.com/Urigo/accounter-fullstack/commit/0b5b2ea65abe31286a97615a46cad149da72f235)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv@17.2.4` ↗︎](https://www.npmjs.com/package/dotenv/v/17.2.4) (from
    `17.2.3`, in `dependencies`)
  - Updated dependency
    [`react-day-picker@9.13.1` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.13.1) (from
    `9.13.0`, in `dependencies`)

- [#3031](https://github.com/Urigo/accounter-fullstack/pull/3031)
  [`211446a`](https://github.com/Urigo/accounter-fullstack/commit/211446a6757b501d71131f2b4689bcefcf46d580)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@9.13.2` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.13.2) (from
    `9.13.1`, in `dependencies`)

- [#3034](https://github.com/Urigo/accounter-fullstack/pull/3034)
  [`88e8bb9`](https://github.com/Urigo/accounter-fullstack/commit/88e8bb914be1965333e0b899537562c8877782a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.3.8` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.3.8) (from `7.3.7`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.90.21` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.21)
    (from `5.90.20`, in `dependencies`)
  - Updated dependency
    [`html2canvas-pro@1.6.7` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/1.6.7) (from
    `1.6.6`, in `dependencies`)
  - Updated dependency
    [`react-error-boundary@6.1.1` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.1.1)
    (from `6.1.0`, in `dependencies`)
  - Updated dependency
    [`tailwind-merge@3.4.1` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.4.1) (from `3.4.0`,
    in `dependencies`)

- [#3041](https://github.com/Urigo/accounter-fullstack/pull/3041)
  [`352ee1b`](https://github.com/Urigo/accounter-fullstack/commit/352ee1b16018745057219979280d49a86e645d4c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv@17.3.1` ↗︎](https://www.npmjs.com/package/dotenv/v/17.3.1) (from
    `17.2.4`, in `dependencies`)

- [#3042](https://github.com/Urigo/accounter-fullstack/pull/3042)
  [`6258a07`](https://github.com/Urigo/accounter-fullstack/commit/6258a07f6997717f5fe6a5ed41928ecd8ed45118)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.564.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.564.0) (from
    `0.563.0`, in `dependencies`)

- [#3066](https://github.com/Urigo/accounter-fullstack/pull/3066)
  [`560aaa4`](https://github.com/Urigo/accounter-fullstack/commit/560aaa4e320f71cc9a721945d3ead070c4b5cfed)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.71.2` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.71.2) (from
    `7.71.1`, in `dependencies`)

- [#3070](https://github.com/Urigo/accounter-fullstack/pull/3070)
  [`26d8e49`](https://github.com/Urigo/accounter-fullstack/commit/26d8e496ac9a3e24bf3275548e5bc71b2bf2915f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.566.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.566.0) (from
    `0.564.0`, in `dependencies`)

- [#3074](https://github.com/Urigo/accounter-fullstack/pull/3074)
  [`68b6d18`](https://github.com/Urigo/accounter-fullstack/commit/68b6d18f14f27d702f9669602c7964f1dffda3e4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.574.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.574.0) (from
    `0.566.0`, in `dependencies`)

- [#3087](https://github.com/Urigo/accounter-fullstack/pull/3087)
  [`3f09f1a`](https://github.com/Urigo/accounter-fullstack/commit/3f09f1a37c680c2c83906022739807e6544a6be8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@3.5.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.5.0) (from `3.4.1`,
    in `dependencies`)

- [#3089](https://github.com/Urigo/accounter-fullstack/pull/3089)
  [`acd3d75`](https://github.com/Urigo/accounter-fullstack/commit/acd3d75db4ac8c7c13fc3919f1988ebaccfa7a35)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.575.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.575.0) (from
    `0.574.0`, in `dependencies`)

- [#3094](https://github.com/Urigo/accounter-fullstack/pull/3094)
  [`83e65c7`](https://github.com/Urigo/accounter-fullstack/commit/83e65c7d3f9818e854555d654e606a2e6b2f1e46)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`react-to-pdf@3.2.1` ↗︎](https://www.npmjs.com/package/react-to-pdf/v/3.2.1)
    (from `3.1.0`, in `dependencies`)

- [#3095](https://github.com/Urigo/accounter-fullstack/pull/3095)
  [`0abf19f`](https://github.com/Urigo/accounter-fullstack/commit/0abf19f2c05113eb3f24ae24e00cfe2bb1b364d6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`html2canvas-pro@2.0.2` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/2.0.2) (from
    `1.6.7`, in `dependencies`)

- [#3113](https://github.com/Urigo/accounter-fullstack/pull/3113)
  [`49fa797`](https://github.com/Urigo/accounter-fullstack/commit/49fa7976ee4078e86d935d77b14914c94ea45234)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.13.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.13.1) (from
    `7.13.0`, in `dependencies`)

- [#3114](https://github.com/Urigo/accounter-fullstack/pull/3114)
  [`84f9e20`](https://github.com/Urigo/accounter-fullstack/commit/84f9e203c696c8b76a7cef2128547e8cde7559f0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.13.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.13.1) (from
    `7.13.0`, in `dependencies`)

- [#3121](https://github.com/Urigo/accounter-fullstack/pull/3121)
  [`992e2ed`](https://github.com/Urigo/accounter-fullstack/commit/992e2edb1507dcb64ccf07b24b7b850fe6fe815b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.13.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.13.0) (from
    `16.12.0`, in `dependencies`)

- [#3138](https://github.com/Urigo/accounter-fullstack/pull/3138)
  [`93e5f5a`](https://github.com/Urigo/accounter-fullstack/commit/93e5f5a253d525c849eb888eb3596bf407972ba4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@9.14.0` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.14.0) (from
    `9.13.2`, in `dependencies`)

- [#3145](https://github.com/Urigo/accounter-fullstack/pull/3145)
  [`3d07cf4`](https://github.com/Urigo/accounter-fullstack/commit/3d07cf41635eb0c55e8082fd3282c1249368af01)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@5.5.207` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.5.207)
    (from `5.4.624`, in `dependencies`)

- [#3147](https://github.com/Urigo/accounter-fullstack/pull/3147)
  [`f540bbb`](https://github.com/Urigo/accounter-fullstack/commit/f540bbbbe279e4d7028b4ee6fc8e4cc7d239f8af)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.576.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.576.0) (from
    `0.575.0`, in `dependencies`)

- [#3157](https://github.com/Urigo/accounter-fullstack/pull/3157)
  [`9a8873e`](https://github.com/Urigo/accounter-fullstack/commit/9a8873e55f27cba92356be7ac5ea17938c56f3b9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.577.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.577.0) (from
    `0.576.0`, in `dependencies`)

- [#3166](https://github.com/Urigo/accounter-fullstack/pull/3166)
  [`26474f3`](https://github.com/Urigo/accounter-fullstack/commit/26474f32495cc9fe028476840bd3d15fee8b5143)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.3.9` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.3.9) (from `7.3.8`, in
    `dependencies`)
  - Updated dependency [`dayjs@1.11.20` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.20) (from
    `1.11.19`, in `dependencies`)
  - Updated dependency [`graphql@16.13.1` ↗︎](https://www.npmjs.com/package/graphql/v/16.13.1) (from
    `16.13.0`, in `dependencies`)

- [#3170](https://github.com/Urigo/accounter-fullstack/pull/3170)
  [`376a3a5`](https://github.com/Urigo/accounter-fullstack/commit/376a3a5a9fc8b3ff6b7ca28f3de04365109a9bb6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@auth0/auth0-react@2.15.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.15.0) (to
    `dependencies`)

- [#3170](https://github.com/Urigo/accounter-fullstack/pull/3170)
  [`376a3a5`](https://github.com/Urigo/accounter-fullstack/commit/376a3a5a9fc8b3ff6b7ca28f3de04365109a9bb6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@auth0/auth0-react@2.15.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.15.0) (to
    `dependencies`)

- [#3207](https://github.com/Urigo/accounter-fullstack/pull/3207)
  [`556b274`](https://github.com/Urigo/accounter-fullstack/commit/556b274ac6f4ed6481c22646505d86ff4760e5a6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@auth0/auth0-react@2.15.1` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.15.1) (from
    `2.15.0`, in `dependencies`)

- [#3212](https://github.com/Urigo/accounter-fullstack/pull/3212)
  [`95c4343`](https://github.com/Urigo/accounter-fullstack/commit/95c43430ce5ee3dc29e9f36b0c4453b7dfe2b989)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`radix-ui@1.4.3` ↗︎](https://www.npmjs.com/package/radix-ui/v/1.4.3) (to
    `dependencies`)
  - Removed dependency
    [`@radix-ui/react-accordion@1.2.12` ↗︎](https://www.npmjs.com/package/@radix-ui/react-accordion/v/1.2.12)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-avatar@1.1.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.11)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-checkbox@1.3.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.3.3)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-collapsible@1.1.12` ↗︎](https://www.npmjs.com/package/@radix-ui/react-collapsible/v/1.1.12)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-dialog@1.1.15` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.15)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-dropdown-menu@2.1.16` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.16)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-icons@1.3.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-icons/v/1.3.2)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-label@2.1.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-label/v/2.1.8)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-popover@1.1.15` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.15)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-progress@^1.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-progress/v/1.1.7)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-scroll-area@1.2.10` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.10)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-select@2.2.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.2.6)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-separator@1.1.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-separator/v/1.1.8)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-slot@1.2.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-slot/v/1.2.4)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-switch@1.2.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-switch/v/1.2.6)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-tabs@1.1.13` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.13)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-toggle@1.1.10` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toggle/v/1.1.10)
    (from `dependencies`)
  - Removed dependency
    [`@radix-ui/react-tooltip@1.2.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.2.8)
    (from `dependencies`)

- [#3214](https://github.com/Urigo/accounter-fullstack/pull/3214)
  [`69a150b`](https://github.com/Urigo/accounter-fullstack/commit/69a150bcb25903593316b4c9d3f344b428585a72)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`csv-parse@6.2.1` ↗︎](https://www.npmjs.com/package/csv-parse/v/6.2.1) (from
    `6.2.0`, in `dependencies`)
  - Updated dependency
    [`react-number-format@5.4.5` ↗︎](https://www.npmjs.com/package/react-number-format/v/5.4.5) (from
    `5.4.4`, in `dependencies`)
  - Updated dependency [`react-to-pdf@3.2.2` ↗︎](https://www.npmjs.com/package/react-to-pdf/v/3.2.2)
    (from `3.2.1`, in `dependencies`)
  - Updated dependency [`zustand@5.0.12` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.12) (from
    `5.0.11`, in `dependencies`)

- [#3224](https://github.com/Urigo/accounter-fullstack/pull/3224)
  [`93aebdf`](https://github.com/Urigo/accounter-fullstack/commit/93aebdf329f957e1a1a90783e27a5b3f171691c7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`csv-parse@6.2.0` ↗︎](https://www.npmjs.com/package/csv-parse/v/6.2.0) (from
    `6.1.0`, in `dependencies`)

- [#3226](https://github.com/Urigo/accounter-fullstack/pull/3226)
  [`be0a48e`](https://github.com/Urigo/accounter-fullstack/commit/be0a48ee0e288b129b940a4ce5bc0c8a7d6d0dd5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.91.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.91.0)
    (from `5.90.21`, in `dependencies`)

- [#3233](https://github.com/Urigo/accounter-fullstack/pull/3233)
  [`0c4035d`](https://github.com/Urigo/accounter-fullstack/commit/0c4035d223b941117ba7df6ea08a3be9ec028719)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.94.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.94.5)
    (from `5.91.0`, in `dependencies`)

- [#3246](https://github.com/Urigo/accounter-fullstack/pull/3246)
  [`cb0dbc5`](https://github.com/Urigo/accounter-fullstack/commit/cb0dbc518e8f31a0e69180d83c444658a6ca019e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`csv-parse@6.2.1` ↗︎](https://www.npmjs.com/package/csv-parse/v/6.2.1) (from
    `6.2.0`, in `dependencies`)
  - Updated dependency
    [`react-number-format@5.4.5` ↗︎](https://www.npmjs.com/package/react-number-format/v/5.4.5) (from
    `5.4.4`, in `dependencies`)
  - Updated dependency [`react-to-pdf@3.2.2` ↗︎](https://www.npmjs.com/package/react-to-pdf/v/3.2.2)
    (from `3.2.1`, in `dependencies`)
  - Updated dependency [`zustand@5.0.12` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.12) (from
    `5.0.11`, in `dependencies`)

- [#3247](https://github.com/Urigo/accounter-fullstack/pull/3247)
  [`43dab70`](https://github.com/Urigo/accounter-fullstack/commit/43dab70e682bd96b4e7c252a2bbda94df8f0e0ba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.13.2` ↗︎](https://www.npmjs.com/package/graphql/v/16.13.2) (from
    `16.13.1`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.13.2` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.13.2) (from
    `7.13.1`, in `dependencies`)
  - Updated dependency [`recharts@3.8.1` ↗︎](https://www.npmjs.com/package/recharts/v/3.8.1) (from
    `3.8.0`, in `dependencies`)

- [#3248](https://github.com/Urigo/accounter-fullstack/pull/3248)
  [`66d3eae`](https://github.com/Urigo/accounter-fullstack/commit/66d3eae136b258a32cf4f46b524658b3a88610dc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`lucide-react@1.0.1` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.0.1)
    (from `0.577.0`, in `dependencies`)

- [#3252](https://github.com/Urigo/accounter-fullstack/pull/3252)
  [`0bdd19a`](https://github.com/Urigo/accounter-fullstack/commit/0bdd19a322d252be5882e1bd74dc0ba8cd95971b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`lucide-react@1.7.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/1.7.0)
    (from `1.0.1`, in `dependencies`)

- [#3254](https://github.com/Urigo/accounter-fullstack/pull/3254)
  [`562f8b6`](https://github.com/Urigo/accounter-fullstack/commit/562f8b69bfdefb93b1982ac76dc7180495f0d558)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@auth0/auth0-react@2.16.0` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.16.0) (from
    `2.15.1`, in `dependencies`)

- [#3266](https://github.com/Urigo/accounter-fullstack/pull/3266)
  [`476ac46`](https://github.com/Urigo/accounter-fullstack/commit/476ac46f996e08be22de166d1f09b63a4089f4e4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@5.6.205` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.6.205)
    (from `5.5.207`, in `dependencies`)

- [#3271](https://github.com/Urigo/accounter-fullstack/pull/3271)
  [`6379cfe`](https://github.com/Urigo/accounter-fullstack/commit/6379cfe6029fa10907096f7a49a5869b6d46ecc8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@auth0/auth0-react@2.16.1` ↗︎](https://www.npmjs.com/package/@auth0/auth0-react/v/2.16.1) (from
    `2.16.0`, in `dependencies`)

- [#3278](https://github.com/Urigo/accounter-fullstack/pull/3278)
  [`43a6cbd`](https://github.com/Urigo/accounter-fullstack/commit/43a6cbd620ba0b3cd5e00f6d2357439dd17c1aa9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.14.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.14.0) (from
    `7.13.2`, in `dependencies`)

- [#3073](https://github.com/Urigo/accounter-fullstack/pull/3073)
  [`ba24801`](https://github.com/Urigo/accounter-fullstack/commit/ba24801ea67f67df5c1f80e952f661c5969468a9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Component Structure**: Reordered the
  `Button` and `Tooltip` components within the `CloseDocumentButton` to ensure correct rendering and
  interaction.
  - **Clickability Fix**: Resolved an issue where the 'Close Document' button was unclickable by
    adjusting the nesting of the `Button` inside the `Tooltip`.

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

- [#3263](https://github.com/Urigo/accounter-fullstack/pull/3263)
  [`09a001c`](https://github.com/Urigo/accounter-fullstack/commit/09a001c5520a784d2e13a3813d76ea8d32e84b50)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **URL-based Year Navigation**: Migrated
  the annual audit flow to use URL parameters for the year, enabling direct navigation and
  bookmarking of specific audit years.
  - **UI Component Refactoring**: Replaced the modal-based filter system with a dedicated YearPicker
    component and streamlined the audit flow layout.
  - **Step Status Logic**: Implemented automated status calculation for step 7 based on the
    completion of preceding steps (1 and 2) and added smooth scrolling navigation.
  - **Data Formatting**: Updated percentage displays in the charges validation step to include two
    decimal places for better precision.

- [#3071](https://github.com/Urigo/accounter-fullstack/pull/3071)
  [`77b31c8`](https://github.com/Urigo/accounter-fullstack/commit/77b31c84714cf92a15f280df00ddb6fbd403d661)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Form Initialization Refactor**: The
  `defaultValues` for the `useForm` hook in the `EditCharge` component have been refactored to
  explicitly map properties from the `charge` object to the `UpdateChargeInput` type. This prevents
  unknown attributes from being passed to the form manager.
  - **Explicit Input Data Definition**: A new `chargeInputData` variable, memoized with `useMemo`,
    was introduced to clearly define the structure of the data used for form initialization,
    ensuring only expected fields are included.
  - **Default Value Updates**: All form field `defaultValue` props within the `EditCharge` component
    were updated to reference the newly created `chargeInputData` object, ensuring consistency with
    the refactored form initialization.

- [#3202](https://github.com/Urigo/accounter-fullstack/pull/3202)
  [`cf98582`](https://github.com/Urigo/accounter-fullstack/commit/cf9858233b3201a9dbbc4c603a64888dd863b4d1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Auth0 Configuration Documentation**:
  Updated `auth0-setup.md` to include detailed requirements for refresh token rotation,
  `offline_access` scope, and a comprehensive troubleshooting guide for token renewal failures.
  - **Enhanced URQL Auth Exchange**: Refactored the client-side URQL authentication exchange to
    manage access tokens more effectively, including silent renewal, handling `UNAUTHENTICATED`
    GraphQL errors, and preventing redirect loops during reauthentication.
  - **Improved Reauthentication Flow**: Modified the login page to detect session expiry (`reauth=1`
    query parameter) and display an appropriate message, while also ensuring that
    `loginWithRedirect` requests the `offline_access` scope and prompts for re-login when necessary.

- [#3064](https://github.com/Urigo/accounter-fullstack/pull/3064)
  [`6d31136`](https://github.com/Urigo/accounter-fullstack/commit/6d31136abbd7949a217e84f92a3ea9eab5988cc3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New `onClose` Prop**: Introduced an
  `onClose` prop to the `GenerateDocument` component to allow external control over its closure.
  - **Automated Dialog Closure**: Implemented logic to automatically call the `onClose` prop when a
    document is successfully issued, ensuring related dialogs close as expected.

- [#3072](https://github.com/Urigo/accounter-fullstack/pull/3072)
  [`1b54fbd`](https://github.com/Urigo/accounter-fullstack/commit/1b54fbd83e0c2c9ed829b8fca2da2b879da0138d)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - The `modify-financial-account-dialog.tsx`
  component has been updated to use a simplified `taxCategoryId` in its schema, replacing a nested
  `taxCategory` object.
  - A new helper function, `convertToFinancialAccountForm`, was added to correctly map financial
    account data to the form's structure, ensuring proper handling of `taxCategory.id` to
    `taxCategoryId` conversion during editing.
  - The `useGetTaxCategories` hook is now integrated to fetch available tax categories, which are
    then presented to the user via a `ComboBox` component for selection, improving user experience
    and data validation.

- [#3212](https://github.com/Urigo/accounter-fullstack/pull/3212)
  [`95c4343`](https://github.com/Urigo/accounter-fullstack/commit/95c43430ce5ee3dc29e9f36b0c4453b7dfe2b989)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Dependency Consolidation**: Replaced
  numerous individual `@radix-ui/react-*` packages with a single `radix-ui` package in
  `package.json` and `yarn.lock`. Updated import statements across various UI component files to use
  the consolidated `radix-ui` package instead of individual `@radix-ui/react-*` imports.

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

- [#3210](https://github.com/Urigo/accounter-fullstack/pull/3210)
  [`b34befb`](https://github.com/Urigo/accounter-fullstack/commit/b34befba8ff2a70823ef27f3da339460e8b20fae)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Replaces the flat tags list with a
  collapsible hierarchical tree view, search input, and edit/delete dialogs
  - Adds new shared UI components: `Spinner`, `InputGroup`, `Field`, `Empty`, `AlertDialog`
  - Updates the `addTag` mutation to support a `parentTag` parameter and fixes tag description
    display in combo-box/multi-select

- [#3079](https://github.com/Urigo/accounter-fullstack/pull/3079)
  [`5b2f4ac`](https://github.com/Urigo/accounter-fullstack/commit/5b2f4acd65af85cdf39ceebb12978720a955f4bb)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Charge Merging Functionality**:
  Introduced the ability to select and merge charges directly from the Business screen's charges
  tab, enhancing charge management capabilities.

- [#3030](https://github.com/Urigo/accounter-fullstack/pull/3030)
  [`767bca6`](https://github.com/Urigo/accounter-fullstack/commit/767bca6a2080c2876766f4eb0f147e026450665b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Period Summary Component**: A new
  component, `PeriodSummary`, has been introduced to display a detailed financial summary for each
  period, including income, expense, delta, and cumulative balance.
  - **Multi-Currency Delta Breakdown**: The `PeriodSummary` component now provides a breakdown of
    the delta by individual currencies, offering more granular insights into financial movements.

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

- [#3202](https://github.com/Urigo/accounter-fullstack/pull/3202)
  [`cf98582`](https://github.com/Urigo/accounter-fullstack/commit/cf9858233b3201a9dbbc4c603a64888dd863b4d1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Enhanced Error Handling**: Improved
  error handling in the authentication callback page to provide a better user experience.
  - **Network Error Retries**: Implemented retry logic for transient network errors during
    authentication callback.
  - **User-Friendly Error Messages**: Added user-friendly error messages for common authentication
    issues.

- [#3238](https://github.com/Urigo/accounter-fullstack/pull/3238)
  [`e91dd94`](https://github.com/Urigo/accounter-fullstack/commit/e91dd941bbaba5d5d89a234bd7cad9f03b059292)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Step 04 Financial Charges**: This PR
  introduces the `Step04FinancialCharges` component, enabling the generation of various financial
  charges and reserves within the annual audit process. the new component into the
  `AnnualAuditFlow`, making it a functional part of the audit workflow.

- [#3174](https://github.com/Urigo/accounter-fullstack/pull/3174)
  [`b7621b3`](https://github.com/Urigo/accounter-fullstack/commit/b7621b343dd8e49a24903e2f42f56589f76d7892)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Authentication Component Renaming**:
  Renamed core authentication files and classes, including `AuthContextV2Provider` to
  `AuthContextProvider` and `authPluginV2` to `authPlugin`, removing the 'V2' suffix to signify
  their stable status.

- [#3270](https://github.com/Urigo/accounter-fullstack/pull/3270)
  [`1815013`](https://github.com/Urigo/accounter-fullstack/commit/181501367c4dbdeb0010296e7d418af955f4e75e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Environment Variable Cleanup**: Removed
  hardcoded and auto-generated environment variables like DEFAULT_FINANCIAL_ENTITY_ID and Gmail
  credentials from the main configuration, promoting a cleaner and more secure setup.
  - **Configuration Loading Improvements**: Updated various packages to support loading environment
    variables from both local and parent directory files, improving flexibility across different
    environments.

- [#3202](https://github.com/Urigo/accounter-fullstack/pull/3202)
  [`cf98582`](https://github.com/Urigo/accounter-fullstack/commit/cf9858233b3201a9dbbc4c603a64888dd863b4d1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Rename `RequireAuthGuard` to
  `ProtectedRoute` and update route config usage.
  - Preserve attempted path via `returnTo` state and use it in `LoginPage` redirect + Auth0
    `appState`.
  - Add a `ProtectedRoute` unit test running under `jsdom` and add `jsdom`/`@types/jsdom` dev
    dependencies.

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

- [#2999](https://github.com/Urigo/accounter-fullstack/pull/2999)
  [`1f9675e`](https://github.com/Urigo/accounter-fullstack/commit/1f9675e5ae7e516770b7a052a79bbcfcd758b748)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Charge Editing Flow**: The
  `EditChargeModal` now correctly closes itself and triggers the `onChange` callback when an edit
  operation is completed, improving the user experience for charge modifications.
  - **UI Layering Fix**: A `zIndex` property has been added to the 'Year of relevance' date picker
    within the `ChargeSpreadInput` to ensure its popover renders above other UI elements, preventing
    display issues.
  - **Similar Charges Modal Logic**: The `SimilarChargesByIdModal` now includes logic to
    automatically close if it's opened without any valid search criteria (i.e., `tagIds` or
    `description`), preventing an empty or irrelevant modal from appearing.
  - **Drawer Interaction**: An `onClick` event handler with `stopPropagation()` has been added to
    the `DrawerContent` component to prevent clicks within the drawer from propagating to underlying
    elements, enhancing interaction isolation.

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

- [#3202](https://github.com/Urigo/accounter-fullstack/pull/3202)
  [`cf98582`](https://github.com/Urigo/accounter-fullstack/commit/cf9858233b3201a9dbbc4c603a64888dd863b4d1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Auth0 Integration**: The UserNav
  component now directly integrates with Auth0 to fetch user authentication status and profile
  information.
  - **Enhanced User Profile Display**: The user menu dynamically displays the user's avatar image,
    falls back to initials if no image is present, and shows the user's email and role within the
    dropdown.

- [#3202](https://github.com/Urigo/accounter-fullstack/pull/3202)
  [`cf98582`](https://github.com/Urigo/accounter-fullstack/commit/cf9858233b3201a9dbbc4c603a64888dd863b4d1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Centralized Logout Logic**: Introduced
  a new `useLogout` custom React hook to centralize the logout functionality, making it reusable and
  testable. The `useLogout` hook now handles clearing `sessionStorage`, (preparation for) resetting
  the URQL client store, and initiating the Auth0 logout process with a specified return URL.

## 0.0.10

### Patch Changes

- [#2798](https://github.com/Urigo/accounter-fullstack/pull/2798)
  [`c8e135a`](https://github.com/Urigo/accounter-fullstack/commit/c8e135a062fb535cd057de18a3590160396844c1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.559.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.559.0) (from
    `0.556.0`, in `dependencies`)

- [#2812](https://github.com/Urigo/accounter-fullstack/pull/2812)
  [`47954df`](https://github.com/Urigo/accounter-fullstack/commit/47954df12119c4ae122a0aee87a7a5549b71e089)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.560.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.560.0) (from
    `0.559.0`, in `dependencies`)

- [#2816](https://github.com/Urigo/accounter-fullstack/pull/2816)
  [`6a9926c`](https://github.com/Urigo/accounter-fullstack/commit/6a9926c3948fa736e2c52ce93207b4f35e28f931)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`iconv-lite@0.7.1` ↗︎](https://www.npmjs.com/package/iconv-lite/v/0.7.1)
    (from `0.7.0`, in `dependencies`)
  - Updated dependency [`react@19.2.3` ↗︎](https://www.npmjs.com/package/react/v/19.2.3) (from
    `19.2.1`, in `dependencies`)
  - Updated dependency [`react-dom@19.2.3` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.3)
    (from `19.2.1`, in `dependencies`)

- [#2819](https://github.com/Urigo/accounter-fullstack/pull/2819)
  [`6c90680`](https://github.com/Urigo/accounter-fullstack/commit/6c906803ab4337ed714e6de48866272f9937f9df)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.561.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.561.0) (from
    `0.560.0`, in `dependencies`)

- [#2824](https://github.com/Urigo/accounter-fullstack/pull/2824)
  [`ca5e62b`](https://github.com/Urigo/accounter-fullstack/commit/ca5e62b91faaf33c99ac178575304797150efe1a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.2.0` ↗︎](https://www.npmjs.com/package/zod/v/4.2.0) (from `4.1.13`, in
    `dependencies`)

- [#2829](https://github.com/Urigo/accounter-fullstack/pull/2829)
  [`73b11ba`](https://github.com/Urigo/accounter-fullstack/commit/73b11ba1fd676a21b4ba44fe99e2bfd181e513dc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.2.1` ↗︎](https://www.npmjs.com/package/zod/v/4.2.1) (from `4.2.0`, in
    `dependencies`)

- [#2836](https://github.com/Urigo/accounter-fullstack/pull/2836)
  [`0e30873`](https://github.com/Urigo/accounter-fullstack/commit/0e308732b83cc61559c49b4b96e80a2cc52367a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.11.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.11.0) (from
    `7.10.1`, in `dependencies`)

- [#2837](https://github.com/Urigo/accounter-fullstack/pull/2837)
  [`091bd9a`](https://github.com/Urigo/accounter-fullstack/commit/091bd9aa67235398418fbfaf3f1a9addef767159)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`html2canvas-pro@1.6.0` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/1.6.0) (from
    `1.5.13`, in `dependencies`)

- [#2841](https://github.com/Urigo/accounter-fullstack/pull/2841)
  [`46c0ba6`](https://github.com/Urigo/accounter-fullstack/commit/46c0ba6fd7ab51e02053adb1759758a65789f37c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.562.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.562.0) (from
    `0.561.0`, in `dependencies`)

- [#2842](https://github.com/Urigo/accounter-fullstack/pull/2842)
  [`d31c13f`](https://github.com/Urigo/accounter-fullstack/commit/d31c13f73223465bcda8d8d2ccc642f015e64b74)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@9.13.0` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.13.0) (from
    `9.12.0`, in `dependencies`)

- [#2846](https://github.com/Urigo/accounter-fullstack/pull/2846)
  [`d06eb2e`](https://github.com/Urigo/accounter-fullstack/commit/d06eb2e55836213bb7254caf8418d9fc3eb13d0b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`html2canvas-pro@1.6.1` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/1.6.1) (from
    `1.6.0`, in `dependencies`)

- [#2849](https://github.com/Urigo/accounter-fullstack/pull/2849)
  [`9c65073`](https://github.com/Urigo/accounter-fullstack/commit/9c650731ea5d5eacb8728dbb0416ff7b02277370)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.69.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.69.0) (from
    `7.68.0`, in `dependencies`)

- [#2861](https://github.com/Urigo/accounter-fullstack/pull/2861)
  [`ea231ba`](https://github.com/Urigo/accounter-fullstack/commit/ea231ba07a17fe9fa96ffe2ec7a5e10852ef389c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`html2canvas-pro@1.6.2` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/1.6.2) (from
    `1.6.1`, in `dependencies`)

- [#2869](https://github.com/Urigo/accounter-fullstack/pull/2869)
  [`d580df2`](https://github.com/Urigo/accounter-fullstack/commit/d580df28222730fa0d878c324d289f6c28d16ad0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.13` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.13)
    (from `5.90.12`, in `dependencies`)

- [#2871](https://github.com/Urigo/accounter-fullstack/pull/2871)
  [`467022d`](https://github.com/Urigo/accounter-fullstack/commit/467022dff14b59d741f8db5ffde1ba6c19207951)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.14` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.14)
    (from `5.90.13`, in `dependencies`)
  - Updated dependency [`pdfjs-dist@5.4.530` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.4.530)
    (from `5.4.449`, in `dependencies`)
  - Updated dependency
    [`react-error-boundary@6.0.1` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.0.1)
    (from `6.0.0`, in `dependencies`)

- [#2872](https://github.com/Urigo/accounter-fullstack/pull/2872)
  [`d386b5a`](https://github.com/Urigo/accounter-fullstack/commit/d386b5a95499727802ae5d8d062412ec5a61ffab)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.15` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.15)
    (from `5.90.14`, in `dependencies`)

- [#2873](https://github.com/Urigo/accounter-fullstack/pull/2873)
  [`eea8a89`](https://github.com/Urigo/accounter-fullstack/commit/eea8a89638a3893814fd9a341e0080922fc703a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.3.2` ↗︎](https://www.npmjs.com/package/zod/v/4.3.2) (from `4.2.1`, in
    `dependencies`)

- [#2876](https://github.com/Urigo/accounter-fullstack/pull/2876)
  [`30eea05`](https://github.com/Urigo/accounter-fullstack/commit/30eea059168e41803441fbadbec53388c7778f6e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.16` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.16)
    (from `5.90.15`, in `dependencies`)
  - Updated dependency
    [`html2canvas-pro@1.6.3` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/1.6.3) (from
    `1.6.2`, in `dependencies`)

- [#2877](https://github.com/Urigo/accounter-fullstack/pull/2877)
  [`1c209c8`](https://github.com/Urigo/accounter-fullstack/commit/1c209c8a6045bef747039bbff3780812c6b8678f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.3.4` ↗︎](https://www.npmjs.com/package/zod/v/4.3.4) (from `4.3.2`, in
    `dependencies`)

- [#2880](https://github.com/Urigo/accounter-fullstack/pull/2880)
  [`3212262`](https://github.com/Urigo/accounter-fullstack/commit/321226222b20238ac3f1dd39615ae42fccc2329a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.70.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.70.0) (from
    `7.69.0`, in `dependencies`)

- [#2881](https://github.com/Urigo/accounter-fullstack/pull/2881)
  [`bc3ab26`](https://github.com/Urigo/accounter-fullstack/commit/bc3ab260704b677363561ef1c9403eac704a29aa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.3.5` ↗︎](https://www.npmjs.com/package/zod/v/4.3.5) (from `4.3.4`, in
    `dependencies`)

- [#2889](https://github.com/Urigo/accounter-fullstack/pull/2889)
  [`7d2944e`](https://github.com/Urigo/accounter-fullstack/commit/7d2944e493ec42ed2281f33f798811b7821554d0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-error-boundary@6.0.2` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.0.2)
    (from `6.0.1`, in `dependencies`)

- [#2894](https://github.com/Urigo/accounter-fullstack/pull/2894)
  [`eca7a3a`](https://github.com/Urigo/accounter-fullstack/commit/eca7a3ae9eac93f4b3ed771ee15934d487c2ee3e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`react-to-pdf@3.0.0` ↗︎](https://www.npmjs.com/package/react-to-pdf/v/3.0.0)
    (from `2.0.3`, in `dependencies`)

- [#2901](https://github.com/Urigo/accounter-fullstack/pull/2901)
  [`11ab66f`](https://github.com/Urigo/accounter-fullstack/commit/11ab66f5ae98d79f9435a7a8a9011f3d09c7bbf8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.12.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.12.0) (from
    `7.11.0`, in `dependencies`)

- [#2904](https://github.com/Urigo/accounter-fullstack/pull/2904)
  [`17ae14f`](https://github.com/Urigo/accounter-fullstack/commit/17ae14f2482ad876e1adce23cdbc7cb173b88dfb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.3.7` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.3.7) (from `7.3.6`, in
    `dependencies`)
  - Updated dependency
    [`html2canvas-pro@1.6.4` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/1.6.4) (from
    `1.6.3`, in `dependencies`)
  - Updated dependency [`iconv-lite@0.7.2` ↗︎](https://www.npmjs.com/package/iconv-lite/v/0.7.2)
    (from `0.7.1`, in `dependencies`)
  - Updated dependency
    [`react-error-boundary@6.0.3` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.0.3)
    (from `6.0.2`, in `dependencies`)
  - Updated dependency [`zustand@5.0.10` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.10) (from
    `5.0.9`, in `dependencies`)

- [#2905](https://github.com/Urigo/accounter-fullstack/pull/2905)
  [`500503c`](https://github.com/Urigo/accounter-fullstack/commit/500503ca0d4a9e83179044f045543bda2294c1bd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.71.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.71.0) (from
    `7.70.0`, in `dependencies`)

- [#2914](https://github.com/Urigo/accounter-fullstack/pull/2914)
  [`3a64674`](https://github.com/Urigo/accounter-fullstack/commit/3a64674117ca16d96697f6b8de61e60d354405f9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.17` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.17)
    (from `5.90.16`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.71.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.71.1) (from
    `7.71.0`, in `dependencies`)

- [#2928](https://github.com/Urigo/accounter-fullstack/pull/2928)
  [`afab992`](https://github.com/Urigo/accounter-fullstack/commit/afab99296e6c4d0d25cce4a04cc14b6183c21067)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.19` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.19)
    (from `5.90.17`, in `dependencies`)
  - Updated dependency
    [`html2canvas-pro@1.6.5` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/1.6.5) (from
    `1.6.4`, in `dependencies`)

- [#2935](https://github.com/Urigo/accounter-fullstack/pull/2935)
  [`c56d933`](https://github.com/Urigo/accounter-fullstack/commit/c56d933bb0368b2f76f7a4430ac44d1e7795ec49)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-error-boundary@6.1.0` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.1.0)
    (from `6.0.3`, in `dependencies`)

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

- [#2852](https://github.com/Urigo/accounter-fullstack/pull/2852)
  [`2441e22`](https://github.com/Urigo/accounter-fullstack/commit/2441e22adb1426086db732646f3fc67d4c33f1f0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Enable Document Editing**: An 'edit'
  column has been introduced to the `RecentBusinessDocs` table, allowing for document editing
  functionality within the business documents tab.
  - **UI Component Refactoring**: The `CloseDocumentButton` component has been refactored to utilize
    a new custom UI `Tooltip` component structure, migrating away from the `@mantine/core` library
    for this specific component.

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

- [#2845](https://github.com/Urigo/accounter-fullstack/pull/2845)
  [`1d1acc7`](https://github.com/Urigo/accounter-fullstack/commit/1d1acc7a228a9b162b26a25a70113e81d851e675)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Dialog State Management**: The
  `ModifyContractDialog` component has been refactored to manage its own open/close state and form
  data internally, reducing reliance on parent components.
  - **Component Decoupling**: The `ContractsSection` component no longer maintains local state for
    the contract being edited, simplifying its logic and improving component separation.
  - **Form Initialization**: Enhanced form reset logic within `ModifyContractDialog` ensures that
    the form is correctly populated with the relevant contract data upon opening or context changes,
    preventing stale data issues.

- [#2921](https://github.com/Urigo/accounter-fullstack/pull/2921)
  [`cc1920e`](https://github.com/Urigo/accounter-fullstack/commit/cc1920ed93cdd5ccd70c1e5b2faeaaa3d94aca2e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Navigation Enhancement**: Introduced a
  new `ChargeNavigateButton` component to enable direct navigation to individual charge details from
  both income and expense rows within the VAT monthly report.
  - **UI Refinement**: Consolidated the `ToggleExpansionButton`, `ToggleMergeSelected`, and the new
    `ChargeNavigateButton` into a single column for a more organized and cleaner user interface in
    both income and expense report rows.
  - **Data Visibility**: Added a new column to the expenses section of the VAT monthly report to
    display the `taxReducedLocalAmount`, providing more detailed financial information at a glance.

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

- [#2918](https://github.com/Urigo/accounter-fullstack/pull/2918)
  [`ea0db76`](https://github.com/Urigo/accounter-fullstack/commit/ea0db76fd29b339fbfff4e3e7140027c58177f80)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Feature Removal**: The entire 'Match
  Document' feature, including its UI components, state management, and associated logic, has been
  completely removed from the client application.
  - **Codebase Cleanup**: Several files and components related to the legacy document matching
    system, such as `DocumentsToChargeMatcher`, `SelectionHandler`, and `MatchDocumentModal`, have
    been deleted.
  - **Dependency Reduction**: Imports and props related to the removed feature have been cleaned up
    across various components, simplifying their interfaces and reducing dependencies.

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

- [#2843](https://github.com/Urigo/accounter-fullstack/pull/2843)
  [`afa7e80`](https://github.com/Urigo/accounter-fullstack/commit/afa7e80b27f16dcd2e4b62188e8462b1c8000637)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Direct Document Issuance from
  Contracts**: A new feature has been implemented allowing users to issue documents directly from
  individual contract cards, streamlining the workflow for generating contract-based documents.
  - **Contract Sorting Enhancement**: The contracts displayed in the client section are now sorted
    by their start date in descending order, ensuring that the most recent contracts are always
    presented first for better visibility.
  - **Document Editing Modal Refactoring**: The `EditIssueDocumentModal` has been refactored into
    two distinct components (`EditIssueDocumentModal` and `EditIssueDocumentContent`) to improve
    modularity, reusability, and maintainability across the application.

- [#2929](https://github.com/Urigo/accounter-fullstack/pull/2929)
  [`caae8ee`](https://github.com/Urigo/accounter-fullstack/commit/caae8eec352122b3dbcc1acbc628739898bf660b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Optional Charge ID**: The `chargeId`
  prop has been made optional for both `EditChargeModal` and `InsertDocumentModal`, allowing these
  components to be rendered without an initial charge ID.
  - **EditChargeModal Refactoring**: The `EditChargeModalContent` component was merged into
    `EditChargeModal`, simplifying the component structure. Data fetching within `EditChargeModal`
    now uses `useQuery` with a `pause` option and a `useEffect` hook to dynamically fetch data only
    when a `chargeId` is present.
  - **Conditional Rendering**: Both modals now include early return statements to render `null` if
    the `chargeId` is not provided, ensuring that content dependent on `chargeId` is only displayed
    when available.
  - **Default onChange Prop**: The `onChange` prop passed to the `EditCharge` sub-component now
    defaults to an empty function if not explicitly provided, preventing potential runtime errors.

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

- [#2903](https://github.com/Urigo/accounter-fullstack/pull/2903)
  [`69b69b2`](https://github.com/Urigo/accounter-fullstack/commit/69b69b2a944b8b3ce1d295390043ff34baa0e181)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Transaction Download Feature**:
  Introduced a new `DownloadCSV` component and integrated it into the `TransactionsSection` and
  `ExtendedTransactionsCard` to allow users to download transaction data as a CSV file.
  - **GraphQL Query Enhancements**: Updated GraphQL queries in relevant components to include a new
    `TransactionToDownloadForTransactionsTableFields` fragment, ensuring all necessary data is
    available for CSV export.
  - **Financial Account Type Refactoring**: Standardized the handling of financial account types by
    transitioning from `__typename` to the explicit `type` field in GraphQL queries and component
    logic (e.g., `EditTransaction`, `SimilarTransactionsModal`).
  - **Improved Account Display**: Enhanced the display of account types in transaction tables
    (`cells-legacy/account.tsx`, `cells/account.tsx`) by using helper functions
    (`getAccountTypeLabel`, `getAccountIcon`) and adding tooltips for better user experience.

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

- [#2840](https://github.com/Urigo/accounter-fullstack/pull/2840)
  [`05020a6`](https://github.com/Urigo/accounter-fullstack/commit/05020a647c4fca945fb4814fc239cce242d5d8ce)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Type Safety and State Management**:
  Enhanced type safety and state management within the document generation and preview components,
  including the use of `as const` and refined `useEffect` dependencies for object comparisons.
  - **Improved User Experience for Country Selection**: Upgraded the country selection input in
    client forms from a standard `Select` component to a more interactive `ComboBox`, improving
    usability and search capabilities.
  - **ComboBox Component Refinement**: Refactored the `ComboBox` component for better semantic
    clarity by renaming types and variables, and added a visual `ChevronDownIcon` to its trigger for
    improved user feedback.
  - **Client Data Synchronization**: Implemented a new `useEffect` hook to ensure the
    `selectedClientId` state accurately reflects changes in `formData.client?.id`, improving data
    consistency.

- [#2919](https://github.com/Urigo/accounter-fullstack/pull/2919)
  [`1456e1d`](https://github.com/Urigo/accounter-fullstack/commit/1456e1ddf98fe0db5264f37d35775791bc0490e6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **UI/UX Enhancement for Accountant
  Approval**: The `UpdateAccountantStatus` component has been significantly refactored from a basic
  Mantine `Select` to a more interactive and visually appealing `DropdownMenu` with custom icons and
  styling, improving the user experience for changing approval statuses.
  - **Logic Centralization**: The state update logic for accountant approval, previously handled by
    the parent `AccountantApproval` cell component, has been moved directly into the
    `UpdateAccountantStatus` component. This makes the component more self-contained and simplifies
    its usage.
  - **Consistent Filter Display**: The `ChargesFilters` component has been updated to utilize the
    new `accountantApprovalOptions` data structure and a custom `AccountantStatusMultiSelectItem`
    for rendering options within its multi-select filter, ensuring a consistent visual
    representation across the application.

- [#2930](https://github.com/Urigo/accounter-fullstack/pull/2930)
  [`092d89f`](https://github.com/Urigo/accounter-fullstack/commit/092d89f0d270f1cf023c48a414cfb0111413bd31)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Refactored Modal Handling**: The
  `EditChargeModal` and `InsertDocumentModal` components have been moved from higher-level parent
  components (like `ChargesLedgerValidation`, `AllCharges`, `VatMonthlyReport`, `Charge`, and
  `MissingInfoCharges`) directly into the `ChargeActionsMenu` component. This centralizes their
  state management and rendering.
  - **Component Renaming**: The `ChargeExtendedInfoMenu` component has been renamed to
    `ChargeActionsMenu` to better reflect its expanded functionality.
  - **Expanded Charge Actions Menu**: The `ChargeActionsMenu` now directly includes 'Edit Charge'
    and 'Insert Document' options, which trigger their respective modals using internal state,
    simplifying the prop drilling previously required.
  - **Simplified Parent Components**: Numerous parent components no longer need to manage the state
    or pass down props related to `EditChargeModal` and `InsertDocumentModal`, leading to cleaner
    and less coupled code.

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

- [#2964](https://github.com/Urigo/accounter-fullstack/pull/2964)
  [`d13ab38`](https://github.com/Urigo/accounter-fullstack/commit/d13ab389e805ac08292ab0b3867c84e818a788a2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Annual Report Summary Card**: A new
  summary card has been added to the annual revenue report screen and CSV export, providing an
  immediate overview of total clients and revenue.

## 0.0.9

### Patch Changes

- [#2737](https://github.com/Urigo/accounter-fullstack/pull/2737)
  [`717edff`](https://github.com/Urigo/accounter-fullstack/commit/717edff5682759837bfee48eccb1a1a3712c0173)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@9.11.2` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.11.2) (from
    `9.11.1`, in `dependencies`)

- [#2744](https://github.com/Urigo/accounter-fullstack/pull/2744)
  [`ef68321`](https://github.com/Urigo/accounter-fullstack/commit/ef68321608d60a7208e82a2c413f27beb502e3cc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.13` ↗︎](https://www.npmjs.com/package/zod/v/4.1.13) (from `4.1.12`,
    in `dependencies`)

- [#2749](https://github.com/Urigo/accounter-fullstack/pull/2749)
  [`5a01d25`](https://github.com/Urigo/accounter-fullstack/commit/5a01d25edd3288674870638136e0eae7aa54fe86)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.555.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.555.0) (from
    `0.554.0`, in `dependencies`)

- [#2753](https://github.com/Urigo/accounter-fullstack/pull/2753)
  [`8edd047`](https://github.com/Urigo/accounter-fullstack/commit/8edd047c161f54b186972bf43151d68e837d845b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.11` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.11)
    (from `5.90.10`, in `dependencies`)
  - Updated dependency [`react-to-pdf@2.0.3` ↗︎](https://www.npmjs.com/package/react-to-pdf/v/2.0.3)
    (from `2.0.1`, in `dependencies`)

- [#2759](https://github.com/Urigo/accounter-fullstack/pull/2759)
  [`0616178`](https://github.com/Urigo/accounter-fullstack/commit/06161783a05039b979c3efb95d989623f6d58159)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.67.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.67.0) (from
    `7.66.1`, in `dependencies`)

- [#2761](https://github.com/Urigo/accounter-fullstack/pull/2761)
  [`33c99de`](https://github.com/Urigo/accounter-fullstack/commit/33c99de8aecca0806ead386459cfa3e28dc24e43)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@5.4.449` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.4.449)
    (from `5.4.394`, in `dependencies`)
  - Updated dependency
    [`react-day-picker@9.11.3` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.11.3) (from
    `9.11.2`, in `dependencies`)
  - Updated dependency [`zustand@5.0.9` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.9) (from
    `5.0.8`, in `dependencies`)

- [#2765](https://github.com/Urigo/accounter-fullstack/pull/2765)
  [`cbf2717`](https://github.com/Urigo/accounter-fullstack/commit/cbf27175d72499a6f7509eecee351f4831227f12)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.3.6` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.3.6) (from `7.3.5`, in
    `dependencies`)
  - Updated dependency [`react@19.2.1` ↗︎](https://www.npmjs.com/package/react/v/19.2.1) (from
    `19.2.0`, in `dependencies`)
  - Updated dependency [`react-dom@19.2.1` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.1)
    (from `19.2.0`, in `dependencies`)

- [#2770](https://github.com/Urigo/accounter-fullstack/pull/2770)
  [`7dc09f1`](https://github.com/Urigo/accounter-fullstack/commit/7dc09f1bcf2f511ce196bf914e5836e1d1b96295)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.10.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.10.0) (from
    `7.9.6`, in `dependencies`)

- [#2776](https://github.com/Urigo/accounter-fullstack/pull/2776)
  [`52245bd`](https://github.com/Urigo/accounter-fullstack/commit/52245bd47bdd3dae333634b5979abf259e5666b2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.68.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.68.0) (from
    `7.67.0`, in `dependencies`)

- [#2778](https://github.com/Urigo/accounter-fullstack/pull/2778)
  [`eb4e853`](https://github.com/Urigo/accounter-fullstack/commit/eb4e853581ac5cded01c5c804ee4894f9fb7dff6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.12` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.12)
    (from `5.90.11`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.10.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.10.1) (from
    `7.10.0`, in `dependencies`)

- [#2779](https://github.com/Urigo/accounter-fullstack/pull/2779)
  [`7c43a30`](https://github.com/Urigo/accounter-fullstack/commit/7c43a3059ebfa125b2525c001510ac80696235a5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.556.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.556.0) (from
    `0.555.0`, in `dependencies`)

- [#2780](https://github.com/Urigo/accounter-fullstack/pull/2780)
  [`b088fc0`](https://github.com/Urigo/accounter-fullstack/commit/b088fc01051d8ab93b89f92f298e52abe040828f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@9.12.0` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.12.0) (from
    `9.11.3`, in `dependencies`)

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

## 0.0.8

### Patch Changes

- [#2538](https://github.com/Urigo/accounter-fullstack/pull/2538)
  [`83c07df`](https://github.com/Urigo/accounter-fullstack/commit/83c07df65488d9bc44d29dca7b6f0f0c6bf10bab)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`react@19.2.0` ↗︎](https://www.npmjs.com/package/react/v/19.2.0) (from
    `19.1.1`, in `dependencies`)
  - Updated dependency [`react-dom@19.2.0` ↗︎](https://www.npmjs.com/package/react-dom/v/19.2.0)
    (from `19.1.1`, in `dependencies`)

- [#2542](https://github.com/Urigo/accounter-fullstack/pull/2542)
  [`c202d2b`](https://github.com/Urigo/accounter-fullstack/commit/c202d2b832e5c73c8e8bbf8827cfc86f79272cbe)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.64.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.64.0) (from
    `7.63.0`, in `dependencies`)

- [#2543](https://github.com/Urigo/accounter-fullstack/pull/2543)
  [`65e3c7f`](https://github.com/Urigo/accounter-fullstack/commit/65e3c7f01993eb4f41244a40feefefa08b31a4e6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.3.4` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.3.4) (from `7.3.2`, in
    `dependencies`)
  - Updated dependency [`dotenv@17.2.3` ↗︎](https://www.npmjs.com/package/dotenv/v/17.2.3) (from
    `17.2.2`, in `dependencies`)
  - Updated dependency [`pdfjs-dist@5.4.296` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.4.296)
    (from `5.4.149`, in `dependencies`)
  - Updated dependency [`zod@4.1.12` ↗︎](https://www.npmjs.com/package/zod/v/4.1.12) (from `4.1.11`,
    in `dependencies`)

- [#2545](https://github.com/Urigo/accounter-fullstack/pull/2545)
  [`18eddde`](https://github.com/Urigo/accounter-fullstack/commit/18eddde782a00df448d98e55bca1f225de508334)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.545.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.545.0) (from
    `0.544.0`, in `dependencies`)

- [#2553](https://github.com/Urigo/accounter-fullstack/pull/2553)
  [`c390a86`](https://github.com/Urigo/accounter-fullstack/commit/c390a86341805ac48c9b2f02c2bebd3d1b52abe3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@9.11.1` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.11.1) (from
    `9.11.0`, in `dependencies`)

- [#2559](https://github.com/Urigo/accounter-fullstack/pull/2559)
  [`a7fc425`](https://github.com/Urigo/accounter-fullstack/commit/a7fc4250e5f7141b0f64e651c1103f38fae2a3dd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.3)
    (from `5.90.2`, in `dependencies`)
  - Updated dependency [`chart.js@4.5.1` ↗︎](https://www.npmjs.com/package/chart.js/v/4.5.1) (from
    `4.5.0`, in `dependencies`)
  - Updated dependency
    [`html2canvas-pro@1.5.12` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/1.5.12) (from
    `1.5.11`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.9.4` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.9.4) (from
    `7.9.3`, in `dependencies`)

- [#2565](https://github.com/Urigo/accounter-fullstack/pull/2565)
  [`268713c`](https://github.com/Urigo/accounter-fullstack/commit/268713c583018b011c486d562fbdc8647cb93088)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.65.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.65.0) (from
    `7.64.0`, in `dependencies`)

- [#2578](https://github.com/Urigo/accounter-fullstack/pull/2578)
  [`617086f`](https://github.com/Urigo/accounter-fullstack/commit/617086f2d21bec14670f9b1c5e55e5146d154ebf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.546.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.546.0) (from
    `0.545.0`, in `dependencies`)

- [#2582](https://github.com/Urigo/accounter-fullstack/pull/2582)
  [`32276b4`](https://github.com/Urigo/accounter-fullstack/commit/32276b47e164f0976fcdd5523fa5e26f0704014f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@radix-ui/react-progress@^1.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-progress/v/1.1.7)
    (to `dependencies`)

- [#2587](https://github.com/Urigo/accounter-fullstack/pull/2587)
  [`eaf61c3`](https://github.com/Urigo/accounter-fullstack/commit/eaf61c36d916e8363352d9b18e6b124f0333b437)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.5)
    (from `5.90.3`, in `dependencies`)

- [#2594](https://github.com/Urigo/accounter-fullstack/pull/2594)
  [`d23a9a2`](https://github.com/Urigo/accounter-fullstack/commit/d23a9a29af7c52662e3c07c5286867ea54ca4bd6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.5)
    (from `5.90.3`, in `dependencies`)

- [#2618](https://github.com/Urigo/accounter-fullstack/pull/2618)
  [`5d24324`](https://github.com/Urigo/accounter-fullstack/commit/5d24324d9f5ba6e5875a331afe55d999e510451f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.5)
    (from `5.90.3`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.546.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.546.0) (from
    `0.545.0`, in `dependencies`)
  - Added dependency
    [`@radix-ui/react-progress@^1.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-progress/v/1.1.7)
    (to `dependencies`)

- [#2621](https://github.com/Urigo/accounter-fullstack/pull/2621)
  [`164cdb9`](https://github.com/Urigo/accounter-fullstack/commit/164cdb9240ae333c7eb6542610378a8c11229764)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.547.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.547.0) (from
    `0.546.0`, in `dependencies`)

- [#2626](https://github.com/Urigo/accounter-fullstack/pull/2626)
  [`b2049c0`](https://github.com/Urigo/accounter-fullstack/commit/b2049c0a242afb4dc1f63366a6e4611050b3c7c0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.548.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.548.0) (from
    `0.546.0`, in `dependencies`)

- [#2629](https://github.com/Urigo/accounter-fullstack/pull/2629)
  [`6244c1b`](https://github.com/Urigo/accounter-fullstack/commit/6244c1bbafa7029f426bdaf796d830ff62cee006)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.548.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.548.0) (from
    `0.546.0`, in `dependencies`)

- [#2634](https://github.com/Urigo/accounter-fullstack/pull/2634)
  [`b05ab20`](https://github.com/Urigo/accounter-fullstack/commit/b05ab20692349fbc7b74f36d9f0f19c02f5ba9a3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.548.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.548.0) (from
    `0.546.0`, in `dependencies`)

- [#2635](https://github.com/Urigo/accounter-fullstack/pull/2635)
  [`f7d7dda`](https://github.com/Urigo/accounter-fullstack/commit/f7d7ddaf9e7e1a76649c5d9609659a737ec80c6c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.548.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.548.0) (from
    `0.547.0`, in `dependencies`)

- [#2644](https://github.com/Urigo/accounter-fullstack/pull/2644)
  [`7f9f9be`](https://github.com/Urigo/accounter-fullstack/commit/7f9f9be25556b5f66f430a5f660a71ef1b1b3464)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.9.5` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.9.5) (from
    `7.9.4`, in `dependencies`)

- [#2646](https://github.com/Urigo/accounter-fullstack/pull/2646)
  [`1c8d288`](https://github.com/Urigo/accounter-fullstack/commit/1c8d28840c2c54a3948cd965695e16f84f0fccf2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.9.5` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.9.5) (from
    `7.9.4`, in `dependencies`)

- [#2647](https://github.com/Urigo/accounter-fullstack/pull/2647)
  [`f171a4a`](https://github.com/Urigo/accounter-fullstack/commit/f171a4a83c5f30b0135c72991b4796677223ff39)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.6` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.6)
    (from `5.90.5`, in `dependencies`)
  - Updated dependency [`dayjs@1.11.19` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.19) (from
    `1.11.18`, in `dependencies`)

- [#2650](https://github.com/Urigo/accounter-fullstack/pull/2650)
  [`54b3bcf`](https://github.com/Urigo/accounter-fullstack/commit/54b3bcf7a9c3b5a41c3935382947958f6503cb40)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.552.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.552.0) (from
    `0.548.0`, in `dependencies`)

- [#2652](https://github.com/Urigo/accounter-fullstack/pull/2652)
  [`a56b82e`](https://github.com/Urigo/accounter-fullstack/commit/a56b82e4b224d46e73854eb1353a106aeb1692bb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.66.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.66.0) (from
    `7.65.0`, in `dependencies`)

- [#2654](https://github.com/Urigo/accounter-fullstack/pull/2654)
  [`7fef068`](https://github.com/Urigo/accounter-fullstack/commit/7fef0682c7316153ae5ffde42f97ce7284dd4c9a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`graphql@16.12.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.12.0) (from
    `16.11.0`, in `dependencies`)

- [#2655](https://github.com/Urigo/accounter-fullstack/pull/2655)
  [`e3dc806`](https://github.com/Urigo/accounter-fullstack/commit/e3dc80677201cdbdd038953b572486c25119989e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@5.4.394` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.4.394)
    (from `5.4.296`, in `dependencies`)

- [#2657](https://github.com/Urigo/accounter-fullstack/pull/2657)
  [`1ddbe5e`](https://github.com/Urigo/accounter-fullstack/commit/1ddbe5e5bff1be6a85793a92556f84914cf5af46)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@5.4.394` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.4.394)
    (from `5.4.296`, in `dependencies`)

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
    [`@mui/material@7.3.5` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.3.5) (from `7.3.4`, in
    `dependencies`)
  - Updated dependency
    [`@radix-ui/react-avatar@1.1.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.11)
    (from `1.1.10`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-label@2.1.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-label/v/2.1.8)
    (from `2.1.7`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-separator@1.1.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-separator/v/1.1.8)
    (from `1.1.7`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-slot@1.2.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-slot/v/1.2.4)
    (from `1.2.3`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.90.7` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.7)
    (from `5.90.6`, in `dependencies`)

- [#2681](https://github.com/Urigo/accounter-fullstack/pull/2681)
  [`fb6bc23`](https://github.com/Urigo/accounter-fullstack/commit/fb6bc23c918f7404ff27d6a31731a975aff716e3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.553.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.553.0) (from
    `0.552.0`, in `dependencies`)

- [#2685](https://github.com/Urigo/accounter-fullstack/pull/2685)
  [`80402e0`](https://github.com/Urigo/accounter-fullstack/commit/80402e07198a7c6bb78aa9402df7ea4ead779411)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`html2canvas-pro@1.5.13` ↗︎](https://www.npmjs.com/package/html2canvas-pro/v/1.5.13) (from
    `1.5.12`, in `dependencies`)

- [#2686](https://github.com/Urigo/accounter-fullstack/pull/2686)
  [`d2de85b`](https://github.com/Urigo/accounter-fullstack/commit/d2de85bcca84d25a6fe9083518225c3073b5fe3f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@3.4.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.4.0) (from `3.3.1`,
    in `dependencies`)

- [#2687](https://github.com/Urigo/accounter-fullstack/pull/2687)
  [`051f82a`](https://github.com/Urigo/accounter-fullstack/commit/051f82aaf9f49dc49875a52e18713f6ed7b3408f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.9` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.9)
    (from `5.90.7`, in `dependencies`)
  - Updated dependency
    [`json-bigint-patch@0.0.9` ↗︎](https://www.npmjs.com/package/json-bigint-patch/v/0.0.9) (from
    `0.0.8`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.9.6` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.9.6) (from
    `7.9.5`, in `dependencies`)

- [#2708](https://github.com/Urigo/accounter-fullstack/pull/2708)
  [`b1d072a`](https://github.com/Urigo/accounter-fullstack/commit/b1d072a07faf79d83a9bef132c0a71391ea3e0b5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.10` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.10)
    (from `5.90.9`, in `dependencies`)

- [#2713](https://github.com/Urigo/accounter-fullstack/pull/2713)
  [`dd63d6b`](https://github.com/Urigo/accounter-fullstack/commit/dd63d6b272a8e842d4b9277ded98799a000867d5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.554.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.554.0) (from
    `0.553.0`, in `dependencies`)

- [#2721](https://github.com/Urigo/accounter-fullstack/pull/2721)
  [`2a5bddd`](https://github.com/Urigo/accounter-fullstack/commit/2a5bddd48ce2ef233d50b4c0c9fc91b94ba01585)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.66.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.66.1) (from
    `7.66.0`, in `dependencies`)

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

- [#2600](https://github.com/Urigo/accounter-fullstack/pull/2600)
  [`812ee1c`](https://github.com/Urigo/accounter-fullstack/commit/812ee1c87da4f13dd960fd43b5103dd4138197c6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **React Router v6 Migration**: The
  application's navigation has been significantly refactored to leverage React Router v6's
  declarative API, replacing `useMatch` with `useParams` and standard `<a>` tags with `<Link>`
  components for improved client-side routing and performance.
  - **Centralized Route Management**: All application routes are now defined in a single, type-safe
    `ROUTES` object, enhancing maintainability and ensuring consistency across navigation links. The
    router configuration has been moved to an object-based structure, enabling advanced features
    like loaders and error boundaries.
  - **Enhanced User Experience**: New features include a global error boundary for graceful handling
    of routing errors (e.g., 404, 401, 500), a navigation progress indicator for smoother
    transitions between pages, dynamic document titles, and a breadcrumbs component to improve user
    orientation within the application.
  - **Data Prefetching with Loaders**: Route loaders have been introduced to prefetch necessary data
    (e.g., business and charge details) before components render, leading to faster perceived page
    loads. Authentication and authorization checks are also integrated into these loaders.
  - **Refactored Button Components**: Legacy `Button` and `ButtonWithLabel` components have been
    removed and replaced with a unified `ui/button.js` component, standardizing button styling and
    behavior across the application.
  - **Dedicated URQL Client for Loaders**: A new singleton URQL client (`urql-client.ts`) has been
    implemented specifically for use within route loaders, ensuring data fetching in loaders is
    independent of React's context system.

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

- [#2560](https://github.com/Urigo/accounter-fullstack/pull/2560)
  [`b301705`](https://github.com/Urigo/accounter-fullstack/commit/b301705c0d6c09e9f5e4818934a2a371a9962ab0)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Refactored Actions Column**: The logic
  for displaying action buttons (edit, charge) in the transactions table has been extracted from the
  main `columns` array into a new, dedicated `actionsColumn` definition, improving modularity.
  - **Conditional Actions Column Rendering**: The newly created `actionsColumn` is now conditionally
    added to the transactions table. It will only appear if either `enableEdit` or
    `enableChargeLink` props are true, making the table more dynamic and adaptable.

- [#2609](https://github.com/Urigo/accounter-fullstack/pull/2609)
  [`031f5c3`](https://github.com/Urigo/accounter-fullstack/commit/031f5c3b7ddf8e0a851d8b7c418aba66b32b655f)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Centralized Error Handling**:
  Implemented a centralized approach to handle GraphQL network and operation errors within the URQL
  client configuration, ensuring consistent error feedback across the application.
  - **User-Friendly Notifications**: Integrated the `sonner` toast library to display clear and
    concise toast notifications for network connectivity issues and general GraphQL operation
    failures, improving the user experience.
  - **Refined Data Loader Logic**: Simplified data loaders by removing generic GraphQL error checks,
    allowing them to focus on specific application-level errors (e.g., 404 Not Found) that should
    trigger error boundaries, while other errors are handled by the new toast system.
  - **Authentication Error Prioritization**: Ensured that authentication-related GraphQL errors
    (e.g., `FORBIDDEN`) continue to trigger navigation to the login page, with these errors
    explicitly skipped by the new toast notification system to avoid redundant alerts.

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

- [#2634](https://github.com/Urigo/accounter-fullstack/pull/2634)
  [`b05ab20`](https://github.com/Urigo/accounter-fullstack/commit/b05ab20692349fbc7b74f36d9f0f19c02f5ba9a3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Centralized Routing**: Introduced a new
  `ROUTES` object to centralize and standardize all application routing, replacing numerous ad-hoc
  URL construction functions and hardcoded paths.
  - **Removed Redundant Functions**: Eliminated several `getHref` and `encodeFilters` utility
    functions across various components, simplifying the codebase and reducing duplication.
  - **Improved Navigation Consistency**: Updated `Link` components and navigation calls to
    consistently use the new `ROUTES` object, ensuring a uniform approach to client-side routing.
  - **Enhanced UX for Table Rows**: Modified table rows in `BusinessExtendedInfo` to make the entire
    row clickable for navigation to charge detail pages, improving user experience.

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

- [#2724](https://github.com/Urigo/accounter-fullstack/pull/2724)
  [`3786cb9`](https://github.com/Urigo/accounter-fullstack/commit/3786cb96edd00630f191232a3705b36931b12194)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Table Library Migration**: The business
  ledger UI has been migrated from `@mantine/core` to `@tanstack/react-table`, enhancing table
  functionality and performance.
  - **Modular Column and Cell Structure**: Introduced dedicated files for column definitions and
    individual cell components, improving code organization and reusability.
  - **Enhanced User Interactivity**: Added global search, sorting, and dynamic column visibility
    controls to the ledger table, allowing users to customize their view.
  - **Dedicated Full-Page Ledger View**: A new "Fullscreen" button provides access to an expanded,
    dedicated page for detailed business ledger analysis.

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

- [#2655](https://github.com/Urigo/accounter-fullstack/pull/2655)
  [`e3dc806`](https://github.com/Urigo/accounter-fullstack/commit/e3dc80677201cdbdd038953b572486c25119989e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - Introduced a new `ClientIntegrations`
  GraphQL type with a JSONB-backed structure
  - Migrated `green_invoice_id` and `hive_id` columns to a unified `integrations` JSONB field
  - Added validation helper using Zod schema for client integrations
  - Updated GraphQL resolvers to use the new structure, with `GreenInvoiceClient` now resolving as a
    string ID
  - Activate integrations section in the client management UI to reflect backend changes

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
    [`@tanstack/react-query@5.85.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.85.5)
    (from `5.84.2`, in `dependencies`)
  - Updated dependency
    [`react-day-picker@9.9.0` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.9.0) (from
    `9.8.1`, in `dependencies`)

- [#2431](https://github.com/Urigo/accounter-fullstack/pull/2431)
  [`ba17ccf`](https://github.com/Urigo/accounter-fullstack/commit/ba17ccf0b15293482de55a1cc7a61ff96c1fc757)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-accordion@1.2.12` ↗︎](https://www.npmjs.com/package/@radix-ui/react-accordion/v/1.2.12)
    (from `1.2.11`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-checkbox@1.3.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.3.3)
    (from `1.3.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-collapsible@1.1.12` ↗︎](https://www.npmjs.com/package/@radix-ui/react-collapsible/v/1.1.12)
    (from `1.1.11`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.15` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.15)
    (from `1.1.14`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.16` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.16)
    (from `2.1.15`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-popover@1.1.15` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.15)
    (from `1.1.14`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.10` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.10)
    (from `1.2.9`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.2.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.2.6)
    (from `2.2.5`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-switch@1.2.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-switch/v/1.2.6)
    (from `1.2.5`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tabs@1.1.13` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.13)
    (from `1.1.12`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toggle@1.1.10` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toggle/v/1.1.10)
    (from `1.1.9`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.2.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.2.8)
    (from `1.2.7`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.8.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.8.1) (from
    `7.8.0`, in `dependencies`)

- [#2432](https://github.com/Urigo/accounter-fullstack/pull/2432)
  [`e6b4c58`](https://github.com/Urigo/accounter-fullstack/commit/e6b4c5801e3437761dc4d39dbfcc8584499878b1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.85.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.85.5)
    (from `5.84.2`, in `dependencies`)

- [#2439](https://github.com/Urigo/accounter-fullstack/pull/2439)
  [`78591b1`](https://github.com/Urigo/accounter-fullstack/commit/78591b11cfbb8faf23c6c5aa018b6af53d0e7548)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@9.9.0` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.9.0) (from
    `9.8.1`, in `dependencies`)

- [#2441](https://github.com/Urigo/accounter-fullstack/pull/2441)
  [`8a556ab`](https://github.com/Urigo/accounter-fullstack/commit/8a556ab540bfe017c2de512a7e5fd034f370b163)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.540.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.540.0) (from
    `0.539.0`, in `dependencies`)

- [#2444](https://github.com/Urigo/accounter-fullstack/pull/2444)
  [`6b530f5`](https://github.com/Urigo/accounter-fullstack/commit/6b530f551f1fc559913d966a6e93874338704d9c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zustand@5.0.8` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.8) (from
    `5.0.7`, in `dependencies`)

- [#2446](https://github.com/Urigo/accounter-fullstack/pull/2446)
  [`c56e276`](https://github.com/Urigo/accounter-fullstack/commit/c56e276f6e2addab88cd9fcd11b68fbc15c6f41a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`iconv-lite@0.7.0` ↗︎](https://www.npmjs.com/package/iconv-lite/v/0.7.0)
    (from `0.6.3`, in `dependencies`)

- [#2454](https://github.com/Urigo/accounter-fullstack/pull/2454)
  [`8743024`](https://github.com/Urigo/accounter-fullstack/commit/874302411eb32cd2060df1da534de644b76507f4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.541.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.541.0) (from
    `0.540.0`, in `dependencies`)

- [#2456](https://github.com/Urigo/accounter-fullstack/pull/2456)
  [`3fe961a`](https://github.com/Urigo/accounter-fullstack/commit/3fe961a8338359ed544ce4de5730a1898fb1cc43)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.0` ↗︎](https://www.npmjs.com/package/zod/v/4.1.0) (from `4.0.17`, in
    `dependencies`)

- [#2457](https://github.com/Urigo/accounter-fullstack/pull/2457)
  [`16b0040`](https://github.com/Urigo/accounter-fullstack/commit/16b0040862d1bf9d65eb9829e8eb33117d60a1c2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.8.2` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.8.2) (from
    `7.8.1`, in `dependencies`)
  - Updated dependency [`zod@4.1.1` ↗︎](https://www.npmjs.com/package/zod/v/4.1.1) (from `4.1.0`, in
    `dependencies`)

- [#2465](https://github.com/Urigo/accounter-fullstack/pull/2465)
  [`822e851`](https://github.com/Urigo/accounter-fullstack/commit/822e851c27c872e8ead2d263c34df6789a16cbea)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.542.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.542.0) (from
    `0.541.0`, in `dependencies`)

- [#2469](https://github.com/Urigo/accounter-fullstack/pull/2469)
  [`7176d0d`](https://github.com/Urigo/accounter-fullstack/commit/7176d0d3e1808cc1800e1cabe121b380f0480d63)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.3` ↗︎](https://www.npmjs.com/package/zod/v/4.1.3) (from `4.1.1`, in
    `dependencies`)

- [#2471](https://github.com/Urigo/accounter-fullstack/pull/2471)
  [`0675d71`](https://github.com/Urigo/accounter-fullstack/commit/0675d71ce97b03d4b8b499f8d6c86b27ee2f348a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dayjs@1.11.14` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.14) (from
    `1.11.13`, in `dependencies`)

- [#2474](https://github.com/Urigo/accounter-fullstack/pull/2474)
  [`47e09cb`](https://github.com/Urigo/accounter-fullstack/commit/47e09cb18009e40e8d08feef18b8446d458e2608)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`urql@5.0.1` ↗︎](https://www.npmjs.com/package/urql/v/5.0.1) (from `5.0.0`,
    in `dependencies`)

- [#2478](https://github.com/Urigo/accounter-fullstack/pull/2478)
  [`86e628e`](https://github.com/Urigo/accounter-fullstack/commit/86e628e40cc0d8fac239cfea2563326094013df4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.3.2` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.3.2) (from `7.3.1`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.85.8` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.85.8)
    (from `5.85.5`, in `dependencies`)
  - Updated dependency [`dayjs@1.11.18` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.18) (from
    `1.11.14`, in `dependencies`)
  - Updated dependency [`pdfjs-dist@5.4.149` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.4.149)
    (from `5.4.54`, in `dependencies`)
  - Updated dependency [`zod@4.1.5` ↗︎](https://www.npmjs.com/package/zod/v/4.1.5) (from `4.1.3`, in
    `dependencies`)

- [#2479](https://github.com/Urigo/accounter-fullstack/pull/2479)
  [`f8298b1`](https://github.com/Urigo/accounter-fullstack/commit/f8298b1b9ecb323122dc864d18613cdf4b7345c8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.85.9` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.85.9)
    (from `5.85.8`, in `dependencies`)

- [#2483](https://github.com/Urigo/accounter-fullstack/pull/2483)
  [`43760d7`](https://github.com/Urigo/accounter-fullstack/commit/43760d77cb29ea44257d37ca0bc7a97e17aa1c89)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@5.2.2` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.2.2) (from
    `5.2.1`, in `dependencies`)
  - Updated dependency [`dotenv@17.2.2` ↗︎](https://www.npmjs.com/package/dotenv/v/17.2.2) (from
    `17.2.1`, in `dependencies`)
  - Updated dependency [`zod@4.1.8` ↗︎](https://www.npmjs.com/package/zod/v/4.1.8) (from `4.1.5`, in
    `dependencies`)

- [#2486](https://github.com/Urigo/accounter-fullstack/pull/2486)
  [`c7e12c3`](https://github.com/Urigo/accounter-fullstack/commit/c7e12c3207b4cd7437ea94d10b93e3aaee187a66)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.86.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.86.0)
    (from `5.85.9`, in `dependencies`)

- [#2489](https://github.com/Urigo/accounter-fullstack/pull/2489)
  [`05129a7`](https://github.com/Urigo/accounter-fullstack/commit/05129a7913520dcbc129fcac05787280834db8a5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.87.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.87.4)
    (from `5.85.9`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.544.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.544.0) (from
    `0.542.0`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.9.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.9.1) (from
    `7.8.2`, in `dependencies`)

- [#2495](https://github.com/Urigo/accounter-fullstack/pull/2495)
  [`4c4bd39`](https://github.com/Urigo/accounter-fullstack/commit/4c4bd3920a209a2ebf9986b764debb495039d420)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.543.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.543.0) (from
    `0.542.0`, in `dependencies`)

- [#2499](https://github.com/Urigo/accounter-fullstack/pull/2499)
  [`4e931f8`](https://github.com/Urigo/accounter-fullstack/commit/4e931f8767ae1a6a2ed10a120147ca42c2730273)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.87.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.87.4)
    (from `5.85.9`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.544.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.544.0) (from
    `0.542.0`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.9.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.9.1) (from
    `7.8.2`, in `dependencies`)

- [#2501](https://github.com/Urigo/accounter-fullstack/pull/2501)
  [`f3bd230`](https://github.com/Urigo/accounter-fullstack/commit/f3bd23038bbc4068845963bec71d4eccac68f1fc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.9.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.9.1) (from
    `7.8.2`, in `dependencies`)

- [#2502](https://github.com/Urigo/accounter-fullstack/pull/2502)
  [`a3f7d3f`](https://github.com/Urigo/accounter-fullstack/commit/a3f7d3f5ef973f3796d52357c9d3156684bef222)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.544.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.544.0) (from
    `0.543.0`, in `dependencies`)

- [#2503](https://github.com/Urigo/accounter-fullstack/pull/2503)
  [`e250d6e`](https://github.com/Urigo/accounter-fullstack/commit/e250d6ea7f16b5a2d8c4a84fbc1a6eb194380bbf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.87.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.87.4)
    (from `5.86.0`, in `dependencies`)

- [#2504](https://github.com/Urigo/accounter-fullstack/pull/2504)
  [`ba70917`](https://github.com/Urigo/accounter-fullstack/commit/ba709176e0a1150fda91c64ff8b7ebcaaf56891d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@9.10.0` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.10.0) (from
    `9.9.0`, in `dependencies`)

- [#2511](https://github.com/Urigo/accounter-fullstack/pull/2511)
  [`a4b5489`](https://github.com/Urigo/accounter-fullstack/commit/a4b5489f66b89942713c31d55372dba85d632774)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.89.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.89.0)
    (from `5.87.4`, in `dependencies`)

- [#2512](https://github.com/Urigo/accounter-fullstack/pull/2512)
  [`590823c`](https://github.com/Urigo/accounter-fullstack/commit/590823cf7105b018a3127abc2343ac714f2845ac)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@4.1.9` ↗︎](https://www.npmjs.com/package/zod/v/4.1.9) (from `4.1.8`, in
    `dependencies`)

- [#2522](https://github.com/Urigo/accounter-fullstack/pull/2522)
  [`df6b635`](https://github.com/Urigo/accounter-fullstack/commit/df6b63558a951ae7a318515d1d8b86b1b49a74a0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.2)
    (from `5.90.1`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.9.3` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.9.3) (from
    `7.9.1`, in `dependencies`)
  - Updated dependency [`zod@4.1.11` ↗︎](https://www.npmjs.com/package/zod/v/4.1.11) (from `4.1.9`,
    in `dependencies`)

- [#2524](https://github.com/Urigo/accounter-fullstack/pull/2524)
  [`8b4156d`](https://github.com/Urigo/accounter-fullstack/commit/8b4156d7aec44602d2eb5f08eb26cda94cb06f24)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.63.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.63.0) (from
    `7.62.0`, in `dependencies`)

- [#2525](https://github.com/Urigo/accounter-fullstack/pull/2525)
  [`f074a9e`](https://github.com/Urigo/accounter-fullstack/commit/f074a9ecab3728b5c5564b132561970ea6662ef2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@9.11.0` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.11.0) (from
    `9.10.0`, in `dependencies`)

- [#2528](https://github.com/Urigo/accounter-fullstack/pull/2528)
  [`9510aab`](https://github.com/Urigo/accounter-fullstack/commit/9510aab1dbece6c08f5038b165a0d754b409d226)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.90.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.90.1)
    (from `5.89.0`, in `dependencies`)

- [#2520](https://github.com/Urigo/accounter-fullstack/pull/2520)
  [`b7b2776`](https://github.com/Urigo/accounter-fullstack/commit/b7b2776d29905ba6966f5f37635e03b8c58289d9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **New Feature**: An 'Issue Document'
  button has been added to the charge's extended information menu, providing a new action for users.
  - **Modal Integration**: Clicking the new 'Issue Document' button now opens a
    `PreviewDocumentModal`, allowing users to preview and manage documents related to the charge.

- [#2466](https://github.com/Urigo/accounter-fullstack/pull/2466)
  [`afdc9bf`](https://github.com/Urigo/accounter-fullstack/commit/afdc9bf6def07a69893c8087f8635b3e86570bdf)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Improved 404 Handling**: A dedicated
  `PageNotFound` component has been created to provide a consistent and user-friendly experience
  when users navigate to non-existent URLs.
  - **Dedicated Network Error Page**: A new `NetworkError` component has been introduced to clearly
    inform users about connectivity issues with the server, guiding them to check their internet
    connection.
  - **Centralized 404 Routing**: The application's routing has been updated to utilize the new
    `PageNotFound` component for all unmatched routes, centralizing 404 display logic.
  - **Proactive Network Error Redirection**: The `urql` provider now includes enhanced error
    handling that detects network-related errors and automatically redirects the user to the new
    `NetworkError` page, preventing generic error displays.
  - **Robust Error Property Access**: Optional chaining has been applied to error property access
    within the `urql` provider's authentication error checks, making the code more resilient to
    unexpected error structures.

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

## 0.0.6

### Patch Changes

- [#2252](https://github.com/Urigo/accounter-fullstack/pull/2252)
  [`f783100`](https://github.com/Urigo/accounter-fullstack/commit/f783100e05aa0aeb4bd5587760d098613cb2e24f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@5.2.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.2.1) (from
    `5.2.0`, in `dependencies`)
  - Updated dependency [`dotenv@17.2.1` ↗︎](https://www.npmjs.com/package/dotenv/v/17.2.1) (from
    `16.6.1`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.534.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.534.0) (from
    `0.533.0`, in `dependencies`)

- [#2255](https://github.com/Urigo/accounter-fullstack/pull/2255)
  [`7c0f499`](https://github.com/Urigo/accounter-fullstack/commit/7c0f499adefb0c76e802fc4bb0e50c74f48ea550)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.2.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.2.0) (from `7.1.2`, in
    `dependencies`)

- [#2268](https://github.com/Urigo/accounter-fullstack/pull/2268)
  [`1069779`](https://github.com/Urigo/accounter-fullstack/commit/1069779e986bbdb9f5d1ef8c1f25ccd66e2b1691)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.71` ↗︎](https://www.npmjs.com/package/zod/v/3.25.71) (from
    `3.25.67`, in `dependencies`)

- [#2269](https://github.com/Urigo/accounter-fullstack/pull/2269)
  [`6247b09`](https://github.com/Urigo/accounter-fullstack/commit/6247b0975e776243c8b5dbafd5d45b496d970387)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`sonner@2.0.6` ↗︎](https://www.npmjs.com/package/sonner/v/2.0.6) (from
    `2.0.5`, in `dependencies`)

- [#2270](https://github.com/Urigo/accounter-fullstack/pull/2270)
  [`2c85bd9`](https://github.com/Urigo/accounter-fullstack/commit/2c85bd9319f9fff8c91c0fa979c3c966e6c6b181)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.60.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.60.0) (from
    `7.59.0`, in `dependencies`)

- [#2271](https://github.com/Urigo/accounter-fullstack/pull/2271)
  [`ccb731c`](https://github.com/Urigo/accounter-fullstack/commit/ccb731c3de7cd413c9e171fc91e4c37f2b7af58d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-day-picker@9.8.0` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.8.0) (from
    `9.7.0`, in `dependencies`)

- [#2273](https://github.com/Urigo/accounter-fullstack/pull/2273)
  [`dc6fae4`](https://github.com/Urigo/accounter-fullstack/commit/dc6fae4ae197f8ec12e426bb773cfb88fa111a46)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.74` ↗︎](https://www.npmjs.com/package/zod/v/3.25.74) (from
    `3.25.71`, in `dependencies`)

- [#2276](https://github.com/Urigo/accounter-fullstack/pull/2276)
  [`f06a153`](https://github.com/Urigo/accounter-fullstack/commit/f06a1538bcdb3d42598a028950e70f6396a19308)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`decimal.js@10.6.0` ↗︎](https://www.npmjs.com/package/decimal.js/v/10.6.0)
    (from `10.5.0`, in `dependencies`)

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
  - Updated dependency [`zod@3.25.76` ↗︎](https://www.npmjs.com/package/zod/v/3.25.76) (from
    `3.25.75`, in `dependencies`)

- [#2289](https://github.com/Urigo/accounter-fullstack/pull/2289)
  [`bd7a74b`](https://github.com/Urigo/accounter-fullstack/commit/bd7a74b173994b6449d250e4868509a1243e5af6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.82.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.82.0)
    (from `5.81.5`, in `dependencies`)
  - Updated dependency [`zod@3.25.76` ↗︎](https://www.npmjs.com/package/zod/v/3.25.76) (from
    `3.25.75`, in `dependencies`)

- [#2290](https://github.com/Urigo/accounter-fullstack/pull/2290)
  [`05be973`](https://github.com/Urigo/accounter-fullstack/commit/05be9732234a0e348cee6292ee36fed29c06a826)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.82.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.82.0)
    (from `5.81.5`, in `dependencies`)

- [#2292](https://github.com/Urigo/accounter-fullstack/pull/2292)
  [`6c797c6`](https://github.com/Urigo/accounter-fullstack/commit/6c797c6f885ee1d45395a76089f92a95483d5d3a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.82.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.82.0)
    (from `5.81.5`, in `dependencies`)
  - Updated dependency [`zod@3.25.76` ↗︎](https://www.npmjs.com/package/zod/v/3.25.76) (from
    `3.25.75`, in `dependencies`)

- [#2294](https://github.com/Urigo/accounter-fullstack/pull/2294)
  [`41546ae`](https://github.com/Urigo/accounter-fullstack/commit/41546aed665c3458fe90676bfcd5d62c59d82d23)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`csv-parse@6.0.0` ↗︎](https://www.npmjs.com/package/csv-parse/v/6.0.0) (from
    `5.6.0`, in `dependencies`)

- [#2297](https://github.com/Urigo/accounter-fullstack/pull/2297)
  [`102a854`](https://github.com/Urigo/accounter-fullstack/commit/102a854db16390151492b6e978d8ec707862bb13)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.83.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.83.0)
    (from `5.82.0`, in `dependencies`)

- [#2302](https://github.com/Urigo/accounter-fullstack/pull/2302)
  [`77eefa0`](https://github.com/Urigo/accounter-fullstack/commit/77eefa09a92d743ef60eaf15c65d707c3eec92de)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@minoru/react-dnd-treeview@3.5.3` ↗︎](https://www.npmjs.com/package/@minoru/react-dnd-treeview/v/3.5.3)
    (from `3.5.2`, in `dependencies`)

- [#2306](https://github.com/Urigo/accounter-fullstack/pull/2306)
  [`a491206`](https://github.com/Urigo/accounter-fullstack/commit/a491206eeedf25ddab8e308a409357d841673062)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@minoru/react-dnd-treeview@3.5.3` ↗︎](https://www.npmjs.com/package/@minoru/react-dnd-treeview/v/3.5.3)
    (from `3.5.2`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.83.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.83.0)
    (from `5.82.0`, in `dependencies`)

- [#2318](https://github.com/Urigo/accounter-fullstack/pull/2318)
  [`91f296d`](https://github.com/Urigo/accounter-fullstack/commit/91f296dae1bea4ec3272b749d1ecbb1873ebf114)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`csv-parse@6.1.0` ↗︎](https://www.npmjs.com/package/csv-parse/v/6.1.0) (from
    `6.0.0`, in `dependencies`)

- [#2319](https://github.com/Urigo/accounter-fullstack/pull/2319)
  [`e52ff28`](https://github.com/Urigo/accounter-fullstack/commit/e52ff282272ef3fa8ee46e72b9072b2ea105af93)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.7.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.7.0) (from
    `7.6.3`, in `dependencies`)

- [#2322](https://github.com/Urigo/accounter-fullstack/pull/2322)
  [`408b287`](https://github.com/Urigo/accounter-fullstack/commit/408b287588f1753776cd98755383fc269d7410fb)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`iconv-lite@0.6.3` ↗︎](https://www.npmjs.com/package/iconv-lite/v/0.6.3) (to
    `dependencies`)

- [#2329](https://github.com/Urigo/accounter-fullstack/pull/2329)
  [`8e14e53`](https://github.com/Urigo/accounter-fullstack/commit/8e14e53e0d058f126a07e8a6a4d1f21f17baedf8)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Removed dependency
    [`tabler-icons-react@1.56.0` ↗︎](https://www.npmjs.com/package/tabler-icons-react/v/1.56.0) (from
    `dependencies`)

- [#2334](https://github.com/Urigo/accounter-fullstack/pull/2334)
  [`0c6ac6c`](https://github.com/Urigo/accounter-fullstack/commit/0c6ac6c0fd8d7afe96ce26260a514ccb682e621b)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`pdfjs-dist@5.3.93` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.3.93) (to
    `dependencies`)

- [#2341](https://github.com/Urigo/accounter-fullstack/pull/2341)
  [`1a04f89`](https://github.com/Urigo/accounter-fullstack/commit/1a04f89f124b68054fb843024e08710e038ad11f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.61.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.61.1) (from
    `7.60.0`, in `dependencies`)

- [#2345](https://github.com/Urigo/accounter-fullstack/pull/2345)
  [`54384ea`](https://github.com/Urigo/accounter-fullstack/commit/54384ea7d61302b629182c75659656c8ea243203)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.7.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.7.1) (from
    `7.7.0`, in `dependencies`)

- [#2346](https://github.com/Urigo/accounter-fullstack/pull/2346)
  [`93fc222`](https://github.com/Urigo/accounter-fullstack/commit/93fc222d815e006ebaab2f8ac20218d992c07ea7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@5.2.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.2.0) (from
    `5.1.1`, in `dependencies`)

- [#2348](https://github.com/Urigo/accounter-fullstack/pull/2348)
  [`bfda977`](https://github.com/Urigo/accounter-fullstack/commit/bfda9776c2c1c25f4d7a01996bbfc18da2c7a939)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.526.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.526.0) (from
    `0.525.0`, in `dependencies`)

- [#2352](https://github.com/Urigo/accounter-fullstack/pull/2352)
  [`bc41ceb`](https://github.com/Urigo/accounter-fullstack/commit/bc41ceb7fcb41171ce76a58883d39467aa383308)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`react@19.1.1` ↗︎](https://www.npmjs.com/package/react/v/19.1.1) (from
    `19.1.0`, in `dependencies`)
  - Updated dependency
    [`react-day-picker@9.8.1` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.8.1) (from
    `9.8.0`, in `dependencies`)
  - Updated dependency [`react-dom@19.1.1` ↗︎](https://www.npmjs.com/package/react-dom/v/19.1.1)
    (from `19.1.0`, in `dependencies`)

- [#2353](https://github.com/Urigo/accounter-fullstack/pull/2353)
  [`b2e8aef`](https://github.com/Urigo/accounter-fullstack/commit/b2e8aef28c0f76cc0ca2dd44bb78e489ed3d28d1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.533.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.533.0) (from
    `0.526.0`, in `dependencies`)

- [#2354](https://github.com/Urigo/accounter-fullstack/pull/2354)
  [`e674928`](https://github.com/Urigo/accounter-fullstack/commit/e674928278f378b6fb1b771403c300c28df5da8c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@5.2.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.2.1) (from
    `5.2.0`, in `dependencies`)

- [#2356](https://github.com/Urigo/accounter-fullstack/pull/2356)
  [`e41cfc1`](https://github.com/Urigo/accounter-fullstack/commit/e41cfc1f4f3c643a854b9a144244dde9f8154577)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.534.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.534.0) (from
    `0.533.0`, in `dependencies`)

- [#2364](https://github.com/Urigo/accounter-fullstack/pull/2364)
  [`e015169`](https://github.com/Urigo/accounter-fullstack/commit/e015169e48ec60a5ef1bf819616215ba1d5c88ab)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zustand@5.0.7` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.7) (from
    `5.0.6`, in `dependencies`)

- [#2366](https://github.com/Urigo/accounter-fullstack/pull/2366)
  [`710fd4e`](https://github.com/Urigo/accounter-fullstack/commit/710fd4e768f2c4a6cffed0bc275d28c2d69c9035)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.535.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.535.0) (from
    `0.534.0`, in `dependencies`)

- [#2370](https://github.com/Urigo/accounter-fullstack/pull/2370)
  [`34b6b44`](https://github.com/Urigo/accounter-fullstack/commit/34b6b44f24fde67820a1f9e10021691fd3998719)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.84.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.84.0)
    (from `5.83.0`, in `dependencies`)

- [#2373](https://github.com/Urigo/accounter-fullstack/pull/2373)
  [`4f6478c`](https://github.com/Urigo/accounter-fullstack/commit/4f6478ca927a6857e75557972769ecd55048be9d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.62.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.62.0) (from
    `7.61.1`, in `dependencies`)

- [#2374](https://github.com/Urigo/accounter-fullstack/pull/2374)
  [`44a0512`](https://github.com/Urigo/accounter-fullstack/commit/44a0512e18d2c103a7d307397f3c4bd94f244441)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.84.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.84.0)
    (from `5.83.0`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.535.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.535.0) (from
    `0.534.0`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.62.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.62.0) (from
    `7.61.1`, in `dependencies`)
  - Updated dependency [`zustand@5.0.7` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.7) (from
    `5.0.6`, in `dependencies`)

- [#2375](https://github.com/Urigo/accounter-fullstack/pull/2375)
  [`667a267`](https://github.com/Urigo/accounter-fullstack/commit/667a2673bce86daf66e1c10b0927d53e75455130)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.84.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.84.0)
    (from `5.83.0`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.535.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.535.0) (from
    `0.534.0`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.62.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.62.0) (from
    `7.61.1`, in `dependencies`)
  - Updated dependency [`zustand@5.0.7` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.7) (from
    `5.0.6`, in `dependencies`)

- [#2376](https://github.com/Urigo/accounter-fullstack/pull/2376)
  [`dbd9059`](https://github.com/Urigo/accounter-fullstack/commit/dbd905919904037404bde90b3d34f055b0c8a4c8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.84.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.84.1)
    (from `5.84.0`, in `dependencies`)
  - Updated dependency [`sonner@2.0.7` ↗︎](https://www.npmjs.com/package/sonner/v/2.0.7) (from
    `2.0.6`, in `dependencies`)

- [#2377](https://github.com/Urigo/accounter-fullstack/pull/2377)
  [`6e1929d`](https://github.com/Urigo/accounter-fullstack/commit/6e1929d00490a5bc331b8fd55fdd1f6f13c39651)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.536.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.536.0) (from
    `0.535.0`, in `dependencies`)

- [#2390](https://github.com/Urigo/accounter-fullstack/pull/2390)
  [`aaa05ad`](https://github.com/Urigo/accounter-fullstack/commit/aaa05ad987b5c7238d9115d2c44350fdd7138080)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.3.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.3.0) (from `7.2.0`, in
    `dependencies`)

- [#2391](https://github.com/Urigo/accounter-fullstack/pull/2391)
  [`c5dd395`](https://github.com/Urigo/accounter-fullstack/commit/c5dd395bf05c63898e46775d553084e0dc6047fd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`pdfjs-dist@5.4.54` ↗︎](https://www.npmjs.com/package/pdfjs-dist/v/5.4.54)
    (from `5.3.93`, in `dependencies`)

- [#2402](https://github.com/Urigo/accounter-fullstack/pull/2402)
  [`b1352c4`](https://github.com/Urigo/accounter-fullstack/commit/b1352c4190bad2d93d1be823d96ff2b53df7387a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.3.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.3.1) (from `7.3.0`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.84.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.84.2)
    (from `5.84.1`, in `dependencies`)

- [#2406](https://github.com/Urigo/accounter-fullstack/pull/2406)
  [`d113a0e`](https://github.com/Urigo/accounter-fullstack/commit/d113a0e1b96be8b1115d2ba1ec7891a2693e3e71)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.537.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.537.0) (from
    `0.536.0`, in `dependencies`)

- [#2410](https://github.com/Urigo/accounter-fullstack/pull/2410)
  [`9e48e21`](https://github.com/Urigo/accounter-fullstack/commit/9e48e21794ca82f0263aa9ab40f5ff8361f2048a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.8.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.8.0) (from
    `7.7.1`, in `dependencies`)

- [#2413](https://github.com/Urigo/accounter-fullstack/pull/2413)
  [`38f1db0`](https://github.com/Urigo/accounter-fullstack/commit/38f1db0628295427eb0c421b5ccf154c2c86875c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@urql/exchange-auth@3.0.0` ↗︎](https://www.npmjs.com/package/@urql/exchange-auth/v/3.0.0) (from
    `2.2.1`, in `dependencies`)
  - Updated dependency [`urql@5.0.0` ↗︎](https://www.npmjs.com/package/urql/v/5.0.0) (from `4.2.2`,
    in `dependencies`)

- [#2420](https://github.com/Urigo/accounter-fullstack/pull/2420)
  [`ee24e50`](https://github.com/Urigo/accounter-fullstack/commit/ee24e50b1182624ee5433053d558b21bcaeef2b9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.539.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.539.0) (from
    `0.537.0`, in `dependencies`)

- [#2375](https://github.com/Urigo/accounter-fullstack/pull/2375)
  [`667a267`](https://github.com/Urigo/accounter-fullstack/commit/667a2673bce86daf66e1c10b0927d53e75455130)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **Modal Re-rendering Fix**: Prevented
  unnecessary re-fetching of similar charges data in the `SimilarChargesByIdModal` by modifying the
  `useEffect` hook's condition. The effect now only triggers the `fetchSimilarCharges` function if
  the modal is open, `tagIds` or `description` are present, AND `data` is not yet available.
  - **`useEffect` Dependency Update**: Updated the `useEffect` dependency array to include `data`.
    This ensures that the effect correctly accounts for changes in the `data` state, which is
    crucial for preventing redundant data fetches once the data has been loaded.

- [#2306](https://github.com/Urigo/accounter-fullstack/pull/2306)
  [`a491206`](https://github.com/Urigo/accounter-fullstack/commit/a491206eeedf25ddab8e308a409357d841673062)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - \* **New Features**
  - Added a post-submit review step in the Edit Charge form, displaying a modal with similar charges
    when certain tag or description changes are detected.
  - **Improvements**
    - Similar charges tables and modals now support customizable titles for better context.
    - Enhanced filtering options in the similar charges modal to exclude charges with existing
      suggestions.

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

- [#2405](https://github.com/Urigo/accounter-fullstack/pull/2405)
  [`4fcb741`](https://github.com/Urigo/accounter-fullstack/commit/4fcb741808b8749629e564728d2a23252fa0233e)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - - **Income Charge Identification**: The
  `ChargeExtendedInfo` component now fetches the `totalAmount.raw` field for charges. This new data
  is used to derive an `isIncomeCharge` flag, identifying charges with a positive total amount.
  - **Direct Document Issuance for Income Charges**: An `IssueDocumentModal` component has been
    integrated into the 'Transactions' accordion header. This modal is conditionally rendered and
    accessible only for charges identified as income charges, providing a direct pathway to issue
    new documents.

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

- [#2278](https://github.com/Urigo/accounter-fullstack/pull/2278)
  [`2bab7e1`](https://github.com/Urigo/accounter-fullstack/commit/2bab7e1529ef7ee313f928f58772aefe200a16ee)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - Enhance Href and query params handling for
  screens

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

## 0.0.5

### Patch Changes

- [#1754](https://github.com/Urigo/accounter-fullstack/pull/1754)
  [`2711ade`](https://github.com/Urigo/accounter-fullstack/commit/2711ade6c369a6c0fa858f0f3047776f5979ae68)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.73.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.73.3)
    (from `5.72.2`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.488.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.488.0) (from
    `0.487.0`, in `dependencies`)

- [#1967](https://github.com/Urigo/accounter-fullstack/pull/1967)
  [`07c308b`](https://github.com/Urigo/accounter-fullstack/commit/07c308b49073aa77c6421a5a29589421a240a8a7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.0.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.0.1) (from `6.4.10`,
    in `dependencies`)

- [#1978](https://github.com/Urigo/accounter-fullstack/pull/1978)
  [`05eca36`](https://github.com/Urigo/accounter-fullstack/commit/05eca36933aeeb9069b69ea57f38a9893c15d74d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.55.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.55.0) (from
    `7.54.2`, in `dependencies`)

- [#1982](https://github.com/Urigo/accounter-fullstack/pull/1982)
  [`f0dc5d0`](https://github.com/Urigo/accounter-fullstack/commit/f0dc5d0083c522c3504a89ba494888d97494910a)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@radix-ui/react-accordion@1.2.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-accordion/v/1.2.7)
    (to `dependencies`)
  - Added dependency
    [`fast-myers-diff@3.2.0` ↗︎](https://www.npmjs.com/package/fast-myers-diff/v/3.2.0) (to
    `dependencies`)

- [#1994](https://github.com/Urigo/accounter-fullstack/pull/1994)
  [`c73af73`](https://github.com/Urigo/accounter-fullstack/commit/c73af737d68cff22b560b615a5bd48296aa8b653)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.10` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.10) (from `6.4.9`,
    in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.71.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.71.1)
    (from `5.71.0`, in `dependencies`)

- [#1996](https://github.com/Urigo/accounter-fullstack/pull/1996)
  [`70274fd`](https://github.com/Urigo/accounter-fullstack/commit/70274fd57fb0c4b5c70f2b670edac7d2b70b939f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@3.1.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.1.0) (from `3.0.2`,
    in `dependencies`)

- [#1998](https://github.com/Urigo/accounter-fullstack/pull/1998)
  [`0e2a961`](https://github.com/Urigo/accounter-fullstack/commit/0e2a961c29b83501d3f5567cbc3df418b77794ff)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.29.1` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.29.1) (from `7.29.0`,
    in `dependencies`)
  - Added dependency [`csv-parse@5.6.0` ↗︎](https://www.npmjs.com/package/csv-parse/v/5.6.0) (to
    `dependencies`)
  - Added dependency
    [`react-number-format@5.4.3` ↗︎](https://www.npmjs.com/package/react-number-format/v/5.4.3) (to
    `dependencies`)

- [#2004](https://github.com/Urigo/accounter-fullstack/pull/2004)
  [`40044e6`](https://github.com/Urigo/accounter-fullstack/commit/40044e66735a84ddb2bb8582bc2c76cbede38152)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.71.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.71.5)
    (from `5.71.1`, in `dependencies`)
  - Updated dependency [`sonner@2.0.3` ↗︎](https://www.npmjs.com/package/sonner/v/2.0.3) (from
    `2.0.2`, in `dependencies`)

- [#2009](https://github.com/Urigo/accounter-fullstack/pull/2009)
  [`0baca73`](https://github.com/Urigo/accounter-fullstack/commit/0baca73594085162fb317bd439b0779926e8ec8a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.487.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.487.0) (from
    `0.486.0`, in `dependencies`)

- [#2010](https://github.com/Urigo/accounter-fullstack/pull/2010)
  [`f9863b1`](https://github.com/Urigo/accounter-fullstack/commit/f9863b1f425548ac80e75816bb502904b70c01d8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@5.0.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.0.1) (from
    `4.1.3`, in `dependencies`)

- [#2011](https://github.com/Urigo/accounter-fullstack/pull/2011)
  [`e21b991`](https://github.com/Urigo/accounter-fullstack/commit/e21b99105c64647dd584f31ca2409b27ed5c5011)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@radix-ui/react-toggle@1.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toggle/v/1.1.2)
    (to `dependencies`)
  - Added dependency [`recharts@2.15.1` ↗︎](https://www.npmjs.com/package/recharts/v/2.15.1) (to
    `dependencies`)

- [#2020](https://github.com/Urigo/accounter-fullstack/pull/2020)
  [`b242f4c`](https://github.com/Urigo/accounter-fullstack/commit/b242f4cfccadcc6dae83c7c6055ba8795ce4c770)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.71.10` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.71.10)
    (from `5.71.5`, in `dependencies`)
  - Updated dependency [`recharts@2.15.2` ↗︎](https://www.npmjs.com/package/recharts/v/2.15.2) (from
    `2.15.1`, in `dependencies`)

- [#2021](https://github.com/Urigo/accounter-fullstack/pull/2021)
  [`026df05`](https://github.com/Urigo/accounter-fullstack/commit/026df059d7ccb8ef67602106b01d5020e936b418)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.71.10` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.71.10)
    (from `5.71.5`, in `dependencies`)
  - Updated dependency [`recharts@2.15.2` ↗︎](https://www.npmjs.com/package/recharts/v/2.15.2) (from
    `2.15.1`, in `dependencies`)

- [#2023](https://github.com/Urigo/accounter-fullstack/pull/2023)
  [`27827de`](https://github.com/Urigo/accounter-fullstack/commit/27827deca349de37aedec1ec7997e88c4aa6d7b5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.6.0` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.6.0)
    (from `8.5.2`, in `dependencies`)

- [#2024](https://github.com/Urigo/accounter-fullstack/pull/2024)
  [`829024d`](https://github.com/Urigo/accounter-fullstack/commit/829024d67add1ae2ba0acb760e08cdf982e53532)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.5.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.5.0) (from
    `7.4.1`, in `dependencies`)

- [#2025](https://github.com/Urigo/accounter-fullstack/pull/2025)
  [`d226aa5`](https://github.com/Urigo/accounter-fullstack/commit/d226aa53881d5a9293adc372724ccd5785b3006f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@3.2.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.2.0) (from `3.1.0`,
    in `dependencies`)

- [#2027](https://github.com/Urigo/accounter-fullstack/pull/2027)
  [`986a99c`](https://github.com/Urigo/accounter-fullstack/commit/986a99c61bf76e35e11e72adee3b59310daa5bf0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.72.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.72.0)
    (from `5.71.10`, in `dependencies`)

- [#2028](https://github.com/Urigo/accounter-fullstack/pull/2028)
  [`ed1758c`](https://github.com/Urigo/accounter-fullstack/commit/ed1758ccebf849fde17a4c6e208a6e76913aea2c)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.72.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.72.0)
    (from `5.71.10`, in `dependencies`)
  - Updated dependency
    [`embla-carousel-react@8.6.0` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.6.0)
    (from `8.5.2`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.5.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.5.0) (from
    `7.4.1`, in `dependencies`)
  - Updated dependency
    [`tailwind-merge@3.2.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.2.0) (from `3.1.0`,
    in `dependencies`)

- [#2031](https://github.com/Urigo/accounter-fullstack/pull/2031)
  [`ae2c9e8`](https://github.com/Urigo/accounter-fullstack/commit/ae2c9e8d120628d579f34fc316e0ab329d43058f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-slot@1.2.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-slot/v/1.2.0)
    (from `1.1.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.2.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.2.0)
    (from `1.1.8`, in `dependencies`)

- [#2032](https://github.com/Urigo/accounter-fullstack/pull/2032)
  [`2b60daa`](https://github.com/Urigo/accounter-fullstack/commit/2b60daa5678f94c9710372172601db82340be2ff)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-avatar@1.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.4)
    (from `1.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-checkbox@1.1.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.1.5)
    (from `1.1.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-collapsible@1.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-collapsible/v/1.1.4)
    (from `1.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.7)
    (from `1.1.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.7)
    (from `2.1.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-label@2.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-label/v/2.1.3)
    (from `2.1.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-popover@1.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.7)
    (from `1.1.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.4)
    (from `1.2.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.1.7)
    (from `2.1.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-separator@1.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-separator/v/1.1.3)
    (from `1.1.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-switch@1.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-switch/v/1.1.4)
    (from `1.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tabs@1.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.4)
    (from `1.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toast@1.2.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toast/v/1.2.7)
    (from `1.2.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toggle@1.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toggle/v/1.1.3)
    (from `1.1.2`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.72.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.72.1)
    (from `5.72.0`, in `dependencies`)
  - Updated dependency [`next@15.2.5` ↗︎](https://www.npmjs.com/package/next/v/15.2.5) (from
    `15.2.4`, in `dependencies`)

- [#2039](https://github.com/Urigo/accounter-fullstack/pull/2039)
  [`668223c`](https://github.com/Urigo/accounter-fullstack/commit/668223c8161d2a0f985e2bce8516676a3de86aa5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@15.3.0` ↗︎](https://www.npmjs.com/package/next/v/15.3.0) (from
    `15.2.5`, in `dependencies`)

- [#2042](https://github.com/Urigo/accounter-fullstack/pull/2042)
  [`68f2f27`](https://github.com/Urigo/accounter-fullstack/commit/68f2f2712ad7342e03394b55118c5797fcc7d7e9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.0.2` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.0.2) (from `7.0.1`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.72.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.72.2)
    (from `5.72.1`, in `dependencies`)

- [#2046](https://github.com/Urigo/accounter-fullstack/pull/2046)
  [`e38c7d3`](https://github.com/Urigo/accounter-fullstack/commit/e38c7d3b4d35b645b88c051f9ae8c35ac5639f9f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.73.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.73.3)
    (from `5.72.2`, in `dependencies`)

- [#2047](https://github.com/Urigo/accounter-fullstack/pull/2047)
  [`0cf8e09`](https://github.com/Urigo/accounter-fullstack/commit/0cf8e090d1f49584a12f37a83d9858159477ac60)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.488.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.488.0) (from
    `0.487.0`, in `dependencies`)

- [#2050](https://github.com/Urigo/accounter-fullstack/pull/2050)
  [`68ca1e1`](https://github.com/Urigo/accounter-fullstack/commit/68ca1e1c29187b2c29f5699113927ba55be61739)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-table@8.21.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/8.21.3)
    (from `8.21.2`, in `dependencies`)

- [#2051](https://github.com/Urigo/accounter-fullstack/pull/2051)
  [`ef3017e`](https://github.com/Urigo/accounter-fullstack/commit/ef3017e7cc7995616bcc88b2bbdebdcfb7f12df8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.74.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.74.3)
    (from `5.73.3`, in `dependencies`)

- [#2058](https://github.com/Urigo/accounter-fullstack/pull/2058)
  [`931c554`](https://github.com/Urigo/accounter-fullstack/commit/931c5547459b0e92b58c6fc0b0f8897d077e9f1a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`chart.js@4.4.9` ↗︎](https://www.npmjs.com/package/chart.js/v/4.4.9) (from
    `4.4.8`, in `dependencies`)

- [#2065](https://github.com/Urigo/accounter-fullstack/pull/2065)
  [`1e218ac`](https://github.com/Urigo/accounter-fullstack/commit/1e218ac3abb501d91b4fc8d49eb4d5c57588a49f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.29.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.29.0) (from `7.28.0`,
    in `dependencies`)

- [#2067](https://github.com/Urigo/accounter-fullstack/pull/2067)
  [`c96f3b0`](https://github.com/Urigo/accounter-fullstack/commit/c96f3b0f71d75ecb02d67b262c5b31070cef08f9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.8)
    (from `1.1.7`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.8)
    (from `2.1.7`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-popover@1.1.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.8)
    (from `1.1.7`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.5)
    (from `1.2.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tabs@1.1.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.5)
    (from `1.1.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toast@1.2.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toast/v/1.2.8)
    (from `1.2.7`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toggle@1.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toggle/v/1.1.4)
    (from `1.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.2.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.2.1)
    (from `1.2.0`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.74.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.74.4)
    (from `5.74.3`, in `dependencies`)
  - Updated dependency [`next@15.3.1` ↗︎](https://www.npmjs.com/package/next/v/15.3.1) (from
    `15.3.0`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.5.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.5.1) (from
    `7.5.0`, in `dependencies`)
  - Updated dependency [`recharts@2.15.3` ↗︎](https://www.npmjs.com/package/recharts/v/2.15.3) (from
    `2.15.2`, in `dependencies`)
  - Updated dependency [`zod@3.24.3` ↗︎](https://www.npmjs.com/package/zod/v/3.24.3) (from `3.24.2`,
    in `dependencies`)

- [#2068](https://github.com/Urigo/accounter-fullstack/pull/2068)
  [`765e8c5`](https://github.com/Urigo/accounter-fullstack/commit/765e8c50aa12183b023b376100484af9ee77d48c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.503.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.503.0) (from
    `0.488.0`, in `dependencies`)

- [#2070](https://github.com/Urigo/accounter-fullstack/pull/2070)
  [`a545ada`](https://github.com/Urigo/accounter-fullstack/commit/a545ada9c3af7699c8a328db96b62807b20d19eb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-checkbox@1.2.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.2.3)
    (from `1.1.5`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.2.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.2.2)
    (from `2.1.7`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-switch@1.2.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-switch/v/1.2.2)
    (from `1.1.4`, in `dependencies`)

- [#2073](https://github.com/Urigo/accounter-fullstack/pull/2073)
  [`54c150e`](https://github.com/Urigo/accounter-fullstack/commit/54c150e05ecedd8ef41c0420e272d2011b2dec93)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@minoru/react-dnd-treeview@3.5.2` ↗︎](https://www.npmjs.com/package/@minoru/react-dnd-treeview/v/3.5.2)
    (from `3.5.0`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-avatar@1.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.7)
    (from `1.1.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-collapsible@1.1.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-collapsible/v/1.1.8)
    (from `1.1.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.11)
    (from `1.1.8`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.12` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.12)
    (from `2.1.8`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-label@2.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-label/v/2.1.4)
    (from `2.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-popover@1.1.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.11)
    (from `1.1.8`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.6)
    (from `1.2.5`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-separator@1.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-separator/v/1.1.4)
    (from `1.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tabs@1.1.9` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.9)
    (from `1.1.5`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toast@1.2.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toast/v/1.2.11)
    (from `1.2.8`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toggle@1.1.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toggle/v/1.1.6)
    (from `1.1.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.2.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.2.4)
    (from `1.2.1`, in `dependencies`)

- [#2076](https://github.com/Urigo/accounter-fullstack/pull/2076)
  [`b6677f2`](https://github.com/Urigo/accounter-fullstack/commit/b6677f220f9a7490f8cb3e1027fb846e69fdd4a0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.29.1` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.29.1) (from `7.29.0`,
    in `dependencies`)

- [#2077](https://github.com/Urigo/accounter-fullstack/pull/2077)
  [`18c7c1a`](https://github.com/Urigo/accounter-fullstack/commit/18c7c1a94e265b751777fc6b9ce7a16aac59e490)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.56.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.56.1) (from
    `7.55.0`, in `dependencies`)

- [#2083](https://github.com/Urigo/accounter-fullstack/pull/2083)
  [`82c17d6`](https://github.com/Urigo/accounter-fullstack/commit/82c17d615205dd460ba5453b18d23ca2c4800303)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`dotenv@16.5.0` ↗︎](https://www.npmjs.com/package/dotenv/v/16.5.0) (to
    `dependencies`)
  - Added dependency [`graphql@16.11.0` ↗︎](https://www.npmjs.com/package/graphql/v/16.11.0) (to
    `dependencies`)
  - Removed dependency
    [`@emotion/server@11.11.0` ↗︎](https://www.npmjs.com/package/@emotion/server/v/11.11.0) (from
    `dependencies`)
  - Removed dependency
    [`@radix-ui/react-toast@1.2.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toast/v/1.2.11)
    (from `dependencies`)
  - Removed dependency [`next@15.3.1` ↗︎](https://www.npmjs.com/package/next/v/15.3.1) (from
    `dependencies`)
  - Removed dependency [`strip-indent@4.0.0` ↗︎](https://www.npmjs.com/package/strip-indent/v/4.0.0)
    (from `dependencies`)

- [#2085](https://github.com/Urigo/accounter-fullstack/pull/2085)
  [`0f04fe9`](https://github.com/Urigo/accounter-fullstack/commit/0f04fe915f70c54401cb530ee58e439b6cb29b00)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-accordion@1.2.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-accordion/v/1.2.8)
    (from `1.2.7`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.56.2` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.56.2) (from
    `7.56.1`, in `dependencies`)
  - Updated dependency
    [`react-number-format@5.4.4` ↗︎](https://www.npmjs.com/package/react-number-format/v/5.4.4) (from
    `5.4.3`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.5.3` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.5.3) (from
    `7.5.1`, in `dependencies`)
  - Updated dependency [`zod@3.24.4` ↗︎](https://www.npmjs.com/package/zod/v/3.24.4) (from `3.24.3`,
    in `dependencies`)
  - Updated dependency [`zustand@5.0.4` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.4) (from
    `5.0.3`, in `dependencies`)

- [#2086](https://github.com/Urigo/accounter-fullstack/pull/2086)
  [`5308911`](https://github.com/Urigo/accounter-fullstack/commit/530891185ab33f53299fa7fc8c623104e1b1dc94)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.75.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.75.2)
    (from `5.74.4`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.507.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.507.0) (from
    `0.503.0`, in `dependencies`)
  - Updated dependency
    [`react-error-boundary@6.0.0` ↗︎](https://www.npmjs.com/package/react-error-boundary/v/6.0.0)
    (from `5.0.0`, in `dependencies`)

- [#2095](https://github.com/Urigo/accounter-fullstack/pull/2095)
  [`b48399e`](https://github.com/Urigo/accounter-fullstack/commit/b48399ee4c4e3bbd94f35d4eaa69b840608683aa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-checkbox@1.3.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.3.0)
    (from `1.2.3`, in `dependencies`)

- [#2099](https://github.com/Urigo/accounter-fullstack/pull/2099)
  [`3a21dc1`](https://github.com/Urigo/accounter-fullstack/commit/3a21dc1d2ad73ada08789169ede16c77165e16dd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.1.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.1.0) (from `7.0.2`, in
    `dependencies`)

- [#2100](https://github.com/Urigo/accounter-fullstack/pull/2100)
  [`8af4bdb`](https://github.com/Urigo/accounter-fullstack/commit/8af4bdb8abc2ae36c8c3e2e3a75a201f9071c8d1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-accordion@1.2.10` ↗︎](https://www.npmjs.com/package/@radix-ui/react-accordion/v/1.2.10)
    (from `1.2.8`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-avatar@1.1.9` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.9)
    (from `1.1.7`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-checkbox@1.3.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.3.1)
    (from `1.3.0`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-collapsible@1.1.10` ↗︎](https://www.npmjs.com/package/@radix-ui/react-collapsible/v/1.1.10)
    (from `1.1.8`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.13` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.13)
    (from `1.1.11`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.14` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.14)
    (from `2.1.12`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-label@2.1.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-label/v/2.1.6)
    (from `2.1.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-popover@1.1.13` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.13)
    (from `1.1.11`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.8)
    (from `1.2.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.2.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.2.4)
    (from `2.2.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-separator@1.1.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-separator/v/1.1.6)
    (from `1.1.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-slot@1.2.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-slot/v/1.2.2)
    (from `1.2.0`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-switch@1.2.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-switch/v/1.2.4)
    (from `1.2.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tabs@1.1.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.11)
    (from `1.1.9`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toggle@1.1.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toggle/v/1.1.8)
    (from `1.1.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.2.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.2.6)
    (from `1.2.4`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.56.3` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.56.3) (from
    `7.56.2`, in `dependencies`)

- [#2106](https://github.com/Urigo/accounter-fullstack/pull/2106)
  [`de920b8`](https://github.com/Urigo/accounter-fullstack/commit/de920b87cee23528fef51442cbe4a865820c8626)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.508.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.508.0) (from
    `0.507.0`, in `dependencies`)

- [#2107](https://github.com/Urigo/accounter-fullstack/pull/2107)
  [`5c7d057`](https://github.com/Urigo/accounter-fullstack/commit/5c7d057ed718e633c4a8f54bfe67ed054f841ce6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.6.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.6.0) (from
    `7.5.3`, in `dependencies`)

- [#2111](https://github.com/Urigo/accounter-fullstack/pull/2111)
  [`50ce36b`](https://github.com/Urigo/accounter-fullstack/commit/50ce36b2be78986f44b5c7f927584744b115d4aa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@3.3.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.3.0) (from `3.2.0`,
    in `dependencies`)

- [#2113](https://github.com/Urigo/accounter-fullstack/pull/2113)
  [`54c064d`](https://github.com/Urigo/accounter-fullstack/commit/54c064d05f99eec3b19955fe5c12e56718f0b0a7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.76.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.76.0)
    (from `5.75.2`, in `dependencies`)

- [#2114](https://github.com/Urigo/accounter-fullstack/pull/2114)
  [`931a1a8`](https://github.com/Urigo/accounter-fullstack/commit/931a1a8a0e89f5fc0f8389143a6a652f9ec7af46)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.509.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.509.0) (from
    `0.508.0`, in `dependencies`)

- [#2115](https://github.com/Urigo/accounter-fullstack/pull/2115)
  [`ebd3032`](https://github.com/Urigo/accounter-fullstack/commit/ebd303224786e5fd758cc595970a29df9bdd21c6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.510.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.510.0) (from
    `0.509.0`, in `dependencies`)

- [#2122](https://github.com/Urigo/accounter-fullstack/pull/2122)
  [`e5d2139`](https://github.com/Urigo/accounter-fullstack/commit/e5d213945772174b8c591a5e331cf0cf4f199545)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.76.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.76.1)
    (from `5.76.0`, in `dependencies`)

- [#2126](https://github.com/Urigo/accounter-fullstack/pull/2126)
  [`f406046`](https://github.com/Urigo/accounter-fullstack/commit/f4060469ee9b30241ec7f7a4f0da5ad39abd4b7d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.56.4` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.56.4) (from
    `7.56.3`, in `dependencies`)

- [#2132](https://github.com/Urigo/accounter-fullstack/pull/2132)
  [`21d61fa`](https://github.com/Urigo/accounter-fullstack/commit/21d61fae3983216fb50919b1d0ee485206002737)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.511.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.511.0) (from
    `0.510.0`, in `dependencies`)

- [#2139](https://github.com/Urigo/accounter-fullstack/pull/2139)
  [`305c659`](https://github.com/Urigo/accounter-fullstack/commit/305c659b83bb4466964489979b52c51addc5f7c7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`vaul@1.1.2` ↗︎](https://www.npmjs.com/package/vaul/v/1.1.2) (to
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
    [`@radix-ui/react-accordion@1.2.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-accordion/v/1.2.11)
    (from `1.2.10`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-avatar@1.1.10` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.10)
    (from `1.1.9`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-checkbox@1.3.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.3.2)
    (from `1.3.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-collapsible@1.1.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-collapsible/v/1.1.11)
    (from `1.1.10`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.14` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.14)
    (from `1.1.13`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.15` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.15)
    (from `2.1.14`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-label@2.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-label/v/2.1.7)
    (from `2.1.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-popover@1.1.14` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.14)
    (from `1.1.13`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.9` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.9)
    (from `1.2.8`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.2.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.2.5)
    (from `2.2.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-separator@1.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-separator/v/1.1.7)
    (from `1.1.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-slot@1.2.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-slot/v/1.2.3)
    (from `1.2.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-switch@1.2.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-switch/v/1.2.5)
    (from `1.2.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tabs@1.1.12` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.12)
    (from `1.1.11`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toggle@1.1.9` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toggle/v/1.1.9)
    (from `1.1.8`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.2.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.2.7)
    (from `1.2.6`, in `dependencies`)

- [#2153](https://github.com/Urigo/accounter-fullstack/pull/2153)
  [`0d2879c`](https://github.com/Urigo/accounter-fullstack/commit/0d2879c2afa447b31d60f01a98290ad2adb31196)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-accordion@1.2.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-accordion/v/1.2.11)
    (from `1.2.10`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-avatar@1.1.10` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.10)
    (from `1.1.9`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-checkbox@1.3.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.3.2)
    (from `1.3.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-collapsible@1.1.11` ↗︎](https://www.npmjs.com/package/@radix-ui/react-collapsible/v/1.1.11)
    (from `1.1.10`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.14` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.14)
    (from `1.1.13`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.15` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.15)
    (from `2.1.14`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-label@2.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-label/v/2.1.7)
    (from `2.1.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-popover@1.1.14` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.14)
    (from `1.1.13`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.9` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.9)
    (from `1.2.8`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.2.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.2.5)
    (from `2.2.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-separator@1.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-separator/v/1.1.7)
    (from `1.1.6`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-slot@1.2.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-slot/v/1.2.3)
    (from `1.2.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-switch@1.2.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-switch/v/1.2.5)
    (from `1.2.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tabs@1.1.12` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.12)
    (from `1.1.11`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toggle@1.1.9` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toggle/v/1.1.9)
    (from `1.1.8`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.2.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.2.7)
    (from `1.2.6`, in `dependencies`)

- [#2155](https://github.com/Urigo/accounter-fullstack/pull/2155)
  [`6718088`](https://github.com/Urigo/accounter-fullstack/commit/6718088b64c7d187d1934a7fc2a72f7fb08439b2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.14` ↗︎](https://www.npmjs.com/package/zod/v/3.25.14) (from
    `3.25.7`, in `dependencies`)

- [#2159](https://github.com/Urigo/accounter-fullstack/pull/2159)
  [`f850fb6`](https://github.com/Urigo/accounter-fullstack/commit/f850fb62ba36ed46344b937e790a8cccb80e9f7d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.28` ↗︎](https://www.npmjs.com/package/zod/v/3.25.28) (from
    `3.25.14`, in `dependencies`)
  - Updated dependency [`zustand@5.0.5` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.5) (from
    `5.0.4`, in `dependencies`)

- [#2160](https://github.com/Urigo/accounter-fullstack/pull/2160)
  [`433c1b8`](https://github.com/Urigo/accounter-fullstack/commit/433c1b8c272980f9ba3fa1f39ef731d642ae80c1)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.1.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.1.1) (from `7.1.0`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.80.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.80.2)
    (from `5.79.0`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.513.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.513.0) (from
    `0.511.0`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.57.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.57.0) (from
    `7.56.4`, in `dependencies`)
  - Updated dependency [`sonner@2.0.5` ↗︎](https://www.npmjs.com/package/sonner/v/2.0.5) (from
    `2.0.3`, in `dependencies`)
  - Updated dependency [`zod@3.25.49` ↗︎](https://www.npmjs.com/package/zod/v/3.25.49) (from
    `3.25.30`, in `dependencies`)

- [#2163](https://github.com/Urigo/accounter-fullstack/pull/2163)
  [`7adab1c`](https://github.com/Urigo/accounter-fullstack/commit/7adab1c26c1da8da4d08f4703aa9f77c75407780)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.77.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.77.0)
    (from `5.76.1`, in `dependencies`)

- [#2165](https://github.com/Urigo/accounter-fullstack/pull/2165)
  [`808f640`](https://github.com/Urigo/accounter-fullstack/commit/808f640a5ccaca208bfe9092d450b4a4341f2bd9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.6.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.6.1) (from
    `7.6.0`, in `dependencies`)

- [#2169](https://github.com/Urigo/accounter-fullstack/pull/2169)
  [`83d19e2`](https://github.com/Urigo/accounter-fullstack/commit/83d19e21a7bd9146de2886627515affceb4abe69)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.6.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.6.1) (from
    `7.6.0`, in `dependencies`)

- [#2171](https://github.com/Urigo/accounter-fullstack/pull/2171)
  [`d873ff8`](https://github.com/Urigo/accounter-fullstack/commit/d873ff800da448fbed8a8d8149408e4133e40999)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.77.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.77.2)
    (from `5.77.0`, in `dependencies`)

- [#2172](https://github.com/Urigo/accounter-fullstack/pull/2172)
  [`c8dab86`](https://github.com/Urigo/accounter-fullstack/commit/c8dab8625d35d7aad836bd3bf5227fbbf1e7cc77)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.30` ↗︎](https://www.npmjs.com/package/zod/v/3.25.30) (from
    `3.25.28`, in `dependencies`)

- [#2176](https://github.com/Urigo/accounter-fullstack/pull/2176)
  [`4226408`](https://github.com/Urigo/accounter-fullstack/commit/422640856fdc0735e100b04777769f82c6a9f1b9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.1.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.1.1) (from `7.1.0`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.79.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.79.2)
    (from `5.79.0`, in `dependencies`)
  - Updated dependency [`sonner@2.0.5` ↗︎](https://www.npmjs.com/package/sonner/v/2.0.5) (from
    `2.0.3`, in `dependencies`)
  - Updated dependency [`zod@3.25.49` ↗︎](https://www.npmjs.com/package/zod/v/3.25.49) (from
    `3.25.30`, in `dependencies`)

- [#2177](https://github.com/Urigo/accounter-fullstack/pull/2177)
  [`0a7786f`](https://github.com/Urigo/accounter-fullstack/commit/0a7786f9a17c806533be1e46a9d93d27b5e1d715)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.79.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.79.0)
    (from `5.77.2`, in `dependencies`)

- [#2183](https://github.com/Urigo/accounter-fullstack/pull/2183)
  [`3243850`](https://github.com/Urigo/accounter-fullstack/commit/32438508e98dc8002603bec00d81652bec7b57f0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.80.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.80.2)
    (from `5.79.2`, in `dependencies`)

- [#2184](https://github.com/Urigo/accounter-fullstack/pull/2184)
  [`3c340b9`](https://github.com/Urigo/accounter-fullstack/commit/3c340b931450aa7d452867646e213807ca7d7819)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.57.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.57.0) (from
    `7.56.4`, in `dependencies`)

- [#2185](https://github.com/Urigo/accounter-fullstack/pull/2185)
  [`45b4bb9`](https://github.com/Urigo/accounter-fullstack/commit/45b4bb977d843e077908f93c4970265d2d49494e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.512.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.512.0) (from
    `0.511.0`, in `dependencies`)

- [#2186](https://github.com/Urigo/accounter-fullstack/pull/2186)
  [`4797e93`](https://github.com/Urigo/accounter-fullstack/commit/4797e9366fae9393252dfdcf68b862f0991a8761)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.80.6` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.80.6)
    (from `5.80.2`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.6.2` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.6.2) (from
    `7.6.1`, in `dependencies`)
  - Updated dependency [`zod@3.25.56` ↗︎](https://www.npmjs.com/package/zod/v/3.25.56) (from
    `3.25.49`, in `dependencies`)

- [#2187](https://github.com/Urigo/accounter-fullstack/pull/2187)
  [`da24b3d`](https://github.com/Urigo/accounter-fullstack/commit/da24b3db674335d5b5fc71398b3b62c77a8521f4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.513.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.513.0) (from
    `0.512.0`, in `dependencies`)

- [#2188](https://github.com/Urigo/accounter-fullstack/pull/2188)
  [`0fefc77`](https://github.com/Urigo/accounter-fullstack/commit/0fefc772dbcf7fa1e068d5ed77e282d0cd3a80e7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.80.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.80.2)
    (from `5.79.2`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.513.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.513.0) (from
    `0.512.0`, in `dependencies`)

- [#2192](https://github.com/Urigo/accounter-fullstack/pull/2192)
  [`8aec306`](https://github.com/Urigo/accounter-fullstack/commit/8aec3066442d36347800cc8cc0a2c8086a624948)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@5.1.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.1.0) (from
    `5.0.1`, in `dependencies`)

- [#2194](https://github.com/Urigo/accounter-fullstack/pull/2194)
  [`a321885`](https://github.com/Urigo/accounter-fullstack/commit/a321885d55e08cdbe207c8b85103fa8b2aab0d38)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@5.1.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.1.1) (from
    `5.1.0`, in `dependencies`)

- [#2197](https://github.com/Urigo/accounter-fullstack/pull/2197)
  [`32fca0c`](https://github.com/Urigo/accounter-fullstack/commit/32fca0c2bab986358390f14389c8441c7d6fe2be)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`react-day-picker@9.7.0` ↗︎](https://www.npmjs.com/package/react-day-picker/v/9.7.0) (to
    `dependencies`)

- [#2201](https://github.com/Urigo/accounter-fullstack/pull/2201)
  [`cdcead1`](https://github.com/Urigo/accounter-fullstack/commit/cdcead1bedbae959567209b64d61801e257f84ae)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@5.1.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.1.1) (from
    `5.1.0`, in `dependencies`)

- [#2204](https://github.com/Urigo/accounter-fullstack/pull/2204)
  [`b02762a`](https://github.com/Urigo/accounter-fullstack/commit/b02762a1329d6828ee522298b1d77c5d2b139cdd)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@5.1.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/5.1.1) (from
    `5.1.0`, in `dependencies`)

- [#2205](https://github.com/Urigo/accounter-fullstack/pull/2205)
  [`e0443e7`](https://github.com/Urigo/accounter-fullstack/commit/e0443e71948a3bb3284b6bf2abbfadd7ba96f438)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.25.57` ↗︎](https://www.npmjs.com/package/zod/v/3.25.57) (from
    `3.25.56`, in `dependencies`)

- [#2207](https://github.com/Urigo/accounter-fullstack/pull/2207)
  [`4b7d972`](https://github.com/Urigo/accounter-fullstack/commit/4b7d9728cceb50aad0d5f417c438277516933dee)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.514.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.514.0) (from
    `0.513.0`, in `dependencies`)

- [#2211](https://github.com/Urigo/accounter-fullstack/pull/2211)
  [`901784d`](https://github.com/Urigo/accounter-fullstack/commit/901784d6f3d128d8624207eee45dd69e6e7308c5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.80.7` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.80.7)
    (from `5.80.6`, in `dependencies`)
  - Updated dependency
    [`tailwind-merge@3.3.1` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.3.1) (from `3.3.0`,
    in `dependencies`)
  - Updated dependency [`zod@3.25.63` ↗︎](https://www.npmjs.com/package/zod/v/3.25.63) (from
    `3.25.57`, in `dependencies`)

- [#2213](https://github.com/Urigo/accounter-fullstack/pull/2213)
  [`7183fed`](https://github.com/Urigo/accounter-fullstack/commit/7183fedab5333f7ceede30286cde3c392aa2eb40)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`chart.js@4.5.0` ↗︎](https://www.npmjs.com/package/chart.js/v/4.5.0) (from
    `4.4.9`, in `dependencies`)

- [#2214](https://github.com/Urigo/accounter-fullstack/pull/2214)
  [`f639b45`](https://github.com/Urigo/accounter-fullstack/commit/f639b45eb31bd20e77d5fa2e878fc5cdb445a2af)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.515.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.515.0) (from
    `0.514.0`, in `dependencies`)

- [#2215](https://github.com/Urigo/accounter-fullstack/pull/2215)
  [`6e67a4c`](https://github.com/Urigo/accounter-fullstack/commit/6e67a4c4393e3a160fc7628827656f8a9b4296b0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.58.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.58.0) (from
    `7.57.0`, in `dependencies`)

- [#2218](https://github.com/Urigo/accounter-fullstack/pull/2218)
  [`2325c46`](https://github.com/Urigo/accounter-fullstack/commit/2325c467ab09cd9414f4dcf82a0646847d2dc974)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.58.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.58.1) (from
    `7.58.0`, in `dependencies`)
  - Updated dependency [`zod@3.25.67` ↗︎](https://www.npmjs.com/package/zod/v/3.25.67) (from
    `3.25.63`, in `dependencies`)

- [#2219](https://github.com/Urigo/accounter-fullstack/pull/2219)
  [`8b343f2`](https://github.com/Urigo/accounter-fullstack/commit/8b343f2384f68f5f9cc82f5bf0d92c027a667896)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.517.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.517.0) (from
    `0.515.0`, in `dependencies`)

- [#2222](https://github.com/Urigo/accounter-fullstack/pull/2222)
  [`0edd716`](https://github.com/Urigo/accounter-fullstack/commit/0edd71632c36a652b438fd8839b68491668ed365)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.80.10` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.80.10)
    (from `5.80.7`, in `dependencies`)

- [#2223](https://github.com/Urigo/accounter-fullstack/pull/2223)
  [`1772366`](https://github.com/Urigo/accounter-fullstack/commit/1772366c9689f72691db8c7b3c732255d617905b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.522.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.522.0) (from
    `0.517.0`, in `dependencies`)

- [#2227](https://github.com/Urigo/accounter-fullstack/pull/2227)
  [`7600ac2`](https://github.com/Urigo/accounter-fullstack/commit/7600ac2db5aba0c1d3df98c33260dd7106ef701b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.81.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.81.2)
    (from `5.80.10`, in `dependencies`)

- [#2232](https://github.com/Urigo/accounter-fullstack/pull/2232)
  [`e69a0f8`](https://github.com/Urigo/accounter-fullstack/commit/e69a0f8fd2003bf6b834d3ca0830974110a23c8e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@7.1.2` ↗︎](https://www.npmjs.com/package/@mui/material/v/7.1.2) (from `7.1.1`, in
    `dependencies`)
  - Updated dependency [`recharts@2.15.4` ↗︎](https://www.npmjs.com/package/recharts/v/2.15.4) (from
    `2.15.3`, in `dependencies`)

- [#2236](https://github.com/Urigo/accounter-fullstack/pull/2236)
  [`ebd7210`](https://github.com/Urigo/accounter-fullstack/commit/ebd72106ab02f20c7aa229df3e5b155821389fb0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.523.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.523.0) (from
    `0.522.0`, in `dependencies`)

- [#2240](https://github.com/Urigo/accounter-fullstack/pull/2240)
  [`6ab9bc8`](https://github.com/Urigo/accounter-fullstack/commit/6ab9bc885591b06e2535e3456edd5139a324690b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@emotion/styled@11.14.1` ↗︎](https://www.npmjs.com/package/@emotion/styled/v/11.14.1) (from
    `11.14.0`, in `dependencies`)
  - Updated dependency [`zustand@5.0.6` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.6) (from
    `5.0.5`, in `dependencies`)

- [#2241](https://github.com/Urigo/accounter-fullstack/pull/2241)
  [`a4dac49`](https://github.com/Urigo/accounter-fullstack/commit/a4dac49aad13c3558b4cc01d9e7390a5bc76bd02)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dotenv@16.6.1` ↗︎](https://www.npmjs.com/package/dotenv/v/16.6.1) (from
    `16.5.0`, in `dependencies`)

- [#2244](https://github.com/Urigo/accounter-fullstack/pull/2244)
  [`5a99c0d`](https://github.com/Urigo/accounter-fullstack/commit/5a99c0dd0afe2c3d6980666a03367617ec5866a6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.524.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.524.0) (from
    `0.523.0`, in `dependencies`)

- [#2246](https://github.com/Urigo/accounter-fullstack/pull/2246)
  [`12a8f20`](https://github.com/Urigo/accounter-fullstack/commit/12a8f205c1081a4f540bf14072ded447fbf619b0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.81.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.81.5)
    (from `5.81.2`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.6.3` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.6.3) (from
    `7.6.2`, in `dependencies`)

- [#2248](https://github.com/Urigo/accounter-fullstack/pull/2248)
  [`3f97bf8`](https://github.com/Urigo/accounter-fullstack/commit/3f97bf885463de5dbca443a6aa315957994150c1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.525.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.525.0) (from
    `0.524.0`, in `dependencies`)

- [#2249](https://github.com/Urigo/accounter-fullstack/pull/2249)
  [`3cb89bd`](https://github.com/Urigo/accounter-fullstack/commit/3cb89bd3906b7c7f7b2d6696399154e481f4beeb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.59.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.59.0) (from
    `7.58.1`, in `dependencies`)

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

## 0.0.4

### Patch Changes

- [#1511](https://github.com/Urigo/accounter-fullstack/pull/1511)
  [`6afccff`](https://github.com/Urigo/accounter-fullstack/commit/6afccfff0e669c7e57ba4b7faea13d5cb6995fec)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.4)
    (from `1.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.4)
    (from `2.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.1.4)
    (from `2.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toast@1.2.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toast/v/1.2.4)
    (from `1.2.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.1.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.1.6)
    (from `1.1.5`, in `dependencies`)

- [#1514](https://github.com/Urigo/accounter-fullstack/pull/1514)
  [`b957fc9`](https://github.com/Urigo/accounter-fullstack/commit/b957fc92e7725eab8a19a5099dd1c6c63e6e6bea)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.2.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.2.1) (from `6.2.0`, in
    `dependencies`)

- [#1518](https://github.com/Urigo/accounter-fullstack/pull/1518)
  [`fe155e1`](https://github.com/Urigo/accounter-fullstack/commit/fe155e1fddde622791f7338a95a5a5fef2c28bbb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.62.8` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.8)
    (from `5.62.7`, in `dependencies`)
  - Updated dependency [`next@15.1.1` ↗︎](https://www.npmjs.com/package/next/v/15.1.1) (from
    `15.1.0`, in `dependencies`)

- [#1528](https://github.com/Urigo/accounter-fullstack/pull/1528)
  [`f592f83`](https://github.com/Urigo/accounter-fullstack/commit/f592f838216f794f911e53365fd740fb87e07ace)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@15.1.2` ↗︎](https://www.npmjs.com/package/next/v/15.1.2) (from
    `15.1.1`, in `dependencies`)

- [#1532](https://github.com/Urigo/accounter-fullstack/pull/1532)
  [`58c2009`](https://github.com/Urigo/accounter-fullstack/commit/58c20096ebb13f62b1fe32a4c578e30f9b4c7ed4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.469.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.469.0) (from
    `0.468.0`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.1.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.1.0) (from
    `7.0.2`, in `dependencies`)

- [#1533](https://github.com/Urigo/accounter-fullstack/pull/1533)
  [`36987e2`](https://github.com/Urigo/accounter-fullstack/commit/36987e27c9ebdc5087b3b1e93abc89ac3d58f1dd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.469.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.469.0) (from
    `0.468.0`, in `dependencies`)

- [#1536](https://github.com/Urigo/accounter-fullstack/pull/1536)
  [`64dd586`](https://github.com/Urigo/accounter-fullstack/commit/64dd586dfb6a4d36509802d82434babe03614e21)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.54.2` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.54.2) (from
    `7.54.1`, in `dependencies`)

- [#1538](https://github.com/Urigo/accounter-fullstack/pull/1538)
  [`2789a5c`](https://github.com/Urigo/accounter-fullstack/commit/2789a5cae797e2bf8622dcf62c4a696b2ff3eba1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.1.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.1.0) (from
    `7.0.2`, in `dependencies`)

- [#1540](https://github.com/Urigo/accounter-fullstack/pull/1540)
  [`928eead`](https://github.com/Urigo/accounter-fullstack/commit/928eead8963e6fd302c1d9eb3cb4dac903c92ba3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.62.9` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.9)
    (from `5.62.8`, in `dependencies`)

- [#1541](https://github.com/Urigo/accounter-fullstack/pull/1541)
  [`04e38f3`](https://github.com/Urigo/accounter-fullstack/commit/04e38f3f861784aa437324f791bfffa69a541c6b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@2.6.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.6.0) (from `2.5.5`,
    in `dependencies`)

- [#1542](https://github.com/Urigo/accounter-fullstack/pull/1542)
  [`dbf71a1`](https://github.com/Urigo/accounter-fullstack/commit/dbf71a1e0cd8d5ef92f33ed220c39bbd1ddc63f7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.3.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.3.0) (from `6.2.1`, in
    `dependencies`)

- [#1544](https://github.com/Urigo/accounter-fullstack/pull/1544)
  [`86b1b7f`](https://github.com/Urigo/accounter-fullstack/commit/86b1b7f5203ab98d0364f0786c0d1a2344fb95aa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.1.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.1.1) (from
    `7.1.0`, in `dependencies`)

- [#1551](https://github.com/Urigo/accounter-fullstack/pull/1551)
  [`3edcf26`](https://github.com/Urigo/accounter-fullstack/commit/3edcf268807300fe70dfe5a57f6241677768c496)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.62.11` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.11)
    (from `5.62.9`, in `dependencies`)
  - Updated dependency [`next@15.1.3` ↗︎](https://www.npmjs.com/package/next/v/15.1.3) (from
    `15.1.2`, in `dependencies`)

- [#1552](https://github.com/Urigo/accounter-fullstack/pull/1552)
  [`745dfe6`](https://github.com/Urigo/accounter-fullstack/commit/745dfe6a644ed43c6a2bb02814bb08182edbd465)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.3.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.3.1) (from `6.3.0`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.62.12` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.12)
    (from `5.62.11`, in `dependencies`)

- [#1553](https://github.com/Urigo/accounter-fullstack/pull/1553)
  [`36e73d0`](https://github.com/Urigo/accounter-fullstack/commit/36e73d07c251bf6ea5b944a71c2b002ff6ae0c3c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.62.15` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.15)
    (from `5.62.12`, in `dependencies`)

- [#1566](https://github.com/Urigo/accounter-fullstack/pull/1566)
  [`e4e8712`](https://github.com/Urigo/accounter-fullstack/commit/e4e871244428c94878d6da2c4516f056092ab809)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.62.16` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.16)
    (from `5.62.15`, in `dependencies`)

- [#1567](https://github.com/Urigo/accounter-fullstack/pull/1567)
  [`122a448`](https://github.com/Urigo/accounter-fullstack/commit/122a44864626c98b7bd4b2b337fe03cc751cb97f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@3.10.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/3.10.0)
    (from `3.9.1`, in `dependencies`)

- [#1571](https://github.com/Urigo/accounter-fullstack/pull/1571)
  [`b5df6ab`](https://github.com/Urigo/accounter-fullstack/commit/b5df6abac60c86d96169928c3e158a95bf1df650)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.5.2` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.5.2)
    (from `8.5.1`, in `dependencies`)
  - Updated dependency [`next@15.1.4` ↗︎](https://www.npmjs.com/package/next/v/15.1.4) (from
    `15.1.3`, in `dependencies`)
  - Updated dependency [`zustand@5.0.3` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.3) (from
    `5.0.2`, in `dependencies`)

- [#1572](https://github.com/Urigo/accounter-fullstack/pull/1572)
  [`5f0c582`](https://github.com/Urigo/accounter-fullstack/commit/5f0c582340b9e1ac1eb25e00152eb9f5b9e816e5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.5.2` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.5.2)
    (from `8.5.1`, in `dependencies`)
  - Updated dependency [`next@15.1.4` ↗︎](https://www.npmjs.com/package/next/v/15.1.4) (from
    `15.1.3`, in `dependencies`)
  - Updated dependency [`zustand@5.0.3` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.3) (from
    `5.0.2`, in `dependencies`)

- [#1575](https://github.com/Urigo/accounter-fullstack/pull/1575)
  [`643bb4e`](https://github.com/Urigo/accounter-fullstack/commit/643bb4ea1c63fcc7e829ac9be21acd1bb4e86138)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.63.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.63.0)
    (from `5.62.16`, in `dependencies`)

- [#1580](https://github.com/Urigo/accounter-fullstack/pull/1580)
  [`6ed601e`](https://github.com/Urigo/accounter-fullstack/commit/6ed601e49a083e39ae95c4db1072d9ded32e3c24)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.23.6` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.23.6) (from `7.23.2`,
    in `dependencies`)

- [#1582](https://github.com/Urigo/accounter-fullstack/pull/1582)
  [`0b7ff12`](https://github.com/Urigo/accounter-fullstack/commit/0b7ff129ad0b96eb0f97b09c302565ca08adaca9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.471.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.471.0) (from
    `0.469.0`, in `dependencies`)

- [#1584](https://github.com/Urigo/accounter-fullstack/pull/1584)
  [`f5969d3`](https://github.com/Urigo/accounter-fullstack/commit/f5969d34413dc5efc9c56e038ce5cd6994895e1a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.64.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.64.0)
    (from `5.63.0`, in `dependencies`)

- [#1592](https://github.com/Urigo/accounter-fullstack/pull/1592)
  [`2352078`](https://github.com/Urigo/accounter-fullstack/commit/235207869e154334b6338837f8a14b13dffb6623)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.471.1` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.471.1) (from
    `0.471.0`, in `dependencies`)

- [#1593](https://github.com/Urigo/accounter-fullstack/pull/1593)
  [`8271ba0`](https://github.com/Urigo/accounter-fullstack/commit/8271ba0585b048029f7fe24dfa06aaa4c878ed26)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.64.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.64.1)
    (from `5.64.0`, in `dependencies`)

- [#1596](https://github.com/Urigo/accounter-fullstack/pull/1596)
  [`c845a24`](https://github.com/Urigo/accounter-fullstack/commit/c845a24450cecedf40b9e32568a5008cd0d63da9)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.0) (from `6.3.1`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.64.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.64.1)
    (from `5.64.0`, in `dependencies`)

- [#1597](https://github.com/Urigo/accounter-fullstack/pull/1597)
  [`77254d4`](https://github.com/Urigo/accounter-fullstack/commit/77254d45cfa4ae879a7c8fba56df787e37d3bcd9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.0) (from `6.3.1`, in
    `dependencies`)

- [#1605](https://github.com/Urigo/accounter-fullstack/pull/1605)
  [`05e1d18`](https://github.com/Urigo/accounter-fullstack/commit/05e1d18cb93fbc9770473152bf7357237b70e7a1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.1.2` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.1.2) (from
    `7.1.1`, in `dependencies`)

- [#1607](https://github.com/Urigo/accounter-fullstack/pull/1607)
  [`6c4cde1`](https://github.com/Urigo/accounter-fullstack/commit/6c4cde1394ea3260ffa733d2e615f56d6f28eb60)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.24.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.24.0) (from `7.23.6`,
    in `dependencies`)

- [#1608](https://github.com/Urigo/accounter-fullstack/pull/1608)
  [`e2d467f`](https://github.com/Urigo/accounter-fullstack/commit/e2d467ff3a7a35ea4adfeccca1ae6859a5fb931b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.473.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.473.0) (from
    `0.471.1`, in `dependencies`)

- [#1609](https://github.com/Urigo/accounter-fullstack/pull/1609)
  [`eea3d65`](https://github.com/Urigo/accounter-fullstack/commit/eea3d6528ddbc26cba16cc9756443d4eac3b2e6d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.64.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.64.2)
    (from `5.64.1`, in `dependencies`)
  - Updated dependency [`next@15.1.5` ↗︎](https://www.npmjs.com/package/next/v/15.1.5) (from
    `15.1.4`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.1.3` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.1.3) (from
    `7.1.2`, in `dependencies`)

- [#1610](https://github.com/Urigo/accounter-fullstack/pull/1610)
  [`52ff874`](https://github.com/Urigo/accounter-fullstack/commit/52ff87446c400e7c6ae67fd219d5bac610c414d6)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.64.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.64.2)
    (from `5.64.1`, in `dependencies`)
  - Updated dependency [`next@15.1.5` ↗︎](https://www.npmjs.com/package/next/v/15.1.5) (from
    `15.1.4`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.1.3` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.1.3) (from
    `7.1.2`, in `dependencies`)

- [#1618](https://github.com/Urigo/accounter-fullstack/pull/1618)
  [`b38cfbb`](https://github.com/Urigo/accounter-fullstack/commit/b38cfbbde88a824cad811f055c368c59b754f198)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.1) (from `6.4.0`, in
    `dependencies`)

- [#1619](https://github.com/Urigo/accounter-fullstack/pull/1619)
  [`76a56d3`](https://github.com/Urigo/accounter-fullstack/commit/76a56d315be39b75d28e1be750800675b17bdd92)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@15.1.6` ↗︎](https://www.npmjs.com/package/next/v/15.1.6) (from
    `15.1.5`, in `dependencies`)

- [#1621](https://github.com/Urigo/accounter-fullstack/pull/1621)
  [`80a98df`](https://github.com/Urigo/accounter-fullstack/commit/80a98df658a6fc12c980b6f823f88a5253fc4017)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.5)
    (from `1.1.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.5)
    (from `2.1.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.1.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.1.5)
    (from `2.1.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toast@1.2.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toast/v/1.2.5)
    (from `1.2.4`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.1.7` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.1.7)
    (from `1.1.6`, in `dependencies`)

- [#1623](https://github.com/Urigo/accounter-fullstack/pull/1623)
  [`42544e1`](https://github.com/Urigo/accounter-fullstack/commit/42544e1150fb304be7d19a99806049b28cce7ce8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`decimal.js@10.5.0` ↗︎](https://www.npmjs.com/package/decimal.js/v/10.5.0)
    (from `10.4.3`, in `dependencies`)

- [#1624](https://github.com/Urigo/accounter-fullstack/pull/1624)
  [`8c3f1d6`](https://github.com/Urigo/accounter-fullstack/commit/8c3f1d6f4e11ace98d17e50473fe1642f8d35a20)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.474.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.474.0) (from
    `0.473.0`, in `dependencies`)

- [#1629](https://github.com/Urigo/accounter-fullstack/pull/1629)
  [`424065e`](https://github.com/Urigo/accounter-fullstack/commit/424065ea0311f8293b3b5f00d69b0fc561e47442)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.24.1` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.24.1) (from `7.24.0`,
    in `dependencies`)

- [#1631](https://github.com/Urigo/accounter-fullstack/pull/1631)
  [`b82b826`](https://github.com/Urigo/accounter-fullstack/commit/b82b8262d8eac7b63b1b4979f32572fbc9615556)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Removed dependency
    [`tailwindcss-animate@1.0.7` ↗︎](https://www.npmjs.com/package/tailwindcss-animate/v/1.0.7) (from
    `dependencies`)

- [#1633](https://github.com/Urigo/accounter-fullstack/pull/1633)
  [`ff950b3`](https://github.com/Urigo/accounter-fullstack/commit/ff950b3cfa66c2888fb3047fc93cc75fd06b921a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.65.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.65.0)
    (from `5.64.2`, in `dependencies`)

- [#1636](https://github.com/Urigo/accounter-fullstack/pull/1636)
  [`a1455a3`](https://github.com/Urigo/accounter-fullstack/commit/a1455a3e1336b23d8d36c02e1c02cf500c1d01d2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@radix-ui/react-popover@1.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.4)
    (to `dependencies`)
  - Added dependency [`cmdk@1.0.4` ↗︎](https://www.npmjs.com/package/cmdk/v/1.0.4) (to
    `dependencies`)

- [#1637](https://github.com/Urigo/accounter-fullstack/pull/1637)
  [`fc8656b`](https://github.com/Urigo/accounter-fullstack/commit/fc8656bbc242e2fbbd5fbcb260ff8a28e338b1e5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.65.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.65.1)
    (from `5.65.0`, in `dependencies`)

- [#1655](https://github.com/Urigo/accounter-fullstack/pull/1655)
  [`6a617aa`](https://github.com/Urigo/accounter-fullstack/commit/6a617aa46f538816b52cff43ad6ed86810bb8da7)
  Thanks [@elie222](https://github.com/elie222)! - dependencies updates:
  - Added dependency
    [`@radix-ui/react-checkbox@^1.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.1.3)
    (to `dependencies`)
  - Added dependency
    [`react-aria-components@1.6.0` ↗︎](https://www.npmjs.com/package/react-aria-components/v/1.6.0)
    (to `dependencies`)

- [#1646](https://github.com/Urigo/accounter-fullstack/pull/1646)
  [`a637011`](https://github.com/Urigo/accounter-fullstack/commit/a637011c1c51bff71c240ab4e7e795bfd6fa5f13)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-popover@1.1.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.5)
    (from `1.1.4`, in `dependencies`)

- [#1651](https://github.com/Urigo/accounter-fullstack/pull/1651)
  [`0b39ce2`](https://github.com/Urigo/accounter-fullstack/commit/0b39ce20a41e9f1ad91d9b1ab1c789cd2aa2b9da)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.2` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.2) (from `6.4.1`, in
    `dependencies`)

- [#1660](https://github.com/Urigo/accounter-fullstack/pull/1660)
  [`85a3bcb`](https://github.com/Urigo/accounter-fullstack/commit/85a3bcbdd48af299a448e4e8f063a99ebab99420)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.1.4` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.1.4) (from
    `7.1.3`, in `dependencies`)

- [#1662](https://github.com/Urigo/accounter-fullstack/pull/1662)
  [`884ef2f`](https://github.com/Urigo/accounter-fullstack/commit/884ef2f5a957d542744165f7ac253a8176ae3a4b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@3.0.1` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.0.1) (from `2.6.0`,
    in `dependencies`)

- [#1663](https://github.com/Urigo/accounter-fullstack/pull/1663)
  [`d42d4ef`](https://github.com/Urigo/accounter-fullstack/commit/d42d4efd14ff8710abd473e5a8c1468c4737fdae)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.66.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.66.0)
    (from `5.65.1`, in `dependencies`)

- [#1665](https://github.com/Urigo/accounter-fullstack/pull/1665)
  [`caedb14`](https://github.com/Urigo/accounter-fullstack/commit/caedb141374d4538f733efa8f198d2c5de712872)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.25.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.25.0) (from `7.24.1`,
    in `dependencies`)

- [#1666](https://github.com/Urigo/accounter-fullstack/pull/1666)
  [`53d22fc`](https://github.com/Urigo/accounter-fullstack/commit/53d22fcaf5481a19c026a361931bd4df67d98f8f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.1.5` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.1.5) (from
    `7.1.4`, in `dependencies`)

- [#1676](https://github.com/Urigo/accounter-fullstack/pull/1676)
  [`00ed5d5`](https://github.com/Urigo/accounter-fullstack/commit/00ed5d55ca39e77db51d6bd1a998ae9f2b5b4d6c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.3` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.3) (from `6.4.2`, in
    `dependencies`)

- [#1684](https://github.com/Urigo/accounter-fullstack/pull/1684)
  [`203c6d3`](https://github.com/Urigo/accounter-fullstack/commit/203c6d3a2c8b9d0a92d45648bedc041fef0c1953)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-avatar@1.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.3)
    (from `1.1.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.6)
    (from `1.1.5`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.6)
    (from `2.1.5`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-label@2.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-label/v/2.1.2)
    (from `2.1.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-popover@1.1.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-popover/v/1.1.6)
    (from `1.1.5`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.3)
    (from `1.2.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.1.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.1.6)
    (from `2.1.5`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-separator@1.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-separator/v/1.1.2)
    (from `1.1.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-slot@1.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-slot/v/1.1.2)
    (from `1.1.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toast@1.2.6` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toast/v/1.2.6)
    (from `1.2.5`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.1.8` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.1.8)
    (from `1.1.7`, in `dependencies`)

- [#1685](https://github.com/Urigo/accounter-fullstack/pull/1685)
  [`ef33ab5`](https://github.com/Urigo/accounter-fullstack/commit/ef33ab5b3a063bcd17e5a022916dcfcdbd9160e3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@radix-ui/react-tabs@1.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.2) (to
    `dependencies`)

- [#1687](https://github.com/Urigo/accounter-fullstack/pull/1687)
  [`92d24e6`](https://github.com/Urigo/accounter-fullstack/commit/92d24e652c4d3e7819d7952186458005ea2e8012)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency
    [`@radix-ui/react-tabs@1.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.2) (to
    `dependencies`)

- [#1690](https://github.com/Urigo/accounter-fullstack/pull/1690)
  [`e4ade7f`](https://github.com/Urigo/accounter-fullstack/commit/e4ade7fc78980e03f6c43b824cf9eda791b0bdfc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.26.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.26.0) (from `7.25.0`,
    in `dependencies`)

- [#1691](https://github.com/Urigo/accounter-fullstack/pull/1691)
  [`70e5cf4`](https://github.com/Urigo/accounter-fullstack/commit/70e5cf4450f4f3c20a6f834efeea2394304ce7bd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.475.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.475.0) (from
    `0.474.0`, in `dependencies`)

- [#1693](https://github.com/Urigo/accounter-fullstack/pull/1693)
  [`c0be39f`](https://github.com/Urigo/accounter-fullstack/commit/c0be39fb2ec6531a21df0bfa7a373c45d05b0a6e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-tabs@1.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tabs/v/1.1.3)
    (from `1.1.2`, in `dependencies`)

- [#1703](https://github.com/Urigo/accounter-fullstack/pull/1703)
  [`4a06d94`](https://github.com/Urigo/accounter-fullstack/commit/4a06d94fa32eabe0bd86851995d044451727415c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@4.1.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/4.1.0) (from
    `3.10.0`, in `dependencies`)

- [#1704](https://github.com/Urigo/accounter-fullstack/pull/1704)
  [`c24c247`](https://github.com/Urigo/accounter-fullstack/commit/c24c247f706abcf8b734e22d4e9d008b05316484)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-checkbox@1.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.1.3)
    (from `^1.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-collapsible@1.1.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-collapsible/v/1.1.0)
    (from `^1.1.0`, in `dependencies`)
  - Added dependency
    [`@minoru/react-dnd-treeview@3.5.0` ↗︎](https://www.npmjs.com/package/@minoru/react-dnd-treeview/v/3.5.0)
    (to `dependencies`)
  - Added dependency
    [`@radix-ui/react-switch@1.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-switch/v/1.1.3)
    (to `dependencies`)
  - Added dependency [`react-dnd@16.0.1` ↗︎](https://www.npmjs.com/package/react-dnd/v/16.0.1) (to
    `dependencies`)

- [#1706](https://github.com/Urigo/accounter-fullstack/pull/1706)
  [`eaf31e9`](https://github.com/Urigo/accounter-fullstack/commit/eaf31e9cfe56ac1f2a954dc986148fcb38d1e63b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.4` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.4) (from `6.4.3`, in
    `dependencies`)
  - Updated dependency
    [`@radix-ui/react-checkbox@1.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-checkbox/v/1.1.4)
    (from `1.1.3`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-collapsible@1.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-collapsible/v/1.1.3)
    (from `1.1.0`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.66.6` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.66.6)
    (from `5.66.0`, in `dependencies`)
  - Updated dependency [`next@15.1.7` ↗︎](https://www.npmjs.com/package/next/v/15.1.7) (from
    `15.1.6`, in `dependencies`)
  - Updated dependency [`zod@3.24.2` ↗︎](https://www.npmjs.com/package/zod/v/3.24.2) (from `3.24.1`,
    in `dependencies`)

- [#1708](https://github.com/Urigo/accounter-fullstack/pull/1708)
  [`dd12a98`](https://github.com/Urigo/accounter-fullstack/commit/dd12a9866ba6f9e9bc8cca3fe252c15e424511dd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-table@8.21.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/8.21.2)
    (from `8.20.6`, in `dependencies`)

- [#1731](https://github.com/Urigo/accounter-fullstack/pull/1731)
  [`9eb5d80`](https://github.com/Urigo/accounter-fullstack/commit/9eb5d801afb02d81e68b3cd45a60baf5ab383364)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.27.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.27.0) (from `7.26.0`,
    in `dependencies`)

- [#1744](https://github.com/Urigo/accounter-fullstack/pull/1744)
  [`a471eec`](https://github.com/Urigo/accounter-fullstack/commit/a471eec5b2cac7981f213b9a2d8164ee30b7c115)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.66.7` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.66.7)
    (from `5.66.6`, in `dependencies`)

- [#1748](https://github.com/Urigo/accounter-fullstack/pull/1748)
  [`9195842`](https://github.com/Urigo/accounter-fullstack/commit/9195842148dc9e0a6775a1d48b0e85a89956680a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.5` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.5) (from `6.4.4`, in
    `dependencies`)

- [#1749](https://github.com/Urigo/accounter-fullstack/pull/1749)
  [`4a9c853`](https://github.com/Urigo/accounter-fullstack/commit/4a9c8538de81e6a23c18eee7d9a515b6f30d8258)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.2.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.2.0) (from
    `7.1.5`, in `dependencies`)

- [#1767](https://github.com/Urigo/accounter-fullstack/pull/1767)
  [`44e9a17`](https://github.com/Urigo/accounter-fullstack/commit/44e9a1761305e199b686b3d04ba8b038985a9fc6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`chart.js@4.4.8` ↗︎](https://www.npmjs.com/package/chart.js/v/4.4.8) (from
    `4.4.7`, in `dependencies`)

- [#1778](https://github.com/Urigo/accounter-fullstack/pull/1778)
  [`8c48509`](https://github.com/Urigo/accounter-fullstack/commit/8c48509db682ef4f928966abd98c2e01f0ce14c9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.66.8` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.66.8)
    (from `5.66.7`, in `dependencies`)

- [#1781](https://github.com/Urigo/accounter-fullstack/pull/1781)
  [`2c7a834`](https://github.com/Urigo/accounter-fullstack/commit/2c7a83407a2dabbf04211e10bff30cc9049e202d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@4.1.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/4.1.1) (from
    `4.1.0`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.66.9` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.66.9)
    (from `5.66.8`, in `dependencies`)
  - Updated dependency
    [`tailwind-merge@3.0.2` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/3.0.2) (from `3.0.1`,
    in `dependencies`)

- [#1786](https://github.com/Urigo/accounter-fullstack/pull/1786)
  [`59c0b6c`](https://github.com/Urigo/accounter-fullstack/commit/59c0b6cc3dd29921af7de0f601c791bbdb630148)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@4.1.2` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/4.1.2) (from
    `4.1.1`, in `dependencies`)

- [#1790](https://github.com/Urigo/accounter-fullstack/pull/1790)
  [`56a0d24`](https://github.com/Urigo/accounter-fullstack/commit/56a0d243c46ec3bf22f31c5b2ef8276e4a79ced5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@4.1.2` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/4.1.2) (from
    `4.1.1`, in `dependencies`)

- [#1803](https://github.com/Urigo/accounter-fullstack/pull/1803)
  [`1535fa3`](https://github.com/Urigo/accounter-fullstack/commit/1535fa37f412bb282ccc18bb888a97f46bf4194d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.476.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.476.0) (from
    `0.475.0`, in `dependencies`)

- [#1805](https://github.com/Urigo/accounter-fullstack/pull/1805)
  [`0065ae8`](https://github.com/Urigo/accounter-fullstack/commit/0065ae8cc65fc80bbbab96439ca850f88495743a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.27.1` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.27.1) (from `7.27.0`,
    in `dependencies`)

- [#1817](https://github.com/Urigo/accounter-fullstack/pull/1817)
  [`bc5f68a`](https://github.com/Urigo/accounter-fullstack/commit/bc5f68afbdd4e13a2dc72bd7156d975d75e160e0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.6` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.6) (from `6.4.5`, in
    `dependencies`)

- [#1821](https://github.com/Urigo/accounter-fullstack/pull/1821)
  [`1f16f95`](https://github.com/Urigo/accounter-fullstack/commit/1f16f957188200967a4dc9328fc809ca6484c186)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.66.11` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.66.11)
    (from `5.66.9`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.477.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.477.0) (from
    `0.476.0`, in `dependencies`)
  - Updated dependency [`next@15.2.0` ↗︎](https://www.npmjs.com/package/next/v/15.2.0) (from
    `15.1.7`, in `dependencies`)

- [#1823](https://github.com/Urigo/accounter-fullstack/pull/1823)
  [`4dcfce4`](https://github.com/Urigo/accounter-fullstack/commit/4dcfce4c2a1952410cfdc4e56d1161a342fc809a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@15.2.0` ↗︎](https://www.npmjs.com/package/next/v/15.2.0) (from
    `15.1.7`, in `dependencies`)

- [#1828](https://github.com/Urigo/accounter-fullstack/pull/1828)
  [`76dd7d7`](https://github.com/Urigo/accounter-fullstack/commit/76dd7d771c935561c8e26eae9aa07f1e04d8c013)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.66.10` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.66.10)
    (from `5.66.9`, in `dependencies`)

- [#1830](https://github.com/Urigo/accounter-fullstack/pull/1830)
  [`ce089b4`](https://github.com/Urigo/accounter-fullstack/commit/ce089b481a98b664d9b57682899884a8b4a3a6af)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.477.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.477.0) (from
    `0.476.0`, in `dependencies`)

- [#1832](https://github.com/Urigo/accounter-fullstack/pull/1832)
  [`9d3201e`](https://github.com/Urigo/accounter-fullstack/commit/9d3201ea99b48f8a6ecac0533bcedbeb2c07fac4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.66.11` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.66.11)
    (from `5.66.10`, in `dependencies`)

- [#1834](https://github.com/Urigo/accounter-fullstack/pull/1834)
  [`9055af7`](https://github.com/Urigo/accounter-fullstack/commit/9055af752537a0a3e83b47a74bc08712d9ef2ec3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@4.1.3` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/4.1.3) (from
    `4.1.2`, in `dependencies`)

- [#1840](https://github.com/Urigo/accounter-fullstack/pull/1840)
  [`e0f052e`](https://github.com/Urigo/accounter-fullstack/commit/e0f052efc7d00bdac62aab0fc5e4951052eea56f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.67.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.67.0)
    (from `5.66.11`, in `dependencies`)

- [#1842](https://github.com/Urigo/accounter-fullstack/pull/1842)
  [`e3d5df9`](https://github.com/Urigo/accounter-fullstack/commit/e3d5df9832acd47ea078b06093e742a0ee6da968)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@urql/exchange-auth@2.2.1` ↗︎](https://www.npmjs.com/package/@urql/exchange-auth/v/2.2.1) (from
    `2.2.0`, in `dependencies`)
  - Updated dependency [`urql@4.2.2` ↗︎](https://www.npmjs.com/package/urql/v/4.2.2) (from `4.2.1`,
    in `dependencies`)

- [#1848](https://github.com/Urigo/accounter-fullstack/pull/1848)
  [`d476997`](https://github.com/Urigo/accounter-fullstack/commit/d4769974568e0ac3bf4ced8d9a4de5ebc6b6bec2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.67.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.67.1)
    (from `5.67.0`, in `dependencies`)
  - Updated dependency [`next@15.2.1` ↗︎](https://www.npmjs.com/package/next/v/15.2.1) (from
    `15.2.0`, in `dependencies`)

- [#1862](https://github.com/Urigo/accounter-fullstack/pull/1862)
  [`577cd81`](https://github.com/Urigo/accounter-fullstack/commit/577cd815e2b728823292502d90d144ffb965bb7d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.7` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.7) (from `6.4.6`, in
    `dependencies`)

- [#1864](https://github.com/Urigo/accounter-fullstack/pull/1864)
  [`04c12eb`](https://github.com/Urigo/accounter-fullstack/commit/04c12eb97524203b7ca8804722f92b401b447fa2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Added dependency [`next-themes@0.4.4` ↗︎](https://www.npmjs.com/package/next-themes/v/0.4.4) (to
    `dependencies`)
  - Added dependency [`sonner@2.0.1` ↗︎](https://www.npmjs.com/package/sonner/v/2.0.1) (to
    `dependencies`)

- [#1866](https://github.com/Urigo/accounter-fullstack/pull/1866)
  [`35fc6c1`](https://github.com/Urigo/accounter-fullstack/commit/35fc6c1e0745bc680d1f0425fb1c412404ecd1da)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-aria-components@1.7.0` ↗︎](https://www.npmjs.com/package/react-aria-components/v/1.7.0)
    (from `1.6.0`, in `dependencies`)

- [#1867](https://github.com/Urigo/accounter-fullstack/pull/1867)
  [`43795c9`](https://github.com/Urigo/accounter-fullstack/commit/43795c9cf1b5cc3de1969af23c9ba4276704619f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.3.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.3.0) (from
    `7.2.0`, in `dependencies`)

- [#1868](https://github.com/Urigo/accounter-fullstack/pull/1868)
  [`33a9989`](https://github.com/Urigo/accounter-fullstack/commit/33a9989cb4e38dd03b81424b5dde44297bb0ebcc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.67.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.67.2)
    (from `5.67.1`, in `dependencies`)

- [#1872](https://github.com/Urigo/accounter-fullstack/pull/1872)
  [`517f138`](https://github.com/Urigo/accounter-fullstack/commit/517f138b912421b18893213d9f3d0d0c36666dce)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.479.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.479.0) (from
    `0.477.0`, in `dependencies`)

- [#1878](https://github.com/Urigo/accounter-fullstack/pull/1878)
  [`bb064f3`](https://github.com/Urigo/accounter-fullstack/commit/bb064f34f1bf0a30c26922e872be81a6c19b16a0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next-themes@0.4.5` ↗︎](https://www.npmjs.com/package/next-themes/v/0.4.5)
    (from `0.4.4`, in `dependencies`)

- [#1900](https://github.com/Urigo/accounter-fullstack/pull/1900)
  [`6219577`](https://github.com/Urigo/accounter-fullstack/commit/6219577a1160389287fa41137e2470df32b79b9f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@15.2.2` ↗︎](https://www.npmjs.com/package/next/v/15.2.2) (from
    `15.2.1`, in `dependencies`)

- [#1903](https://github.com/Urigo/accounter-fullstack/pull/1903)
  [`fb9defc`](https://github.com/Urigo/accounter-fullstack/commit/fb9defcbd15c93d8ef95ea97343f22714df4b589)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Removed dependency
    [`@mantine/notifications@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/notifications/v/6.0.22)
    (from `dependencies`)

- [#1905](https://github.com/Urigo/accounter-fullstack/pull/1905)
  [`8ad26e4`](https://github.com/Urigo/accounter-fullstack/commit/8ad26e444a7da929077a4da0b07b96e664e81bba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.67.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.67.3)
    (from `5.67.2`, in `dependencies`)
  - Updated dependency [`next-themes@0.4.6` ↗︎](https://www.npmjs.com/package/next-themes/v/0.4.6)
    (from `0.4.5`, in `dependencies`)

- [#1911](https://github.com/Urigo/accounter-fullstack/pull/1911)
  [`7de124b`](https://github.com/Urigo/accounter-fullstack/commit/7de124b4003e3b2e8de60d2991f681a3f3e53462)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.68.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.68.0)
    (from `5.67.3`, in `dependencies`)
  - Updated dependency [`cmdk@1.1.1` ↗︎](https://www.npmjs.com/package/cmdk/v/1.1.1) (from `1.0.4`,
    in `dependencies`)
  - Updated dependency
    [`lucide-react@0.481.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.481.0) (from
    `0.479.0`, in `dependencies`)

- [#1912](https://github.com/Urigo/accounter-fullstack/pull/1912)
  [`8e1b61a`](https://github.com/Urigo/accounter-fullstack/commit/8e1b61a96e3bdb07f44fe758cb44dad0bc46d6b2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.68.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.68.0)
    (from `5.67.3`, in `dependencies`)

- [#1913](https://github.com/Urigo/accounter-fullstack/pull/1913)
  [`2cce093`](https://github.com/Urigo/accounter-fullstack/commit/2cce093801507832a4a7cfa57fad5f2c8deb83ef)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.481.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.481.0) (from
    `0.479.0`, in `dependencies`)

- [#1917](https://github.com/Urigo/accounter-fullstack/pull/1917)
  [`f8de2e3`](https://github.com/Urigo/accounter-fullstack/commit/f8de2e30f4a6188077e83c9e4f73a0f58a29d602)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`cmdk@1.1.1` ↗︎](https://www.npmjs.com/package/cmdk/v/1.1.1) (from `1.0.4`,
    in `dependencies`)

- [#1932](https://github.com/Urigo/accounter-fullstack/pull/1932)
  [`1ddff51`](https://github.com/Urigo/accounter-fullstack/commit/1ddff517562c26a0ed03064ac42411bc0c7edd08)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.8` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.8) (from `6.4.7`, in
    `dependencies`)
  - Updated dependency [`next@15.2.3` ↗︎](https://www.npmjs.com/package/next/v/15.2.3) (from
    `15.2.2`, in `dependencies`)

- [#1939](https://github.com/Urigo/accounter-fullstack/pull/1939)
  [`4837e05`](https://github.com/Urigo/accounter-fullstack/commit/4837e05cb2f3578a4cf0acdf779db03cf4527731)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.28.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.28.0) (from `7.27.1`,
    in `dependencies`)

- [#1940](https://github.com/Urigo/accounter-fullstack/pull/1940)
  [`c46e436`](https://github.com/Urigo/accounter-fullstack/commit/c46e436203abb7bec6236cd7be9956af464a7e4f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.69.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.69.0)
    (from `5.68.0`, in `dependencies`)

- [#1942](https://github.com/Urigo/accounter-fullstack/pull/1942)
  [`27430e4`](https://github.com/Urigo/accounter-fullstack/commit/27430e4216d4480e1422d7011b47f4cb144570e5)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.28.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.28.0) (from `7.27.1`,
    in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.69.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.69.0)
    (from `5.68.0`, in `dependencies`)

- [#1943](https://github.com/Urigo/accounter-fullstack/pull/1943)
  [`ab06bab`](https://github.com/Urigo/accounter-fullstack/commit/ab06babac6b485a4400a48beaf147b8ae8e78206)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@15.2.4` ↗︎](https://www.npmjs.com/package/next/v/15.2.4) (from
    `15.2.3`, in `dependencies`)

- [#1948](https://github.com/Urigo/accounter-fullstack/pull/1948)
  [`66e4415`](https://github.com/Urigo/accounter-fullstack/commit/66e4415f9a7f1498d91ed956b96c78f4abe5602f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.483.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.483.0) (from
    `0.481.0`, in `dependencies`)

- [#1952](https://github.com/Urigo/accounter-fullstack/pull/1952)
  [`8a4675e`](https://github.com/Urigo/accounter-fullstack/commit/8a4675eb05a10bb55bf09f0092e8793a3c1f9fd5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.4.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.4.0) (from
    `7.3.0`, in `dependencies`)

- [#1960](https://github.com/Urigo/accounter-fullstack/pull/1960)
  [`3adfdfd`](https://github.com/Urigo/accounter-fullstack/commit/3adfdfd60c48557ffcb57209d66c566ecdd231a6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.484.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.484.0) (from
    `0.483.0`, in `dependencies`)

- [#1966](https://github.com/Urigo/accounter-fullstack/pull/1966)
  [`7c6679c`](https://github.com/Urigo/accounter-fullstack/commit/7c6679cd5843722a90abce00b1590dfa701a2689)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.4.9` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.4.9) (from `6.4.8`, in
    `dependencies`)
  - Updated dependency [`sonner@2.0.2` ↗︎](https://www.npmjs.com/package/sonner/v/2.0.2) (from
    `2.0.1`, in `dependencies`)

- [#1973](https://github.com/Urigo/accounter-fullstack/pull/1973)
  [`423e04b`](https://github.com/Urigo/accounter-fullstack/commit/423e04b98b345eb63879dd9ebfef8a35679f8bcf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.485.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.485.0) (from
    `0.484.0`, in `dependencies`)

- [#1974](https://github.com/Urigo/accounter-fullstack/pull/1974)
  [`3200215`](https://github.com/Urigo/accounter-fullstack/commit/3200215a205531c55479ea19c2a6afda3bec91a6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.70.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.70.0)
    (from `5.69.0`, in `dependencies`)

- [#1975](https://github.com/Urigo/accounter-fullstack/pull/1975)
  [`ae203c4`](https://github.com/Urigo/accounter-fullstack/commit/ae203c4fa23d172ec9a9ca95904838a39718964f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.4.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.4.1) (from
    `7.4.0`, in `dependencies`)

- [#1979](https://github.com/Urigo/accounter-fullstack/pull/1979)
  [`4ff21b8`](https://github.com/Urigo/accounter-fullstack/commit/4ff21b837b26e0c35492aa43cffa8572fd049727)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`react@19.1.0` ↗︎](https://www.npmjs.com/package/react/v/19.1.0) (from
    `19.0.0`, in `dependencies`)
  - Updated dependency [`react-dom@19.1.0` ↗︎](https://www.npmjs.com/package/react-dom/v/19.1.0)
    (from `19.0.0`, in `dependencies`)

- [#1980](https://github.com/Urigo/accounter-fullstack/pull/1980)
  [`5dd8611`](https://github.com/Urigo/accounter-fullstack/commit/5dd8611b8ddc2b4aaf606e12a25bd717a57e7303)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.71.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.71.0)
    (from `5.70.0`, in `dependencies`)

- [#1992](https://github.com/Urigo/accounter-fullstack/pull/1992)
  [`4f4998a`](https://github.com/Urigo/accounter-fullstack/commit/4f4998a842dbd1715681a3d66de7e092a51803e2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.486.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.486.0) (from
    `0.485.0`, in `dependencies`)

## 0.0.3

### Patch Changes

- [#1194](https://github.com/Urigo/accounter-fullstack/pull/1194)
  [`29bde12`](https://github.com/Urigo/accounter-fullstack/commit/29bde12f28b47ecbe7e3d699aa4cbcbb809dca62)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@4.1.0` ↗︎](https://www.npmjs.com/package/date-fns/v/4.1.0) (from
    `3.6.0`, in `dependencies`)

- [#1214](https://github.com/Urigo/accounter-fullstack/pull/1214)
  [`328fbc4`](https://github.com/Urigo/accounter-fullstack/commit/328fbc4af3595b3705a65d1b23f969f034046c9a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.446.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.446.0) (from
    `0.445.0`, in `dependencies`)

- [#1226](https://github.com/Urigo/accounter-fullstack/pull/1226)
  [`3ed9c7b`](https://github.com/Urigo/accounter-fullstack/commit/3ed9c7ba32f0563144ca7383de913d74580859eb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`vaul@0.9.9` ↗︎](https://www.npmjs.com/package/vaul/v/0.9.9) (from `0.9.6`,
    in `dependencies`)

- [#1238](https://github.com/Urigo/accounter-fullstack/pull/1238)
  [`8b403b5`](https://github.com/Urigo/accounter-fullstack/commit/8b403b5eb325a79846544646204a2f277d7bec6b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.59.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.0)
    (from `5.56.2`, in `dependencies`)

- [#1239](https://github.com/Urigo/accounter-fullstack/pull/1239)
  [`d6fd975`](https://github.com/Urigo/accounter-fullstack/commit/d6fd975d862783a6d8d61c50a996d9efc847278a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@14.2.14` ↗︎](https://www.npmjs.com/package/next/v/14.2.14) (from
    `14.2.13`, in `dependencies`)

- [#1240](https://github.com/Urigo/accounter-fullstack/pull/1240)
  [`bb36d3f`](https://github.com/Urigo/accounter-fullstack/commit/bb36d3f5aba436ba3abfd54cff3a92c3539e1b8c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.0)
    (from `1.1.0`, in `dependencies`)

- [#1241](https://github.com/Urigo/accounter-fullstack/pull/1241)
  [`6d30c83`](https://github.com/Urigo/accounter-fullstack/commit/6d30c83162092e60796b4509f686af7480ec5363)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.447.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.447.0) (from
    `0.446.0`, in `dependencies`)

- [#1244](https://github.com/Urigo/accounter-fullstack/pull/1244)
  [`39cacf4`](https://github.com/Urigo/accounter-fullstack/commit/39cacf49a918a8779fe4e008e4a849936a6d730e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.2` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.2) (from `6.1.1`, in
    `dependencies`)
  - Updated dependency
    [`@radix-ui/react-avatar@1.1.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.1)
    (from `1.1.0`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.2)
    (from `1.1.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.2)
    (from `2.1.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.1.2)
    (from `2.1.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toast@1.2.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toast/v/1.2.2)
    (from `1.2.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.1.3)
    (from `1.1.2`, in `dependencies`)
  - Updated dependency
    [`tailwind-merge@2.5.3` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.5.3) (from `2.5.2`,
    in `dependencies`)

- [#1245](https://github.com/Urigo/accounter-fullstack/pull/1245)
  [`6382adf`](https://github.com/Urigo/accounter-fullstack/commit/6382adf68c1408a7b530de1e4275943a76ce761f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.19.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.19.0) (from `7.18.0`,
    in `dependencies`)

- [#1253](https://github.com/Urigo/accounter-fullstack/pull/1253)
  [`ee9ff44`](https://github.com/Urigo/accounter-fullstack/commit/ee9ff442059a13efe35bd30906b34dd6bd24fc94)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.451.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.451.0) (from
    `0.447.0`, in `dependencies`)

- [#1255](https://github.com/Urigo/accounter-fullstack/pull/1255)
  [`b1388db`](https://github.com/Urigo/accounter-fullstack/commit/b1388db7e1dde486f5f5a4c0155e954fefd323e8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.59.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.3)
    (from `5.59.0`, in `dependencies`)
  - Updated dependency [`next@14.2.15` ↗︎](https://www.npmjs.com/package/next/v/14.2.15) (from
    `14.2.14`, in `dependencies`)

- [#1256](https://github.com/Urigo/accounter-fullstack/pull/1256)
  [`c0f8825`](https://github.com/Urigo/accounter-fullstack/commit/c0f8825c0b7b47292cd3391065c20443e81e63d2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.3` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.3) (from `6.1.2`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.59.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.4)
    (from `5.59.3`, in `dependencies`)

- [#1257](https://github.com/Urigo/accounter-fullstack/pull/1257)
  [`5258eef`](https://github.com/Urigo/accounter-fullstack/commit/5258eefe1a946b53c519c8d115d1caf901e47d1f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.59.8` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.8)
    (from `5.59.4`, in `dependencies`)

- [#1258](https://github.com/Urigo/accounter-fullstack/pull/1258)
  [`126c39b`](https://github.com/Urigo/accounter-fullstack/commit/126c39bbe2772d34c1fab4543f12fbb1b15a0370)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.20.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.20.0) (from `7.19.0`,
    in `dependencies`)

- [#1260](https://github.com/Urigo/accounter-fullstack/pull/1260)
  [`0d428a8`](https://github.com/Urigo/accounter-fullstack/commit/0d428a89303ac667e06f63b3a2343e5142f63ee8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.452.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.452.0) (from
    `0.451.0`, in `dependencies`)

- [#1261](https://github.com/Urigo/accounter-fullstack/pull/1261)
  [`f5ae7a3`](https://github.com/Urigo/accounter-fullstack/commit/f5ae7a346d7309a7d24a04641c667de0a483aff4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.59.13` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.13)
    (from `5.59.8`, in `dependencies`)

- [#1262](https://github.com/Urigo/accounter-fullstack/pull/1262)
  [`21bd630`](https://github.com/Urigo/accounter-fullstack/commit/21bd630d30896e1b8a15a740c608d4f6530e5e7e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@6.27.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.27.0) (from
    `6.26.2`, in `dependencies`)

- [#1266](https://github.com/Urigo/accounter-fullstack/pull/1266)
  [`4063382`](https://github.com/Urigo/accounter-fullstack/commit/4063382fb89fbeff9c92b56b45a43f83c3f45479)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@2.5.4` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.5.4) (from `2.5.3`,
    in `dependencies`)

- [#1267](https://github.com/Urigo/accounter-fullstack/pull/1267)
  [`45f6dc6`](https://github.com/Urigo/accounter-fullstack/commit/45f6dc65fa6f1fe0ba333b8508525d6019b6da60)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zustand@5.0.0` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.0) (from
    `4.5.5`, in `dependencies`)

- [#1268](https://github.com/Urigo/accounter-fullstack/pull/1268)
  [`7f22a0b`](https://github.com/Urigo/accounter-fullstack/commit/7f22a0b9fa2a395f2c258e7084b22a29007872c7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.453.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.453.0) (from
    `0.452.0`, in `dependencies`)

- [#1269](https://github.com/Urigo/accounter-fullstack/pull/1269)
  [`32ee1b9`](https://github.com/Urigo/accounter-fullstack/commit/32ee1b91badc1f15c43e810212e92ed2d5e6c1d0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.59.14` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.14)
    (from `5.59.13`, in `dependencies`)

- [#1276](https://github.com/Urigo/accounter-fullstack/pull/1276)
  [`7f14622`](https://github.com/Urigo/accounter-fullstack/commit/7f14622ceedd436f9118cdcf88c6c52040017b72)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.4` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.4) (from `6.1.3`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.59.15` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.15)
    (from `5.59.14`, in `dependencies`)
  - Updated dependency [`chart.js@4.4.5` ↗︎](https://www.npmjs.com/package/chart.js/v/4.4.5) (from
    `4.4.4`, in `dependencies`)

- [#1279](https://github.com/Urigo/accounter-fullstack/pull/1279)
  [`a324408`](https://github.com/Urigo/accounter-fullstack/commit/a324408adc12d5dfbc76dc65765886811d56823b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.53.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.53.1) (from
    `7.53.0`, in `dependencies`)

- [#1280](https://github.com/Urigo/accounter-fullstack/pull/1280)
  [`fe39aac`](https://github.com/Urigo/accounter-fullstack/commit/fe39aace2b85d6e201ffdd94710eb18a59a3f8bb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.21.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.21.0) (from `7.20.0`,
    in `dependencies`)

- [#1281](https://github.com/Urigo/accounter-fullstack/pull/1281)
  [`4210c3b`](https://github.com/Urigo/accounter-fullstack/commit/4210c3bdb4c65acc15a730bc6e521c3a50477eba)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`urql@4.2.0` ↗︎](https://www.npmjs.com/package/urql/v/4.2.0) (from `4.1.0`,
    in `dependencies`)

- [#1290](https://github.com/Urigo/accounter-fullstack/pull/1290)
  [`0995efc`](https://github.com/Urigo/accounter-fullstack/commit/0995efc1e796743bf9dfd68f394aa6516edfc9a5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@15.0.1` ↗︎](https://www.npmjs.com/package/next/v/15.0.1) (from
    `14.2.16`, in `dependencies`)

- [#1292](https://github.com/Urigo/accounter-fullstack/pull/1292)
  [`f454038`](https://github.com/Urigo/accounter-fullstack/commit/f45403846f1c394cc26001534961421544fc609a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.5` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.5) (from `6.1.4`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.59.16` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.16)
    (from `5.59.15`, in `dependencies`)
  - Updated dependency [`next@14.2.16` ↗︎](https://www.npmjs.com/package/next/v/14.2.16) (from
    `14.2.15`, in `dependencies`)

- [#1296](https://github.com/Urigo/accounter-fullstack/pull/1296)
  [`1b7b739`](https://github.com/Urigo/accounter-fullstack/commit/1b7b739a1e02b5f05f7208ae9e1f8860a796f87e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.22.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.22.0) (from `7.21.0`,
    in `dependencies`)

- [#1303](https://github.com/Urigo/accounter-fullstack/pull/1303)
  [`6e32cff`](https://github.com/Urigo/accounter-fullstack/commit/6e32cff9e77d5f01cbcd141a4aeda4f1e54226a3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.454.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.454.0) (from
    `0.453.0`, in `dependencies`)

- [#1304](https://github.com/Urigo/accounter-fullstack/pull/1304)
  [`c4e068b`](https://github.com/Urigo/accounter-fullstack/commit/c4e068b59ce59fd5ad94a6591f22c5680f0e8bd1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`chart.js@4.4.6` ↗︎](https://www.npmjs.com/package/chart.js/v/4.4.6) (from
    `4.4.5`, in `dependencies`)

- [#1306](https://github.com/Urigo/accounter-fullstack/pull/1306)
  [`e7f78bf`](https://github.com/Urigo/accounter-fullstack/commit/e7f78bfb011114540283f311c34e8077b5885580)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@3.9.1` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/3.9.1) (from
    `3.9.0`, in `dependencies`)
  - Updated dependency
    [`embla-carousel-react@8.3.1` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.3.1)
    (from `8.3.0`, in `dependencies`)

- [#1311](https://github.com/Urigo/accounter-fullstack/pull/1311)
  [`09a3624`](https://github.com/Urigo/accounter-fullstack/commit/09a36248c62bd7949cc41a00222e1d3f8cc31b1e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.6` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.6) (from `6.1.5`, in
    `dependencies`)
  - Updated dependency
    [`@mui/x-charts@7.22.1` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.22.1) (from `7.22.0`,
    in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-icons@1.3.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-icons/v/1.3.1)
    (from `1.3.0`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.59.17` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.17)
    (from `5.59.16`, in `dependencies`)
  - Updated dependency [`next@15.0.2` ↗︎](https://www.npmjs.com/package/next/v/15.0.2) (from
    `15.0.1`, in `dependencies`)
  - Updated dependency [`zustand@5.0.1` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.1) (from
    `5.0.0`, in `dependencies`)

- [#1312](https://github.com/Urigo/accounter-fullstack/pull/1312)
  [`0f6f813`](https://github.com/Urigo/accounter-fullstack/commit/0f6f81399419b5811a51c07c28865eaee9a4a290)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.59.19` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.19)
    (from `5.59.17`, in `dependencies`)

- [#1322](https://github.com/Urigo/accounter-fullstack/pull/1322)
  [`bc5f190`](https://github.com/Urigo/accounter-fullstack/commit/bc5f19036d8961cc9c1fe9545f3c8f21a3008034)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.59.19` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.19)
    (from `5.59.17`, in `dependencies`)

- [#1325](https://github.com/Urigo/accounter-fullstack/pull/1325)
  [`3aa9605`](https://github.com/Urigo/accounter-fullstack/commit/3aa9605fcc5d7e5eacf7ece44a96bbb7ec4b03c5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`urql@4.2.1` ↗︎](https://www.npmjs.com/package/urql/v/4.2.1) (from `4.2.0`,
    in `dependencies`)

- [#1327](https://github.com/Urigo/accounter-fullstack/pull/1327)
  [`b759f11`](https://github.com/Urigo/accounter-fullstack/commit/b759f114594b32a0439c09945988d54c5f8b04db)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.59.20` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.59.20)
    (from `5.59.19`, in `dependencies`)

- [#1328](https://github.com/Urigo/accounter-fullstack/pull/1328)
  [`f839541`](https://github.com/Urigo/accounter-fullstack/commit/f839541e784b2feece82b8e5a5b7abeeac9aea11)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@6.28.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.28.0) (from
    `6.27.0`, in `dependencies`)

- [#1332](https://github.com/Urigo/accounter-fullstack/pull/1332)
  [`d09ed8c`](https://github.com/Urigo/accounter-fullstack/commit/d09ed8c3918fd2425ee29291951a68ee0cfc2e08)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@15.0.3` ↗︎](https://www.npmjs.com/package/next/v/15.0.3) (from
    `15.0.2`, in `dependencies`)

- [#1340](https://github.com/Urigo/accounter-fullstack/pull/1340)
  [`840ea17`](https://github.com/Urigo/accounter-fullstack/commit/840ea175933014f51453b9c18cf965feeed9160f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.22.2` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.22.2) (from `7.22.1`,
    in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.53.2` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.53.2) (from
    `7.53.1`, in `dependencies`)

- [#1341](https://github.com/Urigo/accounter-fullstack/pull/1341)
  [`cf88004`](https://github.com/Urigo/accounter-fullstack/commit/cf8800432f30b3f413790b9ea17a36835a9946db)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.456.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.456.0) (from
    `0.454.0`, in `dependencies`)

- [#1366](https://github.com/Urigo/accounter-fullstack/pull/1366)
  [`a301322`](https://github.com/Urigo/accounter-fullstack/commit/a301322e17b59c28b9699aa860090112054b9e56)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.1)
    (from `1.2.0`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.1.4` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.1.4)
    (from `1.1.3`, in `dependencies`)

- [#1370](https://github.com/Urigo/accounter-fullstack/pull/1370)
  [`cd4e64a`](https://github.com/Urigo/accounter-fullstack/commit/cd4e64aff83aebd9609a8c52aa285e270f914f4a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.7` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.7) (from `6.1.6`, in
    `dependencies`)

- [#1372](https://github.com/Urigo/accounter-fullstack/pull/1372)
  [`e214194`](https://github.com/Urigo/accounter-fullstack/commit/e214194ffb437e9c06f59048ebd67c1f8415cc58)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.60.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.60.2)
    (from `5.59.20`, in `dependencies`)

- [#1374](https://github.com/Urigo/accounter-fullstack/pull/1374)
  [`49dd3da`](https://github.com/Urigo/accounter-fullstack/commit/49dd3dad81507563aab1f5ce140f8be6575b7bb0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-icons@1.3.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-icons/v/1.3.2)
    (from `1.3.1`, in `dependencies`)

- [#1375](https://github.com/Urigo/accounter-fullstack/pull/1375)
  [`bc00688`](https://github.com/Urigo/accounter-fullstack/commit/bc0068875bf54570ec93e3e67ed6496f307a5807)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.457.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.457.0) (from
    `0.456.0`, in `dependencies`)

- [#1378](https://github.com/Urigo/accounter-fullstack/pull/1378)
  [`9f9a300`](https://github.com/Urigo/accounter-fullstack/commit/9f9a30018cc157be670c17841c1bd0ac47accb40)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.460.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.460.0) (from
    `0.457.0`, in `dependencies`)

- [#1379](https://github.com/Urigo/accounter-fullstack/pull/1379)
  [`4689ab0`](https://github.com/Urigo/accounter-fullstack/commit/4689ab0fae6cf9e009e8aff74aa46c069cfc2a7b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.60.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.60.5)
    (from `5.60.2`, in `dependencies`)

- [#1382](https://github.com/Urigo/accounter-fullstack/pull/1382)
  [`1061c1d`](https://github.com/Urigo/accounter-fullstack/commit/1061c1dc5b38962a009857c4d328b08e1311e4db)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.60.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.60.5)
    (from `5.60.2`, in `dependencies`)
  - Updated dependency
    [`embla-carousel-react@8.4.0` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.4.0)
    (from `8.3.1`, in `dependencies`)
  - Updated dependency
    [`lucide-react@0.460.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.460.0) (from
    `0.457.0`, in `dependencies`)

- [#1383](https://github.com/Urigo/accounter-fullstack/pull/1383)
  [`5b421ae`](https://github.com/Urigo/accounter-fullstack/commit/5b421aefb485c725459233fc3cb2f009ce96e592)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.4.0` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.4.0)
    (from `8.3.1`, in `dependencies`)

- [#1387](https://github.com/Urigo/accounter-fullstack/pull/1387)
  [`60ddea5`](https://github.com/Urigo/accounter-fullstack/commit/60ddea53c9cc0bdb6f9d63a2164d59ceebf4d02e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.60.6` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.60.6)
    (from `5.60.5`, in `dependencies`)

- [#1394](https://github.com/Urigo/accounter-fullstack/pull/1394)
  [`d63118c`](https://github.com/Urigo/accounter-fullstack/commit/d63118cf742ca2bdbe4e2a0886844dd9ba809b81)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.61.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.61.0)
    (from `5.60.6`, in `dependencies`)

- [#1396](https://github.com/Urigo/accounter-fullstack/pull/1396)
  [`6971fe5`](https://github.com/Urigo/accounter-fullstack/commit/6971fe535e38962e6bdec32537f9b79243d6175b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.5.1` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.5.1)
    (from `8.4.0`, in `dependencies`)

- [#1400](https://github.com/Urigo/accounter-fullstack/pull/1400)
  [`8b29bd1`](https://github.com/Urigo/accounter-fullstack/commit/8b29bd14c51422bf17ac488bd0296c4d239d1b76)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@emotion/react@11.13.5` ↗︎](https://www.npmjs.com/package/@emotion/react/v/11.13.5) (from
    `11.13.3`, in `dependencies`)
  - Updated dependency
    [`@emotion/styled@11.13.5` ↗︎](https://www.npmjs.com/package/@emotion/styled/v/11.13.5) (from
    `11.13.0`, in `dependencies`)
  - Updated dependency
    [`@mui/material@6.1.8` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.8) (from `6.1.7`, in
    `dependencies`)
  - Updated dependency
    [`@mui/x-charts@7.22.3` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.22.3) (from `7.22.2`,
    in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.61.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.61.3)
    (from `5.61.0`, in `dependencies`)

- [#1403](https://github.com/Urigo/accounter-fullstack/pull/1403)
  [`b1295cf`](https://github.com/Urigo/accounter-fullstack/commit/b1295cf4e428c9413bee3df7066b8d24fceb5ae8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@7.0.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.0.1) (from
    `6.28.0`, in `dependencies`)

- [#1407](https://github.com/Urigo/accounter-fullstack/pull/1407)
  [`e510d29`](https://github.com/Urigo/accounter-fullstack/commit/e510d29a738a2aae6ff07a6967679e73e5c6c4c2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@2.5.5` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.5.5) (from `2.5.4`,
    in `dependencies`)

- [#1411](https://github.com/Urigo/accounter-fullstack/pull/1411)
  [`5d096cc`](https://github.com/Urigo/accounter-fullstack/commit/5d096cc5ef79e74d45605a8c525f5fce5c7c0343)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.461.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.461.0) (from
    `0.460.0`, in `dependencies`)

- [#1415](https://github.com/Urigo/accounter-fullstack/pull/1415)
  [`5380cff`](https://github.com/Urigo/accounter-fullstack/commit/5380cff1a8f1a8b31f72b048b52bda9076806548)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`class-variance-authority@0.7.1` ↗︎](https://www.npmjs.com/package/class-variance-authority/v/0.7.1)
    (from `0.7.0`, in `dependencies`)

- [#1423](https://github.com/Urigo/accounter-fullstack/pull/1423)
  [`dbc58e0`](https://github.com/Urigo/accounter-fullstack/commit/dbc58e03e45ec979aa536172cc38b770e867ee9e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.61.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.61.4)
    (from `5.61.3`, in `dependencies`)

- [#1427](https://github.com/Urigo/accounter-fullstack/pull/1427)
  [`2b4808a`](https://github.com/Urigo/accounter-fullstack/commit/2b4808af996d72224349ab6b4c512428c2c3ef88)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.61.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.61.5)
    (from `5.61.4`, in `dependencies`)

- [#1428](https://github.com/Urigo/accounter-fullstack/pull/1428)
  [`07e30e6`](https://github.com/Urigo/accounter-fullstack/commit/07e30e6fa8012701614ac167a3c21635ac0c4c07)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.462.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.462.0) (from
    `0.461.0`, in `dependencies`)

- [#1429](https://github.com/Urigo/accounter-fullstack/pull/1429)
  [`c60b8c4`](https://github.com/Urigo/accounter-fullstack/commit/c60b8c4a6baec9edfc9c3b402f95057d7fd6ea3e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.9` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.9) (from `6.1.8`, in
    `dependencies`)

- [#1434](https://github.com/Urigo/accounter-fullstack/pull/1434)
  [`d63e8fb`](https://github.com/Urigo/accounter-fullstack/commit/d63e8fbb466d4d383f3a809b7cde503f48f7c20f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.23.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.23.0) (from `7.22.3`,
    in `dependencies`)

- [#1436](https://github.com/Urigo/accounter-fullstack/pull/1436)
  [`780ecaf`](https://github.com/Urigo/accounter-fullstack/commit/780ecaf6edaf680e2dd72e75b17489b221e1959e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.62.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.0)
    (from `5.61.5`, in `dependencies`)

- [#1437](https://github.com/Urigo/accounter-fullstack/pull/1437)
  [`44c2c1c`](https://github.com/Urigo/accounter-fullstack/commit/44c2c1c8290625b11066ddb4f9c70467b3cdc5dc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`chart.js@4.4.7` ↗︎](https://www.npmjs.com/package/chart.js/v/4.4.7) (from
    `4.4.6`, in `dependencies`)

- [#1440](https://github.com/Urigo/accounter-fullstack/pull/1440)
  [`1de92fa`](https://github.com/Urigo/accounter-fullstack/commit/1de92faaebdf5d114acffd7c59204829606dfa6c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.463.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.463.0) (from
    `0.462.0`, in `dependencies`)

- [#1442](https://github.com/Urigo/accounter-fullstack/pull/1442)
  [`4bdf9f0`](https://github.com/Urigo/accounter-fullstack/commit/4bdf9f05ef20926eede70c518433b71fba34e595)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.10` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.10) (from `6.1.9`,
    in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.62.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.2)
    (from `5.62.0`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@7.0.2` ↗︎](https://www.npmjs.com/package/react-router-dom/v/7.0.2) (from
    `7.0.1`, in `dependencies`)

- [#1443](https://github.com/Urigo/accounter-fullstack/pull/1443)
  [`efc1b8b`](https://github.com/Urigo/accounter-fullstack/commit/efc1b8bd6c7b9a8d55c991ddbcb5027a751ef542)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.465.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.465.0) (from
    `0.463.0`, in `dependencies`)

- [#1444](https://github.com/Urigo/accounter-fullstack/pull/1444)
  [`aa43b5f`](https://github.com/Urigo/accounter-fullstack/commit/aa43b5f5e8416678caee39c7910eb74df6e78040)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zustand@5.0.2` ↗︎](https://www.npmjs.com/package/zustand/v/5.0.2) (from
    `5.0.1`, in `dependencies`)

- [#1447](https://github.com/Urigo/accounter-fullstack/pull/1447)
  [`feb43fd`](https://github.com/Urigo/accounter-fullstack/commit/feb43fd2c65c1fe843865474ca96e2ac7028b36d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.466.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.466.0) (from
    `0.465.0`, in `dependencies`)

- [#1451](https://github.com/Urigo/accounter-fullstack/pull/1451)
  [`1c14cfd`](https://github.com/Urigo/accounter-fullstack/commit/1c14cfdd464ed57a7b4594c771606787e4d26803)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.467.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.467.0) (from
    `0.466.0`, in `dependencies`)

- [#1453](https://github.com/Urigo/accounter-fullstack/pull/1453)
  [`a9fd8e3`](https://github.com/Urigo/accounter-fullstack/commit/a9fd8e313db03de5f39bdb0cdd32b6c993ea82d6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@emotion/react@11.14.0` ↗︎](https://www.npmjs.com/package/@emotion/react/v/11.14.0) (from
    `11.13.5`, in `dependencies`)
  - Updated dependency
    [`@emotion/styled@11.14.0` ↗︎](https://www.npmjs.com/package/@emotion/styled/v/11.14.0) (from
    `11.13.5`, in `dependencies`)
  - Updated dependency [`react@19.0.0` ↗︎](https://www.npmjs.com/package/react/v/19.0.0) (from
    `18.3.1`, in `dependencies`)
  - Updated dependency [`react-dom@19.0.0` ↗︎](https://www.npmjs.com/package/react-dom/v/19.0.0)
    (from `18.3.1`, in `dependencies`)

- [#1454](https://github.com/Urigo/accounter-fullstack/pull/1454)
  [`1c27c58`](https://github.com/Urigo/accounter-fullstack/commit/1c27c5892209872a478f42a1830fc5b9df6f9827)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.54.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.54.0) (from
    `7.53.2`, in `dependencies`)

- [#1455](https://github.com/Urigo/accounter-fullstack/pull/1455)
  [`58cb7ee`](https://github.com/Urigo/accounter-fullstack/commit/58cb7ee7689772081ebf23771399fecbbf4c9983)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.23.1` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.23.1) (from `7.23.0`,
    in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.62.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.3)
    (from `5.62.2`, in `dependencies`)
  - Updated dependency [`next@15.0.4` ↗︎](https://www.npmjs.com/package/next/v/15.0.4) (from
    `15.0.3`, in `dependencies`)

- [#1456](https://github.com/Urigo/accounter-fullstack/pull/1456)
  [`164b2ef`](https://github.com/Urigo/accounter-fullstack/commit/164b2ef9643139813c6e8476989ca98d1c02cdd8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.468.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.468.0) (from
    `0.467.0`, in `dependencies`)

- [#1457](https://github.com/Urigo/accounter-fullstack/pull/1457)
  [`dd5facb`](https://github.com/Urigo/accounter-fullstack/commit/dd5facb1ed9186d062479b25998bfe7855f6ca1c)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.23.1` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.23.1) (from `7.23.0`,
    in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.62.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.3)
    (from `5.62.2`, in `dependencies`)
  - Updated dependency [`next@15.0.4` ↗︎](https://www.npmjs.com/package/next/v/15.0.4) (from
    `15.0.3`, in `dependencies`)

- [#1460](https://github.com/Urigo/accounter-fullstack/pull/1460)
  [`44175f5`](https://github.com/Urigo/accounter-fullstack/commit/44175f5ae2bf2b63668928e8cb580b3b1a1ab40e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@emotion/react@11.14.0` ↗︎](https://www.npmjs.com/package/@emotion/react/v/11.14.0) (from
    `11.13.5`, in `dependencies`)
  - Updated dependency
    [`@emotion/styled@11.14.0` ↗︎](https://www.npmjs.com/package/@emotion/styled/v/11.14.0) (from
    `11.13.5`, in `dependencies`)

- [#1467](https://github.com/Urigo/accounter-fullstack/pull/1467)
  [`177ca92`](https://github.com/Urigo/accounter-fullstack/commit/177ca920a5f49c7a7c9caa277f896172788b5eb2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.24.0` ↗︎](https://www.npmjs.com/package/zod/v/3.24.0) (from `3.23.8`,
    in `dependencies`)

- [#1471](https://github.com/Urigo/accounter-fullstack/pull/1471)
  [`c156ef8`](https://github.com/Urigo/accounter-fullstack/commit/c156ef8c85f8540147db506aef4e11e2a9c0ea66)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.62.7` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.62.7)
    (from `5.62.3`, in `dependencies`)

- [#1472](https://github.com/Urigo/accounter-fullstack/pull/1472)
  [`8d9143c`](https://github.com/Urigo/accounter-fullstack/commit/8d9143cebfe860162bbb40b1aa3ff1a8de74190a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@15.1.0` ↗︎](https://www.npmjs.com/package/next/v/15.1.0) (from
    `15.0.4`, in `dependencies`)

- [#1475](https://github.com/Urigo/accounter-fullstack/pull/1475)
  [`cad74f9`](https://github.com/Urigo/accounter-fullstack/commit/cad74f97f0cfb378a7ea229891f9a9b77c46d633)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zod@3.24.1` ↗︎](https://www.npmjs.com/package/zod/v/3.24.1) (from `3.24.0`,
    in `dependencies`)

- [#1476](https://github.com/Urigo/accounter-fullstack/pull/1476)
  [`95dde1b`](https://github.com/Urigo/accounter-fullstack/commit/95dde1b9982cd7a4d26e5b7f69e81ae0493be664)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.2.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.2.0) (from `6.1.10`,
    in `dependencies`)

- [#1488](https://github.com/Urigo/accounter-fullstack/pull/1488)
  [`6581954`](https://github.com/Urigo/accounter-fullstack/commit/6581954f05f7d216c24d7fb13772d2941ca241a4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.23.2` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.23.2) (from `7.23.1`,
    in `dependencies`)

- [#1491](https://github.com/Urigo/accounter-fullstack/pull/1491)
  [`5b5b8ac`](https://github.com/Urigo/accounter-fullstack/commit/5b5b8acf46241ba529bcbe91fa0277b650e06533)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.54.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.54.1) (from
    `7.54.0`, in `dependencies`)

- [#1494](https://github.com/Urigo/accounter-fullstack/pull/1494)
  [`2e3417e`](https://github.com/Urigo/accounter-fullstack/commit/2e3417e60af5372f8b30ba4a2d1265aaa2864332)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@radix-ui/react-avatar@1.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.2)
    (from `1.1.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dialog@1.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.3)
    (from `1.1.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-dropdown-menu@2.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.3)
    (from `2.1.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-label@2.1.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-label/v/2.1.1)
    (from `2.1.0`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-scroll-area@1.2.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.2.2)
    (from `1.2.1`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-select@2.1.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.1.3)
    (from `2.1.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-separator@1.1.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-separator/v/1.1.1)
    (from `1.1.0`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-slot@1.1.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-slot/v/1.1.1)
    (from `1.1.0`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-toast@1.2.3` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toast/v/1.2.3)
    (from `1.2.2`, in `dependencies`)
  - Updated dependency
    [`@radix-ui/react-tooltip@1.1.5` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.1.5)
    (from `1.1.4`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-table@8.20.6` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/8.20.6)
    (from `8.20.5`, in `dependencies`)

## 0.0.2

### Patch Changes

- [#1089](https://github.com/Urigo/accounter-fullstack/pull/1089)
  [`ccc51b2`](https://github.com/Urigo/accounter-fullstack/commit/ccc51b2ca3e39bb461c76e86d455e93ca27c5fa4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.2.0` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.2.0)
    (from `8.1.8`, in `dependencies`)

- [#1092](https://github.com/Urigo/accounter-fullstack/pull/1092)
  [`41cd104`](https://github.com/Urigo/accounter-fullstack/commit/41cd104d791a7f1791e404f02c794411ee74761f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`dayjs@1.11.13` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.13) (from
    `1.11.12`, in `dependencies`)

- [#1094](https://github.com/Urigo/accounter-fullstack/pull/1094)
  [`f3329e8`](https://github.com/Urigo/accounter-fullstack/commit/f3329e838177445324f0f6c73af880d5911b9eb0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.52.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.52.0)
    (from `5.51.24`, in `dependencies`)

- [#1096](https://github.com/Urigo/accounter-fullstack/pull/1096)
  [`ea79af7`](https://github.com/Urigo/accounter-fullstack/commit/ea79af7090008572abdeaae7362dafa74453c298)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`chart.js@4.4.4` ↗︎](https://www.npmjs.com/package/chart.js/v/4.4.4) (from
    `4.4.3`, in `dependencies`)

- [#1097](https://github.com/Urigo/accounter-fullstack/pull/1097)
  [`daed2fa`](https://github.com/Urigo/accounter-fullstack/commit/daed2fad45b49c47d513578469ef272cb909c00c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.429.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.429.0) (from
    `0.428.0`, in `dependencies`)

- [#1098](https://github.com/Urigo/accounter-fullstack/pull/1098)
  [`24faf34`](https://github.com/Urigo/accounter-fullstack/commit/24faf343de0f9affef114f6af49d491145e08805)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@emotion/react@11.13.3` ↗︎](https://www.npmjs.com/package/@emotion/react/v/11.13.3) (from
    `11.13.0`, in `dependencies`)
  - Added dependency
    [`@emotion/styled@11.13.0` ↗︎](https://www.npmjs.com/package/@emotion/styled/v/11.13.0) (to
    `dependencies`)
  - Added dependency
    [`@mui/material@5.16.7` ↗︎](https://www.npmjs.com/package/@mui/material/v/5.16.7) (to
    `dependencies`)
  - Added dependency
    [`@mui/x-charts@7.13.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.13.0) (to
    `dependencies`)

- [#1104](https://github.com/Urigo/accounter-fullstack/pull/1104)
  [`9e659bc`](https://github.com/Urigo/accounter-fullstack/commit/9e659bcebea37b4628ede218ecc09f6a1ecc8a16)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@14.2.6` ↗︎](https://www.npmjs.com/package/next/v/14.2.6) (from
    `14.2.5`, in `dependencies`)

- [#1110](https://github.com/Urigo/accounter-fullstack/pull/1110)
  [`9042433`](https://github.com/Urigo/accounter-fullstack/commit/9042433b192f402dc2abdd49b6e47287a77023b8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.52.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.52.1)
    (from `5.52.0`, in `dependencies`)

- [#1111](https://github.com/Urigo/accounter-fullstack/pull/1111)
  [`047eb25`](https://github.com/Urigo/accounter-fullstack/commit/047eb257d719e0d1e2be55bf3e56713755965474)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.14.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.14.0) (from `7.13.0`,
    in `dependencies`)

- [#1112](https://github.com/Urigo/accounter-fullstack/pull/1112)
  [`fd6d6d3`](https://github.com/Urigo/accounter-fullstack/commit/fd6d6d37efcf2076dfc0e3f21d999c1cb8dfea75)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.435.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.435.0) (from
    `0.429.0`, in `dependencies`)

- [#1114](https://github.com/Urigo/accounter-fullstack/pull/1114)
  [`731987f`](https://github.com/Urigo/accounter-fullstack/commit/731987f8298a78d62192ae9255f770156099eb90)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.53.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.53.0) (from
    `7.52.2`, in `dependencies`)

- [#1115](https://github.com/Urigo/accounter-fullstack/pull/1115)
  [`b91c4cb`](https://github.com/Urigo/accounter-fullstack/commit/b91c4cb233a9b5151901746d9b740daa18a93618)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-table@8.20.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/8.20.5)
    (from `8.20.1`, in `dependencies`)

- [#1117](https://github.com/Urigo/accounter-fullstack/pull/1117)
  [`2862c60`](https://github.com/Urigo/accounter-fullstack/commit/2862c60866fc2487df4b44eede85f9326f8914a0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.436.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.436.0) (from
    `0.435.0`, in `dependencies`)

- [#1130](https://github.com/Urigo/accounter-fullstack/pull/1130)
  [`768c851`](https://github.com/Urigo/accounter-fullstack/commit/768c851d88ee05068ad8c5cbb234b3192cf24dcc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.0.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.0.1) (from `5.16.7`,
    in `dependencies`)

- [#1132](https://github.com/Urigo/accounter-fullstack/pull/1132)
  [`f2910cf`](https://github.com/Urigo/accounter-fullstack/commit/f2910cf1862f04899641bb13b5e691e5646f83b4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.52.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.52.2)
    (from `5.52.1`, in `dependencies`)

- [#1134](https://github.com/Urigo/accounter-fullstack/pull/1134)
  [`547e8db`](https://github.com/Urigo/accounter-fullstack/commit/547e8db4f56772e9d4ca4e016b25090a74dbc8b2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@14.2.7` ↗︎](https://www.npmjs.com/package/next/v/14.2.7) (from
    `14.2.6`, in `dependencies`)

- [#1142](https://github.com/Urigo/accounter-fullstack/pull/1142)
  [`b2bd726`](https://github.com/Urigo/accounter-fullstack/commit/b2bd726d1a8216165a8bb0b8917c2ac80f7a538a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.15.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.15.0) (from `7.14.0`,
    in `dependencies`)

- [#1143](https://github.com/Urigo/accounter-fullstack/pull/1143)
  [`c1d4e9d`](https://github.com/Urigo/accounter-fullstack/commit/c1d4e9d2efa354779ea47a7a64d81f017f63773b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.53.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.53.1)
    (from `5.52.2`, in `dependencies`)

- [#1146](https://github.com/Urigo/accounter-fullstack/pull/1146)
  [`3bc9f4d`](https://github.com/Urigo/accounter-fullstack/commit/3bc9f4dcdab9cb1098ff968044464244b8d64eb8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.437.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.437.0) (from
    `0.436.0`, in `dependencies`)

- [#1150](https://github.com/Urigo/accounter-fullstack/pull/1150)
  [`120e61f`](https://github.com/Urigo/accounter-fullstack/commit/120e61f4842852d50701d0e40a49f22d2b7b7486)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.53.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.53.2)
    (from `5.53.1`, in `dependencies`)

- [#1151](https://github.com/Urigo/accounter-fullstack/pull/1151)
  [`fcf94c8`](https://github.com/Urigo/accounter-fullstack/commit/fcf94c8994e1948b31094b92b3e0d0bf4377a694)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.438.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.438.0) (from
    `0.437.0`, in `dependencies`)

- [#1156](https://github.com/Urigo/accounter-fullstack/pull/1156)
  [`c2144ab`](https://github.com/Urigo/accounter-fullstack/commit/c2144abb23d5f45465ea5b1d3bad22c5595cd490)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.53.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.53.3)
    (from `5.53.2`, in `dependencies`)

- [#1158](https://github.com/Urigo/accounter-fullstack/pull/1158)
  [`b3733cd`](https://github.com/Urigo/accounter-fullstack/commit/b3733cdb6a9aeb37431509d684be34b6999629aa)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.0.2` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.0.2) (from `6.0.1`, in
    `dependencies`)

- [#1159](https://github.com/Urigo/accounter-fullstack/pull/1159)
  [`ed42f9b`](https://github.com/Urigo/accounter-fullstack/commit/ed42f9b77ebb8c8ab785e44dfc17249ea9a9829c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.0.2` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.0.2) (from `6.0.1`, in
    `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.54.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.54.1)
    (from `5.53.3`, in `dependencies`)

- [#1161](https://github.com/Urigo/accounter-fullstack/pull/1161)
  [`22f8343`](https://github.com/Urigo/accounter-fullstack/commit/22f8343b6663e3148f1016dc98363b684a2dcbda)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.54.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.54.1)
    (from `5.53.3`, in `dependencies`)

- [#1163](https://github.com/Urigo/accounter-fullstack/pull/1163)
  [`4c57109`](https://github.com/Urigo/accounter-fullstack/commit/4c571094d52f07f50e36032eeac9dca0dda34aad)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.2.1` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.2.1)
    (from `8.2.0`, in `dependencies`)

- [#1168](https://github.com/Urigo/accounter-fullstack/pull/1168)
  [`6e27856`](https://github.com/Urigo/accounter-fullstack/commit/6e27856c0529e88848e57b1e8ef4d4e8809e9ac5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`vaul@0.9.2` ↗︎](https://www.npmjs.com/package/vaul/v/0.9.2) (from `0.9.1`,
    in `dependencies`)

- [#1171](https://github.com/Urigo/accounter-fullstack/pull/1171)
  [`600ff23`](https://github.com/Urigo/accounter-fullstack/commit/600ff23ceed1865112a57fb62b011796263a1baf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@14.2.8` ↗︎](https://www.npmjs.com/package/next/v/14.2.8) (from
    `14.2.7`, in `dependencies`)

- [#1173](https://github.com/Urigo/accounter-fullstack/pull/1173)
  [`9a90858`](https://github.com/Urigo/accounter-fullstack/commit/9a9085888e354afef8fbcce5f973eca34d7ee6f4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.16.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.16.0) (from `7.15.0`,
    in `dependencies`)

- [#1175](https://github.com/Urigo/accounter-fullstack/pull/1175)
  [`67b4713`](https://github.com/Urigo/accounter-fullstack/commit/67b4713a6e5c7d49d4920218747724adcc11166f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.55.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.55.0)
    (from `5.54.1`, in `dependencies`)

- [#1176](https://github.com/Urigo/accounter-fullstack/pull/1176)
  [`1e1af0f`](https://github.com/Urigo/accounter-fullstack/commit/1e1af0f5d13d1e1dceb386b3719de0c24431c37e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.439.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.439.0) (from
    `0.438.0`, in `dependencies`)

- [#1178](https://github.com/Urigo/accounter-fullstack/pull/1178)
  [`d67572c`](https://github.com/Urigo/accounter-fullstack/commit/d67572cbc82d7da308e7f37430c0d05ef8573915)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.56.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.56.2)
    (from `5.56.0`, in `dependencies`)
  - Updated dependency [`next@14.2.11` ↗︎](https://www.npmjs.com/package/next/v/14.2.11) (from
    `14.2.8`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@6.26.2` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.26.2) (from
    `6.26.1`, in `dependencies`)
  - Updated dependency [`vaul@0.9.3` ↗︎](https://www.npmjs.com/package/vaul/v/0.9.3) (from `0.9.2`,
    in `dependencies`)

- [#1182](https://github.com/Urigo/accounter-fullstack/pull/1182)
  [`61b839a`](https://github.com/Urigo/accounter-fullstack/commit/61b839a522ace777a87a7a76ebf23f922eeec791)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.0` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.0) (from `6.0.2`, in
    `dependencies`)

- [#1183](https://github.com/Urigo/accounter-fullstack/pull/1183)
  [`1680e8a`](https://github.com/Urigo/accounter-fullstack/commit/1680e8a780cae530f31d82fc85797a3a55c43c8d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.440.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.440.0) (from
    `0.439.0`, in `dependencies`)

- [#1184](https://github.com/Urigo/accounter-fullstack/pull/1184)
  [`1481282`](https://github.com/Urigo/accounter-fullstack/commit/148128268b1170ab08f993ac7442cca02993e78c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.56.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.56.0)
    (from `5.55.0`, in `dependencies`)

- [#1188](https://github.com/Urigo/accounter-fullstack/pull/1188)
  [`452c09b`](https://github.com/Urigo/accounter-fullstack/commit/452c09b1b499be67729f07f05b6fcdefae1d72ad)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.17.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.17.0) (from `7.16.0`,
    in `dependencies`)

- [#1190](https://github.com/Urigo/accounter-fullstack/pull/1190)
  [`552eafd`](https://github.com/Urigo/accounter-fullstack/commit/552eafdf642c3b04cc8364e6afee1210c61a2313)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.3.0` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.3.0)
    (from `8.2.1`, in `dependencies`)

- [#1191](https://github.com/Urigo/accounter-fullstack/pull/1191)
  [`e868eb5`](https://github.com/Urigo/accounter-fullstack/commit/e868eb529fddb064734a7ad736ac67a4d416defe)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.445.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.445.0) (from
    `0.440.0`, in `dependencies`)

- [#1192](https://github.com/Urigo/accounter-fullstack/pull/1192)
  [`270c62f`](https://github.com/Urigo/accounter-fullstack/commit/270c62fc422529d0b70138ac2449d5b8655e050a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@14.2.12` ↗︎](https://www.npmjs.com/package/next/v/14.2.12) (from
    `14.2.11`, in `dependencies`)

- [#1199](https://github.com/Urigo/accounter-fullstack/pull/1199)
  [`3067755`](https://github.com/Urigo/accounter-fullstack/commit/30677559f306c1d23578eaa201e82d317585246d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.1) (from `6.1.0`, in
    `dependencies`)
  - Updated dependency [`vaul@0.9.4` ↗︎](https://www.npmjs.com/package/vaul/v/0.9.4) (from `0.9.3`,
    in `dependencies`)

- [#1200](https://github.com/Urigo/accounter-fullstack/pull/1200)
  [`91a52bf`](https://github.com/Urigo/accounter-fullstack/commit/91a52bfd20f0c66f115ba6c23419fa9ab6fd6806)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/material@6.1.1` ↗︎](https://www.npmjs.com/package/@mui/material/v/6.1.1) (from `6.1.0`, in
    `dependencies`)
  - Updated dependency
    [`@mui/x-charts@7.18.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.18.0) (from `7.17.0`,
    in `dependencies`)
  - Updated dependency [`next@14.2.13` ↗︎](https://www.npmjs.com/package/next/v/14.2.13) (from
    `14.2.12`, in `dependencies`)
  - Updated dependency [`vaul@0.9.4` ↗︎](https://www.npmjs.com/package/vaul/v/0.9.4) (from `0.9.3`,
    in `dependencies`)

- [#1205](https://github.com/Urigo/accounter-fullstack/pull/1205)
  [`43e7254`](https://github.com/Urigo/accounter-fullstack/commit/43e72545dbcf72dec132031fd102b4d362e82fa3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@14.2.13` ↗︎](https://www.npmjs.com/package/next/v/14.2.13) (from
    `14.2.12`, in `dependencies`)

- [#1206](https://github.com/Urigo/accounter-fullstack/pull/1206)
  [`2845007`](https://github.com/Urigo/accounter-fullstack/commit/2845007aa55152e0b99e6d1f20c58531deff0c2e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mui/x-charts@7.18.0` ↗︎](https://www.npmjs.com/package/@mui/x-charts/v/7.18.0) (from `7.17.0`,
    in `dependencies`)

- [#1212](https://github.com/Urigo/accounter-fullstack/pull/1212)
  [`5ebfbda`](https://github.com/Urigo/accounter-fullstack/commit/5ebfbda85019d633c148d19196f90002337ad920)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`vaul@0.9.6` ↗︎](https://www.npmjs.com/package/vaul/v/0.9.6) (from `0.9.4`,
    in `dependencies`)

## 0.0.1

### Patch Changes

- [#1003](https://github.com/Urigo/accounter-fullstack/pull/1003)
  [`37a876d`](https://github.com/Urigo/accounter-fullstack/commit/37a876df1707afd2509219f89c0ef7e41f5602f3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.51.18` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.51.18)
    (from `5.51.16`, in `dependencies`)

- [#1004](https://github.com/Urigo/accounter-fullstack/pull/1004)
  [`c610f3f`](https://github.com/Urigo/accounter-fullstack/commit/c610f3fc67da217b22521698436cccc6bbb8cb5b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.419.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.419.0) (from
    `0.418.0`, in `dependencies`)

- [#1006](https://github.com/Urigo/accounter-fullstack/pull/1006)
  [`d7ba83b`](https://github.com/Urigo/accounter-fullstack/commit/d7ba83bdee4eb2b23e6ea750b9e9e9f88e3832d8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@6.26.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.26.0) (from
    `6.25.1`, in `dependencies`)

- [#1009](https://github.com/Urigo/accounter-fullstack/pull/1009)
  [`1451538`](https://github.com/Urigo/accounter-fullstack/commit/1451538f2364f125be8ccee805037d011e667a21)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.423.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.423.0) (from
    `0.419.0`, in `dependencies`)

- [#1011](https://github.com/Urigo/accounter-fullstack/pull/1011)
  [`8e6f19e`](https://github.com/Urigo/accounter-fullstack/commit/8e6f19e74f5434b535cef64f65cb2d8b234fd730)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-table@8.20.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/8.20.1)
    (from `8.19.3`, in `dependencies`)

- [#1014](https://github.com/Urigo/accounter-fullstack/pull/1014)
  [`1aff4f0`](https://github.com/Urigo/accounter-fullstack/commit/1aff4f02f3b9f28f7f5f3b05eb87c9913ebf32da)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.51.21` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.51.21)
    (from `5.51.18`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.52.2` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.52.2) (from
    `7.52.1`, in `dependencies`)

- [#1015](https://github.com/Urigo/accounter-fullstack/pull/1015)
  [`676116a`](https://github.com/Urigo/accounter-fullstack/commit/676116a2b15a199e25dea913e66e732c3ec13434)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.424.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.424.0) (from
    `0.423.0`, in `dependencies`)

- [#1034](https://github.com/Urigo/accounter-fullstack/pull/1034)
  [`d00029d`](https://github.com/Urigo/accounter-fullstack/commit/d00029de30e3703df6604e04e6ee68376afc137b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.51.23` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.51.23)
    (from `5.51.21`, in `dependencies`)

- [#1038](https://github.com/Urigo/accounter-fullstack/pull/1038)
  [`191f2bc`](https://github.com/Urigo/accounter-fullstack/commit/191f2bcbf12f336a1ea9d7428af3573f7709f419)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.426.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.426.0) (from
    `0.424.0`, in `dependencies`)

- [#1039](https://github.com/Urigo/accounter-fullstack/pull/1039)
  [`5ddd879`](https://github.com/Urigo/accounter-fullstack/commit/5ddd8797f02c34d69360bcca2c74c6c61a3ed3b4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.427.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.427.0) (from
    `0.426.0`, in `dependencies`)

- [#1040](https://github.com/Urigo/accounter-fullstack/pull/1040)
  [`c388209`](https://github.com/Urigo/accounter-fullstack/commit/c388209d9336439292d6fd8dbf75a1d5c1e3539c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@2.5.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.5.0) (from `2.4.0`,
    in `dependencies`)

- [#1047](https://github.com/Urigo/accounter-fullstack/pull/1047)
  [`2742ebd`](https://github.com/Urigo/accounter-fullstack/commit/2742ebd0a7143012381ed910036122dc885f685f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@2.5.1` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.5.1) (from `2.5.0`,
    in `dependencies`)

- [#1049](https://github.com/Urigo/accounter-fullstack/pull/1049)
  [`55e7838`](https://github.com/Urigo/accounter-fullstack/commit/55e7838abbc2f6939a60425c787edb0bbc906261)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@2.5.1` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.5.1) (from `2.5.0`,
    in `dependencies`)

- [#1054](https://github.com/Urigo/accounter-fullstack/pull/1054)
  [`c3320e6`](https://github.com/Urigo/accounter-fullstack/commit/c3320e60aef6d1879b54b8f6590731571a9e0192)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@2.5.2` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.5.2) (from `2.5.1`,
    in `dependencies`)

- [#1064](https://github.com/Urigo/accounter-fullstack/pull/1064)
  [`b9ad8b7`](https://github.com/Urigo/accounter-fullstack/commit/b9ad8b72dad72779d43bcd37996b878e8f9a394a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`zustand@4.5.5` ↗︎](https://www.npmjs.com/package/zustand/v/4.5.5) (from
    `4.5.4`, in `dependencies`)

- [#1066](https://github.com/Urigo/accounter-fullstack/pull/1066)
  [`a8e72fc`](https://github.com/Urigo/accounter-fullstack/commit/a8e72fcac23b28d3ccbd340bac66915a1414963e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@6.26.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.26.1) (from
    `6.26.0`, in `dependencies`)

- [#1068](https://github.com/Urigo/accounter-fullstack/pull/1068)
  [`aeb72ee`](https://github.com/Urigo/accounter-fullstack/commit/aeb72eec259d410a35a1e085e5fcdc1befb81c05)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.428.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.428.0) (from
    `0.427.0`, in `dependencies`)

- [#1078](https://github.com/Urigo/accounter-fullstack/pull/1078)
  [`6cc9a46`](https://github.com/Urigo/accounter-fullstack/commit/6cc9a4635b8da8cc606f57ba8011232f9fac1ee9)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.51.24` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.51.24)
    (from `5.51.23`, in `dependencies`)

- [#462](https://github.com/Urigo/accounter-fullstack/pull/462)
  [`9908666`](https://github.com/Urigo/accounter-fullstack/commit/9908666f53cb05623f8f9485621e500cb1be77d2)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@emotion/react@11.11.4` ↗︎](https://www.npmjs.com/package/@emotion/react/v/11.11.4) (from
    `11.11.3`, in `dependencies`)
  - Updated dependency
    [`@tanstack/react-query@5.25.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.25.0)
    (from `5.17.19`, in `dependencies`)
  - Updated dependency [`chart.js@4.4.2` ↗︎](https://www.npmjs.com/package/chart.js/v/4.4.2) (from
    `4.4.1`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.51.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.51.0) (from
    `7.49.3`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@6.22.2` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.22.2) (from
    `6.21.3`, in `dependencies`)

- [#469](https://github.com/Urigo/accounter-fullstack/pull/469)
  [`65f61bb`](https://github.com/Urigo/accounter-fullstack/commit/65f61bbf5e9b67e6184561729e2e75c7c615fcca)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mantine/carousel@6.0.21` ↗︎](https://www.npmjs.com/package/@mantine/carousel/v/6.0.21) (from
    `6.0.19`, in `dependencies`)
  - Updated dependency
    [`@mantine/core@6.0.21` ↗︎](https://www.npmjs.com/package/@mantine/core/v/6.0.21) (from `6.0.19`,
    in `dependencies`)
  - Updated dependency
    [`@mantine/dates@6.0.21` ↗︎](https://www.npmjs.com/package/@mantine/dates/v/6.0.21) (from
    `6.0.19`, in `dependencies`)
  - Updated dependency
    [`@mantine/dropzone@6.0.21` ↗︎](https://www.npmjs.com/package/@mantine/dropzone/v/6.0.21) (from
    `6.0.19`, in `dependencies`)
  - Updated dependency
    [`@mantine/hooks@6.0.21` ↗︎](https://www.npmjs.com/package/@mantine/hooks/v/6.0.21) (from
    `6.0.19`, in `dependencies`)
  - Updated dependency
    [`@mantine/notifications@6.0.21` ↗︎](https://www.npmjs.com/package/@mantine/notifications/v/6.0.21)
    (from `6.0.19`, in `dependencies`)
  - Updated dependency
    [`embla-carousel-react@8.0.0` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.0.0)
    (from `8.0.0-rc14`, in `dependencies`)

- [#470](https://github.com/Urigo/accounter-fullstack/pull/470)
  [`4c86678`](https://github.com/Urigo/accounter-fullstack/commit/4c866780ef1c78880f9b62854d5ab9a5eb74db95)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@6.22.3` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.22.3) (from
    `6.22.2`, in `dependencies`)

- [#480](https://github.com/Urigo/accounter-fullstack/pull/480)
  [`98a8c78`](https://github.com/Urigo/accounter-fullstack/commit/98a8c789ff7a1f0e3ec7a243d571df0529c66b6e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.26.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.26.3)
    (from `5.25.0`, in `dependencies`)

- [#481](https://github.com/Urigo/accounter-fullstack/pull/481)
  [`fbdceb0`](https://github.com/Urigo/accounter-fullstack/commit/fbdceb08df26fe815b34db4194caf07e3442b9a2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@3.4.0` ↗︎](https://www.npmjs.com/package/date-fns/v/3.4.0) (from
    `3.3.1`, in `dependencies`)

- [#486](https://github.com/Urigo/accounter-fullstack/pull/486)
  [`3cc2aa4`](https://github.com/Urigo/accounter-fullstack/commit/3cc2aa4efd1b81e3ac3249409b58f0f9e7837eb7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.27.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.27.5)
    (from `5.26.3`, in `dependencies`)

- [#491](https://github.com/Urigo/accounter-fullstack/pull/491)
  [`15f7b08`](https://github.com/Urigo/accounter-fullstack/commit/15f7b08dd1651c5ec7cd5bd9c51486d0a90c5883)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@3.5.0` ↗︎](https://www.npmjs.com/package/date-fns/v/3.5.0) (from
    `3.4.0`, in `dependencies`)

- [#495](https://github.com/Urigo/accounter-fullstack/pull/495)
  [`17b1a38`](https://github.com/Urigo/accounter-fullstack/commit/17b1a38ebd859abddca0b543bc2c0780a6db6106)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.28.4` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.28.4)
    (from `5.27.5`, in `dependencies`)

- [#496](https://github.com/Urigo/accounter-fullstack/pull/496)
  [`b56e384`](https://github.com/Urigo/accounter-fullstack/commit/b56e38483b4a2b854f94f7a519e46c0fe11b9a5f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.51.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.51.1) (from
    `7.51.0`, in `dependencies`)
  - Updated dependency
    [`tailwind-merge@2.2.2` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.2.2) (from `2.2.1`,
    in `dependencies`)

- [#498](https://github.com/Urigo/accounter-fullstack/pull/498)
  [`4666850`](https://github.com/Urigo/accounter-fullstack/commit/46668503a1d502f71fb61d64f5b64769d9e6142e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`date-fns@3.6.0` ↗︎](https://www.npmjs.com/package/date-fns/v/3.6.0) (from
    `3.5.0`, in `dependencies`)

- [#507](https://github.com/Urigo/accounter-fullstack/pull/507)
  [`e6ba95a`](https://github.com/Urigo/accounter-fullstack/commit/e6ba95a212fcb58f44ab183ccf209207bf35b3b6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.28.6` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.28.6)
    (from `5.28.4`, in `dependencies`)

- [#518](https://github.com/Urigo/accounter-fullstack/pull/518)
  [`0bcf173`](https://github.com/Urigo/accounter-fullstack/commit/0bcf173b3745de6717bf8b54cc7abe7b1db7cb73)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.28.8` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.28.8)
    (from `5.28.6`, in `dependencies`)

- [#525](https://github.com/Urigo/accounter-fullstack/pull/525)
  [`a82e289`](https://github.com/Urigo/accounter-fullstack/commit/a82e289b9f11ee91f17f04997c1168c24ffd50b7)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.28.9` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.28.9)
    (from `5.28.8`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.51.2` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.51.2) (from
    `7.51.1`, in `dependencies`)

- [#549](https://github.com/Urigo/accounter-fullstack/pull/549)
  [`feac5f9`](https://github.com/Urigo/accounter-fullstack/commit/feac5f909316e93f42fd0bfc5a2b212e51cf6286)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.28.12` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.28.12)
    (from `5.28.9`, in `dependencies`)

- [#551](https://github.com/Urigo/accounter-fullstack/pull/551)
  [`99eb1c3`](https://github.com/Urigo/accounter-fullstack/commit/99eb1c35bbfb6cb46d1da82f23a88afe7194f1c1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.28.14` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.28.14)
    (from `5.28.12`, in `dependencies`)

- [#552](https://github.com/Urigo/accounter-fullstack/pull/552)
  [`ce7e445`](https://github.com/Urigo/accounter-fullstack/commit/ce7e445d1032357cbed14087ef9e51889f1349f8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`urql@4.0.7` ↗︎](https://www.npmjs.com/package/urql/v/4.0.7) (from `4.0.6`,
    in `dependencies`)

- [#556](https://github.com/Urigo/accounter-fullstack/pull/556)
  [`446eff2`](https://github.com/Urigo/accounter-fullstack/commit/446eff2b80aa765fd250e50d61cc22a7274c361b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.0.1` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.0.1)
    (from `8.0.0`, in `dependencies`)

- [#564](https://github.com/Urigo/accounter-fullstack/pull/564)
  [`63a523b`](https://github.com/Urigo/accounter-fullstack/commit/63a523bfb330221b42becbf91a2f4c5c99df69be)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.29.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.29.0)
    (from `5.28.14`, in `dependencies`)

- [#597](https://github.com/Urigo/accounter-fullstack/pull/597)
  [`d40c303`](https://github.com/Urigo/accounter-fullstack/commit/d40c30360840eafc713fe9e6e8338a745df2eb89)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.0.2` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.0.2)
    (from `8.0.1`, in `dependencies`)

- [#604](https://github.com/Urigo/accounter-fullstack/pull/604)
  [`3d84bf4`](https://github.com/Urigo/accounter-fullstack/commit/3d84bf4fadf8a7d92b16f3117db5064857a9ce29)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.29.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.29.2)
    (from `5.29.0`, in `dependencies`)
  - Updated dependency
    [`react-hook-form@7.51.3` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.51.3) (from
    `7.51.2`, in `dependencies`)

- [#609](https://github.com/Urigo/accounter-fullstack/pull/609)
  [`e4f8943`](https://github.com/Urigo/accounter-fullstack/commit/e4f8943dc227c7427921c3c55d1c10d61bc08cd4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@2.3.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.3.0) (from `2.2.2`,
    in `dependencies`)

- [#616](https://github.com/Urigo/accounter-fullstack/pull/616)
  [`5b688f7`](https://github.com/Urigo/accounter-fullstack/commit/5b688f73e7c3aed5e2fee16e9e07d19a9fff4682)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.32.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.32.0)
    (from `5.29.2`, in `dependencies`)

- [#619](https://github.com/Urigo/accounter-fullstack/pull/619)
  [`3b85c8c`](https://github.com/Urigo/accounter-fullstack/commit/3b85c8c09258735badc0b060041731776723303d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`clsx@2.1.1` ↗︎](https://www.npmjs.com/package/clsx/v/2.1.1) (from `2.1.0`,
    in `dependencies`)

- [#621](https://github.com/Urigo/accounter-fullstack/pull/621)
  [`683598e`](https://github.com/Urigo/accounter-fullstack/commit/683598ef726ba17a1b885b79c35f6fbd4d2c0384)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@6.23.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.23.0) (from
    `6.22.3`, in `dependencies`)

- [#626](https://github.com/Urigo/accounter-fullstack/pull/626)
  [`fe86676`](https://github.com/Urigo/accounter-fullstack/commit/fe86676ecdc5d2deb287690274b3b99674c1ffd5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`react@18.3.1` ↗︎](https://www.npmjs.com/package/react/v/18.3.1) (from
    `18.2.0`, in `dependencies`)
  - Updated dependency [`react-dom@18.3.1` ↗︎](https://www.npmjs.com/package/react-dom/v/18.3.1)
    (from `18.2.0`, in `dependencies`)

- [#631](https://github.com/Urigo/accounter-fullstack/pull/631)
  [`b03449e`](https://github.com/Urigo/accounter-fullstack/commit/b03449ed32bbaec45975866a0b50257d0b99fb02)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.32.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.32.1)
    (from `5.32.0`, in `dependencies`)
  - Updated dependency [`dayjs@1.11.11` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.11) (from
    `1.11.10`, in `dependencies`)

- [#635](https://github.com/Urigo/accounter-fullstack/pull/635)
  [`5d231b9`](https://github.com/Urigo/accounter-fullstack/commit/5d231b9a28df36fc03cc5baa6a531a2256b01767)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.51.4` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.51.4) (from
    `7.51.3`, in `dependencies`)

- [#636](https://github.com/Urigo/accounter-fullstack/pull/636)
  [`473ccf3`](https://github.com/Urigo/accounter-fullstack/commit/473ccf35e3f1b81f2b29bed0ebd2eaa90f070eb3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.34.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.34.1)
    (from `5.32.1`, in `dependencies`)

- [#645](https://github.com/Urigo/accounter-fullstack/pull/645)
  [`310e362`](https://github.com/Urigo/accounter-fullstack/commit/310e3623aee044da8ad6256d9d689f2dd0d33b74)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.0.4` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.0.4)
    (from `8.0.2`, in `dependencies`)

- [#647](https://github.com/Urigo/accounter-fullstack/pull/647)
  [`e1ea038`](https://github.com/Urigo/accounter-fullstack/commit/e1ea038ad4c4f41a0b3a9d152e6c9195e0570d2a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.35.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.35.1)
    (from `5.34.1`, in `dependencies`)

- [#658](https://github.com/Urigo/accounter-fullstack/pull/658)
  [`4908f95`](https://github.com/Urigo/accounter-fullstack/commit/4908f95c2cc057a98e23a2a28dfa1199f6c1d3dd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@urql/exchange-auth@2.2.0` ↗︎](https://www.npmjs.com/package/@urql/exchange-auth/v/2.2.0) (from
    `2.1.6`, in `dependencies`)
  - Updated dependency [`urql@4.1.0` ↗︎](https://www.npmjs.com/package/urql/v/4.1.0) (from `4.0.7`,
    in `dependencies`)

- [#659](https://github.com/Urigo/accounter-fullstack/pull/659)
  [`b208d56`](https://github.com/Urigo/accounter-fullstack/commit/b208d56a5a317a190b25dde9b88c86fcf4cf86a5)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.35.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.35.5)
    (from `5.35.1`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@6.23.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.23.1) (from
    `6.23.0`, in `dependencies`)

- [#660](https://github.com/Urigo/accounter-fullstack/pull/660)
  [`6ca3fd2`](https://github.com/Urigo/accounter-fullstack/commit/6ca3fd241c72ae91458fdc847488aed2f65c8000)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.35.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.35.5)
    (from `5.35.1`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@6.23.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.23.1) (from
    `6.23.0`, in `dependencies`)

- [#661](https://github.com/Urigo/accounter-fullstack/pull/661)
  [`7f9d28b`](https://github.com/Urigo/accounter-fullstack/commit/7f9d28b638a8276738539fc5ba0cc44b0e57d7eb)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.36.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.36.0)
    (from `5.35.5`, in `dependencies`)

- [#669](https://github.com/Urigo/accounter-fullstack/pull/669)
  [`589ec6b`](https://github.com/Urigo/accounter-fullstack/commit/589ec6bc3e987c8bc670b05b0022d59422131934)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.36.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.36.2)
    (from `5.36.0`, in `dependencies`)

- [#673](https://github.com/Urigo/accounter-fullstack/pull/673)
  [`3566a2e`](https://github.com/Urigo/accounter-fullstack/commit/3566a2e313af504d3a770ce52eeaa28f540f9766)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`chart.js@4.4.3` ↗︎](https://www.npmjs.com/package/chart.js/v/4.4.3) (from
    `4.4.2`, in `dependencies`)

- [#676](https://github.com/Urigo/accounter-fullstack/pull/676)
  [`8431502`](https://github.com/Urigo/accounter-fullstack/commit/8431502c6b84e011e53f337d08a21cf47a1b6098)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.1.2` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.1.2)
    (from `8.0.4`, in `dependencies`)

- [#677](https://github.com/Urigo/accounter-fullstack/pull/677)
  [`d4649f7`](https://github.com/Urigo/accounter-fullstack/commit/d4649f74b842b5368caa191772fa01f2c6818a77)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.37.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.37.1)
    (from `5.36.2`, in `dependencies`)

- [#685](https://github.com/Urigo/accounter-fullstack/pull/685)
  [`aa34c49`](https://github.com/Urigo/accounter-fullstack/commit/aa34c49744ec083fcda8c1e03ff7e98ca5d07b8c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.1.3` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.1.3)
    (from `8.1.2`, in `dependencies`)

- [#686](https://github.com/Urigo/accounter-fullstack/pull/686)
  [`0441224`](https://github.com/Urigo/accounter-fullstack/commit/04412249b7302b83d9c4f1629e3d843f9daa1f17)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.1.3` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.1.3)
    (from `8.1.2`, in `dependencies`)

- [#688](https://github.com/Urigo/accounter-fullstack/pull/688)
  [`e5faecd`](https://github.com/Urigo/accounter-fullstack/commit/e5faecdabe86b374ad0df143e5bc92bdc3236a8e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.51.5` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.51.5) (from
    `7.51.4`, in `dependencies`)

- [#702](https://github.com/Urigo/accounter-fullstack/pull/702)
  [`9e60082`](https://github.com/Urigo/accounter-fullstack/commit/9e6008213f83e074e0b05ef9d64c8ff3f875479d)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.38.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.38.0)
    (from `5.37.1`, in `dependencies`)

- [#706](https://github.com/Urigo/accounter-fullstack/pull/706)
  [`05561f5`](https://github.com/Urigo/accounter-fullstack/commit/05561f5148bcc8e266e0ced5bc44ed118b1a04bd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.39.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.39.0)
    (from `5.38.0`, in `dependencies`)

- [#712](https://github.com/Urigo/accounter-fullstack/pull/712)
  [`0bd5acc`](https://github.com/Urigo/accounter-fullstack/commit/0bd5accd421cbff752d848641b9e38361371e0f2)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.40.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.40.0)
    (from `5.39.0`, in `dependencies`)

- [#745](https://github.com/Urigo/accounter-fullstack/pull/745)
  [`8f16dc6`](https://github.com/Urigo/accounter-fullstack/commit/8f16dc691c5fa9b011ee59191d62ece8b7aae1b3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.1.5` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.1.5)
    (from `8.1.3`, in `dependencies`)

- [#762](https://github.com/Urigo/accounter-fullstack/pull/762)
  [`fdf1330`](https://github.com/Urigo/accounter-fullstack/commit/fdf133081c0dd248a709e17ff60ba9ca9186f97a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.45.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.45.0)
    (from `5.40.0`, in `dependencies`)

- [#770](https://github.com/Urigo/accounter-fullstack/pull/770)
  [`94e315c`](https://github.com/Urigo/accounter-fullstack/commit/94e315c574d9effc815c3f74854b91601fe9eb2e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.52.0` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.52.0) (from
    `7.51.5`, in `dependencies`)

- [#772](https://github.com/Urigo/accounter-fullstack/pull/772)
  [`4b3e216`](https://github.com/Urigo/accounter-fullstack/commit/4b3e216a5ba61759132aaa253c6375df01298d91)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.45.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.45.1)
    (from `5.45.0`, in `dependencies`)

- [#801](https://github.com/Urigo/accounter-fullstack/pull/801)
  [`6a72621`](https://github.com/Urigo/accounter-fullstack/commit/6a72621546813a5054d36acef78e943ee02558a0)
  Thanks [@TuvalSimha](https://github.com/TuvalSimha)! - dependencies updates:
  - Added dependency
    [`@hookform/resolvers@3.6.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/3.6.0) (to
    `dependencies`)
  - Added dependency
    [`@radix-ui/react-dialog@1.1.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dialog/v/1.1.1)
    (to `dependencies`)
  - Added dependency
    [`@radix-ui/react-icons@1.3.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-icons/v/1.3.0)
    (to `dependencies`)
  - Added dependency
    [`@radix-ui/react-label@2.1.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-label/v/2.1.0)
    (to `dependencies`)
  - Added dependency
    [`@radix-ui/react-select@2.1.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-select/v/2.1.1)
    (to `dependencies`)
  - Added dependency
    [`@radix-ui/react-slot@1.1.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-slot/v/1.1.0) (to
    `dependencies`)
  - Added dependency
    [`@radix-ui/react-toast@1.2.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-toast/v/1.2.1)
    (to `dependencies`)
  - Added dependency
    [`@radix-ui/react-tooltip@1.1.2` ↗︎](https://www.npmjs.com/package/@radix-ui/react-tooltip/v/1.1.2)
    (to `dependencies`)
  - Added dependency
    [`class-variance-authority@0.7.0` ↗︎](https://www.npmjs.com/package/class-variance-authority/v/0.7.0)
    (to `dependencies`)
  - Added dependency [`next@14.2.4` ↗︎](https://www.npmjs.com/package/next/v/14.2.4) (to
    `dependencies`)
  - Added dependency
    [`tailwindcss-animate@1.0.7` ↗︎](https://www.npmjs.com/package/tailwindcss-animate/v/1.0.7) (to
    `dependencies`)
  - Added dependency [`vaul@0.9.1` ↗︎](https://www.npmjs.com/package/vaul/v/0.9.1) (to
    `dependencies`)
  - Added dependency [`zod@3.23.8` ↗︎](https://www.npmjs.com/package/zod/v/3.23.8) (to
    `dependencies`)

- [#802](https://github.com/Urigo/accounter-fullstack/pull/802)
  [`1082921`](https://github.com/Urigo/accounter-fullstack/commit/1082921a77dca2ec45f67be51a94b228a4d72bee)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@6.24.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.24.0) (from
    `6.23.1`, in `dependencies`)

- [#807](https://github.com/Urigo/accounter-fullstack/pull/807)
  [`64b3027`](https://github.com/Urigo/accounter-fullstack/commit/64b3027fbf7b42ac84466b5873c75ec6c1eff10a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.48.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.48.0)
    (from `5.45.1`, in `dependencies`)

- [#823](https://github.com/Urigo/accounter-fullstack/pull/823)
  [`5d3563a`](https://github.com/Urigo/accounter-fullstack/commit/5d3563a61fc1fd7b97f7c7298334e5fd98b4b98c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.49.0` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.49.0)
    (from `5.48.0`, in `dependencies`)

- [#827](https://github.com/Urigo/accounter-fullstack/pull/827)
  [`c9d0e34`](https://github.com/Urigo/accounter-fullstack/commit/c9d0e34cf45f2e4a5f4ba2c3c09e62cd9ca1c929)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.49.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.49.2)
    (from `5.49.0`, in `dependencies`)
  - Updated dependency
    [`embla-carousel-react@8.1.6` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.1.6)
    (from `8.1.5`, in `dependencies`)

- [#832](https://github.com/Urigo/accounter-fullstack/pull/832)
  [`897340c`](https://github.com/Urigo/accounter-fullstack/commit/897340cfb7aca32baee4401249967571b20ca4be)
  Thanks [@TuvalSimha](https://github.com/TuvalSimha)! - dependencies updates:
  - Added dependency
    [`@radix-ui/react-avatar@1.1.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-avatar/v/1.1.0)
    (to `dependencies`)
  - Added dependency
    [`@radix-ui/react-dropdown-menu@2.1.1` ↗︎](https://www.npmjs.com/package/@radix-ui/react-dropdown-menu/v/2.1.1)
    (to `dependencies`)
  - Added dependency
    [`@radix-ui/react-scroll-area@1.1.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-scroll-area/v/1.1.0)
    (to `dependencies`)
  - Added dependency
    [`@radix-ui/react-separator@1.1.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-separator/v/1.1.0)
    (to `dependencies`)
  - Added dependency
    [`@tanstack/react-table@8.19.2` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/8.19.2)
    (to `dependencies`)
  - Added dependency
    [`lucide-react@0.399.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.399.0) (to
    `dependencies`)
  - Added dependency [`zustand@4.5.4` ↗︎](https://www.npmjs.com/package/zustand/v/4.5.4) (to
    `dependencies`)

- [#836](https://github.com/Urigo/accounter-fullstack/pull/836)
  [`c8db25c`](https://github.com/Urigo/accounter-fullstack/commit/c8db25cc858367df457445cb37116d4f79d7541e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-hook-form@7.52.1` ↗︎](https://www.npmjs.com/package/react-hook-form/v/7.52.1) (from
    `7.52.0`, in `dependencies`)

- [#841](https://github.com/Urigo/accounter-fullstack/pull/841)
  [`50011bf`](https://github.com/Urigo/accounter-fullstack/commit/50011bfd3445909b05f57b3b641fda0aeafbfe22)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@3.7.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/3.7.0) (from
    `3.6.0`, in `dependencies`)

- [#843](https://github.com/Urigo/accounter-fullstack/pull/843)
  [`20f59e6`](https://github.com/Urigo/accounter-fullstack/commit/20f59e6a42a9c8bedad4274618406179872f18b0)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.400.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.400.0) (from
    `0.399.0`, in `dependencies`)

- [#844](https://github.com/Urigo/accounter-fullstack/pull/844)
  [`57617bd`](https://github.com/Urigo/accounter-fullstack/commit/57617bd73ac1998b16f6024befc62a42d13c1ba1)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@6.24.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.24.1) (from
    `6.24.0`, in `dependencies`)

- [#847](https://github.com/Urigo/accounter-fullstack/pull/847)
  [`56d133d`](https://github.com/Urigo/accounter-fullstack/commit/56d133dfc0621681964cea2722dcf3622a68dd32)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.50.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.50.1)
    (from `5.49.2`, in `dependencies`)

- [#848](https://github.com/Urigo/accounter-fullstack/pull/848)
  [`a6a7b89`](https://github.com/Urigo/accounter-fullstack/commit/a6a7b8999c051b9ec383a32714e9685e5977408c)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@3.8.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/3.8.0) (from
    `3.7.0`, in `dependencies`)

- [#849](https://github.com/Urigo/accounter-fullstack/pull/849)
  [`3deb099`](https://github.com/Urigo/accounter-fullstack/commit/3deb0992c329cbd5762ab7e4ebaef5fd613acdc6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@hookform/resolvers@3.9.0` ↗︎](https://www.npmjs.com/package/@hookform/resolvers/v/3.9.0) (from
    `3.8.0`, in `dependencies`)

- [#859](https://github.com/Urigo/accounter-fullstack/pull/859)
  [`3838bd1`](https://github.com/Urigo/accounter-fullstack/commit/3838bd1c03fe96845c28676ca27c23ba30c0bd50)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`tailwind-merge@2.4.0` ↗︎](https://www.npmjs.com/package/tailwind-merge/v/2.4.0) (from `2.3.0`,
    in `dependencies`)

- [#861](https://github.com/Urigo/accounter-fullstack/pull/861)
  [`b38d5f8`](https://github.com/Urigo/accounter-fullstack/commit/b38d5f8a3ae43b120e2247903fafe1d774a497cd)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.401.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.401.0) (from
    `0.400.0`, in `dependencies`)

- [#864](https://github.com/Urigo/accounter-fullstack/pull/864)
  [`4acba53`](https://github.com/Urigo/accounter-fullstack/commit/4acba53813e386eab5fefe1fbcb840a4d8251cc8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.402.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.402.0) (from
    `0.401.0`, in `dependencies`)

- [#867](https://github.com/Urigo/accounter-fullstack/pull/867)
  [`4090de6`](https://github.com/Urigo/accounter-fullstack/commit/4090de6c1874a2e14bd42cbd3d4dd661cb53ae3a)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.403.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.403.0) (from
    `0.402.0`, in `dependencies`)

- [#890](https://github.com/Urigo/accounter-fullstack/pull/890)
  [`f51683e`](https://github.com/Urigo/accounter-fullstack/commit/f51683edc62172355d49ac4085697d5acc6239f7)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.407.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.407.0) (from
    `0.403.0`, in `dependencies`)

- [#893](https://github.com/Urigo/accounter-fullstack/pull/893)
  [`66ff96d`](https://github.com/Urigo/accounter-fullstack/commit/66ff96dc7f6129d13166f4d64e7b8416869a36cc)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency [`next@14.2.5` ↗︎](https://www.npmjs.com/package/next/v/14.2.5) (from
    `14.2.4`, in `dependencies`)

- [#895](https://github.com/Urigo/accounter-fullstack/pull/895)
  [`5a6d8ad`](https://github.com/Urigo/accounter-fullstack/commit/5a6d8ad35948104421c71d94d11f0702271781b3)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.51.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.51.1)
    (from `5.50.1`, in `dependencies`)

- [#900](https://github.com/Urigo/accounter-fullstack/pull/900)
  [`3472179`](https://github.com/Urigo/accounter-fullstack/commit/347217917e41fc49566b5fad71e14255f5cb2903)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.408.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.408.0) (from
    `0.407.0`, in `dependencies`)

- [#902](https://github.com/Urigo/accounter-fullstack/pull/902)
  [`303d589`](https://github.com/Urigo/accounter-fullstack/commit/303d5893ffa764acc1e5d56321f9f79238c309b8)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@mantine/carousel@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/carousel/v/6.0.22) (from
    `6.0.21`, in `dependencies`)
  - Updated dependency
    [`@mantine/core@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/core/v/6.0.22) (from `6.0.21`,
    in `dependencies`)
  - Updated dependency
    [`@mantine/dates@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/dates/v/6.0.22) (from
    `6.0.21`, in `dependencies`)
  - Updated dependency
    [`@mantine/dropzone@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/dropzone/v/6.0.22) (from
    `6.0.21`, in `dependencies`)
  - Updated dependency
    [`@mantine/hooks@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/hooks/v/6.0.22) (from
    `6.0.21`, in `dependencies`)
  - Updated dependency
    [`@mantine/notifications@6.0.22` ↗︎](https://www.npmjs.com/package/@mantine/notifications/v/6.0.22)
    (from `6.0.21`, in `dependencies`)

- [#904](https://github.com/Urigo/accounter-fullstack/pull/904)
  [`937c5e8`](https://github.com/Urigo/accounter-fullstack/commit/937c5e8b3a05d95da31aa520687611c8e6887610)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-table@8.19.3` ↗︎](https://www.npmjs.com/package/@tanstack/react-table/v/8.19.3)
    (from `8.19.2`, in `dependencies`)

- [#923](https://github.com/Urigo/accounter-fullstack/pull/923)
  [`272d324`](https://github.com/Urigo/accounter-fullstack/commit/272d32474001a08cf29e3e3f7c417414d0254a7e)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`react-router-dom@6.25.0` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.25.0) (from
    `6.24.1`, in `dependencies`)

- [#931](https://github.com/Urigo/accounter-fullstack/pull/931)
  [`666bb07`](https://github.com/Urigo/accounter-fullstack/commit/666bb0718426deb854d52603585f16b4c69feae6)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.51.5` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.51.5)
    (from `5.51.1`, in `dependencies`)
  - Updated dependency
    [`react-router-dom@6.25.1` ↗︎](https://www.npmjs.com/package/react-router-dom/v/6.25.1) (from
    `6.25.0`, in `dependencies`)

- [#932](https://github.com/Urigo/accounter-fullstack/pull/932)
  [`ef42bdc`](https://github.com/Urigo/accounter-fullstack/commit/ef42bdc3774e4ac4b797fb74f237157bf52315c3)
  Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.51.1` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.51.1)
    (from `5.51.3`, in `dependencies`)

- [#935](https://github.com/Urigo/accounter-fullstack/pull/935)
  [`67f19a6`](https://github.com/Urigo/accounter-fullstack/commit/67f19a641946dffa0485f256cb1e977c1c6da919)
  Thanks [@TuvalSimha](https://github.com/TuvalSimha)! - dependencies updates:
  - Added dependency
    [`@radix-ui/react-collapsible@^1.1.0` ↗︎](https://www.npmjs.com/package/@radix-ui/react-collapsible/v/1.1.0)
    (to `dependencies`)

- [#939](https://github.com/Urigo/accounter-fullstack/pull/939)
  [`695feef`](https://github.com/Urigo/accounter-fullstack/commit/695feef85cbadb487639ac951cb68a7387864e3f)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.51.11` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.51.11)
    (from `5.51.5`, in `dependencies`)
  - Updated dependency [`dayjs@1.11.12` ↗︎](https://www.npmjs.com/package/dayjs/v/1.11.12) (from
    `1.11.11`, in `dependencies`)
  - Updated dependency
    [`embla-carousel-react@8.1.7` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.1.7)
    (from `8.1.6`, in `dependencies`)

- [#943](https://github.com/Urigo/accounter-fullstack/pull/943)
  [`03a0137`](https://github.com/Urigo/accounter-fullstack/commit/03a0137bacd9d4cd4589bfdc78d2231ae9521877)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@emotion/react@11.12.0` ↗︎](https://www.npmjs.com/package/@emotion/react/v/11.12.0) (from
    `11.11.4`, in `dependencies`)

- [#944](https://github.com/Urigo/accounter-fullstack/pull/944)
  [`4e458ed`](https://github.com/Urigo/accounter-fullstack/commit/4e458edd75c8929654e7b895b06d3c4285a7bd68)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.411.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.411.0) (from
    `0.408.0`, in `dependencies`)

- [#952](https://github.com/Urigo/accounter-fullstack/pull/952)
  [`fcd1830`](https://github.com/Urigo/accounter-fullstack/commit/fcd1830eaed49f86f8ecbbc16193aed554ac75f4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@emotion/react@11.13.0` ↗︎](https://www.npmjs.com/package/@emotion/react/v/11.13.0) (from
    `11.12.0`, in `dependencies`)

- [#954](https://github.com/Urigo/accounter-fullstack/pull/954)
  [`9b638ca`](https://github.com/Urigo/accounter-fullstack/commit/9b638ca1f9908cf1b75cedc1dd27818535cbfbcf)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.414.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.414.0) (from
    `0.411.0`, in `dependencies`)

- [#970](https://github.com/Urigo/accounter-fullstack/pull/970)
  [`16c1ef5`](https://github.com/Urigo/accounter-fullstack/commit/16c1ef51e0e4fc33f6cb312c0eb0f57a2c551154)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.416.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.416.0) (from
    `0.414.0`, in `dependencies`)

- [#978](https://github.com/Urigo/accounter-fullstack/pull/978)
  [`dd81ccb`](https://github.com/Urigo/accounter-fullstack/commit/dd81ccb4849607ef71a4859fe5e472b5e2126dc4)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.51.15` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.51.15)
    (from `5.51.11`, in `dependencies`)

- [#979](https://github.com/Urigo/accounter-fullstack/pull/979)
  [`b5530b3`](https://github.com/Urigo/accounter-fullstack/commit/b5530b32d479c872e3ffbea4b01b55885410d152)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.417.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.417.0) (from
    `0.416.0`, in `dependencies`)

- [#994](https://github.com/Urigo/accounter-fullstack/pull/994)
  [`dde9886`](https://github.com/Urigo/accounter-fullstack/commit/dde9886ef52bf4f00d9cb648ee0025bf834a5851)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`@tanstack/react-query@5.51.16` ↗︎](https://www.npmjs.com/package/@tanstack/react-query/v/5.51.16)
    (from `5.51.15`, in `dependencies`)

- [#997](https://github.com/Urigo/accounter-fullstack/pull/997)
  [`1b331ad`](https://github.com/Urigo/accounter-fullstack/commit/1b331ad3be93a499d2552975495587964b625d36)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`lucide-react@0.418.0` ↗︎](https://www.npmjs.com/package/lucide-react/v/0.418.0) (from
    `0.417.0`, in `dependencies`)

- [#998](https://github.com/Urigo/accounter-fullstack/pull/998)
  [`85482dc`](https://github.com/Urigo/accounter-fullstack/commit/85482dc320a28ac3343322466fd15db97f671f4b)
  Thanks [@renovate](https://github.com/apps/renovate)! - dependencies updates:
  - Updated dependency
    [`embla-carousel-react@8.1.8` ↗︎](https://www.npmjs.com/package/embla-carousel-react/v/8.1.8)
    (from `8.1.7`, in `dependencies`)
