# Granular Scrape Progress Events

## Goal

Replace the legacy `scrape-progress` message (removed from the WS union) with 10 precisely-typed
messages that give the user real-time per-month and per-account visibility during a scrape run.
Per-month scrapers emit progress as each month is fetched and uploaded. A failed month is non-fatal
— the task continues with remaining months. Poalim emits per-account, per-transaction-type events.
The UI renders collapsible sub-rows under each task, expanded while running, auto-collapsed on
completion.

---

## Phase 1 — WS Protocol (`src/shared/ws-protocol.ts`)

Add 10 new Zod schemas and register them in `ServerMessageSchema`. Also remove the three dead legacy
schemas (`ScrapeStartedSchema`, `ScrapeProgressSchema`, `ScrapeCompleteSchema`) from both their
definitions and the union.

### New schemas

**Per-month scrapers (Isracard, Amex, Discount, Cal):**

| Type                   | Fields                                                     |
| ---------------------- | ---------------------------------------------------------- |
| `task-month-fetching`  | `sourceId: string`, `month: string` (yyyy-MM)              |
| `task-month-fetched`   | `sourceId`, `month`, `transactionCount: number`            |
| `task-month-error`     | `sourceId`, `month`, `error: string`                       |
| `task-month-uploading` | `sourceId`, `month`, `transactionCount: number`            |
| `task-month-uploaded`  | `sourceId`, `month`, `inserted: number`, `skipped: number` |

**Poalim (per-account, per-transaction-type):**

| Type                          | Fields                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| `task-accounts-found`         | `sourceId`, `accounts: { accountNumber: string, branchNumber: number, bankNumber: number }[]` |
| `task-account-vault-checked`  | `sourceId`, `accountId: string`, `status: 'accepted' \| 'ignored' \| 'blocked' \| 'unknown'`  |
| `task-account-txns-fetching`  | `sourceId`, `accountId: string`, `txnType: 'ils' \| 'foreign' \| 'swift'`                     |
| `task-account-txns-uploading` | `sourceId`, `accountId`, `txnType`, `count: number`                                           |
| `task-account-txns-done`      | `sourceId`, `accountId`, `txnType`, `inserted: number`, `skipped: number`                     |

---

## Phase 2 — Isracard/Amex payload type (`IsracardCardsTransactionsList` wrapper)

`IsracardCardsTransactionsList` (from `@accounter/modern-poalim-scraper`) has no `month` field.
Rather than modifying the external type, the scrapers will return a wrapper type that pairs each
payload with its month string.

### New return type (`src/server/scrapers/isracard.ts` and `amex.ts`)

```ts
export type MonthlyIsracardPayload = {
  month: string // 'yyyy-MM', e.g. '2024-01'
  data: IsracardCardsTransactionsList
}
```

Both `scrapeIsracard` and `scrapeAmex` change their return type from
`Promise<IsracardCardsTransactionsList[]>` to `Promise<MonthlyIsracardPayload[]>`.

### Per-month loop changes (both scrapers)

Wrap each month fetch in try/catch:

```ts
for (const month of months) {
  const monthStr = format(month, 'yyyy-MM')
  emit({ type: 'task-month-fetching', sourceId: creds.id, month: monthStr })
  try {
    const { data, isValid } = await scraper.getMonthTransactions(month)
    if (!data) continue
    if (!isValid) throw new Error(`Invalid data for ${monthStr}`)
    if (data.Header?.Status !== '1')
      throw new Error(`Login/password issue (Status=${data.Header?.Status}) for ${monthStr}`)

    const validated = validatePayload('isracard' /* or 'amex' */, data)
    const txnCount = countIsracardTransactions(validated)
    emit({
      type: 'task-month-fetched',
      sourceId: creds.id,
      month: monthStr,
      transactionCount: txnCount
    })
    results.push({ month: monthStr, data: validated })
  } catch (err) {
    emit({
      type: 'task-month-error',
      sourceId: creds.id,
      month: monthStr,
      error: err instanceof Error ? err.message : String(err)
    })
    // continue — non-fatal
  }
}
if (results.length === 0) throw new Error('All months failed to scrape')
```

