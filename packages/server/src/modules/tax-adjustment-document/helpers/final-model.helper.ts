import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  isSameAmount,
  withoutRoundedRows,
} from '../../financial-statements/helpers/final-model.helper.js';
import type { DocumentModel, DocumentRow } from './document-builder.helper.js';

/**
 * The final copy of a year's tax adjustment document: the document as it was computed, stored as
 * JSON. A stored copy outlives the code that wrote it, so it is read through a schema, as the
 * final copy of the financial statements is (`financial-statements/helpers/final-model.helper.ts`):
 * a field a later version adds gets a default here, and a copy this code cannot read is refused
 * instead of being printed half empty.
 */

const figure = z.object({ exact: z.number(), shown: z.number(), text: z.string() });

const storedModel = z.object({
  version: z.literal(1),
  ownerId: z.string(),
  year: z.number().int(),
  periodEnd: z.string(),
  company: z.object({ name: z.string(), registrationNumber: z.string().nullable().default(null) }),
  letter: z.object({
    title: z.string(),
    addressee: z.array(z.string()).default([]),
    paragraphs: z.array(z.string()),
    signerName: z.string(),
    signerTitle: z.string(),
    date: z.string().nullable().default(null),
  }),
  table: z.object({
    title: z.string(),
    subtitle: z.string(),
    currency: z.string(),
    rows: z.array(
      z.object({
        key: z.string(),
        kind: z.enum([
          'opening',
          'heading',
          'item',
          'subtotal',
          'total',
          'split',
          'basket',
          'carried',
        ]),
        label: z.string(),
        figure: figure.nullable().default(null),
      }),
    ),
  }),
  signature: z.object({
    date: z.string().nullable().default(null),
    signatories: z.array(z.object({ name: z.string(), title: z.string() })).default([]),
  }),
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

/** A stored copy as a document; null when it is not one this code can read. */
export function parseStoredModel(raw: unknown): DocumentModel | null {
  const parsed = storedModel.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * What a reader of the printed document sees: the letter, the rows with their captions and their
 * figures as text, and who signs. The checks and the exact amounts are not printed.
 */
export function printedContentOf(model: DocumentModel) {
  return {
    year: model.year,
    periodEnd: model.periodEnd,
    company: model.company,
    letter: model.letter,
    table: {
      ...model.table,
      rows: model.table.rows.map(({ key, kind, label, figure: printed }) => ({
        key,
        kind,
        label,
        figure: printed?.text ?? null,
      })),
    },
    signature: model.signature,
  };
}

/**
 * Whether the document as computed now prints differently from the copy that was finalized.
 *
 * A figure that only prints the other whole shekel beside the same amount is not a change, nor is a
 * row under a shekel that one of the two rounds to nothing and leaves out: the copy was rounded by
 * the version that computed it (the financial statements compare the same way).
 */
export function differsFromFinal(live: DocumentModel, final: DocumentModel): boolean {
  const figuresOf = ({ figure: printed }: DocumentRow) => (printed ? [printed] : []);
  const comparable = (model: DocumentModel, other: DocumentModel): DocumentModel => ({
    ...model,
    table: {
      ...model.table,
      rows: withoutRoundedRows(model.table.rows, other.table.rows, figuresOf),
    },
  });
  const then = comparable(final, live);
  const now = comparable(live, final);
  const figuresThen = new Map(then.table.rows.map(row => [row.key, row.figure]));
  const rows = now.table.rows.map(row => {
    const figureThen = figuresThen.get(row.key);
    return row.figure && figureThen && isSameAmount(row.figure, figureThen)
      ? { ...row, figure: figureThen }
      : row;
  });
  return !isDeepStrictEqual(
    printedContentOf({ ...now, table: { ...now.table, rows } }),
    printedContentOf(then),
  );
}

/** The id of a year's document: the draft and the final copy are two documents. */
export function documentId(ownerId: string, year: number, status: 'DRAFT' | 'FINAL'): string {
  return status === 'FINAL' ? `${ownerId}:${year}:final` : `${ownerId}:${year}`;
}

/**
 * What changed in a year between reading it, to compute the document, and locking it, to store the
 * document: the settings the document was computed from, or the final copy, which another request
 * stored meanwhile. Null when the year is as it was read.
 */
export function finalizeConflict(
  read: { settings: unknown; finalId: string | null },
  locked: { settings: unknown; finalId: string | null },
): 'settings' | 'finalized' | null {
  if (!isDeepStrictEqual(locked.settings, read.settings)) {
    return 'settings';
  }
  return locked.finalId === read.finalId ? null : 'finalized';
}
