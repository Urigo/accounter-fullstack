import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Figure, ModelRow, StatementsModel } from './statements-model.helper.js';

/**
 * The finalized copy of a year's statements (`docs/financial-statements/spec.md`, "Finalizing"):
 * the document as it was computed, stored as JSON. A stored copy outlives the code that wrote it,
 * so it is read through a schema: a field a later version of the document adds gets a default
 * here, and a copy this code cannot read is refused instead of being printed half empty.
 */

const figure = z.object({ exact: z.number(), shown: z.number(), text: z.string() });

const row = z.object({
  key: z.string(),
  kind: z.enum(['heading', 'item', 'subtotal', 'total', 'noteRow']),
  label: z.string(),
  noteNumber: z.number().nullable().default(null),
  current: figure.nullable().default(null),
  prior: figure.nullable().default(null),
  footnote: z.string().nullable().default(null),
});

const block = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), paragraphs: z.array(z.string()) }),
  z.object({
    type: z.literal('table'),
    columns: z.array(z.string()),
    rows: z.array(z.array(z.string())),
    totalRow: z.boolean().default(false),
    headerGroups: z.array(z.object({ label: z.string(), span: z.number() })).default([]),
  }),
  z.object({ type: z.literal('breakdown'), rows: z.array(row), total: row }),
]);

const signatory = z.object({ name: z.string(), title: z.string() });

const storedModel = z.object({
  version: z.literal(1),
  ownerId: z.string(),
  year: z.number().int(),
  periodEnd: z.string(),
  priorPeriodEnd: z.string(),
  company: z.object({ name: z.string(), registrationNumber: z.string().nullable().default(null) }),
  templates: z.object({
    balanceSheet: z.string().nullable().default(null),
    profitAndLoss: z.string().nullable().default(null),
  }),
  hasComparatives: z.boolean(),
  priorSource: z.enum(['finalized', 'books', 'none']),
  titles: z.object({
    document: z.string(),
    balanceSheet: z.string(),
    profitAndLoss: z.string(),
    notes: z.string(),
    contents: z.string(),
    note: z.string(),
    currency: z.string(),
  }),
  contents: z.array(z.object({ key: z.string(), title: z.string() })),
  balanceSheet: z.object({ rows: z.array(row) }),
  profitAndLoss: z.object({ rows: z.array(row) }),
  retainedEarnings: z
    .object({
      title: z.string(),
      rows: z.array(row),
      // every copy stored before the setting existed printed the dividend in brackets
      dividendInBrackets: z.boolean().default(true),
    })
    .nullable()
    .default(null),
  notes: z.array(
    z.object({ key: z.string(), number: z.number(), title: z.string(), blocks: z.array(block) }),
  ),
  auditorReport: z
    .object({
      title: z.string(),
      paragraphs: z.array(z.string()),
      signerName: z.string(),
      signerTitle: z.string(),
      date: z.string().nullable().default(null),
      signatureLine: z.boolean().default(false),
    })
    .nullable()
    .default(null),
  approval: z.object({
    date: z.string().nullable().default(null),
    signatories: z.array(signatory).default([]),
  }),
  footnotes: z.array(z.object({ marker: z.string(), text: z.string() })).default([]),
  // a copy stored before the line existed printed none
  integralNotesLine: z.string().nullable().default(null),
  checks: z
    .array(
      z.object({
        key: z.string(),
        status: z.enum(['PASS', 'FAIL', 'INFO']),
        message: z.string(),
        details: z.array(z.string()).default([]),
      }),
    )
    .default([]),
});

/**
 * A stored copy as a document; null when it is not one this code can read. Properties the schema
 * does not know are dropped, so a copy a later version wrote still reads.
 */