`countIsracardTransactions`: counts `CurrentCardTransactions` entries across all `Index*` keys in
`CardsTransactionsListBean`.

---

## Phase 3 — Discount / Cal scraper changes

Same non-fatal month loop pattern.

### Discount (`src/server/scrapers/discount.ts`)

```ts
// before fetch
emit({ type: 'task-month-fetching', sourceId: creds.id, month: monthStr });
// on success
emit({ type: 'task-month-fetched', ..., transactionCount: data.transactions.length });
// on failure
emit({ type: 'task-month-error', ... });  // continue
```

Return type unchanged (`DiscountPayload`, already an array of month entries with `.month` string).

### Cal (`src/server/scrapers/cal.ts`)

Same pattern; `transactionCount: transactions.length` from the `getMonthTransactions` result.

Return type unchanged (`CalPayload`).

---

## Phase 4 — Poalim scraper changes (`src/server/scrapers/poalim.ts`)

After `getAccountsData()`:

```ts
emit({
  type: 'task-accounts-found',
  sourceId: creds.id,
  accounts: accounts.map(a => ({
    accountNumber: String(a.accountNumber),
    branchNumber: a.branchNumber,
    bankNumber: a.bankNumber
  }))
})
```

Before each fetch call, add the appropriate emit:

```ts
// ILS
emit({ type: 'task-account-txns-fetching', sourceId: creds.id,
       accountId: String(account.accountNumber), txnType: 'ils' });
const { data: ilsData } = await scraper.getILSTransactions(accountRef);

// Foreign
emit({ type: 'task-account-txns-fetching', ..., txnType: 'foreign' });
const { data: foreignData } = await scraper.getForeignTransactions(accountRef, isBusiness);

// Swift
emit({ type: 'task-account-txns-fetching', ..., txnType: 'swift' });
const { data: swiftData } = await scraper.getForeignSwiftTransactions(accountRef);
```

`accountId` convention: `String(account.accountNumber)`.

---

## Phase 5 — `buildTask` in `websocket.ts`

### Isracard/Amex: update call sites for new return type

`scrapeIsracard` / `scrapeAmex` now return `MonthlyIsracardPayload[]`. `checkAccounts` still
receives `payloads[0].data`; `filterPayload` receives `payload.data`.

### Isracard/Amex: split batch upload into per-month

Replace single `uploadClient.uploadIsracard(allPayloads)` with:

```ts
for (const { month, data: monthData } of filteredPayloads) {
  const txnCount = countIsracardTransactions(monthData)
  emit({ type: 'task-month-uploading', sourceId: src.id, month, transactionCount: txnCount })
  const r = await uploadClient.uploadIsracard([monthData]) // single-element array
  emit({
    type: 'task-month-uploaded',
    sourceId: src.id,
    month,
    inserted: r.inserted,
    skipped: r.skipped
  })
  // accumulate totals
}
```

Same pattern for Amex.

### Cal / Discount: per-month upload wrapping

CalPayload / DiscountPayload are already arrays of month-level entries with `.month` string. Wrap
each existing upload loop iteration with `task-month-uploading` / `task-month-uploaded` emits.

### Poalim: vault-check emits + per-type upload emits

After `checkAccounts` resolves for each account, emit `task-account-vault-checked` with the computed
status (`accepted` / `ignored` / `blocked` / `unknown`).

Wrap each `uploadPoalimIls` / `uploadPoalimForeign` / `uploadPoalimSwift` call:

