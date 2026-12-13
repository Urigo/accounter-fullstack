# Plan: Poalim security prices by date

## Context

Accounter derives each security holding's quantity from the bank's execution records, but has no
price for any date, so it can't value a holding on a balance-sheet date, a report date or today. The
goal is to store the market price of every security the owner holds or held, by date, from the same
bank scrape that brings the executions, and to read it back for valuation.

The source is Bank Hapoalim's trading API ("mytrade"). What it offers, and every quirk the design
below depends on, is in [mytrade-api.md](./mytrade-api.md).

## Decisions

### 1. What to store as the price: `OrgLockRate`, as the bank gives it

- `OrgLockRate` is the real close for Tel Aviv securities, through dividends and splits alike.
  `LockRate` is adjusted backwards for dividends, so it would turn every past valuation into a
  dividend-adjusted one.
- For foreign securities `OrgLockRate` is split-adjusted by the bank (see decision 6), and there is
  no unadjusted alternative in the API.
- `close_price` is stored without applying the currency divider, with `currency_code` and
  `currency_divider` next to it. The divider is applied when reading:
  `value = units × close_price ÷ currency_divider`. Storing the bank's numbers as they are keeps the
  table re-buildable by fetching again, and keeps the unit conversion in one place.
- `currency_code` is the bank's raw code as text, not the currency enum, so an unfamiliar code can't
  fail an upload.
- **A price goes up only with its divider** (1 or 100) **and its currency code** from the market
  table. A missing divider would read as 1, storing a price quoted in agorot or cents 100 times too
  high. A missing code would be written as null over the stored one, because the upload writes the
  code and divider even when the close is unchanged. So a key without both is not uploaded, with a
  warning, and that holds for a rewritten history too.
- **A close that is null or not positive is not uploaded.** The scraper counts the dates it drops in
  a warning.
- **Rejected:** storing `LockRate` and `ExMultiplier` as well. Nothing needs them: Tel Aviv
  adjustments are already undone in `OrgLockRate`, and foreign splits come from execution records
  (decision 6).

### 2. Where: one tenant-scoped table, `poalim_security_prices`

- Columns: `owner_id`, `security_key`, `price_date`, `close_price`, `currency_code`,
  `currency_divider`, `source` (`HISTORY` | `LAST_KNOWN`), `fetched_at` (when the bank last
  confirmed the value: set when it is written, and again when a later upload sends the same value),
  `basis_restatement_id` (nullable, references `poalim_security_price_restatements`; decision 5).
  Unique on `(owner_id, security_key, price_date)`, which also serves "the last price on or before a
  date".
- Row-level security like the other Poalim tables.
- Per owner, not per bank account: a price is market data, the same in every account.
- **Rejected:** a global price table shared by all tenants. Prices arrive through each tenant's own
  bank session and scraper credentials, and every other scraped table is tenant-scoped; a shared
  table would be the one place where a tenant's scrape writes data another tenant reads.

### 3. Two kinds of price: daily history, and the last known price

- **`HISTORY`:** the daily closes of exchange-traded securities, from `market/history`.
- **`LAST_KNOWN`:** the market table's `LastKnownRate`, dated by its `LastKnownRateDate`, for a key
  whose history was readable and had no entry in the range this run asked for. That covers the
  securities whose history is always empty (bonds, non-traded and private funds), and also a
  security bought today, whose first range has no completed trading day yet; its close replaces the
  `LAST_KNOWN` price on a later scrape. A key whose history could not be read gets no `LAST_KNOWN`
  price either, so a failed request never turns into a price. One row per date, so scraping twice on
  a day adds nothing. Securities with no history get prices from the first scrape onward only: the
  bank has no history for them anywhere, including in its own app.
- **`LastKnownRateDate` is taken by its date part, whatever its time.** During trading hours it
  carries the current time, so requiring midnight would drop every current price. A time other than
  midnight at UTC offset 0 is reported as a warning: trading hours are far from midnight, so a UTC
  conversion almost never changes the date, but the bank changing its format would show there.
