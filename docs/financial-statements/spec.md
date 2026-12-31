# Annual financial statements

The annual financial statements (דוחות כספיים) are the document a company's auditor signs: a cover,
a table of contents, the auditor's report, the statement of financial position, the statement of
profit and loss with the retained earnings movement, and the notes. Accounter builds the document
from the books, in Hebrew, with the prior year beside the current one.

This is the design of the first, slim version, and what is left for later. All examples use made-up
names and figures.

## Where the numbers come from

The statements are built from the two dynamic report templates of the year, the balance sheet one
and the profit and loss one (the templates annual audit step 9 locks, or the working ones of step 5
until then). A template is a tree: headings, and under them the accounts (financial entities) they
add up. The bookkeeper already builds and reviews it, per business, so it is the mapping from
accounts to statement lines. No list of sort codes or 6111 codes in the code decides a line.

What the templates do not say is kept in the **statements settings**, one value per business and
year:

- the rows of each statement, in order: headings, items, subtotals and totals
- for an item, the template nodes it sums, the side it normally sits on, and the note that details
  it
- the rows of a note table, each with its own template nodes
- the notes, in order, with their text and typed tables
- the company facts no other screen holds: who signs, the approval date, the auditor's report
- overrides of a prior-year figure with the one that was filed, each with a remark when it needs one
- the furniture of the printed page: captions, the line under each statement, how zero prints

Template nodes are referenced by their id in the template. A year's settings start as a copy of the
previous year's.

## Settings

Validated with zod on every save. Row keys are unique across both statements: headings, items,
subtotals, totals and note rows share one namespace. Note keys are unique among the notes.

```ts
type Settings = {
  version: 1
  /** null: the year's step 9 template, else its step 5 template */
  templates: { balanceSheet: string | null; profitAndLoss: string | null }
  statements: { balanceSheet: Row[]; profitAndLoss: Row[] }
  retainedEarnings: {
    title: string
    /** the balance sheet item that holds retained earnings */
    balanceSheetKey: string
    /** the profit and loss row that is the year's result */
    profitKey: string
    /** balance sheet template nodes whose movement in the year is the dividend */
    dividendNodeIds: string[]
    labels: { opening: string; profit: string; loss: string; dividend: string; closing: string }
    /** default true: the dividend prints in brackets; false: as a plain figure */
    dividendInBrackets?: boolean
  } | null
  notes: Note[]
  /** 'auto' prints the prior year when it has a figure */
  comparatives: 'auto' | 'none'
  company: { nameOverride: string | null }
  approval: { date: string | null; signatories: { name: string; title: string }[] }
  /** printed when body is not empty */
  auditorReport: {
    title: string
    body: string
    signerName: string
    signerTitle: string
    date: string | null
    /** default false: print a line for the auditor to sign on */
    signatureLine?: boolean
  }
  /** the remark prints as a footnote of the row; with none, the row has no footnote */
  priorOverrides: Record<string, { amount: number; remark?: string }>
  /** captions that replace the document's own; a blank one keeps the default */
  titles?: Partial<
    Record<
      'document' | 'balanceSheet' | 'profitAndLoss' | 'notes' | 'contents' | 'note' | 'currency',
      string
    >
  >
  /** the line under each statement; omitted: the standard line; an empty string: no line */
  texts?: { integralNotesLine?: string }
  /** how zero prints beside a figure of the other year; '-' when omitted */
  zeroText?: { statements?: '0' | '-'; notes?: '0' | '-' }
}

type Row =
  | { kind: 'heading'; key: string; label: string }
  | {
      kind: 'item'
      key: string
      label: string
      labelWhenNegative?: string
      side: 'debit' | 'credit'
      nodeIds: string[]
      /** what is on the other side goes to this item or note row */
      splitBySignTo?: string
      /** 'account' (default): each account by its own balance; 'net': the row as a whole */
      splitBy?: 'account' | 'net'
      noteKey?: string
      noteRows?: NoteRow[]
      /** print the row even when it is zero in both years */
      alwaysShow?: boolean
    }
  | {
      kind: 'subtotal' | 'total'
      key: string
      /** a subtotal may have an empty label; a total may not */
      label: string
      labelWhenNegative?: string
      side: 'debit' | 'credit'
      terms: { key: string; sign: 1 | -1 }[]
      /** a subtotal only: print it when more than one of its terms prints */
      onlyWithSeveralRows?: boolean
    }

type NoteRow = {
  key: string
  label: string
  nodeIds: string[]
  splitBySignTo?: string
  splitBy?: 'account' | 'net'
}

type Note = { key: string; title: string; reviewed: boolean; blocks: Block[] }

type Block =
  | { type: 'text'; body: string }
  /** the note rows of an item, with both years and a total */
  | { type: 'breakdown'; itemKey: string }
  /** a table typed by a person, cells as text */
  | {
      type: 'table'
      columns: string[]
      rows: string[][]
      /** the last row is the table's total */
      totalRow?: boolean
      /** a second header level, printed above the columns */
      headerGroups?: { label: string; span: number }[]
    }
```

Every key added after the first version is optional, so settings saved before it are still valid,
and a year that copies another year's settings copies them too.

A save is refused, with one sentence per problem that names the key at fault, when a key is used
twice or when a key points at something of the wrong kind:

- a key starts with a letter and holds only letters, digits, dots, hyphens and underscores
- a heading, an item, a total and a note row have a label that is not blank; a subtotal may have an
  empty one, and then prints as a figure alone under the rows it adds up
- a term of a subtotal or total names an item, subtotal or total of the same statement, each at most
  once, and no sum adds itself up, directly or through the rows it adds up