```ts
const count = countPoalimTransactions(ilsPayload)
emit({
  type: 'task-account-txns-uploading',
  sourceId: src.id,
  accountId: String(accountNumber),
  txnType: 'ils',
  count
})
const r = await uploadClient.uploadPoalimIls(ilsPayload)
emit({
  type: 'task-account-txns-done',
  sourceId: src.id,
  accountId: String(accountNumber),
  txnType: 'ils',
  inserted: r.inserted,
  skipped: r.skipped
})
```

---

## Phase 6 — UI State (`src/ui/lib/ws.ts`)

### New step types

```ts
export type MonthStepPhase = 'fetching' | 'fetched' | 'error' | 'uploading' | 'uploaded'

export type MonthStep = {
  month: string
  phase: MonthStepPhase
  transactionCount?: number
  inserted?: number
  skipped?: number
  error?: string
}

export type TxnTypeState = {
  phase: 'fetching' | 'uploading' | 'done'
  count?: number
  inserted?: number
  skipped?: number
}

export type AccountStep = {
  accountId: string
  vaultStatus?: 'accepted' | 'ignored' | 'blocked' | 'unknown'
  ils?: TxnTypeState
  foreign?: TxnTypeState
  swift?: TxnTypeState
}
```

### `TaskState` additions

```ts
steps?: MonthStep[] | AccountStep[];
```

### Message handlers (10 new cases in the switch)

- `task-month-fetching` → find-or-create `MonthStep` by `month`, set `phase: 'fetching'`
- `task-month-fetched` → update step: `phase: 'fetched'`, set `transactionCount`
- `task-month-error` → update step: `phase: 'error'`, set `error`
- `task-month-uploading` → update step: `phase: 'uploading'`, set `transactionCount`
- `task-month-uploaded` → update step: `phase: 'uploaded'`, set `inserted`/`skipped`
- `task-accounts-found` → initialise `AccountStep[]` from `accounts`
- `task-account-vault-checked` → find-or-create `AccountStep` by `accountId`, set `vaultStatus`
- `task-account-txns-fetching` → find/create step, set `step[txnType] = { phase: 'fetching' }`
- `task-account-txns-uploading` → update `step[txnType] = { phase: 'uploading', count }`
- `task-account-txns-done` → update `step[txnType] = { phase: 'done', inserted, skipped }`

---

## Phase 7 — UI Component (`src/ui/components/task-row.tsx`)

Add a `TaskSteps` sub-component (collocated in the same file):

### Month steps (Isracard / Amex / Discount / Cal)

Table with columns: Month | Status | Transactions | Inserted | Skipped | Error

- `fetching` → spinner badge
- `fetched` → neutral badge + txn count
- `error` → red badge + error text in tooltip or inline
- `uploading` → spinner badge + txn count
- `uploaded` → green badge + inserted/skipped counts

### Account steps (Poalim)

Per-account row showing vault status badge + ILS / Foreign / Swift mini-cells, each with phase badge
and inserted/skipped on done.

### Collapse behaviour

```ts
const [collapsed, setCollapsed] = useState(false)

useEffect(() => {
  if (status === 'done' || status === 'error' || status === 'blocked') {
    setCollapsed(true)
  }
}, [status])
```

Manual toggle chevron (`▾` / `▸`) always visible when `steps.length > 0`.

---

## Relevant files

| File                              | Change                                                |
| --------------------------------- | ----------------------------------------------------- |
| `src/shared/ws-protocol.ts`       | +10 schemas, remove 3 dead schemas                    |
| `src/server/scrapers/isracard.ts` | new return type, non-fatal month loop, progress emits |
| `src/server/scrapers/amex.ts`     | same as isracard                                      |
| `src/server/scrapers/discount.ts` | non-fatal month loop, progress emits                  |
| `src/server/scrapers/cal.ts`      | non-fatal month loop, progress emits                  |
| `src/server/scrapers/poalim.ts`   | accounts-found + per-type fetch emits                 |
| `src/server/websocket.ts`         | updated call sites, upload progress emits             |
| `src/ui/lib/ws.ts`                | step types, 10 new message handlers                   |
| `src/ui/components/task-row.tsx`  | `TaskSteps` sub-component                             |