- A `HISTORY` row replaces a `LAST_KNOWN` row for the same date; never the other way round.
- **No staleness warning.** Month-end fund prices published weeks late, and retired keys, would set
  it off on every run. Instead the read side exposes each price's date, so staleness is visible
  where it matters.

### 4. What to fetch, and from when

- **One request per security, no date windows**: the history endpoint has no paging and no cap.
- **Which securities:** every security in the owner's execution records, plus every security in the
  bank's reference data. Fully sold securities keep being fetched for now: one small request each.
  - **Rejected:** stopping once the quantity derived from executions reaches zero. A split booked in
    an unexpected way can make that zero while units are still held, and prices would then stop
    silently for something the owner holds. The exact rule (fetch what the bank's holdings snapshot
    lists, plus anything traded since its last stored price) comes once the snapshot of decision 8
    exists.
- **From when:**
  - a security with stored history: its newest stored date minus 7 days. The overlap catches prices
    published late, and gives decision 5 something to compare;
  - otherwise: its first trade date;
  - a security with no executions, or whose first execution is a sale or a transfer out, was held
    before the execution records start: from the date the owner's execution records start.
- The server computes this (`poalimSecurityPriceTargets`); the scraper only executes it.

### 5. When the bank rewrites a history, the user decides

A **restatement** is a stored `HISTORY` price that the bank now reports differently (any decimal
difference) for the same security and date. After a foreign split the bank does this to the whole
past of the security, by the split's ratio. A one-off correction looks the same, so every
restatement is offered, whatever its ratio; the implied ratio shows the user whether it looks like a
split.

- **Nothing is overwritten on its own.** The upload stores new dates, writes nothing over a
  differing `HISTORY` price, and records the restatement instead.
- **Every stored price records the rewrite it was written under:** `basis_restatement_id`, the
  security's newest restatement at the time of writing, or none if it had none. It is what makes
  decision 6 exact: a price the user kept stays on its old basis, and everything the bank sends
  after a rewrite is on the new one. Within an upload, restatements are detected and recorded first,
  and new dates are written after, tagged with the newest one.
- **`fetched_at` records the bank's last confirmation:** an upload that sends a stored price again
  unchanged sets it to now. A differing price that is held back keeps its old `fetched_at`.
- **The server keeps every restatement:** `poalim_security_price_restatements`, holding the
  security, `first_detected_at` and `last_detected_at`, the dates that differed on first detection
  with the stored and new price of each, `last_changed_date` (the newest of those dates), the
  implied ratio (the median of new ÷ stored), and when it was applied. Re-detection changes only
  `last_detected_at`. Closed restatements are kept: decision 6 reads them.
- **New rewrite or the same one again?** Only differing prices written under the security's newest
  restatement (or under none, if it has none) show a new rewrite: those were on the bank's current
  basis, so they can only differ because the bank rewrote again. They make a new restatement, whose
  implied ratio comes from them alone. Differing prices written under an older basis are ones the
  user kept; they only bump `last_detected_at` of the open restatements.
- **The upload reports every open restatement of the owner,** from the table, with what was found on
  first detection and the date to fetch the security's full history from. After a skip, later
  scrapes compare only prices written after the rewrite and find nothing, so the table is the only
  place the restatement still shows.
