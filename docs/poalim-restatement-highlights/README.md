# Bank Hapoalim restatements: what to highlight

Status: built. [What was built](#what-was-built) maps each part to the code.

Every Poalim scrape reports rows the bank sent again with different values. Most of those changes
come from four fields. Today they all reach the user the same way: one entry each in the scraper
app's "Changed transactions" list, which can run to dozens of rows on an ordinary run. Some of those
changes need no attention, and some can change a ledger that is already settled. This document says
what each field is, how the bank's site shows it, and what Accounter should show for it, in order of
priority.

## The four fields

### Value date (`value_date`)

The date the money counts for interest and balance purposes, as distinct from the event (trade)
date. For a foreign securities execution, the bank first books a value date it expects, and once the
trade settles it restates it to the actual settlement date, usually one or two business days later.
Corrections such as a withholding-tax adjustment also arrive as restatements of rows already booked.

The bank's site shows it as the "value date" column of the account's transaction list, with no mark
when it changes.

Accounter reads it in three places, so a change is not cosmetic:

- matching (`fitDates`), which compares documents against it;
- the value date of a securities distribution (`distributionValueDate`);
- the ledger lock, which filters by `LEAST(trade_date, COALESCE(value_date, trade_date))`, so a
  restated value date can move a transaction into or out of a locked period.

### SWIFT transfer status (`swift_status_code`, `swift_status_desc`)

The state of an outgoing or incoming foreign transfer:

| Code | Bank's description       | Meaning                                 |
| ---- | ------------------------ | --------------------------------------- |
| `0W` | ממתין לביצוע             | Waiting to be executed                  |
| `0B` | בהמתנה לאישור הבנק בחו"ל | Waiting for the foreign bank to confirm |
| `0Y` | ההעברה בוצעה             | Done                                    |
| `1C` | בוטלה ע"י המעביר         | Cancelled by the sender                 |

A transfer moves from `0W` or `0B` to `0Y` (or `1C`) over a few days, and `planPoalimSwiftRefresh`
follows it. The bank's site shows the description as a status label in the foreign-trade transfers
list.

### Data origin code (`data_origin_code`)

`1` or `2`. The bank's site never shows it; the scraper passes it back as a parameter of the
transfer detail URL. Our reading, not confirmed by the bank, is that it says which store the detail
is served from (current or archive), so a transfer changes from one to the other as it ages. It
carries no accounting meaning.

### Security sub-type (`equity_sub_type`)

Reference data on a security, not on a transaction. For some securities the bank alternates between
two values (for example `1` and `12`) from one scrape to the next, without any change on the
security itself. Each flip is reported as a changed security.

## What to highlight

### 1. A value date restated after the charge's ledger exists (high)

This is the only one of the four that can make a settled ledger wrong without anyone noticing.

- **Ingestion:** when a value-date change lands on a row whose charge already has ledger records, or
  whose old or new value date falls on or before the ledger lock, mark the change as needing
  attention. The diff already has the old and new value; the check is a lookup by charge.
- **Scraper app:** list those rows first, in their own group above "Changed transactions", linking
  to the charge (the links from the scraper app's charge-links PR). Say in words what changed:
  "Value date moved from 10 Nov to 12 Nov; the ledger was built with the old date."
- **Accounter:** the charge should show a "bank restated the value date" note, with the old and new
  dates, until the ledger is regenerated or the note is dismissed. Restatements into a locked period
  should not be silently applied to the ledger: the lock exists so that they are not.

### 2. SWIFT transfer status on the transaction and the charge (medium)

The status is stored but not shown anywhere in Accounter, while it is what a user checks first when
a foreign payment is missing on the other side.

- **Accounter:** a small status badge on the transaction row and in the charge's transactions table:
  grey "Pending" for `0W`, amber "Awaiting foreign bank" for `0B`, nothing for `0Y` (the normal end
  state needs no badge), red "Cancelled" for `1C`. Hovering shows the bank's own Hebrew description.
- **Charges list:** a filter "transfers not completed" (status other than `0Y`), useful at month
  end.
- **Scraper app:** report a status change as one line ("Transfer: pending → done") rather than a
  field table. A change to `1C` should stand out, since a cancelled transfer usually means a payment
  has to be redone.

### 3. Data origin code (report it)

It has no known meaning for the user yet, but a change is still something the bank did, so it is
stored and reported like any other field. The scraper app lists it with the other changes.

### 4. Security sub-type (report every change)

Every change of `equity_sub_type` is reported, a flip back to an earlier value included. If the bank
alternates for some securities, the alternation itself is worth seeing until the bank explains it.

### 5. Every upload reports what the bank changed

Cal, Max, Discount, Bank Leumi and the Poalim saved beneficiaries used to skip or overwrite a row
the bank sent again with different values, and report nothing. Each now compares the incoming row
with the stored one and reports the difference, as Poalim, Isracard, Amex and Otsar Hahayal already
did.

## Smaller fixes found on the way

- `SwiftItemSchema` in `modern-poalim-scraper` accepts `swiftStatusCode` of `0Y`, `0W` and `0B`
  only, while the status code list the bank sends includes `1C`. A transfer cancelled by the sender
  would fail that validation. The enum should include `1C`.
- The scraper app shows every change as a field table. Grouping by kind (value date, transfer
  status, other) with a count each would make a run with many restatements readable at a glance.

## Open questions for the bank

A request has gone to the bank's contacts to confirm:

- what `dataOriginCode` means, and whether a transfer can move between `1` and `2`;
- whether `0B` always ends in `0Y` or `1C`, and how long a transfer may stay in it;
- why `equity_sub_type` alternates for some securities.

The answers will explain what sections 3 and 4 report.

## What was built

- **SWIFT `1C`:** `SwiftItemSchema` accepts it (`modern-poalim-scraper`).
- **Data origin code and security sub-type:** reported on every change, as any other field.
- **Changes in every upload:** `helpers/stored-row-changes.helper.ts` reads the stored rows an
  upload may restate before the insert (`fetchStoredRows`, by the columns that name a bank record)
  and reports each column that differs (`storedRowChanges`). Cal (`trn_int_id`), Discount (`urn` and
  account), Max (`uid` and payment date: Max stores a restated amount as a new row, reported against
  the one stored before), Leumi (the insert key of each table) and the Poalim saved beneficiaries
  (the beneficiary's key; the upsert overwrote them silently) use it.
- **Value date, scrape:** `ChangedTransaction.valueDateRestatement` gives the old and new dates and
  whether the row's charge has a ledger (`ledgerBuilt`) or either date is on or before the ledger
  lock (`inLockedPeriod`). The scraper app lists those rows first, open, in "Value dates restated
  after the ledger", with a sentence and a link to the charge.
- **Value date, charge:** the securities executions upload is the one that stores a restated value
  date, so after it `BankValueDateRestatementsProvider.record` keeps the restatements that reach a
  built or locked ledger in `bank_value_date_restatements`.
  `ChargeMetadata.bankValueDateRestatements` lists them until a ledger record of the charge is
  updated after them (the ledger was regenerated) or `dismissBankValueDateRestatement` hides them.
  The charge page shows them as a notice with a Dismiss button. Rows of the bank accounts keep their
  stored value date, so they only show in the scrape.
- **SWIFT status:** `Transaction.swiftStatus` (on the fee transaction the SWIFT trigger books in the
  transfer's charge) gives the state, the bank's code and its description. The transactions table
  shows it as a badge, in All Charges too. The charges filter `withIncompleteTransfers` ("Transfers
  Not Completed" under the completeness filters) keeps charges with a transfer the bank does not
  report as done.
- **Scraper app:** the changed list opens with a count per kind (value date, transfer status,
  other), and a transfer's status change is one line, in red when it was cancelled.