---

## Verification

1. `yarn workspace @accounter-helper/scraper-app test` — 29 pre-existing failures only, 218+ passing
2. `yarn workspace @accounter-helper/scraper-app build` — zero TS errors
3. Manual — Isracard run: sub-rows per month appear, collapse on done
4. Manual — simulated month error: red sub-row, other months continue, task eventually completes
5. Manual — Poalim run: `task-accounts-found` fires, per-account per-txnType rows appear

---

## Decisions

- `task-month-error` is **non-fatal**; `task-error` only fires for login/catastrophic failures
- Isracard/Amex upload split from single-batch to per-month single-element calls (more round-trips,
  but enables granular upload progress)
- `task-account-vault-checked` was **Poalim-only** — other scrapers used the existing `task-blocked`
  mechanism. Since then every source checks accounts as soon as it lists them and pauses with
  `task-accounts-pending` (answered by `accounts-recheck` / `accounts-cancel`, see
  `src/server/accounts-gate.ts`); `task-blocked` is what a cancelled or timed-out pause ends in.
  Leumi and Otsar HaHayal also send `task-account-vault-checked` with `ignored` for accounts they
  skip.
- Legacy `ScrapeStarted`/`ScrapeProgress`/`ScrapeComplete` schemas removed entirely from protocol
- `accountId` in Poalim events = `String(account.accountNumber)` (matches check-accounts key)
- Sub-rows auto-collapse on terminal task state (`done` / `error` / `blocked`), manually toggleable

---

## Later additions: warnings, source steps, results and restatements

The protocol in `src/shared/ws-protocol.ts` is the source of truth. These messages and fields came
after the phases above.

### Warnings

- `task-account-warning` (`sourceId`, `accountId`, `txnType`, `message`): a step of one account that
  needs attention. Its data may still have uploaded. A warning about data left out says it was NOT
  uploaded.
- `task-step-warning` (`sourceId`, `step`, `message`): the same, for a step of the source as a whole
  (a row of the steps table, below). A step can send several; each is shown.
- The source's card lists every warning, of accounts and of source steps, apart from its steps, so
  they stay visible while the steps are folded.

### Source steps

A step that belongs to the source rather than to one account reuses the `task-month-*` messages,
with a fixed name instead of a month:

- Payoneer's `activity`;
- Otsar HaHayal's `credit-cards`;
- Poalim's `security prices` and `security price restatements`.

For a source that also has accounts, the table is labelled "Steps" rather than "Months".

### Isracard and Amex months

Both read their months with `readIsracardMonths` (`src/server/scrapers/isracard.ts`), which replaced
the loops of Phase 2:

- A card with something unexpected among its transactions of a month is left out of that month, and
  the month's other cards upload. A `task-step-warning` with the month as its `step` names the card
  and what was unexpected, unless the user chose not to scrape that card.
- An HTTP 429 ends the reading, because the site refuses the next requests too. One
  `task-month-error`, on the refused month, names every month that was not read. What was read stays
  uploaded; when nothing was, the task fails.

### Poalim securities

With **Read securities** on, a Poalim scrape keeps the bank session open after reading its accounts
(`scrapePoalimSession`). It uploads the accounts as before, then runs these steps, and closes the
browser on every path:

1. **Holdings** (`txnType: 'securityBalances'`, one cell per account): the bank's holdings from the
   securities info (`View.Account`), uploaded with `uploadPoalimSecurityBalances`.
   - It is stamped with the time that account's response arrived.
   - If the holdings could not be read, or a holding has no units, nothing is sent for the account,
     with a warning: an empty or partial list would zero holdings it still has.
   - The same goes for a holding that lacks a field the server stores, or has one of another type
     (the bank renamed or changed it): sending null would overwrite the value of the day's earlier
     scrape. The warning names the field and the holding's place in the list, and says the account's
     holdings will not upload until the scraper app is updated. An explicit null is sent as null.
   - `SubAccount` identifies a holding with its key, so a null or non-text one also sends nothing: a
     null would store the holding again as another one and zero the first.
   - An account that holds nothing sends an empty list.
   - The done event counts holdings inserted, updated and zeroed (left out of a newer scrape of the
     day) as written, and unchanged ones as skipped.