- `splitBySignTo` names another item or note row of the same statement, on the other side (a note
  row is on its item's side)
- `splitBy` is `account` or `net`, and only on a row that has `splitBySignTo`
- `noteKey` names a note; a `breakdown` names an item
- `retainedEarnings.balanceSheetKey` names an item of the balance sheet, and `profitKey` an item,
  subtotal or total of the profit and loss
- a `priorOverrides` key names an item, note row, subtotal or total, or, when `retainedEarnings` is
  set, one of the four rows of the movement: `retainedEarningsMovement.opening`, `.profit`,
  `.dividend`, `.closing`
- no row or note row has a key that starts with `retainedEarningsMovement.`: those four keys belong
  to the movement
- a `priorOverrides` amount is a finite number of at most 10,000,000,000,000 either way
- the override of `retainedEarningsMovement.dividend` is the amount that was distributed, so it is
  not negative: `dividendInBrackets` decides how it prints, not its sign
- a `table` row has as many cells as the table has columns; the two dates are `yyyy-mm-dd`
- the spans of a table's `headerGroups` are whole numbers from 1 up and add up to the number of its
  columns; a table with `totalRow` has at least one row
- `zeroText.statements` and `zeroText.notes` are `0` or `-`; `titles` holds only the seven captions
- lists and texts stay within fixed sizes (500 rows a statement, 100 notes, 100,000 characters a
  text)

The settings travel through GraphQL as a JSON string, as the dynamic report templates do, and are
stored in `financial_statements.settings`, one row per business and year. The same row later holds
the finalized copy.

### Saving over someone else's change

`saveFinancialStatementsSettings` replaces the whole settings, so of two people who edit the same
year the last to save would win, and the other's change would be gone without a word. A save of a
year that has settings must therefore say what it started from: `expectedUpdatedAt`, the `updatedAt`
the settings were read with. When it is given and the stored row was changed since (or the year has
no row), the save is refused: "The settings of the financial statements of 2025 were changed since
they were read; read them again and make your change to what they are now." The row is locked,
compared and written in one transaction, so two saves that start from the same settings cannot both
pass. Every save returns the new `updatedAt`, to chain the next one from. Without the argument only
a year that has no settings can be saved; a save over stored settings is refused, and the sentence
asks for it. The comparison is to the millisecond, which is what a client reads.

### What an AI agent may not change

An AI agent (a request with the `X-Agent-Client` header, see `docs/agent-api/README.md`) saves
settings through the same mutation: it links rows, writes the notes' texts and tables and builds the
structure. Three things in the settings say that a person stands behind the document, and an agent
may not change them. The server enforces it, in the resolver, by comparing what the agent sends with
what is stored, by value:

- **whether a note is reviewed** (`notes[].reviewed`)
- **the approval**: its date and the signatories (`approval`)
- **the auditor's report**: title, body, signer, signer's title, date and signature line (the whole
  `auditorReport`; an omitted `signatureLine` is `false`)

The settings are sent whole, so the agent sends these three back as it read them, and such a save
goes through. A save that changes one is refused with one sentence for each, naming the field, and
nothing is stored. For a year with no settings yet, "as stored" is empty: no signatories, no dates,
an auditor's report with no text.

Notes change in more ways than their flag, so:

- a note an agent **adds** must be sent with `reviewed: false`;
- a note whose **title or blocks** an agent changes is stored with `reviewed: false`, whatever was
  sent: the review was of the text as it was, and the returned settings show it. Sending it as
  reviewed when it was not is refused;
- a note an agent leaves as it is keeps its flag, and one it removes is gone.

`initializeFinancialStatementsSettings` is open to an agent as it is: it takes no text from the
caller. It clears every `reviewed` flag, the approval date and the auditor's report date, and copies
the signatories and the auditor's report text from the business's own earlier year, which the agent
did not write.

A person's save is not compared with anything.

An item need not be in any subtotal: a line of its own after a subtotal, such as the fixed assets
after the current assets, is a term of the statement's total and of nothing else.

A starter preset gives the usual layout of a small Israeli company (the standard line names, empty
links and empty texts). Its non-current assets are such lines of their own, under no heading and in
no subtotal. Its suppliers row is not split by sign: suppliers that were paid ahead are netted with
those that are owed. The debtors note keeps a row for advances to suppliers, which prints only once
the suppliers row is given `splitBySignTo: 'debtors.supplierAdvances'`. The income tax row and the
deferred taxes row after it point at the income tax note. A subtotal adds the two up, and the year's
result is the profit before tax less that subtotal; it has `onlyWithSeveralRows`, so with no
deferred taxes the statement prints one tax line. A year's settings are started once, by
`initializeFinancialStatementsSettings`: from the latest earlier year that has settings, or the year
the caller names (`fromYear`, earlier or later), with every note to be reviewed again and the
prior-year overrides, the two dates and the template choice cleared; from the preset when there is
no such year, and when the caller asks for it (`fromStandardLayout: true`) although an earlier year
has settings. `fromYear` and `fromStandardLayout` together are refused.

Initializing then links each item and note row that has no nodes yet to the template heading with
the same label (the heading's Hebrew text, else its text; white space is trimmed and collapsed),
when exactly one heading of the statement's template has it. When several do, a note row takes the
one under a heading its item is linked to, if that leaves exactly one. A heading is given to one row
at most, so two rows that ask for the same heading both stay unlinked. The person completes the
rest.

A preset row that was renamed is also found by the caption it had before, when no heading has its
label: the finance row, now "הכנסות (הוצאות) מימון, נטו", still links to a heading named "הכנסות
מימון, נטו". The deferred taxes row, "מיסים נדחים", is also found as "מסים נדחים". These other names
belong to the preset (`STARTER_LINK_NAMES`), are used for linking only, and are not stored in the
settings. Only items and note rows are linked, so a renamed subtotal or total has none.

## How an amount is computed

1. **Sums.** The ledger is summed per account, as the dynamic report does: the balance sheet
   template over everything up to 31 December, the profit and loss template over the year. The sum
   is credit less debit. The sums are the dynamic report's own
   (`businessTransactionsSumFromLedgerRecords`, with the filters that screen sends), read over three
   periods that follow each other, so each ledger record is read once: from 1900-01-01 to the end of
   the year before the prior year, the prior year, and the year. A balance is the sum of the periods
   up to its date. The ledger holds amounts with fractions of an agora (currency conversions), and
   the sums keep them: nothing is rounded while amounts are added up.
2. **Claims.** An account under a linked node belongs to the row linked nearest above it: a note row
   linked to a child heading takes the accounts under that heading, and the item linked to the
   parent keeps the rest. A row may also be linked to an account itself. Node ids are compared as
   text, so a template with numbers as ids works, and so does one whose root is `0` and not
   `report`. An account claimed by two rows that are not nested is an error: two rows linked to one
   node, or an account that sits in the template twice, under different rows. It is counted once, in
   the row that comes first.

   **The template's own split.** A template branch may carry a rule (`oppositeSide`) that shows the
   accounts under it whose balance is on one side under another branch: suppliers with a debit
   balance under advances to suppliers. The dynamic report screen and form 6111 follow it, and so do
   the statements, through the same function (`splitReportBySign`). For each column the template is
   split by that column's figure of each account, as the statement shows it (the balance at the end
   of the year for the balance sheet, the year's movement for the profit and loss), and the accounts
   are claimed on that split tree: an account the rule moved belongs to the row linked nearest above
   the branch it was moved to. So the claims are per year: a supplier can sit under the advances in
   one year and under the suppliers in the other. An account moved to a branch that no row is linked
   to is unplaced for that year, and `all-placed` names it and the branch. A template with no such
   rule is read as it is written.

3. **Orientation.** A row's amount is positive on its own side: for a `debit` row the sum is
   negated. A note row is on the side of its item.
4. **Split by sign.** In a row with `splitBySignTo`, each account whose oriented balance is negative
   moves to the target row, where it is counted on the target's side. Suppliers that were paid ahead
   become advances to suppliers, for example. It is decided per account and per column: a supplier
   can be an advance in one year and a creditor in the other. With `splitBy: 'net'` the row decides
   as a whole instead, on the net of its line: the accounts it holds itself and, for an item, what
   its note rows keep once they have decided for themselves. In a year when that net is on the other
   side every account the row holds itself moves to the target, and otherwise none does: own
   accounts of 10 on the other side beside a note row of 100 stay, because the line is 90 on its own
   side. The accounts of a note row move only by the note row's own `splitBySignTo`. Each year is
   decided on its own. An amount under half an agora has no side, and stays. The target's own
   `splitBySignTo` is not followed. Which side a balance is on, or none, is decided by one function
   for the template's rule and for this one (`balanceSide`). An account moves once: one that the
   template's rule placed in a row is not moved again by that row's `splitBySignTo`, and is not
   counted in the net the row decides on.

   Which to use: the template's rule when the dynamic report should show the split too, which also
   keeps form 6111 and the statements in step, account by account. The row option `splitBy: 'net'`
   when a group is netted, the whole row going to the side of what its accounts add up to: the
   template's rule does not do that. `splitBySignTo` alone gives the same figures as the template's
   rule, in the statements only.

5. **Items.** An item's amount is its own accounts plus its note rows.
6. **Subtotals and totals.** The sum of their terms, each term's amount times its sign.
7. **Retained earnings movement.** Opening is the retained earnings item computed to the end of the
   prior year. Profit is the `profitKey` row. Dividend is the year's movement of the accounts under
   the dividend nodes, printed as a deduction. Closing is opening plus profit less dividend, and
   must equal the balance sheet item.

Amounts stay as the ledger adds up to them through all of this, in agorot with their fractions.
Rounding each account to whole agorot first would make the two sides of the balance sheet differ by
a few agorot in books that balance. There are no closing entries in the books: retained earnings is
whatever the template puts under it over the whole history.

The prior year's column is the same computation one year back, with the same templates and settings:
its own split by sign, and its own retained earnings movement, which opens at the end of the year
before it.

A statement with no template prints every row of its layout with no figures, and the checks say that
the template is missing.

## Presentation

- **Rounding.** A figure is rounded once, from the sum as it was added up: to whole agorot for
  `exact`, and the same sum, not `exact`, to whole shekels for `shown`. A sum of 100.495 is 100.50
  to the agora and prints 100: rounding the 100.50 again would print 101, a shekel the sum does not
  have. The whole shekels of a column are decided together, so that every printed total is the sum
  of the printed figures it adds up: see [Rounding](#rounding).
- **Brackets.** A figure on the other side of its row prints in brackets, with no minus sign, and
  the row takes `labelWhenNegative` when it has one ("רווח לתקופה" / "הפסד לתקופה").
- **Zero.** Zero is a figure that rounds to zero. Zero beside a figure in the other year prints "-",
  or "0" where `zeroText` says so: `statements` for the two statements and the retained earnings
  movement, `notes` for the breakdowns. A zero taken from the prior year's finalized statements is
  written the way this year's settings say. An item or note row that is zero in every printed year
  is left out, unless `alwaysShow`.
- **Headings and sums.** A heading prints when an item prints under it, before the next heading,
  subtotal or total. A subtotal prints when one of its terms prints or it shows a figure itself; one
  with `onlyWithSeveralRows`, only when more than one of its terms prints. A total always prints.
- **Notes.** A note whose blocks are all breakdowns of items that are left out is left out too; in a
  note that prints, the breakdown of such an item is skipped. Notes are numbered in the order of the
  settings, counting only the notes that print, and the statements' note column takes its numbers
  from the result. A breakdown ends with the item's own amount as its total. A typed table with no
  rows is left out, and `notes-reviewed` fails for it; the note still prints, with its title alone
  when it held nothing else. A table may mark its last row as its total (`totalRow`) and have a
  second header level (`headerGroups`), whose captions take the text variables too.
- **Retained earnings movement.** The opening balance, the year's result and the closing balance
  always print; the result takes the `loss` label when this year's is negative. The dividend prints
  in brackets, and is left out when no printed year has one. With `dividendInBrackets: false` it
  prints as a plain positive figure, for a label that says it is deducted; the closing balance is
  the same. A dividend the prior year's finalized statements printed the other way is turned.
- **Contents.** The sections that print, in order: the auditor's report (when it has a text), the
  balance sheet, the profit and loss, and the notes (when there are any).
- **Captions.** The document's captions (`titles`) are the standard ones unless the settings give
  others: the document, the two statements, the notes section, the contents, the currency, and
  `note`, the word before a note's number and the caption of the note column (some firms write
  באור). The contents list uses the same captions. The captions of the year columns are not in the
  document: the screen writes them from `periodEnd` and `priorPeriodEnd`.
- **The line under each statement.** `integralNotesLine` says that the notes are an integral part of
  the statements. It is the standard line, or `texts.integralNotesLine`; null when that is an empty
  string, and when no note prints.
- **The auditor's signature.** `auditorReport.signatureLine` asks for a line to sign on.
- **Text.** Plain paragraphs, split at blank lines. The text is never read as markup, with one
  exception that the page makes, not the server: what is written between two pairs of asterisks on
  one line (`**1. Heading**`) prints bold, and a paragraph that is all bold is a sub-heading that
  stays with the paragraph under it. The asterisks arrive in `paragraphs` as they were typed.
  Variables: `{{company}}`, `{{year}}`, `{{priorYear}}`, `{{periodEnd}}`, `{{priorPeriodEnd}}`,
  `{{approvalDate}}`. Dates are written out ("31 בדצמבר 2025"). They are filled in every text that
  prints: the texts and titles of the notes, the cells of typed tables, the auditor's report, the
  labels of the rows, the captions, the line under each statement, the names and titles of who signs
  and the remarks of the overrides. The company's own name (`company.nameOverride`) is what
  `{{company}}` stands for, and is printed as typed. A variable with no value, or one that does not
  exist, stays as it was written and fails the `notes-reviewed` check.
- **Company.** The name is `company.nameOverride`, else the name the annual forms print. The
  registration number is the business's.

## Rounding

In the printed document a total always equals the sum of the printed figures that make it up.
Rounding each figure on its own does not give that: 100.40 and 200.40 print 100 and 200 under a
total of 300.80 that prints 301. So the figures of a column are rounded together
(`statements-rounding.helper.ts`). Only the whole shekels a figure prints (`shown`) are decided
here; the exact amounts are not touched, and the checks that compare amounts compare the exact ones.

**The rule.** From the top down:

1. A figure that nothing adds up, such as the total of the balance sheet, is rounded on its own,
   half away from zero.
2. The rows a sum adds up start from their own rounding. When they add up to more or less than the
   figure the sum prints, the difference goes, one shekel a row, to the rows whose exact amount is
   nearest to the next whole shekel in that direction, which are the rows that were nearest to
   rounding the other way. Between rows at the same distance the larger amount takes it, and between
   equal amounts the row that comes first.
3. The same is then done for the rows of each of those rows, down to the last one.

What follows from it:

- Every figure prints one of the two whole numbers its exact amount lies between, so no figure is a
  whole shekel or more away from its amount. (The retained earnings alone may go one further,
  below.) Most print as they would on their own; a row that takes a difference can print the other
  one, so 1,350.40 can print 1,351.
- An amount of nothing (under half an agora) prints zero and an amount of whole shekels prints as it
  is. Neither is ever given a shekel of another row. Whole shekels are judged to the agora, as the
  exact amount prints: 100.004 is 100.00 and prints 100.
- A section with one row prints that row and its total as one figure.

**One figure in every place.** A figure is decided once, and prints the same wherever it appears.
The sums of a column are one chain, met in this order:

1. The two totals of the balance sheet print one figure when their exact amounts are equal: total
   assets is rounded, and total liabilities and equity takes its figure.
2. Each total is spread over its subtotals, and each subtotal over its items.
3. An item is spread over its note rows, so a breakdown adds up to the item, and the total of the
   note is the item's own figure. (A table block with typed numbers is the user's text and prints as
   typed.)
4. The retained earnings item of the balance sheet is the closing balance of the movement. The
   opening balance is the figure the prior year closed with in print (below), the year's result is
   its own rounding, and the dividend is rounded as any row.
5. The result of the movement is the result row of the profit and loss, which is spread over the
   rows above it in the same way.

**The profits are never moved.** The year's result prints its exact amount rounded to the nearest
shekel in the profit and loss and in the movement, in the year and in a prior column that is
computed from the books. (Without a movement in the settings, the result is the last total of the
profit and loss.) The retained earnings carry the difference:

- The closing balance is the opening balance plus the result less the dividend, as they print. With
  201 for an opening 200.50 and 1,001 for a result of 1,000.99, a closing balance of 1,201.49 prints
  1,202. The other rows of the balance sheet are rounded around it.
- When that is not one of the two whole numbers the closing balance lies between, the closing
  balance, the retained earnings item and the equity totals that count it may print one shekel
  further: always under two shekels from the amount. No other row has this room.
- When the figures still cannot add up, because the rest of the balance sheet is whole shekels or
  the closing balance would be further off, the opening balance is rounded as any row and prints
  another figure than the prior year closed with. `opening-retained-earnings` says so, as `INFO`.
  This keeps what is carried from growing from year to year.

The profit before tax and the other subtotals of the profit and loss print their own rounding too,
and the items between them take the difference: with a profit before tax of 1,000.50 and a result of
800.20, income tax of 200.30 prints 201. The item prints that figure in its note as well, and one of
the note rows takes the shekel. Text and tables that were typed into a note print as typed.

- Here a half goes up, also below zero: a loss of 100.50 prints (100). This is how the tax
  adjustment document rounds the profit it opens with (both use `wholeProfit`), so the two print one
  figure for one amount. It also keeps the difference of two rounded profits within what the items
  between them can print.
- The one place a subtotal can print the other whole shekel is where a profit adds up subtotals
  only, with no item between them that has agorot. The profit before tax and the result hold there,
  and the other subtotals give way: a subtotal of the taxes under the profit before tax, or the
  subtotals above it.
- Line 100 of form 6111 is the profit before tax as the sum of lines that the form rounds one by
  one, so it can still differ. The form rounds each amount as the statements round a profit.

Before a figure is chosen, what the rows under it can add up to is worked out all the way down, with
the figures that are already fixed as they are. The figure is chosen within that. So the chain is
met as a whole and not one sum at a time: where the opening balance leaves the closing balance only
one whole number it can print, the equity and the totals above it are chosen with that in view.

**The prior year column.**

- When the prior year is computed from the books, its column is rounded by the same rule, on its own
  amounts. A prior-year override is a fixed figure there: it prints as typed and the rows around it
  are rounded to it where the amounts allow.
- When the prior year is finalized, every figure prints exactly as the finalized statements printed
  it. Nothing is rounded again, also where those statements were printed by a version that rounded
  each figure on its own and a total there is a shekel off its rows.
- The retained earnings open the year at the figure the prior year closed with in print: the figure
  the prior column shows for the retained earnings item, or the one the finalized statements printed
  when the column is turned off. It is taken when it is one of the two whole numbers the opening
  balance of the books lies between, or, when the prior year closed at the same exact amount, one
  shekel further, which the closing balance may have carried. A figure further away is not taken
  (the opening balance is then rounded as any row) and the checks name the difference.
- A prior column computed from the books is not tied to an opening balance of its own: the document
  holds no figure for the year before it. So while year N-1 is not finalized, the comparatives of
  year N can print its retained earnings, and the rows rounded around them, a shekel away from what
  the draft of N-1 itself prints, where N-1 opens at a figure its own prior year printed. Finalizing
  N-1 ends that: its figures are then printed as they are.

**When two demands conflict.** A figure that is fixed wins over a sum: a figure of the finalized
prior year, an override, and the year's result are never changed to make a sum add up. A sum is also
left alone when its exact amount is not what its rows add up to, since no rounding makes it add up.
The rows of a sum that cannot be met print their own rounding: none of them is moved a shekel
towards a figure they cannot add up to. `shown-sums` names the place: as a failure in a column this
document rounds, and for information in a prior column that prints finalized figures or overrides.

**Rows counted in sums that cross.** The settings may count a row in sums that are not one inside
the other, such as a subtotal that no total counts and that shares rows with one. Going down one sum
at a time can then leave a later sum no way to add up although figures that meet all of them exist.
When that happens the figures are searched for: every figure stays one of the two whole numbers
around its amount, and the search starts from the figures the rule gave, so it changes as few as it
has to. Only sums that no whole figures can meet are left (three rows of 0.50 that add up to 1 two
by two), and `shown-sums` fails for those; the remedy is to change one of the sums in the settings
so that they no longer cross.

**A year that was finalized before this rule.** Its final copy prints each figure rounded on its
own, or a result that took the difference, and the draft of the same books now prints some figures
another whole shekel. That is not a change of the books or the settings: `differsFromFinal` does not
count a figure whose exact amount is the same and whose two printed figures are both roundings of
it. Nor does it count a row under a shekel that one of the two prints as 1 and the other leaves out,
or the caption of a result that prints 0 in one and (1) in the other. A note that is left out with
its only row does count, because the notes after it are renumbered. The final copy keeps printing as
it was finalized; finalizing the year again prints it by this rule. The tax adjustment document
compares its own final copy the same way.

## Prior year

The prior-year figure of a row is, in this order:

1. the override in the settings (`priorOverrides[key]`: the amount in shekels, positive on the row's
   own side): the figure as it was filed. With a remark it prints with the remark as a footnote;
   with none it prints as any other figure. The override of the movement's dividend row is the
   amount that was distributed, a positive number, and prints as the computed dividend does: in
   brackets, or as a plain figure with `dividendInBrackets: false`. A negative one is refused on
   save; one that was stored before that rule is read as the amount.
2. the figure the prior year's **finalized** statements printed for the row with the same key, in
   their own current-year column: exact, rounded and text as they were then
3. otherwise, computed from the books with this year's templates and settings

This holds for the rows of the two statements, of the note breakdowns and of the retained earnings
movement, whose rows have fixed keys: `retainedEarningsMovement.opening`, `.profit`, `.dividend` and
`.closing`. The total of a breakdown has its item's key, and so its item's figure.

So comparatives are what was presented last year, once last year was finalized here. For the first
year a business uses this, the prior year is set up and finalized first, after comparing it with the
statements that were signed.

A row the finalized statements did not print (it had nothing to show then, or it is new this year)
falls to the third source; an amount of under a shekel is then nothing, as it was when that year was
rounded. So is one of under two shekels in the retained earnings or the equity that counts them,
which may have carried a shekel to nothing. When the books give it a figure that prints, the
`prior-year` check fails and names it.

A subtotal with `onlyWithSeveralRows` is left out of a year that printed one of its rows. When the
finalized statements did not print it, or one of its rows is overridden, its prior figure is the sum
of the prior figures of its rows, and no check names it. An override of its own, or a figure the
finalized statements printed for it, comes first.

A line that was finalized as one and is split into two rows the year after counts twice in the prior
column: the old row prints what the finalized statements printed, and the new one its figure from
the books. The `prior-year` check fails for it; prior-year overrides of the two rows split the
figure.

The document says where its prior year came from (`priorSource`): `finalized` when the prior year
has a finalized copy, else `books`, else `none`. It is `none`, and no row has a prior figure, when
the settings say `comparatives: 'none'`, or when the prior year is not finalized and no account has
a balance at its end or a movement during it, as in the first year of the books. With a finalized
prior year the column prints even if that year's books are empty. Overrides alone do not turn the
column on. The exact opening balance of the current year's retained earnings movement always comes
from the books; the whole shekels it prints are those the prior year closed with
([Rounding](#rounding)).

Everything that depends on the prior column uses the figures that print in it, wherever they came
from: a row is left out when it is zero in both printed columns, zero beside a figure prints "-",
and `shown-sums` adds up the printed prior figures. A row's label still follows the current year.

Each overridden row that prints and has a remark takes a footnote marker, and `footnotes` holds the
marker with the remark. An override with no remark, or a blank one, takes no marker and adds no
footnote; the `prior-year` check still lists it. Markers are numbers, given in print order: the
balance sheet, the profit and loss, the retained earnings movement, then the notes. A row that
prints twice (an item and the total of its breakdown) has one marker.

## Finalizing

A draft is computed on every read. `finalizeFinancialStatements(year, ownerId, reason)` computes the
document as the query does at that moment and stores it in `final_model`, with when
(`finalized_at`), who (`finalized_by`) and why (`finalize_reason`). That copy is what next year
reads.

- A year with no settings is refused.
- When a check is `FAIL`, finalizing is refused in one sentence that names the failing checks,
  unless a reason is typed. The reason is stored.
- A year that has not ended is refused the same way, unless a reason is typed: while today (in
  Israel) is not after the period end, the books of the year are not whole. One reason covers both
  refusals, and the audit log entry then carries `beforePeriodEnd: true`.
- The document is computed before the transaction opens. The transaction locks the year's row and
  refuses when the settings changed in between, or when another request finalized the year in
  between. A change to the ledger or to the templates between computing and storing is not detected:
  the stored copy is the document as it was computed.
- The finalized copy and the draft of a year have different ids: the draft is `<owner>:<year>`, the
  copy `<owner>:<year>:final`.
- In the same transaction, step 12 of the year's annual audit is marked `COMPLETED` (its notes and
  the time it was first completed are kept), and the audit log gets `FINANCIAL_STATEMENTS_FINALIZED`
  with the year, the failing checks and the reason.
- Finalizing again replaces the copy; the audit log entry is then
  `FINANCIAL_STATEMENTS_FINAL_REPLACED`, and also says when, by whom and why the replaced copy was
  finalized. The replaced document is kept: in the same transaction it is moved, as it was stored,
  to `financial_statements_replaced_finals`, one row per replacement, with who had finalized it,
  when and why, and who replaced it and when. `FinancialStatementsProvider.getReplacedFinals` reads
  them, the latest replacement first. (A table of its own and not the audit log's details: the log
  is a trail of events that nothing reads back, and a whole signed document is not a detail of one.)
  No query returns them yet.
- To an AI agent the mutation is destructive: the first call returns a preview and a confirmation
  token.

`financialStatements(year, ownerId, version)` reads either copy. `DRAFT`, the default, is the live
computation; it also carries `finalizedAt` and `finalizeReason` of the final copy, and
`differsFromFinal`: whether the draft prints differently from it (rows, labels, the text of the
figures, notes, contents, auditor's report, approval, footnotes, the line under the statements; the
checks and `priorSource` do not count, and neither does a figure that only prints the other whole
shekel beside the same exact amount, see "Rounding"). When that rounding is all that differs, with
the same rows and the same exact amounts in both, `differsFromFinalByRounding` is true, and the
screen says so in a plain line on both copies: it is no check, and the year need not be finalized
again. It is false when an amount changed without moving its shekel, and when only one of the two
prints a row under a shekel: the other does not hold that amount. Both are null when the year is not
finalized. `FINAL` returns the stored copy as it was stored, with its checks as they stood, or null
when the year is not finalized.

The stored copy is read through a schema of the document (`final-model.helper.ts`), so it stays
readable when the document grows: a field added later gets a default there, unknown properties are
dropped, and a copy that cannot be read is refused instead of being printed in part. A copy stored
before the fields of the printed page existed reads as it printed then: no line under the
statements, the dividend in brackets, no signature line, tables with one header level and no total
row. Its `exact` amounts are whole agorot, as they still are.

## Checks

Computed with every draft, on the sums as they were added up, before any rounding: two sums are
equal when they differ by less than half an agora. What is compared as it prints, in whole shekels,
says so below. The checks of the books (`all-placed`, `balance-sheet-equal`, `retained-earnings`,
`note-totals`) cover the prior year only while its column is computed from the books: a prior year
that was finalized was checked when it was. Each check has a status (`PASS`, `FAIL` or `INFO`), one
sentence that says what was found, and details that name each account, row or note at fault with its
amount. The sentences are English, as every message of the server is, and the web app shows them in
Hebrew.

| Key                         | Check                                                                            |
| --------------------------- | -------------------------------------------------------------------------------- |
| `links`                     | Every linked node exists in its template; no account is claimed twice            |
| `all-placed`                | Every account with a balance or a movement sits under some row of its statement  |
| `balance-sheet-equal`       | The two sides are equal, and the two totals are their sides and print one figure |
| `retained-earnings`         | Opening plus profit less dividend equals the balance sheet's retained earnings   |
| `opening-retained-earnings` | The retained earnings open the year at the balance the prior year closed with    |
| `profit-equals-ledger`      | The year's result equals the year's sum of all profit and loss accounts          |
| `note-totals`               | Each breakdown's rows add up to their item                                       |
| `prior-year`                | The prior year comes from finalized statements, whole, and agrees with itself    |
| `notes-reviewed`            | No note is left unreviewed; every variable resolves                              |
| `shown-sums`                | Every printed total is the sum of the printed figures it adds up                 |

What each one looks at:

- `links` also fails for a statement with no template, and for a dividend node that is not in the
  balance sheet template. A row linked to a heading that has no accounts anywhere under it in the
  template is listed as information (`INFO` when nothing else is wrong): the link exists and adds
  nothing, which is what a link to an empty heading named like a full one looks like. The detail
  names the heading as the dynamic report shows it, with its Hebrew text when that differs. A
  heading that a branch's `oppositeSide` rule sends balances to, or one above it, is not empty: what
  it holds depends on the year.
- `all-placed` covers the balance sheet accounts at the end of each printed year and the profit and
  loss accounts of each printed year. An account is listed once for each year in which it has a
  figure, with that year, ordered by its name and then the current year first; an account with less
  than half an agora is not listed. It tells an account that is not in the template at all from one
  that is in it under no linked row. An account is a profit and loss one by its sort code (800
  to 999) in the year. For each year whose figures come from the books, an account with a profit and
  loss sort code and a movement that no profit and loss row counts fails the check, also when it is
  not in the profit and loss template at all.
- `balance-sheet-equal` looks at three things in each printed year, and its message names the first
  that fails, with the row and the amount.
  - **The ledger.** Every account of the ledger is added up to the end of the year, whatever the
    templates hold. When the debits and the credits differ by one shekel or more
    (`LEDGER_DIFFERENCE_LIMIT`), the ledger itself does not balance, and the check fails with the
    amount. A smaller difference fails nothing by itself: ledger generation accepts under half an
    agora in each charge, and the charges of a long history add up. It is listed in the details, and
    what decides is whether the totals print the same figure.
  - **The items.** The items on the debit side are compared with the items on the credit side, apart
    from such a tolerated difference of the ledger, so this does not depend on how the totals are
    built.
  - **The printed totals.** The total of a side is its last row of kind `total` (total assets; total
    liabilities and equity). Each must come to what the items of its side add up to. Every item with
    a figure belongs in one total, once: added in the total of its own side, or deducted in the
    total of the other side, where it is netted. The check names an item that no total adds up (left
    out of a subtotal, or added to none), one a total counts with the wrong sign, and one that is
    counted more than once. Then the two totals must print the same figure, in whole shekels. When
    they do not and nothing above explains it, the check fails and says what the ledger itself is
    off by. A side with no `total` row prints no total, and is not checked.

  An item that sits in the total directly and in no subtotal is fine (see "Settings"); a subtotal
  that leaves out an item its total adds elsewhere cannot be told from that, and is not named.

- `retained-earnings` is `INFO` when the settings have no retained earnings movement. It is also
  what catches a year that was closed by hand: a closing entry that moves the year's profit and loss
  accounts into a retained earnings account leaves a result of zero, which `profit-equals-ledger`
  finds equal to the ledger, and the movement then no longer leads from the opening balance to the
  balance sheet. Settings with no movement have no check that catches it.
- `opening-retained-earnings` compares the retained earnings at 1 January with the retained earnings
  at 31 December of the year before. With finalized statements of the prior year, that is the
  closing balance they printed (of their movement, or of the retained earnings item when they
  printed no movement), whatever `comparatives` says. Without them it is the closing balance of the
  prior year's movement as the books give it. The amounts are compared, and so are the figures as
  they print in whole shekels. It is `FAIL` when either differs, with both amounts, the difference,
  and where the closing balance came from; `INFO` when the amounts are equal and the rounding had to
  print the opening balance another whole shekel for the year to add up ([Rounding](#rounding));
  `PASS` with a note when the books have no figures up to the end of the prior year; `INFO` when the
  settings have no movement, or the finalized statements print no retained earnings.
  `retained-earnings` is another thing: that the movement of a year ends at the balance sheet of the
  same year.
- `profit-equals-ledger` takes the `profitKey` row, or the last total of the profit and loss when
  there is no movement, and is `INFO` when there is neither. Its details name what explains a
  difference: a row with a figure that no sum leading to the result counts, a profit and loss
  account under no row, and an account of another kind under a profit and loss row.
- `note-totals` names each account that an item counts and none of its note rows does, or the
  difference when those accounts hold less than half an agora each.
- `notes-reviewed` looks at the notes that print, the auditor's report, the approval date and the
  signatories. It fails for a note whose typed table has no rows, naming the note. It also lists the
  years and dates typed by hand into the texts that print, other than the year of the statements
  (`staleDatesIn`): settings copied to the next year keep them, where `{{year}}` or `{{priorYear}}`
  would have moved on. The prior year is listed for that reason too. A typed year may be right (the
  year a company was founded), so by itself it is `INFO` and does not stand in the way of
  finalizing; no typed year is ever replaced. Years more than ten away, and years of laws, are not
  listed.
- `shown-sums` adds up the figures as they print, in whole shekels, in every column: each total and
  subtotal against its terms, each breakdown against its item, the retained earnings movement from
  its opening to its closing balance, and the two places the retained earnings and the year's result
  print in. The rounding makes all of these add up ([Rounding](#rounding)), so it normally has
  nothing to report. It is `FAIL`, naming each row with the two figures, where a column this
  document rounds still does not add up: the exact amounts themselves do not (which another check
  fails for as well), or a fixed figure stands in the way. It is `INFO` when the only places are in
  a prior column that prints the figures of the finalized statements or overrides, which are not
  rounded again; there it lists a difference rounding can explain (at most 1 shekel for each row
  that is added up), and `prior-year` fails for a larger one.
- `prior-year`, without finalized statements of the prior year: `FAIL` when the prior year has a
  balance or a movement in the books, whatever `comparatives` says (finalize that year first, or
  finalize this one with a reason and accept figures computed from the books); `PASS` when there is
  no prior year at all.
- `prior-year`, with them: `FAIL` for each row that prints a prior figure computed from the books
  because the finalized statements have no row with its key (a figure that rounds to zero is not
  counted: that row was left out for having nothing to show). `FAIL` also for each statement row,
  note row and movement row that the finalized statements printed with a figure and that has no row
  with the same key in this year's document, naming the label it had: its figure would drop out of
  the comparatives. `INFO` listing the rows where the books now give another figure than the one
  that was printed: the books of that year changed after it was finalized, and the comparatives did
  not. `PASS` otherwise.
- `prior-year` also checks the prior column against itself whenever it is not computed from the
  books alone, that is with finalized statements of the prior year or with an override: `FAIL` when
  a printed subtotal, total or breakdown total differs from the sum of its printed rows by more than
  1 shekel for each row, when the items on the debit side of the balance sheet and those on the
  credit side differ by more than that, and when the movement's prior result or closing balance is
  not the prior figure printed for `profitKey` or `balanceSheetKey`. `FAIL` also when the two totals
  of the balance sheet print different prior figures, when an item with a prior figure is not
  counted once by the totals (as `balance-sheet-equal` checks the books), and when the prior
  movement does not add up as it prints: the opening balance plus the result less the dividend
  differs from the closing balance by more than 3 shekels, one for each row. An override that
  changes one row and not the totals above it, or the opening balance and not the closing one, fails
  here.
- `prior-year` lists every override that prints in its details, and is `INFO`, not `PASS`, when that
  is all it has to say.
- A check that needs a template the statement does not have fails, saying it could not be checked.

## The document

`financialStatements(year, ownerId, version)` returns the document as it prints, or null for a year
with no settings. It is built by one pure function from the settings, the templates' nodes, the sums
and the account names, so the same input always gives the same document:

```ts
type Document = {
  version: 1
  ownerId: string
  year: number
  periodEnd: string
  priorPeriodEnd: string
  company: { name: string; registrationNumber: string | null }
  templates: { balanceSheet: string | null; profitAndLoss: string | null }
  hasComparatives: boolean
  priorSource: 'finalized' | 'books' | 'none'
  /** the captions the page prints, and the name of the currency (ש"ח) */
  titles: Record<
    'document' | 'balanceSheet' | 'profitAndLoss' | 'notes' | 'contents' | 'note' | 'currency',
    string
  >
  contents: { key: string; title: string }[]
  balanceSheet: { rows: Row[] }
  profitAndLoss: { rows: Row[] }
  retainedEarnings: { title: string; rows: Row[]; dividendInBrackets: boolean } | null
  notes: { key: string; number: number; title: string; blocks: Block[] }[]
  auditorReport: {
    title: string
    paragraphs: string[]
    signerName: string
    signerTitle: string
    date: string | null
    signatureLine: boolean
  } | null
  approval: { date: string | null; signatories: { name: string; title: string }[] }
  footnotes: { marker: string; text: string }[]
  integralNotesLine: string | null
  checks: { key: string; status: 'PASS' | 'FAIL' | 'INFO'; message: string; details: string[] }[]
}

type Row = {
  key: string
  kind: 'heading' | 'item' | 'subtotal' | 'total' | 'noteRow'
  label: string
  noteNumber: number | null
  /** null for a heading, and for a statement with no template */
  current: Figure | null
  /** null as well when the prior year is not printed */
  prior: Figure | null
  footnote: string | null
}

/** exact: shekels with two decimals; shown: whole shekels; text: as printed ("(1,234)", "-") */
type Figure = { exact: number; shown: number; text: string }

type Block =
  | { type: 'text'; paragraphs: string[] }
  | {
      type: 'table'
      columns: string[]
      rows: string[][]
      totalRow: boolean
      headerGroups: { label: string; span: number }[]
    }
  | { type: 'breakdown'; rows: Row[]; total: Row }
```

In GraphQL the same document is typed (`FinancialStatements`), with `status` (`DRAFT` or `FINAL`),
`finalizedAt`, `finalizeReason`, `differsFromFinal` and `differsFromFinalByRounding` beside it. The
rows of a typed table are `tableRows` there, so that one query can ask for tables and breakdowns.

## Output

Annual audit step 12 opens the statements screen: the document as it prints, the settings, the
checks, and the finalize action.

**Print.** Printing goes through the browser (A4, right to left), each section starting a page of
its own. A long section runs over as many pages as it needs: every page but the cover has the
company's name on top and its page number at the bottom, a table repeats its headings on each page
and never splits a row, and a short table stays whole. A heading stays with what is under it, and a
sum with the row above it. In a note, a sub-heading, a line that ends with a colon and the paragraph
over a table count as headings. The document is set in Times New Roman, or in David where that is
not installed, and prints on white paper whatever the app's theme is. The line under each statement
prints small under the balance sheet, above who approved it, and under the retained earnings
movement. A typed table's `totalRow` prints bold under a rule, and its `headerGroups` as a row of
captions over the columns. The auditor's signature line is the same line the signatories sign on.

**Starting a year.** A year with no settings offers where to start from: the latest earlier year
that has settings, each of the nearest six later years that has them (a year started after the ones
that follow it), and the standard layout, always. The business's own layout is the first choice.

**Settings.** The forms cover the links, the labels (a subtotal's may be empty), whether a subtotal
prints only over several rows, the split by sign and how it is decided, the notes and their blocks
(a table's total row and upper header level included), the retained earnings movement and whether
its dividend is in brackets, the prior-year amounts with their optional remarks, the wording (the
captions, the line under each statement, the zero) and who signs, with the auditor's signature line.
Rows are added and removed, and the terms of a sum changed, in the whole settings as JSON.

**While editing.** The settings are a draft in the browser until they are saved. Leaving the screen
with unsaved changes asks first, and what is typed while a save is on its way stays as unsaved
changes. A key is what the prior year's final copy knows a row by, so a new note row or note never
takes a key the saved settings, the draft or a prior-year override has named, also after its row was
removed. Removing a note, or a block that holds something, asks first. A figure in a cell of a typed
table ("-500", "6%-7%") is set left to right inside its cell. When the document cannot be read
again, the earlier read stays on screen, marked as such, and cannot be printed. The finalize dialog
reads the checks again when it opens, and asks for the reason also when the year has not ended.
Every save sends the `updatedAt` its draft started from; when the server refuses it because the
settings changed since, the screen keeps the draft and offers to add the saved changes to it, or to
discard the draft, after asking. Adding them merges by row, note, paragraph and table cell, against
the settings both people started from (`settings-merge.ts`): what only one of them changed is taken
from that one, two notes or rows added under one key both stay, and so do paragraphs that each of
them added to one note. What one removed stays when the other edited it or put it to use, such as in
a total, and is listed. A table row is not mixed when one of them renamed it and the other changed
its figures. Problems that the two changes cause only together, such as two sums that add each other
up, are listed until they are fixed; a save would refuse them (`settings-references.ts`). Where both
changed the same text the draft's stays and the other one is listed until the person closes the
list. Nothing is sent until they save. A note whose text came out of the merge different from the
one that was marked reviewed is not reviewed. With several businesses, the screen names the one the
statements belong to.

The company's name on top of each printed page, the page numbers and the draft mark on every page of
a draft are CSS page margin boxes, which Chromium browsers (Chrome, Edge) draw and others may not:
there the pages print without them, and the draft mark prints only where a section starts. The
screen says so beside the print button.

## Later

- Roles and stable keys on the template nodes themselves, replacing the links by node id
- The depreciation rates table and the intangible assets table from the depreciation data
- Reading the replaced final copies of a year in the app, reopening rules, a waiver per check
- A PDF rendered on the server and stored with the finalized copy; a Word export
- Starter templates and note texts for a new business
- Restated comparatives with a generated footnote
- A cash flow statement and a statement of changes in equity
