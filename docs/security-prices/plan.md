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
- **Rejected:** storing `LockRate` and `ExMultiplier` as well. Nothing needs them: Tel Aviv
  adjustments are already undone in `OrgLockRate`, and foreign splits come from execution records
  (decision 6).

### 2. Where: one tenant-scoped table, `poalim_security_prices`

- Columns: `owner_id`, `security_key`, `price_date`, `close_price`, `currency_code`,
  `currency_divider`, `source` (`HISTORY` | `LAST_KNOWN`), `fetched_at`. Unique on
  `(owner_id, security_key, price_date)`, which also serves "the last price on or before a date".
- Row-level security like the other Poalim tables.
- Per owner, not per bank account: a price is market data, the same in every account.
- **Rejected:** a global price table shared by all tenants. Prices arrive through each tenant's own
  bank session and scraper credentials, and every other scraped table is tenant-scoped; a shared
  table would be the one place where a tenant's scrape writes data another tenant reads.

### 3. Two kinds of price: daily history, and the last known price

- **`HISTORY`:** the daily closes of exchange-traded securities, from `market/history`.
- **`LAST_KNOWN`:** for securities whose history is always empty (bonds, non-traded and private
  funds), the market table's `LastKnownRate`, dated by its `LastKnownRateDate`. One row per date, so
  scraping twice on a day adds nothing. These securities get prices from the first scrape onward
  only: the bank has no history for them anywhere, including in its own app.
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

A **restatement** is a stored `HISTORY` price that the bank now reports differently for the same
security and date. After a foreign split the bank does this to the whole past of the security, by
the split's ratio. A one-off correction looks the same, so every restatement is offered, whatever
its ratio; the implied ratio shows the user whether it looks like a split.

- **Nothing is overwritten on its own.** The upload stores new dates, writes nothing over a
  differing `HISTORY` price, and records the restatement instead.
  - `fetched_at` changes only when a price is written. An equal price uploaded again, or a differing
    one held back, leaves it as it is.
  - The new prices and the restatement record are written in one transaction, with the same `now()`.
    So a price written by the upload that detected a restatement is never earlier than the
    restatement's detection time.
- **The server keeps every restatement:** `poalim_security_price_restatements`. Each record holds:
  - the security;
  - when it was first and last detected;
  - the dates that differed on first detection, each with the stored and the new price;
  - the implied ratio (the median of new ÷ stored);
  - when it was applied, if it was.
  - Closed restatements are kept, because decision 6 reads their detection times.
- **Several open restatements for one security:**
  - Detecting again with an implied ratio within 1% of an open record's ratio updates that record's
    last detection time and nothing else.
  - Any other ratio is a new rewrite, such as a second split while the first is still open, and gets
    its own record.
- **The upload reports every open restatement of the owner,** from the table, with what was found on
  its first detection and the date to fetch the security's full history from. This matters because
  after a skip, later scrapes compare only prices written after the rewrite, so they don't find the
  differences again.
- **The scraper app asks the user,** with the same prompt it uses for card deals the bank restates
  (Otsar Hahayal): one entry per security.
  - **Approved:**
    1. The scraper fetches that security's full history.
    2. It calls `applyPoalimSecurityPriceRestatements`.
    3. In one transaction, that replaces the security's stored `HISTORY` rows and closes all of its
       open restatements.
    - `LAST_KNOWN` rows are kept, except where a replacing `HISTORY` row has the same date (decision
      3).
  - **Skipped:** this also covers no answer before the timeout, and the window closing. Nothing
    changes, and the restatement is offered again on the next scrape.
- **What the apply refuses:**
  - a security with no open restatement, which stops it from overwriting prices in general;
  - a payload with no `HISTORY` rows for it, which stops it from wiping a history by mistake.
- **Not restatements:**
  - a `HISTORY` price replacing a `LAST_KNOWN` one (decision 3);
  - a `LAST_KNOWN` price that differs from the one stored for its date: it replaces the stored one,
    as before.
- **Why:** a rewritten history changes figures the books may already rely on, such as a year-end
  valuation. Card deals the bank restates are handled the same way in the scraper app: the user
  approves before anything is replaced.

### 6. Splits: from the execution records, effective on the booking date

- **Tel Aviv:** nothing to do. The stored price is the real price on both sides of a split.
- **Foreign:** after a split, a stored price is on the bank's **split-adjusted basis** (the real
  price divided by the ratio) or not, depending on its date and on when it was written:
  - **Dated on or after the split took effect:** the price is post-split either way. It is on the
    adjusted basis.
  - **Dated before the split:** the price is on the adjusted basis only if it was written once the
    bank had already rewritten the history. A price the user kept by skipping the restatement is the
    real pre-split price.
- **Matching a split to its restatement.** A restatement belongs to a split when both hold:
  - its implied ratio is within 1% of 1 ÷ the split's ratio;
  - it was first detected from 30 days before to 30 days after the booking.

  Each split takes at most one restatement, the one detected closest to its booking.

