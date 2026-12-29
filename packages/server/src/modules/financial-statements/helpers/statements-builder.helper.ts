import { checkStatements } from './statements-checks.helper.js';
import { computeStatements, type StatementsInput } from './statements-computation.helper.js';
import {
  currencyCaption,
  INTEGRAL_NOTES_LINE,
  SECTION_KEYS,
  STATEMENTS_CAPTIONS,
  STATEMENTS_MODEL_VERSION,
  type StatementsModel,
  type StatementsTitles,
} from './statements-model.helper.js';
import { presentStatements } from './statements-presentation.helper.js';
import { fillWording, variablesOf } from './statements-wording.helper.js';

export type { AccountSums, StatementsInput } from './statements-computation.helper.js';

/**
 * Builds the annual financial statements of a year as a document: the two statements, the
 * retained earnings movement, the notes and the checks (`docs/financial-statements/spec.md`).
 * Pure: everything it needs is in `input`, so the same input always gives the same document.
 *
 * The prior-year figure of a row is the override of the settings, else the figure the finalized
 * statements of the prior year printed for the same key (`input.priorFinal`), else computed from
 * the books with this year's templates and settings.
 */
export function buildStatements(input: StatementsInput): StatementsModel {
  // Before anything reads a label, so that the document and the checks name a row the same way.
  const settings = fillWording(input.settings, variablesOf(input));
  const computation = computeStatements({ ...input, settings });
  const presentation = presentStatements(computation);
  const { year } = input;
  const { hasComparatives, auditorReport, notes } = presentation;

  // A caption of the settings replaces the document's own; a blank one does not.
  const caption = (key: keyof StatementsTitles, fallback: string): string =>
    settings.titles?.[key]?.trim() || fallback;
  const titles: StatementsTitles = {
    document: caption('document', STATEMENTS_CAPTIONS.document),
    balanceSheet: caption('balanceSheet', STATEMENTS_CAPTIONS.balanceSheet),
    profitAndLoss: caption('profitAndLoss', STATEMENTS_CAPTIONS.profitAndLoss),
    notes: caption('notes', STATEMENTS_CAPTIONS.notes),
    contents: caption('contents', STATEMENTS_CAPTIONS.contents),
    note: caption('note', STATEMENTS_CAPTIONS.note),
    currency: caption('currency', currencyCaption(input.currency)),
  };
  // Nothing to be a part of when no note prints.
  const integralNotesLine =
    notes.length > 0 ? (settings.texts?.integralNotesLine ?? INTEGRAL_NOTES_LINE).trim() : '';

  return {
    version: STATEMENTS_MODEL_VERSION,
    ownerId: input.ownerId,
    year,
    periodEnd: `${year}-12-31`,
    priorPeriodEnd: `${year - 1}-12-31`,
    company: presentation.company,
    templates: {
      balanceSheet: input.templates.balanceSheet?.name ?? null,
      profitAndLoss: input.templates.profitAndLoss?.name ?? null,
    },
    hasComparatives,
    priorSource: presentation.priorSource,
    titles,
    contents: [
      ...(auditorReport ? [{ key: SECTION_KEYS.auditorReport, title: auditorReport.title }] : []),
      { key: SECTION_KEYS.balanceSheet, title: titles.balanceSheet },
      { key: SECTION_KEYS.profitAndLoss, title: titles.profitAndLoss },
      ...(notes.length > 0 ? [{ key: SECTION_KEYS.notes, title: titles.notes }] : []),
    ],
    balanceSheet: presentation.balanceSheet,
    profitAndLoss: presentation.profitAndLoss,
    retainedEarnings: presentation.retainedEarnings,
    notes,
    auditorReport,
    approval: {
      date: settings.approval.date,
      signatories: settings.approval.signatories.map(({ name, title }) => ({ name, title })),
    },
    footnotes: presentation.footnotes,
    integralNotesLine: integralNotesLine || null,
    checks: checkStatements(computation, presentation, input.settings),
  };
}
