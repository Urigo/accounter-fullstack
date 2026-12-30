import { z } from 'zod';
import { TIMELESS_DATE_REGEX } from '../../../shared/constants.js';
import { RETAINED_EARNINGS_ROW_KEYS } from './statements-model.helper.js';

/**
 * The settings of a year's financial statements: what the dynamic report templates do not say
 * (`docs/financial-statements/spec.md`, "Settings"). Stored as they are saved, one value per
 * business and year, and validated here on every save.
 */

/**
 * Keys name a row, a note row or a note from elsewhere in the settings. They are also property
 * names (of the prior-year overrides, and of whatever a reader indexes by key), so a key that
 * every object already has, such as "constructor", is refused.
 */
const key = z
  .string()
  .max(80)
  .regex(
    /^[A-Za-z][A-Za-z0-9_.-]*$/,
    'A key must start with a letter and hold only letters, digits, dots, hyphens and underscores',
  )
  .refine(value => !(value in Object.prototype), 'This key is reserved; choose another one');
/** A label that prints: something other than white space. */
const label = z.string().max(300).regex(/\S/, 'A label must not be empty');
/** A line of text that prints as it is, such as a name or a title */
const line = z.string().max(300);
/** Free text of a note or of the auditor's report */
const body = z.string().max(100_000);
const nodeIds = z.array(z.string().min(1).max(100)).max(2000);
const side = z.enum(['debit', 'credit']);
const date = z.string().regex(TIMELESS_DATE_REGEX, 'Date must be in format yyyy-mm-dd');
/**
 * How a row with `splitBySignTo` decides what moves: each account by its own balance, or the whole
 * row by the net of its accounts.
 */
const splitBy = z.enum(['account', 'net']);
/** How zero prints beside a figure of the other year */
const zeroText = z.enum(['0', '-']);

const noteRow = z
  .object({
    key,
    label,
    nodeIds,
    splitBySignTo: key.optional(),
    splitBy: splitBy.optional(),
  })
  .strict();

const headingRow = z.object({ kind: z.literal('heading'), key, label }).strict();

const itemRow = z
  .object({
    kind: z.literal('item'),
    key,
    label,
    labelWhenNegative: label.optional(),
    side,
    nodeIds,
    splitBySignTo: key.optional(),
    splitBy: splitBy.optional(),
    noteKey: key.optional(),
    noteRows: z.array(noteRow).max(100).optional(),
    alwaysShow: z.boolean().optional(),
  })
  .strict();

const terms = z
  .array(z.object({ key, sign: z.union([z.literal(1), z.literal(-1)]) }).strict())
  .max(200);

/** A subtotal may print with no label: a line with a figure under the rows it adds up. */
const subtotalRow = z
  .object({
    kind: z.literal('subtotal'),
    key,
    label: line,
    labelWhenNegative: label.optional(),
    side,
    terms,
    /** print the subtotal only when more than one of the rows it adds up prints */
    onlyWithSeveralRows: z.boolean().optional(),
  })
  .strict();

const totalRow = z
  .object({
    kind: z.literal('total'),
    key,
    label,
    labelWhenNegative: label.optional(),
    side,
    terms,
  })
  .strict();

const row = z.discriminatedUnion('kind', [headingRow, itemRow, subtotalRow, totalRow]);

const block = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), body }).strict(),
  z.object({ type: z.literal('breakdown'), itemKey: key }).strict(),
  z
    .object({
      type: z.literal('table'),
      columns: z.array(line).max(20),
      rows: z.array(z.array(z.string().max(2000)).max(20)).max(500),
      /** the last row is the table's total */
      totalRow: z.boolean().optional(),
      /** a second header level above the columns; the spans add up to the number of columns */
      headerGroups: z
        .array(z.object({ label: line, span: z.number().int().min(1).max(20) }).strict())
        .max(20)
        .optional(),
    })
    .strict(),
]);

const note = z
  .object({
    key,
    title: label,
    reviewed: z.boolean(),
    blocks: z.array(block).max(50),
  })
  .strict();

/** No figure of a company's statements comes near it; keeps a typo from printing. */
const MAX_OVERRIDE_AMOUNT = 1e13;