export function parseStoredModel(raw: unknown): StatementsModel | null {
  const parsed = storedModel.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** A printed figure by where it is in the document: the section, the row and the column. */
type FigureText = (slot: string, figure: Figure) => string;

const printedRow = (shown: ModelRow, section: string, textOf: FigureText) => ({
  key: shown.key,
  kind: shown.kind,
  label: shown.label,
  noteNumber: shown.noteNumber,
  current: shown.current && textOf(`${section}/${shown.key}/current`, shown.current),
  prior: shown.prior && textOf(`${section}/${shown.key}/prior`, shown.prior),
  footnote: shown.footnote,
});

/**
 * What a reader of the printed document sees: the rows with their labels, note numbers and the
 * figures as text, the notes, the contents, the auditor's report, the approval and the footnotes.
 * The checks, the exact amounts and where the figures came from are not printed.
 */
export function printedContentOf(
  model: StatementsModel,
  textOf: FigureText = (_slot, figure) => figure.text,
) {
  const rowsOf = (rows: readonly ModelRow[], section: string) =>
    rows.map(shown => printedRow(shown, section, textOf));
  return {
    year: model.year,
    periodEnd: model.periodEnd,
    priorPeriodEnd: model.priorPeriodEnd,
    company: model.company,
    hasComparatives: model.hasComparatives,
    titles: model.titles,
    contents: model.contents,
    balanceSheet: rowsOf(model.balanceSheet.rows, 'balanceSheet'),
    profitAndLoss: rowsOf(model.profitAndLoss.rows, 'profitAndLoss'),
    retainedEarnings: model.retainedEarnings && {
      title: model.retainedEarnings.title,
      rows: rowsOf(model.retainedEarnings.rows, 'retainedEarnings'),
    },
    notes: model.notes.map(note => ({
      ...note,
      blocks: note.blocks.map((noteBlock, index) =>
        noteBlock.type === 'breakdown'
          ? {
              type: noteBlock.type,
              rows: rowsOf(noteBlock.rows, `note/${note.key}/${index}`),
              total: printedRow(noteBlock.total, `note/${note.key}/${index}/total`, textOf),
            }
          : noteBlock,
      ),
    })),
    auditorReport: model.auditorReport,
    approval: model.approval,
    footnotes: model.footnotes,
    integralNotesLine: model.integralNotesLine,
  };
}

/** The id of a year's document: the draft and the final copy are two documents. */
export function statementsId(ownerId: string, year: number, status: 'DRAFT' | 'FINAL'): string {
  return status === 'FINAL' ? `${ownerId}:${year}:final` : `${ownerId}:${year}`;
}

/**
 * What changed in a year's row between reading it, to compute the document, and locking it, to
 * store the document: the settings the document was computed from, or the final copy, which
 * another request stored meanwhile. Null when the row is as it was read.
 */
export function finalizeConflict(
  read: { settings: unknown; finalized_at: Date | null },
  locked: { settings: unknown; finalized_at: Date | null },
): 'settings' | 'finalized' | null {
  if (!isDeepStrictEqual(locked.settings, read.settings)) {
    return 'settings';
  }
  return (locked.finalized_at?.getTime() ?? null) === (read.finalized_at?.getTime() ?? null)
    ? null
    : 'finalized';
}

/**
 * Whether the whole shekels of a figure can be the rounding of its amount: under a shekel away, or
 * under two for the retained earnings, which may carry a shekel (`isCarriedRoundingOf`).
 */
const isRoundingOf = (figure: Figure): boolean => Math.abs(figure.shown - figure.exact) < 2;

/**
 * Whether the document as computed now says something else than the copy that was finalized: a
 * row, a label, a figure, a note, the contents, the auditor's report, the approval or a footnote.
 *
 * A figure that only prints the other whole shekel beside the same amount is not a change. The
 * whole shekels of a document are decided by the rounding of the version that computed it
 * (`statements-rounding.helper.ts`), so a copy that was finalized by a version that rounded each
 * figure on its own can print 1,350 where the same books now print 1,351. Nothing in the books or
 * the settings changed there, and finalizing again is not asked for.
 */
export function differsFromFinal(live: StatementsModel, final: StatementsModel): boolean {
  const printedThen = new Map<string, Figure>();
  const then = printedContentOf(final, (slot, figure) => {
    printedThen.set(slot, figure);
    return figure.text;
  });
  const now = printedContentOf(live, (slot, figure) => {
    const figureThen = printedThen.get(slot);
    return figureThen &&
      figureThen.exact === figure.exact &&
      isRoundingOf(figureThen) &&
      isRoundingOf(figure)
      ? figureThen.text
      : figure.text;
  });
  return !isDeepStrictEqual(now, then);
}

/**
 * The figure the document printed for each row in its own year, by the row's key: the rows of the
 * two statements, of the retained earnings movement and of the note breakdowns. This is what the
 * next year prints as its prior year.
 */
export function printedCurrentFigures(model: StatementsModel): Map<string, Figure> {
  return new Map([...printedCurrentRows(model)].map(([key, { figure }]) => [key, figure]));
}

/** The same, with the label each row had in the document. */
export function printedCurrentRows(
  model: StatementsModel,
): Map<string, { label: string; figure: Figure }> {
  const figures = new Map<string, { label: string; figure: Figure }>();
  const add = (shown: ModelRow) => {
    // An item is also the total of its breakdown, with the same figure: the first one counts.
    if (shown.current && !figures.has(shown.key)) {
      figures.set(shown.key, { label: shown.label, figure: shown.current });
    }
  };
  model.balanceSheet.rows.forEach(add);
  model.profitAndLoss.rows.forEach(add);
  model.retainedEarnings?.rows.forEach(add);
  for (const note of model.notes) {
    for (const noteBlock of note.blocks) {
      if (noteBlock.type === 'breakdown') {
        noteBlock.rows.forEach(add);
        add(noteBlock.total);
      }
    }
  }
  return figures;
}