- **The scraper app asks the user,** with the same prompt it uses for card deals the bank restates
  (Otsar Hahayal): one entry per security, listing all of its open restatements. Approval is for all
  of them, since the full history can only be taken as a whole.
  - **Approved:** the scraper fetches that security's full history and calls
    `applyPoalimSecurityPriceRestatements` with it and the id of the newest restatement it was
    offered. In one transaction, that refuses if the security has a newer restatement by then (the
    bank rewrote again in between, so the fetch may be stale); otherwise it deletes the security's
    stored `HISTORY` rows up to the last date of the fetched history, inserts the fetched ones
    tagged with that id, and closes the open restatements up to and including it. `LAST_KNOWN` rows
    are kept, except where a `HISTORY` row has the same date (decision 3). `HISTORY` rows dated
    after the fetched history are kept only when they were written under the restatement being
    applied: an upload stored them while the fetch was running, and since no newer restatement
    exists they are already on the basis the user approved. Every close written since the rewrite
    is, by the stale check, so the scraper fetches the history up to today, reading "today" after
    the user answers.
  - **The scraper applies nothing for a security whose fetched history has a date with no usable
    close** (every close on it null or not positive, or two different closes). Dropping that date
    would make the apply delete the close stored for it, and if it were the newest date, the server
    would refuse the apply on every scrape. The warning says the rewrite was NOT applied and is
    offered again. A null the bank keeps on an old date therefore keeps the rewrite unapplied until
    the bank publishes a close for it.
  - **Closes the apply removed are reported.** When the bank's new history simply has no entry for a
    stored date, the apply deletes that close, and the scraper says how many it removed. Nothing can
    refuse that in advance yet (see Open items).
  - **Skipped**, which also covers no answer before the timeout and the window closing: nothing
    changes, and the restatement is offered again on the next scrape. An explicit Skip is silent; no
    answer gives a warning that the rewrites were NOT applied and will be offered again. Once the
    window has closed, the prompt is skipped at once, so the bank session isn't held open for the
    timeout.
- **What the apply refuses:**
  - a security with no open restatement, so it can't overwrite prices in general;
  - a payload with no `HISTORY` rows, or one starting after the oldest stored `HISTORY` date, so it
    can't wipe history by mistake;
  - a history that stops short: one ending before a stored `HISTORY` close written before the
    rewrite, or under an older restatement. Keeping that close would leave it on the old basis with
    its restatement closed, so the next upload's re-detection would update nothing and the
    difference would never be reported again;
  - a stale fetch, as above.
- **A refused apply is a warning for that security, not a failed scrape.** The warning gives the
  server's reason. Nothing changes, the other securities still apply, and the restatement is offered
  again on the next scrape.
- **Not restatements:** a `HISTORY` price replacing a `LAST_KNOWN` one (decision 3), and a
  `LAST_KNOWN` price that differs from the one stored for its date, which replaces it as before.
- **Why:** a rewritten history changes figures the books may already rely on, such as a year-end
  valuation. Card deals the bank restates are handled the same way: the user approves before
  anything is replaced. Approving also means the real price is derived from an adjusted one from
  then on, with the rounding that brings for ratios such as 3 or 7.

### 6. Splits: from the execution records, effective on the booking date

- **Which basis:** the bank's own `is_foreign` flag on the security's reference row decides whether
  a Poalim key follows the Tel Aviv or the foreign rules below. The issuer's country is not used: a
  dual listing would land under the wrong rules. A key with no reference row is of unknown market
  (below).
- **Tel Aviv:** the stored price is the real price on both sides of a split, so the bank's history
  needs no adjustment. The booking lag below still does: between the day a split takes effect and
  the day the bank books it, the price is already post-split while the quantity derived from
  executions is not. For a Tel Aviv split, find the effective day E in the 14 days before the
  booking as the one day-over-day change of the close closest to 1 ÷ the ratio, and within 10% of
  it. Each split is searched in its own window only, and a change counts only when the close it is
  measured from is at most 7 calendar days earlier and no more than 28 days before the booking. A
  tie (two drops whose distances to 1 ÷ the ratio differ by less than 1% of it), or a drop on the
  booking day itself, gives no E. Every real price dated from E up to the booking is multiplied by
  the ratio. If no E is found, prices and values on those 14 days are unconfirmed.
- **Foreign:** after a split, a stored `HISTORY` price is either on the bank's **split-adjusted
  basis** (the real price divided by the ratio) or real. `LAST_KNOWN` prices are always real. For a
  split matched to a restatement (below), E is the day after the restatement's `last_changed_date`,
  for the first split of a matched run only; the later splits of a run have no E. A `LAST_KNOWN`
  price dated from E up to the booking is multiplied by the ratio. With no E, a `LAST_KNOWN` price
  dated in the 14 days before the booking is unconfirmed.
- **Unknown market:** a key with no reference row, or no `is_foreign` flag. Its splits are still
  detected, but no price is multiplied. Every price dated before a booking, and every value taken at
  one, is unconfirmed. From the booking on, prices are post-split.