export const statementsSettingsSchema = z
  .object({
    version: z.literal(1),
    templates: z
      .object({
        balanceSheet: z.string().min(1).max(300).nullable(),
        profitAndLoss: z.string().min(1).max(300).nullable(),
      })
      .strict(),
    statements: z
      .object({ balanceSheet: z.array(row).max(500), profitAndLoss: z.array(row).max(500) })
      .strict(),
    retainedEarnings: z
      .object({
        title: line,
        balanceSheetKey: key,
        profitKey: key,
        dividendNodeIds: nodeIds,
        labels: z
          .object({
            opening: line,
            profit: line,
            loss: line,
            dividend: line,
            closing: line,
          })
          .strict(),
        /** false: the dividend prints as a plain figure, under a label that says it is deducted */
        dividendInBrackets: z.boolean().optional(),
      })
      .strict()
      .nullable(),
    notes: z.array(note).max(100),
    comparatives: z.enum(['auto', 'none']),
    company: z.object({ nameOverride: line.nullable() }).strict(),
    approval: z
      .object({
        date: date.nullable(),
        signatories: z.array(z.object({ name: line, title: line }).strict()).max(20),
      })
      .strict(),
    auditorReport: z
      .object({
        title: line,
        body,
        signerName: line,
        signerTitle: line,
        date: date.nullable(),
        /** print a line for the auditor to sign on */
        signatureLine: z.boolean().optional(),
      })
      .strict(),
    // the keys are checked against the rows, whose keys are valid
    priorOverrides: z.record(
      z.string(),
      z
        .object({
          amount: z
            .number()
            .refine(
              value => Number.isFinite(value) && Math.abs(value) <= MAX_OVERRIDE_AMOUNT,
              'An amount must be a number of at most 10,000,000,000,000',
            ),
          /** printed as a footnote of the row; none when omitted or blank */
          remark: line.optional(),
        })
        .strict(),
    ),
    /** captions that replace the document's own; a blank one keeps the default */
    titles: z
      .object({
        document: line.optional(),
        balanceSheet: line.optional(),
        profitAndLoss: line.optional(),
        notes: line.optional(),
        contents: line.optional(),
        note: line.optional(),
        currency: line.optional(),
      })
      .strict()
      .optional(),
    texts: z
      .object({
        /** the line under each statement; an empty string prints none */
        integralNotesLine: z.string().max(1000).optional(),
      })
      .strict()
      .optional(),
    zeroText: z
      .object({ statements: zeroText.optional(), notes: zeroText.optional() })
      .strict()
      .optional(),
  })
  .strict();

export type StatementsSettings = z.infer<typeof statementsSettingsSchema>;
export type StatementRow = z.infer<typeof row>;
export type StatementItemRow = z.infer<typeof itemRow>;
export type StatementSumRow = z.infer<typeof subtotalRow> | z.infer<typeof totalRow>;

/** Whether a row is a subtotal that prints only when more than one of its rows prints. */
export const isOnlyWithSeveralRows = (row: StatementRow): boolean =>
  row.kind === 'subtotal' && row.onlyWithSeveralRows === true;

export type StatementNoteRow = z.infer<typeof noteRow>;
export type StatementNote = z.infer<typeof note>;
export type StatementNoteBlock = z.infer<typeof block>;

export const STATEMENT_KEYS = ['balanceSheet', 'profitAndLoss'] as const;
export type StatementKey = (typeof STATEMENT_KEYS)[number];

/** What a key of the settings names: a row of a statement, or a row of an item's note table. */
export type StatementRowRef = {
  statement: StatementKey;
  kind: StatementRow['kind'] | 'noteRow';
  /** The side the row's amount is positive on; a note row has its item's. Null for a heading. */
  side: 'debit' | 'credit' | null;
};

/**
 * Every row and note row of both statements, by key. Where a key is used twice (which validation
 * refuses), the first one is kept.
 */
export function indexStatementRows(
  statements: StatementsSettings['statements'],
): Map<string, StatementRowRef> {
  const index = new Map<string, StatementRowRef>();
  const add = (rowKey: string, ref: StatementRowRef) => {
    if (!index.has(rowKey)) {
      index.set(rowKey, ref);
    }
  };
  for (const statement of STATEMENT_KEYS) {
    for (const statementRow of statements[statement]) {
      const rowSide = statementRow.kind === 'heading' ? null : statementRow.side;
      add(statementRow.key, { statement, kind: statementRow.kind, side: rowSide });
      if (statementRow.kind === 'item') {
        for (const itemNoteRow of statementRow.noteRows ?? []) {
          add(itemNoteRow.key, { statement, kind: 'noteRow', side: rowSide });
        }
      }
    }
  }
  return index;
}

/** Whether a subtotal or total adds itself up, directly or through the rows it adds up. */
function addsItselfUp(start: StatementSumRow, sums: Map<string, StatementSumRow>): boolean {
  const seen = new Set<string>();
  const pending = start.terms.map(term => term.key);
  while (pending.length > 0) {
    const next = pending.pop()!;
    if (next === start.key) {
      return true;
    }
    if (seen.has(next)) {
      continue;
    }
    seen.add(next);
    for (const term of sums.get(next)?.terms ?? []) {
      pending.push(term.key);
    }
  }
  return false;
}

/** The keys that appear more than once, each named once, in the order they repeat. */
function repeated(keys: string[]): string[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const candidate of keys) {
    if (seen.has(candidate)) {
      twice.add(candidate);
    }
    seen.add(candidate);
  }
  return [...twice];
}