- **The rule, for a split booked on day B with ratio r and its matching restatement R:** a stored
  price dated before B is on the adjusted basis, and is multiplied by r on read, when either holds:
  - it is dated after R's last differing date, so after the split took effect;
  - it was written at or after R's first detection.
- **With no matching restatement,** nothing was stored from before the rewrite. Otherwise the 7-day
  overlap of decision 4 would have caught it. So every stored price dated before B is on the
  adjusted basis.
- **The real price on a date** is the stored price multiplied by the ratio of every split booked
  after that date for which the price is on the adjusted basis.
- **Where a split is known from:** the bank's own execution record of it, an unpaired transfer into
  the account at price 0 under corporate events, whose units are a whole multiple of the units held.
  The ratio is (held + new) ÷ held.
- **Effective date: the date the bank booked it,** a few days after the split took effect. That is
  deliberate. The quantity derived from executions also changes only on the booking date, so between
  the two dates the pre-split quantity meets a price multiplied back to the pre-split basis, and the
  value comes out exact. Only the per-unit price shown is off for those few days.
- **Rejected:**
  - detecting splits from the price series: the bank leaves no marker, only side effects too
    unreliable to trust;
  - a table of splits entered by hand: it would always lag, and the bank already records every split
    that matters, because it only matters for a held security.
- The same detection fixes cost basis: today an unpaired transfer in gets an unknown cost, when a
  split should spread the existing cost over the new units. That is a separate change, sharing the
  same helper.

### 7. How the scraper fetches

- `getSecurityPrices(targets, { toDate })` in `packages/modern-poalim-scraper`.
- **One trading-app session for the whole run.** Booting the app takes a tab and a captured session;
  doing that per request would mean a hundred boots for a hundred securities.
- **One request at a time; 50 securities per market table request** Both are single constants, to
  revisit after live runs.
- **One `{ data, isValid, errors }` result per request,** so a delisted security or a bank-side
  error on one key is recorded on that entry and the run goes on. An expired session ends the run
  with an error, since every later request would fail the same way.
- Inputs are checked before anything is requested: duplicate or blank keys and inverted date ranges
  throw.
- The schemas are strict, so a change in the bank's responses fails validation loudly rather than
  storing wrong numbers.

### 8. The bank's own holdings: a snapshot table and reconciliation

The account view, which the scraper already downloads, lists every holding with the bank's units,
price, value, value in shekels and average cost.

- **`poalim_security_balances`:** one row per account, security and day, from the last scrape of the
  day. The upload carries each account's full list, so a holding sold during the day disappears from
  that day, and an account sold down to nothing clears it. An older or replayed upload never
  overwrites or deletes what a newer scrape stored.
- **Reconciliation:** each security position shows, per account, the bank's latest figures next to
  the units derived from executions on that date, and whether they match. The bank's start-of-day
  units are compared with executions from before that day, so executions of the same day that aren't
  ingested yet don't show as mismatches. A holding the bank no longer lists shows as zero, so it
  doesn't keep matching its last row before the sale.
- **Why:** quantity is derived from executions alone, so a missing or misread execution record makes
  it silently wrong. The bank's own units are the only automatic check. The snapshot also records
  the bank's value of each holding on every scrape date, including holdings with no price history.

## Pull requests

| PR  | Scope                                                                                   | Depends on |
| --- | --------------------------------------------------------------------------------------- | ---------- |
| 1   | Scraper: `getSecurityPrices`, the market schemas, typing of the account view's holdings | —          |
| 2   | Server: `poalim_security_prices` and its restatements, upload and apply, fetch targets  | —          |
| 5   | Server: `poalim_security_balances`, its upload mutation, reconciliation fields          | —          |
| 4   | Server: price lookups, split adjustment, holding value in GraphQL                       | 2          |
| 3   | scraper-app: fetch, upload, ask the user about restatements, upload balances            | 1, 2 and 5 |

PRs 1, 2 and 5 are independent and go in parallel. Uploads are open to the scraper role only, not to
AI agents.

## Open items

- **A live run.** `getSecurityPrices` has only run against fakes. A run against the bank will also
  show whether a market table request for a single key returns a lone object, and whether a session
  expires during a long run.
- **Request rate.** One request at a time and 50 securities per table request are provisional.
- **Accrued interest.** Bond prices are clean prices; a valuation that needs the dirty price has to
  add accrued interest separately.
- **Narrowing the fetch targets** to the bank's holdings snapshot, once both tables exist (decision
  4).
- **Cost basis across splits** (decision 6), as its own change.
- **A foreign split the bank does not rewrite.** Decision 6 assumes the bank rewrites the history of
  every foreign split. With no matching restatement, every price before the booking is multiplied,
  so a split whose history the bank left alone would be valued wrong before its booking. A live run
  over a real split will show whether that ever happens.
- **Deciding outside the scraper app.** Restatements are offered only while a scrape runs, as
  restated transactions are. An open restatement could also be shown in the web app.