- **Matching splits to restatements.** Take the security's splits in booking order and its
  restatements in detection order. Each restatement matches a contiguous run of the earliest
  unmatched splits, all booked after its `last_changed_date`, whose ratios multiply to within 2% of
  1 ÷ its implied ratio: usually one split, or several when one scraping gap spans them. A split
  matches at most one restatement. There is no time window, so a long gap between scrapes still
  matches. There is one bound in the other direction: a restatement can only be about a split if it
  was detected no earlier than 14 days before the split's booking, so an older correction never
  takes a later split's place.
- **A rewrite after the booking:** a restatement whose ratio fits an unmatched split but whose
  `last_changed_date` is on or after that split's booking means the bank rewrote late. That split is
  unconfirmed (below), not adjusted. Its run of splits ends at the latest unmatched split booked on
  or before that date and reaches back over the unmatched splits before it, so an older split that
  was never restated, such as one from before scraping began, doesn't stand in its way.
- **A rewrite that fits both ways goes to neither.** After a gap in scraping, a late rewrite of an
  earlier split can be first detected in the 14 days before a later split of the same ratio is
  booked, and would then also match that later split. Matching it there would multiply prices across
  that split and mark them confirmed: a wrong value marked as right. So a restatement whose matching
  run fits, whose run as a late rewrite fits too, and that did not change prices up to the 14 days
  before the later split's booking, is set aside until the other restatements are matched. A rewrite
  that did change prices up to then is that split's own and is never set aside, so an earlier split
  that was never restated doesn't make later rewrites ambiguous. A restatement set aside is then
  decided again:
  - both runs still fit: it goes to neither. The splits of both runs are unconfirmed, and it counts
    as a restatement that matched nothing;
  - the later split was matched by its own rewrite in the meantime: it is the earlier split's late
    rewrite;
  - only the matching run fits: it matches it.
- **"Written"** means `fetched_at`, compared by date. For a split S booked on day B and a stored
  `HISTORY` price dated before B:
  - **S matched restatement R:** the price is adjusted when it was written under R or a later
    restatement, or is dated after R's `last_changed_date` (it is post-split, or was not stored
    before the rewrite).
  - **S matched no restatement, and some `HISTORY` price of the security was written on or after
    B:** a scrape after the booking saw the bank's history without restating anything, so the bank
    had rewritten for S before it. This doesn't hold, and S is unconfirmed, when a restatement that
    matched nothing and looks like a split was detected on or after B, or when S's ratio is not
    validated (see where a split is known from). A price is adjusted for S if it was written on or
    after B, or was written under no restatement.
  - **A restatement that matched nothing** and changed prices by more than 10% may be a split the
    execution records don't show as one, such as a 3-for-2. Every `HISTORY` price dated on or before
    its `last_changed_date` is unconfirmed until it is understood. This holds for every security,
    Tel Aviv and unknown market included, with or without a detected split.
- **Otherwise S is unconfirmed:** the price is not multiplied, and the read side says the split's
  adjustment is unconfirmed. The next scrape usually settles it.
- **The real price on a date** is the stored price multiplied by the ratio of every split booked
  after that date for which the price is adjusted.
