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

- **Nothing is overwritten on its own.** A `HISTORY` price that differs from the stored one for the
  same security and date means the bank re-based that security's past, as it does after a foreign
  split. The upload stores new dates and leaves every stored price as it is. Each security with
  differing prices comes back as a pending restatement, with:
  - the dates that differ, each with the stored and the new price;
  - the implied ratio (the median of new ÷ stored);
  - the date to fetch its full history from.
- **The server keeps a record of each open restatement:** `poalim_security_price_restatements`,
  holding the security, when the rewrite was first detected, the dates that differ, the implied ratio
  and whether it was applied.
  - While a restatement is open, each scrape reports it again, and the first detection time is kept.
- **The scraper app asks the user,** with the same prompt it uses for bank-restated card deals
  (Otsar Hahayal): one entry per security.
  - **Approved:** the scraper fetches that security's full history, then calls
    `applyPoalimSecurityPriceRestatements`. In one transaction, that replaces the security's stored
    `HISTORY` rows and closes the restatement. `LAST_KNOWN` rows are kept.
  - **Skipped:** this also covers no answer before the timeout, or the window closing. Nothing
    changes, and the restatement is offered again on the next scrape.
- **What the apply refuses:** a security with no open restatement, or a payload with no `HISTORY`
  rows for it. So it can't be used to overwrite prices in general, or to wipe a history by mistake.
- **Not restatements:**
  - a `HISTORY` row replacing a `LAST_KNOWN` row (decision 3);
  - a `LAST_KNOWN` price that differs from the one stored for its date.
- **Why:** a rewritten history changes figures the books may already rely on, such as a year-end
  valuation. Bank-restated transactions follow the same rule.

### 6. Splits: from the execution records, effective on the booking date

- **Tel Aviv:** nothing to do. The stored price is the real price on both sides of a split.
- **Foreign:** once the bank rewrites a history, a price for a date before the split is the real
  price divided by the ratio. Whether a stored price has been rewritten depends on when it was
  written, because the user may keep the old prices (decision 5).
  - **When a price counts as rewritten:** it was written at or after the bank's rewrite became known
    for that split. That moment is the first detection of a matching restatement of the security: an
    implied ratio of about 1 ÷ the split's ratio, detected within 30 days of the booking. Without
    one, it is the booking date.
  - **On read,** the real price on a date is the stored price multiplied by the ratios of every
    split booked after that date that the price counts as rewritten for.
  - A user who keeps the old prices keeps real prices, and those are not multiplied.
  - **Edge case:** when no restatement was detected (nothing was stored to compare with), a price
    written between the split taking effect and its booking counts as not rewritten.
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
- **Deciding outside the scraper app.** Restatements are offered only while a scrape runs, as
  restated transactions are. An open restatement could also be shown in the web app.
