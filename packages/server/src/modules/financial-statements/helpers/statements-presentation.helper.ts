import {
  STATEMENT_KEYS,
  type StatementItemRow,
  type StatementKey,
  type StatementNote,
  type StatementRow,
  type StatementSumRow,
} from './settings.helper.js';
import type { StatementAmounts } from './statements-amounts.helper.js';
import type { StatementsComputation, YearColumn } from './statements-computation.helper.js';
import {
  RETAINED_EARNINGS_ROW_KEYS,
  STATEMENTS_CAPTIONS,
  type Figure,
  type ModelBlock,
  type ModelNote,
  type ModelRow,
  type StatementsModel,
} from './statements-model.helper.js';
import {
  figureOf,
  fillVariables,
  paragraphsOf,
  textVariables,
  wholeShekels,
} from './statements-text.helper.js';

/**
 * The statements as they print (`docs/financial-statements/spec.md`, "Presentation"): which rows
 * and notes are left out, the labels, the note numbers, the rounded figures and the texts.
 */

/** A text of the document that is not ready to print. */
export type TextFinding = {
  /** the title of the note the text is in; null for the auditor's report */
  noteTitle: string | null;
  /** the variables that have no value, as they were written: `{{approvalDate}}` */
  unresolved: string[];
  /** a text block with nothing in it */
  hasEmptyText: boolean;
};

export type StatementsPresentation = Pick<
  StatementsModel,
  | 'company'
  | 'hasComparatives'
  | 'balanceSheet'
  | 'profitAndLoss'
  | 'retainedEarnings'
  | 'notes'
  | 'auditorReport'
> & {
  /** the years that print: the year, then the prior year when it is shown */
  columns: YearColumn[];
  /** the keys of the rows and note rows of each statement that print */
  printed: Record<StatementKey, ReadonlySet<string>>;
  /** the notes that print, as the settings have them, in order */
  printedNotes: StatementNote[];
  textFindings: TextFinding[];
};

const amountsOf = (column: YearColumn | null, statement: StatementKey): StatementAmounts | null =>
  column ? column[statement] : null;

const isSum = (row: StatementRow): row is StatementSumRow =>
  row.kind === 'subtotal' || row.kind === 'total';

/**
 * The rows of a statement that print. An item or note row prints when it shows a figure in a year
 * that prints (or is marked `alwaysShow`); a subtotal when a row it adds up prints, or it shows a
 * figure itself; a total always; a heading when an item prints under it, before the next heading
 * or sum. A statement with no template has no figures, and prints every row.
 */
function printedRows(
  rows: readonly StatementRow[],
  current: StatementAmounts | null,
  prior: StatementAmounts | null,
): Set<string> {
  const printed = new Set<string>();
  const showsFigure = (key: string): boolean =>
    [current, prior].some(
      amounts => amounts !== null && wholeShekels(amounts.amounts.get(key) ?? 0) !== 0,
    );

  for (const row of rows) {
    if (row.kind !== 'item') {
      continue;
    }
    if (!current || row.alwaysShow || showsFigure(row.key)) {
      printed.add(row.key);
    }
    for (const noteRow of row.noteRows ?? []) {
      if (!current || showsFigure(noteRow.key)) {
        printed.add(noteRow.key);
      }
    }
  }

  const byKey = new Map(rows.map(row => [row.key, row]));
  const deciding = new Set<string>();
  const sumPrints = (row: StatementSumRow): boolean => {
    if (printed.has(row.key)) {
      return true;
    }
    if (deciding.has(row.key)) {
      return false;
    }
    deciding.add(row.key);
    const prints =
      row.kind === 'total' ||
      !current ||
      showsFigure(row.key) ||
      row.terms.some(term => {
        const termRow = byKey.get(term.key);
        return !!termRow && (isSum(termRow) ? sumPrints(termRow) : printed.has(termRow.key));
      });
    deciding.delete(row.key);
    if (prints) {
      printed.add(row.key);
    }
    return prints;
  };
  rows.filter(isSum).forEach(sumPrints);

  rows.forEach((row, index) => {
    if (row.kind !== 'heading') {
      return;
    }
    for (const next of rows.slice(index + 1)) {
      if (next.kind !== 'item') {
        break;
      }
      if (printed.has(next.key)) {
        printed.add(row.key);
        break;
      }
    }
  });
  return printed;
}