- **Where a split is known from:** the bank's own execution record of it, an unpaired transfer into
  the account at price 0 under corporate events, whose units are a whole multiple of the units held.
  The ratio is (held + new) ÷ held, where held is the units on the split's record date. Units bought
  or sold between the split and its booking are on the post-split basis, so the units held at the
  booking may not give a whole multiple. Then try the units held before each change in the 14 days
  before the booking, latest first, and take the first that does.
  - **A trade in those 14 days makes the ratio uncertain,** even when it comes out whole. Values
    from the earliest such trade up to the booking are unconfirmed. The ratio itself counts as
    validated only by a Tel Aviv E found for it, by a restatement it matches, or by an account with
    no trade in those 14 days that reads the same ratio, every account agreeing. Otherwise the split
    is unresolved.
  - **An unresolved split:** a booking that looks like a split but gives no whole multiple (a
    3-for-2, a bonus issue), accounts that disagree on the ratio, one account booking twice within
    30 days, or a ratio nothing validates. It is not applied, and nothing about it is confirmed: for
    a Tel Aviv security, prices in the 14 days before the booking are of unknown side; for a foreign
    or unknown-market one, every price before the booking is. A value before an account's booking is
    unconfirmed when its price is on the other side of the split or of unknown side, or while the
    account's units mix both bases (a trade between the split and its booking).
  - **A rejected split still claims its restatement.** A restatement that could relate to a rejected
    split booked after its `last_changed_date`, and before the first split of the run it would
    otherwise match, is left unmatched, so it stays unexplained. A later split of the same ratio
    cannot take it over after a gap in scraping.
  - **A split under another key of the same business,** such as a dual listing, is the same event
    when its ratio is within 2% of a resolved split of the key the price comes from and its first
    booking is within 14 days of that split's. Its bookings then join that split, and each account
    crosses it on its own booking date. An account that booked under both keys on different dates
    crosses it on the later date, and its units are uncertain from the earlier one, since they mix
    both bases in between. Any other split under another key makes values that use a price from a
    different key unconfirmed before that booking, as for a key of unknown market.
- **Effective date: the date the bank booked it,** a few days after the split took effect. That is
  deliberate. The quantity derived from executions also changes only on the booking date, so between
  the two dates the pre-split quantity meets a price multiplied back to the pre-split basis: for a
  foreign security by the restatement rules above, for a Tel Aviv one from its effective day. The
  value comes out exact unless units changed in between (see where a split is known from). Only the
  per-unit price shown is off for those few days.
- **The read side** reports, per market value, whether every account's share of it is confirmed
  (`splitAdjustmentConfirmed`). An unconfirmed value is an acceptable answer; a value marked
  confirmed that is wrong is not, so every doubtful case above falls to unconfirmed.
- **Rejected:**
  - detecting splits from the price series: the bank leaves no marker, only side effects too
    unreliable to trust. Finding the effective day of a split already known from its booking is a
    narrower search, in a 14-day window for a known ratio;
  - a table of splits entered by hand: it would always lag, and the bank already records every split
    that matters, because it only matters for a held security;
  - accepting ratios that are not whole multiples: a bonus issue or a transfer at price 0 would be
    read as a split. Such bookings are unresolved, so nothing is confirmed across them.
