# Bank Hapoalim "mytrade" API: securities prices

What the bank's trading API gives us for valuing securities, and how it behaves. The API is
undocumented. Everything here was learned from the bank's own trading web app, in December 2026, by
calling its endpoints from a logged-in session and comparing the answers across securities of every
kind. The bank can change any of it without notice. The scraper validates every response twice: a
strict schema reports any change as a warning on the scrape, and a looser core schema keeps the
fields we use flowing, so a change shows up as a warning rather than as wrong numbers or a failed
scrape (see decision 7 in [plan.md](./plan.md)).

All keys, prices and quantities below are made-up demo values.

## Access

- The trading app is served at `/mytrade/app`. Its API lives under
  `/ServerServices/mytrade/api/v2/json2/` (the scraper builds this as
  `${apiSiteUrl}/mytrade/api/v2/json2/`).
- The API only answers a tab running the trading app: it needs the session headers the app mints
  when it boots (`session`, `csession`) plus the site's XSRF token and cookies. The scraper opens a
  sibling tab, boots the app and captures the session before calling (`withMytradeSession` in
  `packages/modern-poalim-scraper/src/scrapers/hapoalim.ts`).
- `market/*` endpoints are `GET`. `account/view` is `POST` and answers `415 Unsupported Media Type`
  unless the request carries `Content-Type: application/json`.
- Dates in query strings are `DDMMYYYY`.
- Failures come back in the body with a success status, in one of two shapes:
  `{ messageCode: 0, severity: 'E' }` or `{ Exception: { '-ExceptionType', Message } }`. An expired
  session is `-ExceptionType: 'InvalidSessionException'`. A `204` means no data.
- Keys prefixed with `-` (`-Key`, `-AsOfDate`) are artifacts of the bank's XML-to-JSON conversion.

### Security keys

Every security has a numeric key, the bank's own security number. For Tel Aviv securities it is the
exchange's security number; foreign securities get bank-assigned numbers. The key is the only stable
identifier: the symbol the bank shows can differ between the trading app and the transaction
records, and can change over time for the same key. Store and join by key, never by symbol.

## `market/history`: daily closes

```
GET market/history?key=99000001&fromDate=01112026&toDate=30112026
```

```json
{
  "History": {
    "-AsOfDate": "2026-12-01T10:00:00.0000000+02:00",
    "-Key": "99000001",
    "-LastDayBaseRate": 101.5,
    "-LastDayLockRate": 102,
    "-FirstDayBaseRate": 100,
    "-FirstDayLockRate": 100.5,
    "-AverageNIS": 1000,
    "-AverageTurnover": 5000,
    "-Yield": 1.5,
    "-StandardDeviation": 0.8,
    "Entry": [
      {
        "Date": "2026-11-02T00:00:00.0000000-05:00",
        "OrgLockRate": 100.5,
        "LockRate": 100.5,
        "ExMultiplier": 1,
        "ExDelta": 0,
        "BaseRate": 100,
        "OpeningRate": 100.2,
        "DailyHigh": 101,
        "DailyLow": 99.8,
        "Turnover": 5000,
        "...": "22 numeric fields in all"
      }
    ]
  }
}
```

### Behaviour

- **No paging and no cap.** One request returns the whole range; a range of many years came back in
  one response. The scraper makes one request per security, with no date windows.
- **Only completed trading days.** Today's unfinished day is not included, for Tel Aviv or foreign
  securities, even mid-session.
- **An empty range** (a weekend, a holiday, or a security with no exchange history) has **no `Entry`
  key at all**, and the header numbers are 0. The schema normalises it to `[]`.
- **A single day** came back as a one-item array; the schema still wraps a lone object defensively.
- **`fromDate` can bring one earlier close.** Some histories start with one entry dated before
  `fromDate`: the latest close before the range. The scraper accepts one such entry and still warns
  about two or more, or about any entry after `toDate`. Consumers drop every entry outside the
  range.
- **`Date`** is ISO with an offset, at `T00:00:00` or `T00:00:01`. Its date part is the exchange's
  own trading date: take it as written, don't convert time zones.
- **Every security has its own calendar.** Tel Aviv traded Sunday to Thursday until the end of 2025
  and Monday to Friday from 2026; US securities skip US holidays; funds have their own gaps.
  Consumers must look up "the last price on or before a date", never "the price on a date".
- **Prices can arrive late.** Some securities' latest price can lag a day behind others. The scraper
  re-fetches the last seven stored days on every run.

### Fields

| Field                                  | Meaning                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------- |
| `OrgLockRate`                          | The close. **This is the price we store.** See "Corporate actions" for when it is adjusted. |
| `LockRate`                             | `OrgLockRate × ExMultiplier`: the close adjusted backwards for later corporate actions.     |
| `ExMultiplier`                         | The cumulative adjustment factor from that day to today. 1 when nothing was adjusted.       |
| `ExDelta`                              | Always 0 in every capture.                                                                  |
| `BaseRate`                             | The previous day's close, on the adjusted basis.                                            |
| `OpeningRate`, `DailyHigh`, `DailyLow` | The day's range.                                                                            |
| `Turnover`, `DailyNIS`                 | Units traded, and value traded in shekels.                                                  |
| `CloseRate`                            | Equal to `OrgLockRate` for shares, but 0 for indexes and funds. Don't use it.               |
| `AvgRate`                              | A constant 1000 for foreign securities, and absent on some entries. Don't use it.           |