2. **`security prices`** (a source step, after every account uploaded, so this scrape's executions
   count): runs `poalimSecurityPriceTargets`, then one `getSecurityPrices` call (one mytrade
   session), then `uploadPoalimSecurityPrices` (`src/server/poalim-security-prices.ts`).
   - Every `isValid: false` response adds its issue lines as warnings; usable data is still used.
   - Rows the server would refuse, which would sink the whole upload, are dropped and counted in a
     NOT uploaded warning: dates whose closes are all null or not positive; a date with two
     different closes; a key with no currency divider of 1 or 100 (null would read as 1), or with no
     currency code (null would overwrite the stored one when the same close is sent again). A key in
     an unreadable batch of latest prices, or listed twice, is counted once.
   - `LAST_KNOWN` goes to keys whose history was readable and empty in the range.
3. **`security price restatements`**: when the upload reports open restatements, the task asks the
   user, then for the approved securities fetches the full history and calls
   `applyPoalimSecurityPriceRestatements`. This is one call per security, so a refusal stays with
   its security and becomes a warning.
   - The history runs from the security's earliest `fetchFrom` to today, read after the user
     answers. The server refuses a history that starts after the oldest stored close, or stops short
     of a close stored before the rewrite.
   - The server deletes every stored close up to the last applied date that the history does not
     bring back. So a security whose history has any date in range with no usable close (null, not
     positive, or two different closes) is not applied at all: "NOT applied: the bank's full history
     has N dates with no usable close. It is offered again on the next scrape, and stays NOT applied
     until the bank publishes a close for those dates." A null the bank keeps on an old date blocks
     the rewrite until then.
   - A refusal reads "NOT applied: Accounter refused it: <the server's reason>. It is offered again
     on the next scrape."
   - An apply that removed stored closes (the bank's new history lacks their dates) says how many,
     as a warning on the step.
   - The other warnings of this step say NOT applied.

Every failure in these steps (Accounter, the bank, an expired mytrade session, a refused upload) is
a warning followed by the step's done event (`task-account-txns-done` or `task-month-uploaded`).
None of them fails the task.

### What a task brought

- `task-done` carries what the task stored: `inserted`, `skipped`, the new rows
  (`insertedTransactions`), the changed ones (`changedTransactions`), and `businesses` with the
  totals of each business it uploaded to.
- Every row has the `businessId` it went to. A source that reads its accounts step by step also
  gives the row's `accountId` and `txnType`, as its steps name them, which is what the UI groups
  changed rows by.
- `task-partial` (the same fields) follows `task-error` or `task-blocked` when the task had stored
  something before it stopped. The rows are in Accounter, so they are listed and counted in the
  run's totals.

### Restatements

`task-restatements-pending` (`sourceId`, `kind?`, `restatements`) pauses the task for the user, and
`restatements-submit` (`sourceId`, `updateIds`) answers it. Each entry is `id`, `changedFields`
(`field`, `oldValue`, `newValue`), and optionally `title` and `note`.

- `kind: 'transactions'` (the default): stored transactions the bank restated (Otsar HaHayal cards).
  Each id is the stored transaction.
- `kind: 'security-prices'`: securities whose price history the bank rewrote.
  - Each id is a security key, with every open restatement of that security in one entry.
  - The `note` gives each restatement's implied ratio.
  - `changedFields` lists changed dates: `field` is the date, `oldValue` the stored close,
    `newValue` the new close.

A skip, the 15-minute timeout, and the window closing all leave the data as it is. The entry is
offered again on the next scrape. `task-restatements-resolved` follows either way.