- **Cost basis** reads splits through its own detection (#5545), reverse splits included, by
  slightly different rules. Both are kept for now; a follow-up makes one detector serve cost basis
  and valuation, keeping the confirmation rules above and adding reverse splits to valuation. Until
  then the two can disagree about a split, such as a reverse split or a borderline booking, so cost
  basis and value can disagree about one security.

### 7. How the scraper fetches

- `getSecurityPrices(targets, { toDate })` in `packages/modern-poalim-scraper`.
- **One trading-app session for the whole price step.** Booting the app takes a tab and a captured
  session; doing that per request would mean a hundred boots for a hundred securities. The account
  reads (securities info and transactions) share their own session, booted once per scrape and
  rebooted and retried once when it ends (#5568); the price step boots its own, once, after every
  account has been read.
- **One request at a time; 50 securities per market table request** Both are single constants, to
  revisit after live runs.
- **One `{ data, isValid, errors }` result per request,** so a delisted security or a bank-side
  error on one key is recorded on that entry and the run goes on. An expired session ends the run
  with an error, since every later request would fail the same way.
- Inputs are checked before anything is requested: duplicate or blank keys and inverted date ranges
  throw.
- **Strict schemas, but a change in the bank's responses doesn't stop the scrape.** Each response is
  checked twice:
  - **Strict schema:** every field the bank sends. Any difference, such as a new field, a missing
    one or a changed type, is reported to the user as a warning on the scrape.
  - **Core schema:** only the fields we use. An entry that passes it is still used.
  - An entry that fails the core schema is unusable, and that entry alone is reported as an error.
    The rest of the run goes on.
  - Each result is `{ data, isValid, errors }`, where `errors` are readable lines, collapsed and
    capped. Anything not uploaded is reported as "NOT uploaded".
  - The first live scrape showed why: the bank had added eight fields to every holding row of the
    account view, without notice. Each was reported as a warning, and the data still uploaded.
- **Rules the schemas enforce:**
  - **History dates are the exchange's midnight** (`T00:00:00` or `T00:00:01`), read by their date
    part with no time-zone conversion. A UTC conversion would move every price a day, and converting
    to Israel time would move foreign exchanges' days. Any other time makes the response unreadable,
    so it is skipped with a warning.
  - **Every date is checked against the calendar and must fall in the years 1900–2999,** so an
    impossible or absurd date is rejected rather than sent to the server, which would refuse the
    whole upload for it. The bank's "no date", `0001-01-01`, is the one exception, and only in the
    market table's `LastKnownRateDate`: the row is used, with no last known price. Anywhere else it
    is refused, so a history entry with no date is never taken for a close.
  - **A market table row that can't be read is dropped alone,** and its key reported as NOT
    uploaded; the rest of its batch of 50 is used. A key the bank sends more than once has all its
    rows dropped, readable or not, since a dropped row might be the right one. A row whose key can't
    be read makes the whole batch unreadable. Histories and holdings are still read whole, since a
    partly read history or holdings list would delete stored closes or zero holdings.
  - **Holdings: unreadable is never empty.** A missing holdings key means the account could not be
    read, and nothing is uploaded for it. Only an explicit `null`, `''` or `[]` means no holdings,
    since an empty list makes the server zero every holding.
  - **A per-account fetch error is skipped with a warning,** except a closed browser, which still
    fails the scrape because every later step would fail too. The price step follows the same rule:
    a bank error is a warning, a closed browser fails the scrape. Only the login and the account
    list still fail it: with no accounts there is nothing to scrape.
- **An account's endpoints are read at the same time (#5568),** each with the rules below: a failed
  or unreadable endpoint is a warning and the others still upload. All of them finish before a
  closed browser fails the scrape, and warnings come out in a fixed order. SWIFT and transfer-order
  details are read four at a time, and their results are taken in the bank's list order.
- **Different banks scrape at the same time (#5568).** Each source keeps its own session, and its
  own restatement prompt: two banks can wait for an answer at once, and an answer reaches only its
  own source.
- **The older Poalim getters work the same way (PR 6):** ILS, foreign and SWIFT statements, deposits
  tax events, saved beneficiaries, transfer orders and the securities transactions. Each has a
  strict and a core schema, and the upload check mirrors the core; a test changes every field of
  every example both ways to prove the two agree.
  - **A field the server overwrites or matches on must be present,** though it may be null. A
    renamed one makes the response unusable, so it is NOT uploaded rather than written as null.
  - **A missing list is empty only when nothing else came back with it.** Otherwise the response is
    unreadable, and an unreadable later page of executions marks the fetch as incomplete.
  - **An account the list can't read is skipped, named by its position,** and the others are
    scraped.
  - **Warnings never show the value the bank sent,** except a short code or a bank-wide label for a
    closed set (a status, a trade type, a currency), so a developer can see what to add. Amounts,
    dates, names and numbers are described by type, sign and length only.

### 8. The bank's own holdings: a snapshot table and reconciliation

The account view, which the scraper already downloads, lists every holding with the bank's units,
price, value, value in shekels and average cost.

- **`poalim_security_balances`:** one row per account, security, sub-account and day, from the last
  scrape of the day. The upload carries each account's full list. A holding a later scrape of the
  same day leaves out keeps its row with zero units and values and its start-of-day units, and is
  marked as not listed, with its scrape time moved to the latest scrape that left it out. A later
  scrape that lists it again marks it listed. An older or replayed upload never overwrites what a
  newer scrape stored.
- **A field the bank renames never blanks a stored figure.** A later upload overwrites every stored
  column, so a holding with a stored field missing, or of another type, means no snapshot for that
  account. The warning names the field and the holding's position only, and says the account's
  holdings stay NOT uploaded until the scraper app is updated. That is the accepted cost: a stored
  figure is never overwritten with null by mistake. A field the bank sends as an explicit `null`
  still uploads as null.
- **The sub-account must be text.** It is part of the row's key, so a null one would start a second
  row for the same holding, and the day's start-of-day units would be counted twice.
- **The scraper reports holdings as written, unchanged or zeroed,** counting zeroed holdings as
  written.
- **Reconciliation:** each security position shows, per account, the bank's latest figures next to
  the units derived from executions on that date, and whether they match. The bank's start-of-day
  units are compared with executions from before that day, so executions of the same day that aren't
  ingested yet don't show as mismatches. A holding the bank no longer lists shows as zero, so it
  doesn't keep matching its last row before the sale. Its zero is compared with executions up to and
  including the scrape date. A same-day sale whose execution isn't ingested yet then shows as a
  mismatch until it is, which is true: the execution is missing. Accounts are matched by owner as
  well as by bank, branch and number, and a holding's price comes from the rows still listed.
- **Why:** quantity is derived from executions alone, so a missing or misread execution record makes
  it silently wrong. The bank's own units are the only automatic check. The snapshot also records
  the bank's value of each holding on every scrape date, including holdings with no price history.

## Pull requests

| PR  | Scope                                                                                   | Depends on | GitHub                              |
| --- | --------------------------------------------------------------------------------------- | ---------- | ----------------------------------- |
| 1   | Scraper: `getSecurityPrices`, the market schemas, typing of the account view's holdings | —          | #5559, #5560, #5561, #5541 (merged) |
| 2   | Server: `poalim_security_prices` and its restatements, upload and apply, fetch targets  | —          | #5542 (merged)                      |
| 5   | Server: `poalim_security_balances`, its upload mutation, reconciliation fields          | —          | #5543 (merged)                      |
| 4   | Server: price lookups, split adjustment, holding value in GraphQL                       | 2          | #5546 (merged)                      |
| 3   | scraper-app: fetch, upload, ask the user about restatements, upload balances            | 1, 2, 5, 6 | #5556 (merged)                      |
| 6   | Scraper and scraper-app: the older Poalim getters warn and go on, as PR 1's do          | 1          | #5550 (merged)                      |
| 7   | Scraper: the first live price run's findings (no-date value, prior close, `AvgRate`)    | 3          | #5564 (merged)                      |

PRs 1, 2 and 5 were independent and went in parallel. PR 1 was split in four. #5562 added the
account view's new holding fields to the strict schema after the first live scrape. Uploads are open
to the scraper role only, not to AI agents. PR 3 was stacked on PR 6, since both change the Poalim
scrape and its upload loop, and PR 6 merged first. PR 7 fixed what the first live run of the price
step found, and merged last. All seven are on main.

## Open items

- **What live runs still have to show.** The first live scrape found the new holding fields
  (decision 7). The first run of the price step found the bank's "no date" value in the market
  table, which made a whole batch unreadable; a history entry for the close before `fromDate`; and
  history entries without `AvgRate` (PR 7). Still to see: whether a market table request for a
  single key returns a lone object; whether a session expires during a long run; whether a missing
  account view is normal for an account with no securities (if so, its warning can go); whether the
  `LastKnownRateDate` UTC warning ever fires; and whether, after a long gap in scraping, a late
  rewrite lands in the window before a later split of the same ratio (decision 6 then leaves both
  unconfirmed until that split's own rewrite arrives).
- **A stray row for a key in another batch.** When a market table batch returns a row for a key it
  wasn't asked for, and that key was asked for in another batch, the key is treated as sent twice
  and NOT uploaded. If that stray row can't be read, or the other batch sends it twice (so the
  scraper drops both copies), only that batch's warning names it, and the key uploads from its own
  batch. Telling the app which keys each batch returned would close it.
- **Request rate.** One request at a time and 50 securities per table request are provisional.
- **Accrued interest.** Bond prices are clean prices; a valuation that needs the dirty price has to
  add accrued interest separately.
- **Narrowing the fetch targets** to the bank's holdings snapshot (decision 4). Both tables exist
  now.
- **One split detector** for cost basis (#5545) and valuation (decision 6), with reverse splits.
- **Tel Aviv or foreign from the holdings snapshot.** The snapshot's `Source` (`TA` or `FN`) is a
  more direct signal than the reference row's `is_foreign` flag.
- **The year-end fair value charge** (#5483) falls back on the stored price when no price was
  entered for 31/12, if that price is at most 14 days older. A price entered by hand wins. For funds
  this leaves two things:
  - the bank's year-end statement can value a fund at an earlier NAV than the stored 31/12 one. That
    is a reconciling item for the auditor
    ([the year-end holdings statement](mytrade-api.md#the-banks-year-end-holdings-statement));
  - a fund's newest NAV on 31/12 can be more than 14 days old, since NAVs come weeks late. It then
    needs a price entered by hand, unless the window is widened for `LAST_KNOWN` fund prices.
- **Series roll-ups and cost basis.** A private fund's series rolled into its lead series is a
  transfer out at price 0 and a transfer in of the same units
  ([retired keys](mytrade-api.md#markettablepage-last-known-price-currency-and-divider)). Cost basis
  from executions gives the new key's units no known cost, while the bank carries the old key's cost
  over. Such a pair should carry the cost over too.
- **A foreign split the bank does not rewrite.** Decision 6 assumes the bank rewrites the history of
  every foreign split. A split it left alone, with prices stored from before it, would match no
  restatement and be multiplied wrongly. A live run over a real split will show whether that
  happens.
- **Account totals in the account view are not modelled.** The holdings rows are validated strictly,
  but the account-level and position-level fields around them are not listed yet, so changes there
  are not reported. A capture of the response's field names will settle it.
- **Reverse splits** (units taken out) are not detected by valuation yet; their prices are left as
  stored. Cost basis detects them (#5545); they come to valuation with the shared detector.
- **Limits of matching splits to restatements,** each needing an unusual sequence of events:
  - a one-off correction whose ratio happens to be within 2% of an upcoming split's ratio claims
    that split;
  - a split whose execution record isn't recognised shifts a later same-ratio split onto its
    restatement;
  - two rewrites with no new trading date stored between them make the second look like a repeat of
    the first;
  - matching is computed on read, so a newly ingested split or restatement can change it, and with
    it past valuations.
- **An apply that refuses to remove stored closes.** Today a rewritten history that leaves a stored
  date out deletes its close, and the scraper reports it afterwards. A server mode that refuses, or
  previews, removals would make that a question for the user, and would let the scraper drop its own
  guard against dates with no usable close (decision 5).
- **A changed divider or currency code on an unchanged close** is written over the stored one with
  no restatement. A divider moving from 100 to 1 would rescale every past valuation of the security
  100 times. It should be treated like a changed close.
- **Live checks on the holdings snapshot:**
  - the scraper reads the bank's own `Account: null`, `''`, or a null entry in the positions list as
    "no holdings", and the snapshot then zeroes what is stored. A live run should confirm the bank
    only sends these for an empty account;
  - a blank sub-account (`''`) is stored as none, so a holding whose sub-account flips between a
    value and blank within a day would count its start-of-day units twice. Whether the bank ever
    sends a blank one is still to see.
- **The restatement prompt:**
  - it defaults every entry to "Update". Defaulting to "Skip" when the implied ratio doesn't look
    like a split is to decide;
  - two Poalim sources of one business are each asked about every open restatement, so the user is
    asked twice and the second apply is refused;
  - a scrape can't be cancelled from the app yet, and a pending prompt holds the bank session for up
    to its timeout.
- **Identifiers in older warnings and logs.** The values the bank sent are kept out of the new
  warnings, but warnings still name the branch and account, and some older lines go further: the
  scraper app logs pending ILS transactions with their description, amount and account, the trade
  account number is logged, and SWIFT and transfer-order warnings name the transfer or order. A
  fetch warning also repeats the error message, which for a response that can't be parsed can hold a
  few characters of it.
- **Deciding outside the scraper app.** Restatements are offered only while a scrape runs, as
  restated transactions are. An open restatement could also be shown in the web app.