/** What the keys of the retained earnings movement's rows start with. */
const MOVEMENT_KEY_PREFIX = 'retainedEarningsMovement.';

const hasFigure = (ref: StatementRowRef | undefined): boolean => !!ref && ref.kind !== 'heading';

/**
 * What the shape cannot say: keys are unique, and every key that points at a row or a note names
 * one of the right kind. One whole sentence per finding, naming the key at fault.
 */
function crossReferenceErrors(settings: StatementsSettings): string[] {
  const errors: string[] = [];
  const { statements, notes, retainedEarnings, priorOverrides } = settings;
  const rows = indexStatementRows(statements);
  const noteKeys = new Set(notes.map(({ key: noteKey }) => noteKey));

  const rowKeys = STATEMENT_KEYS.flatMap(statement =>
    statements[statement].flatMap(statementRow => [
      statementRow.key,
      ...(statementRow.kind === 'item' ? (statementRow.noteRows ?? []) : []).map(
        itemNoteRow => itemNoteRow.key,
      ),
    ]),
  );
  for (const rowKey of repeated(rowKeys)) {
    errors.push(
      `The key "${rowKey}" is used by more than one row; every row and note row of the two statements needs a key of its own.`,
    );
  }
  for (const noteKey of repeated(notes.map(({ key: usedKey }) => usedKey))) {
    errors.push(
      `The key "${noteKey}" is used by more than one note; every note needs a key of its own.`,
    );
  }
  for (const rowKey of new Set(rowKeys)) {
    if (rowKey.startsWith(MOVEMENT_KEY_PREFIX)) {
      errors.push(
        `The key "${rowKey}" starts with "retainedEarningsMovement.", which is kept for the rows of the retained earnings movement; give the row another key.`,
      );
    }
  }
  // With a key used twice, what the other keys point at is not decided yet.
  if (errors.length > 0) {
    return errors;
  }

  for (const statement of STATEMENT_KEYS) {
    const sums = new Map(
      statements[statement].flatMap(statementRow =>
        statementRow.kind === 'subtotal' || statementRow.kind === 'total'
          ? [[statementRow.key, statementRow] as const]
          : [],
      ),
    );
    const checkSplit = (source: { key: string; splitBySignTo?: string; splitBy?: string }) => {
      const target = source.splitBySignTo;
      if (target === undefined) {
        if (source.splitBy !== undefined) {
          errors.push(
            `The row "${source.key}" says how its balances of the other sign are decided (splitBy) and names no row to move them to (splitBySignTo).`,
          );
        }
        return;
      }
      const ref = rows.get(target);
      const isOtherRowOfStatement =
        target !== source.key &&
        ref?.statement === statement &&
        (ref.kind === 'item' || ref.kind === 'noteRow');
      if (!isOtherRowOfStatement) {
        errors.push(
          `The row "${source.key}" moves the balances of the other sign to "${target}", which is not another item or note row of the same statement.`,
        );
      } else if (ref.side === rows.get(source.key)?.side) {
        // a balance of the other sign is positive only in a row of the other side
        errors.push(
          `The row "${source.key}" moves the balances of the other sign to "${target}", which is on the same side; the target must be a row of the other side.`,
        );
      }
    };

    for (const statementRow of statements[statement]) {
      if (statementRow.kind === 'heading') {
        continue;
      }
      if (statementRow.kind === 'item') {
        checkSplit(statementRow);
        (statementRow.noteRows ?? []).forEach(checkSplit);
        if (statementRow.noteKey !== undefined && !noteKeys.has(statementRow.noteKey)) {
          errors.push(
            `The item "${statementRow.key}" points at the note "${statementRow.noteKey}", which does not exist.`,
          );
        }
        continue;
      }
      for (const term of statementRow.terms) {
        const ref = rows.get(term.key);
        const isAmountOfStatement =
          ref?.statement === statement &&
          (ref.kind === 'item' || ref.kind === 'subtotal' || ref.kind === 'total');
        if (!isAmountOfStatement) {
          errors.push(
            `The row "${statementRow.key}" adds up "${term.key}", which is not an item, a subtotal or a total of the same statement.`,
          );
        }
      }
      for (const termKey of repeated(statementRow.terms.map(term => term.key))) {
        errors.push(`The row "${statementRow.key}" adds up "${termKey}" more than once.`);
      }
      if (addsItselfUp(statementRow, sums)) {
        errors.push(
          `The row "${statementRow.key}" adds itself up, directly or through the rows it adds up.`,
        );
      }
    }
  }

  for (const { key: noteKey, blocks } of notes) {
    for (const noteBlock of blocks) {
      if (noteBlock.type === 'breakdown' && rows.get(noteBlock.itemKey)?.kind !== 'item') {
        errors.push(
          `The note "${noteKey}" breaks down "${noteBlock.itemKey}", which is not an item of the statements.`,
        );
      }
      if (
        noteBlock.type === 'table' &&
        noteBlock.rows.some(cells => cells.length !== noteBlock.columns.length)
      ) {
        errors.push(
          `A table of the note "${noteKey}" has a row whose number of cells differs from its ${noteBlock.columns.length} columns.`,
        );
      }
      if (noteBlock.type === 'table' && noteBlock.headerGroups?.length) {
        const spanned = noteBlock.headerGroups.reduce((total, group) => total + group.span, 0);
        if (spanned !== noteBlock.columns.length) {
          errors.push(
            `The header groups of a table of the note "${noteKey}" span ${spanned} columns, and the table has ${noteBlock.columns.length}.`,
          );
        }
      }
      if (noteBlock.type === 'table' && noteBlock.totalRow && noteBlock.rows.length === 0) {
        errors.push(
          `A table of the note "${noteKey}" marks its last row as a total and has no rows.`,
        );
      }
    }
  }

  if (retainedEarnings) {
    const balance = rows.get(retainedEarnings.balanceSheetKey);
    if (balance?.statement !== 'balanceSheet' || balance.kind !== 'item') {
      errors.push(
        `The retained earnings movement takes its balance from "${retainedEarnings.balanceSheetKey}", which is not an item of the balance sheet.`,
      );
    }
    const profit = rows.get(retainedEarnings.profitKey);
    if (
      profit?.statement !== 'profitAndLoss' ||
      profit.kind === 'heading' ||
      profit.kind === 'noteRow'
    ) {
      errors.push(
        `The retained earnings movement takes the year's result from "${retainedEarnings.profitKey}", which is not an item, a subtotal or a total of the profit and loss.`,
      );
    }
  }

  // The rows of the movement have no row in the settings; their keys are fixed.
  const movementKeys = new Set<string>(
    retainedEarnings ? Object.values(RETAINED_EARNINGS_ROW_KEYS) : [],
  );
  for (const overrideKey of Object.keys(priorOverrides)) {
    if (!hasFigure(rows.get(overrideKey)) && !movementKeys.has(overrideKey)) {
      errors.push(
        `The prior-year override "${overrideKey}" does not name an item, a note row, a subtotal or a total of the statements.`,
      );
    }
  }
  // The dividend's override is the amount that was distributed: `dividendInBrackets` decides how
  // it prints, so its sign cannot.
  if (
    retainedEarnings &&
    Object.hasOwn(priorOverrides, RETAINED_EARNINGS_ROW_KEYS.dividend) &&
    priorOverrides[RETAINED_EARNINGS_ROW_KEYS.dividend]!.amount < 0
  ) {
    errors.push(
      'The prior-year override of the dividend (retainedEarningsMovement.dividend) is the amount that was distributed, so it cannot be negative: type it as a positive number, and it prints in brackets or as a plain figure as dividendInBrackets says.',
    );
  }

  return errors;
}