### Which securities have history

| Has history                             | Always empty                                                |
| --------------------------------------- | ----------------------------------------------------------- |
| Tel Aviv shares, ETFs and indexes       | Foreign bonds (traded off-exchange)                         |
| Mutual funds traded through Tel Aviv    | Non-traded funds, including ones that publish a daily price |
| Foreign exchange-listed shares and ETFs | Private series funds                                        |
|                                         | Delisted securities                                         |

The trading app's own price chart calls this same endpoint, so for the empty group there is no other
history source at the bank: only the last known price (below), from the first scrape onward.

## Corporate actions

### Dividends

- **Tel Aviv:** `OrgLockRate` is the real traded close. At each ex-dividend date `ExMultiplier`
  steps up towards 1, and `LockRate` is adjusted backwards. Storing `OrgLockRate` keeps the real
  price.
- **Foreign:** no adjustment seen. `ExMultiplier` stayed 1 and `LockRate` equalled `OrgLockRate` for
  a whole year that included dividends.

### Splits

- **Tel Aviv: the real price is kept.** Across a reverse split, `OrgLockRate` jumps by the split
  ratio on the first day of trading on the new basis, and `ExMultiplier` changes by the same ratio
  (for a 1-for-N split, by a factor of N). `Turnover` is not adjusted.
- **Foreign: the whole history is rewritten in place.** After a split, every past `OrgLockRate` is
  divided by the ratio, `ExMultiplier` stays 1, and nothing marks the split day: its `BaseRate` is
  the adjusted previous close, so the series is smooth. The only traces are side effects (adjusted
  prices carry more decimal places; volumes before the split are multiplied), too unreliable to
  detect a split from.
- **How the split reaches the account.** The bank books a forward split as an extra execution: a
  transfer into the account (`העברה לזכות הפקדון`) under corporate events (`תשלומים ואירועי חברה`),
  at price 0, for the new units: held × (ratio − 1). It is booked a few trading days after the split
  takes effect. The account view's average cost (`AveragePrice`) is adjusted by the bank.

## `market/table/page`: last known price, currency and divider

```
GET market/table/page?securities=99000001,99000002&fields=LastKnownRate,LastKnownRateDate,CurrencyDivider,CurrencyCode,ItemType
```

```json
{
  "Table": {
    "-AsOfDate": "2026-12-01T10:00:00.0000000+02:00",
    "-Total": 2,
    "Security": [
      {
        "-Key": "99000001",
        "LastKnownRate": 102,
        "LastKnownRateDate": "2026-11-30T00:00:00.0000000+02:00",
        "CurrencyDivider": 1,
        "CurrencyCode": "USD",
        "ItemType": "Equity"
      },
      { "-Key": "99000002" }
    ]
  }
}
```

- Only the fields asked for come back. The web app asks for many more (yield, duration, order
  limits) in the same request.
- **A delisted or unknown key** returns only `-Key`. An index has no divider or currency. Every
  field is optional.
- **`LastKnownRateDate`** can be today with an intraday time, for a security trading now. It is not
  a close. The scraper takes its date part, whatever the time.
- **"No date" is `0001-01-01T00:00:00.0000000`,** .NET's minimum date. A row can carry it in
  `LastKnownRateDate`. The scraper reads it as no last known price; the row's divider and currency
  still count, and a price sent with it is reported as NOT uploaded. No other field has been seen
  with it, and in any other date it is still refused. Non-traded funds have been seen with a current
  price and "no date"; the web app shows that price, and the account view's `LastRate` equals it.
- **One unreadable row doesn't spoil its batch.** The scraper drops that row alone and reports its
  key as NOT uploaded; the other rows of the request are used. A key with more than one row, even
  one that couldn't be read, has all its rows dropped: which one is right can't be told.