export function presentStatements(computation: StatementsComputation): StatementsPresentation {
  const { input, current } = computation;
  const { settings, year } = input;
  const { statements, retainedEarnings } = settings;

  const hasComparatives = settings.comparatives === 'auto' && computation.priorHasFigures;
  const prior = hasComparatives ? computation.prior : null;

  const printed = {} as Record<StatementKey, Set<string>>;
  for (const statement of STATEMENT_KEYS) {
    printed[statement] = printedRows(
      statements[statement],
      amountsOf(current, statement),
      amountsOf(prior, statement),
    );
  }

  const items = new Map<string, { statement: StatementKey; row: StatementItemRow }>();
  for (const statement of STATEMENT_KEYS) {
    for (const row of statements[statement]) {
      if (row.kind === 'item') {
        items.set(row.key, { statement, row });
      }
    }
  }
  const itemPrints = (itemKey: string): boolean => {
    const item = items.get(itemKey);
    return !!item && printed[item.statement].has(itemKey);
  };

  // A note that only breaks down items that are left out is left out with them.
  const printedNotes = settings.notes.filter(
    note =>
      note.blocks.length === 0 ||
      note.blocks.some(block => block.type !== 'breakdown' || itemPrints(block.itemKey)),
  );
  const noteNumbers = new Map(printedNotes.map((note, index) => [note.key, index + 1]));

  const figure = (amounts: StatementAmounts | null, key: string): Figure | null =>
    amounts ? figureOf(amounts.amounts.get(key) ?? 0) : null;

  const figureRow = (
    statement: StatementKey,
    row: {
      key: string;
      label: string;
      labelWhenNegative?: string;
      noteKey?: string;
    },
    kind: ModelRow['kind'],
  ): ModelRow => {
    const currentFigure = figure(amountsOf(current, statement), row.key);
    return {
      key: row.key,
      kind,
      // The current year decides the label: a loss this year is "loss" whatever last year was.
      label:
        row.labelWhenNegative && currentFigure && currentFigure.shown < 0
          ? row.labelWhenNegative
          : row.label,
      noteNumber: (row.noteKey === undefined ? undefined : noteNumbers.get(row.noteKey)) ?? null,
      current: currentFigure,
      prior: figure(amountsOf(prior, statement), row.key),
      footnote: null,
    };
  };

  const statementRows = (statement: StatementKey): ModelRow[] =>
    statements[statement]
      .filter(row => printed[statement].has(row.key))
      .map(row =>
        row.kind === 'heading'
          ? {
              key: row.key,
              kind: 'heading',
              label: row.label,
              noteNumber: null,
              current: null,
              prior: null,
              footnote: null,
            }
          : figureRow(statement, row, row.kind),
      );

  const company = {
    name: settings.company.nameOverride?.trim() || input.company.name,
    registrationNumber: input.company.registrationNumber,
  };
  const variables = textVariables({
    company: company.name,
    year,
    approvalDate: settings.approval.date,
  });
  const textFindings: TextFinding[] = [];
  /** Fills the variables of the texts of one note (or of the auditor's report). */
  const filler = (noteTitle: string | null) => {
    const finding: TextFinding = { noteTitle, unresolved: [], hasEmptyText: false };
    return {
      fill: (text: string): string => {
        const filled = fillVariables(text, variables);
        for (const variable of filled.unresolved) {
          if (!finding.unresolved.includes(variable)) {
            finding.unresolved.push(variable);
          }
        }
        return filled.text;
      },
      empty: () => {
        finding.hasEmptyText = true;
      },
      done: () => {
        if (finding.unresolved.length > 0 || finding.hasEmptyText) {
          textFindings.push(finding);
        }
      },
    };
  };

  const notes: ModelNote[] = printedNotes.map(note => {
    const text = filler(note.title);
    const blocks = note.blocks.flatMap((block): ModelBlock[] => {
      if (block.type === 'text') {
        const paragraphs = paragraphsOf(text.fill(block.body));
        if (paragraphs.length === 0) {
          text.empty();
        }
        return [{ type: 'text', paragraphs }];
      }
      if (block.type === 'table') {
        return [
          {
            type: 'table',
            columns: block.columns.map(text.fill),
            rows: block.rows.map(cells => cells.map(text.fill)),
          },
        ];
      }
      const item = items.get(block.itemKey);
      if (!item || !itemPrints(block.itemKey)) {
        return [];
      }
      const { statement, row } = item;
      return [
        {
          type: 'breakdown',
          rows: (row.noteRows ?? [])
            .filter(noteRow => printed[statement].has(noteRow.key))
            .map(noteRow => figureRow(statement, noteRow, 'noteRow')),
          total: figureRow(statement, { key: row.key, label: STATEMENTS_CAPTIONS.total }, 'total'),
        },
      ];
    });
    text.done();
    return { key: note.key, number: noteNumbers.get(note.key)!, title: note.title, blocks };
  });

  let auditorReport: StatementsModel['auditorReport'] = null;
  if (settings.auditorReport.body.trim()) {
    const text = filler(null);
    auditorReport = {
      title: settings.auditorReport.title.trim() || STATEMENTS_CAPTIONS.auditorReport,
      paragraphs: paragraphsOf(text.fill(settings.auditorReport.body)),
      signerName: settings.auditorReport.signerName,
      signerTitle: settings.auditorReport.signerTitle,
      date: settings.auditorReport.date,
    };
    text.done();
  }

  let retainedEarningsModel: StatementsModel['retainedEarnings'] = null;
  if (retainedEarnings) {
    const { labels } = retainedEarnings;
    const rollRow = (
      key: string,
      kind: ModelRow['kind'],
      label: string,
      amountOf: (column: YearColumn) => number | null,
    ): ModelRow => {
      const figureIn = (column: YearColumn | null): Figure | null => {
        const amount = column ? amountOf(column) : null;
        return amount === null ? null : figureOf(amount);
      };
      return {
        key,
        kind,
        label,
        noteNumber: null,
        current: figureIn(current),
        prior: figureIn(prior),
        footnote: null,
      };
    };
    const profit = rollRow(
      RETAINED_EARNINGS_ROW_KEYS.profit,
      'item',
      labels.profit,
      column => column.roll?.profit ?? null,
    );
    if (profit.current && profit.current.shown < 0) {
      profit.label = labels.loss;
    }
    // A deduction: the amount that was distributed prints in brackets.
    const dividend = rollRow(
      RETAINED_EARNINGS_ROW_KEYS.dividend,
      'item',
      labels.dividend,
      column => {
        const distributed = column.roll?.dividend ?? null;
        return distributed === null || distributed === 0 ? distributed : -distributed;
      },
    );
    // Left out when nothing was distributed in a year that prints, as an item that is zero is.
    const dividendPrints =
      dividend.current === null ||
      [dividend.current, dividend.prior].some(shown => shown !== null && shown.shown !== 0);
    retainedEarningsModel = {
      title: retainedEarnings.title,
      rows: [
        rollRow(
          RETAINED_EARNINGS_ROW_KEYS.opening,
          'item',
          labels.opening,
          column => column.roll?.opening ?? null,
        ),
        profit,
        ...(dividendPrints ? [dividend] : []),
        rollRow(
          RETAINED_EARNINGS_ROW_KEYS.closing,
          'total',
          labels.closing,
          column => column.roll?.closing ?? null,
        ),
      ],
    };
  }

  return {
    company,
    hasComparatives,
    columns: prior ? [current, prior] : [current],
    printed,
    printedNotes,
    textFindings,
    balanceSheet: { rows: statementRows('balanceSheet') },
    profitAndLoss: { rows: statementRows('profitAndLoss') },
    retainedEarnings: retainedEarningsModel,
    notes,
    auditorReport,
  };
}
