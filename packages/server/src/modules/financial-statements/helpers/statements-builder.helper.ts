import { checkStatements } from './statements-checks.helper.js';
import { computeStatements, type StatementsInput } from './statements-computation.helper.js';
import {
  currencyCaption,
  SECTION_KEYS,
  STATEMENTS_CAPTIONS,
  STATEMENTS_MODEL_VERSION,
  type StatementsModel,
} from './statements-model.helper.js';
import { presentStatements } from './statements-presentation.helper.js';

export type { AccountSums, StatementsInput } from './statements-computation.helper.js';

/**
 * Builds the annual financial statements of a year as a document: the two statements, the
 * retained earnings movement, the notes and the checks (`docs/financial-statements/spec.md`).
 * Pure: everything it needs is in `input`, so the same input always gives the same document.
 *
 * The prior year is computed from the books with this year's templates and settings. The figures
 * a finalized prior year printed, and the overrides of the settings, are not applied here yet.
 */
export function buildStatements(input: StatementsInput): StatementsModel {
  const computation = computeStatements(input);
  const presentation = presentStatements(computation);
  const { settings, year } = input;
  const { hasComparatives, auditorReport, notes } = presentation;

  const titles = {
    document: STATEMENTS_CAPTIONS.document,
    balanceSheet: STATEMENTS_CAPTIONS.balanceSheet,
    profitAndLoss: STATEMENTS_CAPTIONS.profitAndLoss,
    notes: STATEMENTS_CAPTIONS.notes,
    contents: STATEMENTS_CAPTIONS.contents,
    note: STATEMENTS_CAPTIONS.note,
    currency: currencyCaption(input.currency),
  };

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
    priorSource: hasComparatives ? 'books' : 'none',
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
    footnotes: [],
    checks: checkStatements(computation, presentation),
  };
}
