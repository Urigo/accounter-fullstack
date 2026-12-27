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
- overrides of a prior-year figure, each with a remark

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
  }
  priorOverrides: Record<string, { amount: number; remark: string }>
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
      /** accounts whose balance is on the other side go to this item or note row */
      splitBySignTo?: string
      noteKey?: string
      noteRows?: NoteRow[]
      /** print the row even when it is zero in both years */
      alwaysShow?: boolean
    }
  | {
      kind: 'subtotal' | 'total'
      key: string
      label: string
      labelWhenNegative?: string
      side: 'debit' | 'credit'
      terms: { key: string; sign: 1 | -1 }[]
    }

type NoteRow = { key: string; label: string; nodeIds: string[]; splitBySignTo?: string }

type Note = { key: string; title: string; reviewed: boolean; blocks: Block[] }

type Block =
  | { type: 'text'; body: string }
  /** the note rows of an item, with both years and a total */
  | { type: 'breakdown'; itemKey: string }
  /** a table typed by a person, cells as text */
  | { type: 'table'; columns: string[]; rows: string[][] }
```

A save is refused, with one sentence per problem that names the key at fault, when a key is used
twice or when a key points at something of the wrong kind:

- a key starts with a letter and holds only letters, digits, dots, hyphens and underscores
- a term of a subtotal or total names an item, subtotal or total of the same statement, each at most
  once, and no sum adds itself up, directly or through the rows it adds up
- `splitBySignTo` names another item or note row of the same statement, on the other side (a note
  row is on its item's side)
- `noteKey` names a note; a `breakdown` names an item
- `retainedEarnings.balanceSheetKey` names an item of the balance sheet, and `profitKey` an item,
  subtotal or total of the profit and loss
- a `priorOverrides` key names an item, note row, subtotal or total
- a `table` row has as many cells as the table has columns; the two dates are `yyyy-mm-dd`
- lists and texts stay within fixed sizes (500 rows a statement, 100 notes, 100,000 characters a
  text)

The settings travel through GraphQL as a JSON string, as the dynamic report templates do, and are
stored in `financial_statements.settings`, one row per business and year. The same row later holds
the finalized copy.

A starter preset gives the usual layout of a small Israeli company (the standard line names, empty
links and empty texts). A year's settings are started once, by
`initializeFinancialStatementsSettings`: from the latest earlier year that has settings, or the year
the caller names, with every note to be reviewed again and the prior-year overrides, the two dates
and the template choice cleared; from the preset when there is no such year.

Initializing then links each item and note row that has no nodes yet to the template heading with
the same label (the heading's Hebrew text, else its text; white space is trimmed and collapsed),
when exactly one heading of the statement's template has it. When several do, a note row takes the
one under a heading its item is linked to, if that leaves exactly one. A heading is given to one row
at most, so two rows that ask for the same heading both stay unlinked. The person completes the
rest.

## How an amount is computed

1. **Sums.** The ledger is summed per account, as the dynamic report does: the balance sheet
   template over everything up to 31 December, the profit and loss template over the year. The sum
   is credit less debit.
2. **Claims.** An account under a linked node belongs to the row linked nearest above it: a note row
   linked to a child heading takes the accounts under that heading, and the item linked to the
   parent keeps the rest. An account claimed by two rows that are not nested is an error.
3. **Orientation.** A row's amount is positive on its own side: for a `debit` row the sum is
   negated.
4. **Split by sign.** In a row with `splitBySignTo`, each account whose oriented balance is negative
   moves to the target row, where it is positive. Suppliers that were paid ahead become advances to
   suppliers, for example.
5. **Items.** An item's amount is its own accounts plus its note rows.
6. **Subtotals and totals.** The sum of their terms, each term's amount times its sign.
7. **Retained earnings movement.** Opening is the retained earnings item computed to the end of the
   prior year. Profit is the `profitKey` row. Dividend is the year's movement of the dividend nodes.
   Closing is opening plus profit less dividend, and must equal the balance sheet item.

Amounts stay exact (agorot) through all of this. There are no closing entries in the books: retained
earnings is whatever the template puts under it over the whole history.

## Presentation

- **Rounding.** Each printed figure is its own exact amount rounded to whole shekels, half away from
  zero. Subtotals are rounded from their exact amount, not summed from rounded rows, so a column can
  differ from its printed total by a shekel; the checks list every such place. (Forcing columns to
  add up is a later option.)
- **Brackets.** A figure on the other side of its row prints in brackets, with no minus sign, and
  the row takes `labelWhenNegative` when it has one ("רווח לתקופה" / "הפסד לתקופה").
- **Zero.** Zero beside a figure in the other year prints "-". An item that is zero in both years is
  left out, unless `alwaysShow`. A note none of whose items is printed is left out too.
- **Notes.** Numbered in the order of the settings, counting only the notes that print. The
  statements' note column and the table of contents take their numbers from the result.
- **Text.** Plain paragraphs. Variables: `{{company}}`, `{{year}}`, `{{priorYear}}`,
  `{{periodEnd}}`, `{{priorPeriodEnd}}`, `{{approvalDate}}`.

## Prior year

The prior-year figure of a row is, in this order:

1. the override in the settings, printed with its remark as a footnote
2. the figure the prior year's **finalized** statements printed for the row with the same key
3. otherwise, computed from the books with this year's templates and settings, and marked as not
   final

So comparatives are what was presented last year, once last year was finalized here. For the first
year a business uses this, the prior year is set up and finalized first, after comparing it with the
statements that were signed.

## Finalizing

A draft is computed on every read. Finalizing stores the document as computed at that moment, with
who and when, and that copy is what next year reads. Finalizing again replaces it and records the
replacement in the audit log. Finalizing with a failed check needs a typed reason.

## Checks

Computed on exact amounts with every draft.

| Key                    | Check                                                                             |
| ---------------------- | --------------------------------------------------------------------------------- |
| `links`                | Every linked node exists in its template; no account is claimed twice             |
| `all-placed`           | Every account with a balance sits under some row of its statement                 |
| `balance-sheet-equal`  | Total assets equal total liabilities and equity, in both years                    |
| `retained-earnings`    | Opening plus profit less dividend equals the balance sheet's retained earnings    |
| `profit-equals-ledger` | The year's result equals the year's sum of all profit and loss accounts           |
| `note-totals`          | Each breakdown's rows add up to their item                                        |
| `prior-year`           | The prior year comes from finalized statements; opening equals their closing      |
| `notes-reviewed`       | No note is left unreviewed; every variable resolves                               |
| `shown-sums`           | Information: where the printed figures do not add up to the printed total, and by |

## Output

Annual audit step 12 opens the statements screen: the document as it prints, the settings, the
checks, and the finalize action. Printing goes through the browser (A4, right to left), each section
on a page of its own.

## Later

- Roles and stable keys on the template nodes themselves, replacing the links by node id
- The depreciation rates table and the intangible assets table from the depreciation data
- Versions of the finalized statements, reopening rules, a waiver per check
- A PDF rendered on the server and stored with the finalized copy; a Word export
- Starter templates and note texts for a new business; rounding that forces columns to add up
- Restated comparatives with a generated footnote
- A cash flow statement and a statement of changes in equity