- **`ItemType`** was `"Equity"` for bonds as well. It can't be used to classify.
- **Batch size:** the web app sends many keys in one request. The scraper uses 50.
- **Funds with late prices:** non-traded and private funds can show a month-end price weeks after
  the month ended. That is their normal publishing cycle, not a stale feed. A month-end NAV has been
  seen as the latest price six weeks after its month ended. The table dates it to the month end, so
  a scrape in, say, February can carry a 31/12 price the bank did not yet have early in January (see
  [the year-end holdings statement](#the-banks-year-end-holdings-statement)).
- **Retired keys:** private funds may issue new keys over time and retire old ones. A retired key
  simply stops getting prices; its last known price stays at its final NAV. A series rolled into the
  fund's lead series shows up in the executions as a pair on one day, both filed under "payments and
  corporate actions":
  - a transfer out (`העברה לחובת הפקדון`) of every unit of the old key, at price 0;
  - a transfer in (`העברה לזכות הפקדון`) of the same number of units under the lead series' key,
    with a trade price but no value.

  The holdings snapshot carries the old key's average cost over to the new key.

## `account/view`: the bank's own holdings

```
POST account/view?account=<branch>-<account>&fields=...
```

The scraper already calls this for each securities account (`getSecuritiesInfo`). Besides
`View.Meta.Security` (reference data per security), the response has `View.Account`: account totals,
plus `AccountPosition.Balance[]`, one row per holding.

| Field                   | Meaning                                                                       |
| ----------------------- | ----------------------------------------------------------------------------- |
| `EquityNumber`          | The security key.                                                             |
| `OnlineNV`, `MorningNV` | Units held now, and at the start of the day. Can be fractional.               |
| `LastRate`, `BaseRate`  | The current price and the previous close, in the security's price units.      |
| `OnlineVL`              | The value in the security's currency.                                         |
| `OnlineNisVL`           | The same value in shekels, at the bank's own exchange rate.                   |
| `AveragePrice`          | The bank's average cost per unit, adjusted for splits (`IsAdjustedAvgPrice`). |
| `AveragePriceVL`        | The bank's total cost.                                                        |
| `CurrencyCode`          | The security's currency.                                                      |
| `Source`                | `TA` for a Tel Aviv security, `FN` for a foreign one.                         |
| `SubAccount`            | The sub-account the holding sits in. One security can sit in several.         |
| `DelayInMin`            | The quote's delay.                                                            |

- The `Online*` and `Last*` figures move during the trading day.
- **The bank adds fields without notice.** In December 2026 every holding row gained eight
  (`BaseRateChangePercentage`, `Rating`, `RatingVL`, `SubAccountName`, the three
  `AveragePriceProfitLoss*` fields and `OnlinePercentage`). The strict schema reported them as
  warnings while the data still uploaded; they are typed now. Their meanings are inferred, and none
  is stored: profit and loss, the day's change and the share of the account follow from the fields
  above.
- **A missing holdings list is not an empty one.** Without the `AccountPosition` or `Balance` key
  the account could not be read, and nothing is uploaded for it; only an explicit `null`, `''` or
  `[]` means no holdings.
- The price here has no date of its own. For a fund it can be weeks old; its date is the market
  table's `LastKnownRateDate`.
- **Units can be rounded to two decimals.** A fund subscription buys a fractional number of units,
  and the bank books it to 2 decimals. Its `AveragePriceVL` is the booked units × the price, so it
  can be a little below the amount actually paid. The cost basis from the executions uses the amount
  paid, so the two costs, and the gains on them, differ by that little.

## The bank's year-end holdings statement

The bank's printed statement of every holding on a date ("ריכוז יתרות כולל מפורט לתאריך") is what an
auditor reconciles the year-end values with. Checked against the stored prices:

- **Value in shekels** = units × price × the exchange rate of the date. The rate is the Bank of
  Israel representative rate (the bank's own rate for a currency without one, per the statement's
  footnote). It is the same rate the server converts at.
- **An exchange-traded holding's price** is the close of the date, so its value matches a valuation
  at the stored close to the agora.
- **The rounding is not known.** The bank seems to hold prices with more decimals than it shows. No
  single rule (rounding once, or rounding the value in the security's currency to the cent first)
  reproduced two funds' statement values from their prices at the precision the bank displays.
- **A fund's price can be earlier than the date.** A statement for 31/12 printed early in January
  valued a non-traded fund below the NAV the market table later dated to 31/12. That fits the bank
  using the last NAV it had on the print date, since fund NAVs arrive weeks late. The statement and
  a valuation at the stored 31/12 price then differ by the NAV's change in between.
- **A fund the statement values can still have no stored price.** Its market-table row can carry a
  last known price with "no date" (above), which is not uploaded: a price with no date cannot stand
  for any date. The holdings snapshot's `LastRate` is the same price, dated only by the scrape.
- **To find the price the bank used,** divide the statement value by the units and the rate. The
  result is the price to about four decimals, not necessarily the NAV as the bank displays it.

A difference from a fund's stored 31/12 price is a reconciling item, not an error on either side:
the stored price is the fund's value on the date, and the statement shows what the bank had when it
printed it.

## The currency divider and the value formula

A price is in the security's _price units_, which are not always its currency's main unit:

| `CurrencyDivider` | Price is in                                                                                           |
| ----------------- | ----------------------------------------------------------------------------------------------------- |
| 1                 | The currency's main unit: dollars, euros, and so on.                                                  |
| 100               | Agorot (Tel Aviv shares), cents (some funds), pence (London funds), or percent of face value (bonds). |

For every kind of security the bank's own value matches:

```
value = units × price ÷ CurrencyDivider
```

This matched the bank's `OnlineVL` for every kind of security checked. History prices are in the
same units as `LastKnownRate`. A bond's value is its clean price: it excludes accrued interest.

## Not used: intraday bars

`market/history/intraday?key=…&fromDate=…&toDate=…&reduceBy=MIN5&index=0` returns 5-minute bars for
the last day or two. Its last bar differs from the official close, so it isn't a price source.