export type SettingsValidation =
  { settings: StatementsSettings; errors: [] } | { settings: null; errors: [string, ...string[]] };

/**
 * Checks a value against the settings' shape and then their cross references. Returns the settings
 * as they are to be stored, or every finding as a sentence for the person who saves.
 */
export function validateStatementsSettings(raw: unknown): SettingsValidation {
  const parsed = statementsSettingsSchema.safeParse(raw);
  const errors: string[] = [];
  if (parsed.success) {
    errors.push(...crossReferenceErrors(parsed.data));
    if (errors.length === 0) {
      return { settings: parsed.data, errors: [] };
    }
  } else {
    for (const issue of parsed.error.issues) {
      if (issue.path.length === 0) {
        errors.push(`The financial statements settings are not valid: ${issue.message}`);
      } else {
        errors.push(
          `The financial statements settings are not valid at "${issue.path.join('.')}": ${issue.message}`,
        );
      }
    }
  }
  // a value that does not parse always comes with an issue
  return { settings: null, errors: errors as [string, ...string[]] };
}

/**
 * The settings a year starts from when it copies another year's: the same rows, links, notes and
 * signatories, with what belongs to one year only cleared. Every note is to be reviewed again, the
 * prior-year overrides and the two dates are dropped, and the templates go back to the year's own
 * (annual audit step 9, else step 5).
 */
export function settingsForAnotherYear(source: StatementsSettings): StatementsSettings {
  const copy = structuredClone(source);
  return {
    ...copy,
    templates: { balanceSheet: null, profitAndLoss: null },
    notes: copy.notes.map(copied => ({ ...copied, reviewed: false })),
    approval: { ...copy.approval, date: null },
    auditorReport: { ...copy.auditorReport, date: null },
    priorOverrides: {},
  };
}
