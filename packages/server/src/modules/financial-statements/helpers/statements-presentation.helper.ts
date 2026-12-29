import { printedCurrentFigures } from './final-model.helper.js';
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
  carryingKeys,
  isCarriedRoundingOf,
  isRoundingOf,
  roundColumn,
} from './statements-rounding.helper.js';
import {
  agorotOf,
  figureOf,
  fillVariables,
  paragraphsOf,
  shownText,
  textVariables,
  wholeAgorot,
  wholeShekels,
  type ZeroText,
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
  /** a typed table with a header and no rows, which is left out of the document */
  hasEmptyTable: boolean;
};

/** Where the prior-year figure of a row comes from (`spec.md`, "Prior year"). */
export type PriorFigureSource = 'override' | 'final' | 'books' | 'terms';

/** The prior-year figure of a row that prints, and what the books give for it. */
export type PrintedPrior = {
  key: string;
  /** the row's label in the statement or the movement */
  label: string;
  source: PriorFigureSource;
  figure: Figure;
  /** the row's amount at the prior year in the books, in agorot, unrounded */
  books: number;
  /** the remark of the override, when the figure is one and has a remark; empty otherwise */
  remark: string;
};

/** A column of the document as it prints: whole shekels, positive on each row's own side. */
export type PrintedColumn = {
  year: number;
  /** the figure a row or note row of a statement shows; null when the statement has no figures */
  shown: (statement: StatementKey, key: string) => number | null;
  /**
   * The retained earnings movement as printed; the dividend is negative, a deduction, however the
   * settings print its sign. Null without a movement.
   */
  roll: { opening: number; profit: number; dividend: number; closing: number } | null;
};

export type StatementsPresentation = Pick<
  StatementsModel,
  | 'company'
  | 'hasComparatives'
  | 'priorSource'
  | 'balanceSheet'
  | 'profitAndLoss'
  | 'retainedEarnings'
  | 'notes'
  | 'auditorReport'
  | 'footnotes'
> & {
  /**
   * The years whose books the document prints: the year, and the prior year when its column is
   * computed from the books. A prior year that was finalized is not checked again here.
   */
  columns: YearColumn[];
  /** the columns as they print: the year, then the prior year when it is shown */
  printedColumns: PrintedColumn[];
  /**
   * What the prior year's retained earnings closed with in print, when the year opens at the same
   * amount and prints it a shekel away, because the printed figures could not add up otherwise;
   * null when the opening balance was not moved.
   */
  openingMovedFrom: number | null;
  /** the prior-year figure of every row that prints one, once per key */
  priorRows: PrintedPrior[];
  /**
   * Whether the prior column that prints is not simply the books: it holds figures of the
   * finalized statements, or overrides. Such a column is not known to add up.
   */
  priorIsPresented: boolean;
  /**
   * The prior-year figure of a row or note row of a statement, printed or not; null when the
   * prior year is not shown or the statement has no figures.
   */
  priorFigure: (statement: StatementKey, key: string) => Figure | null;
  /** the keys of every row the document prints, in the statements, the movement and the notes */
  printedKeys: ReadonlySet<string>;
  /** the keys of the rows and note rows of each statement that print */
  printed: Record<StatementKey, ReadonlySet<string>>;
  /** the notes that print, as the settings have them, in order */
  printedNotes: StatementNote[];
  textFindings: TextFinding[];
};

const amountsOf = (column: YearColumn | null, statement: StatementKey): StatementAmounts | null =>
  column ? column[statement] : null;

/** A figure as it prints where zero is written as `zero`. */
const withZero = (figure: Figure, zero: ZeroText): Figure =>
  figure.shown === 0 && figure.text !== zero ? { ...figure, text: zero } : figure;

/** A figure on the other side: what was printed in brackets as a plain figure, and back. */
const negated = (figure: Figure): Figure => {
  const exact = figure.exact === 0 ? 0 : -figure.exact;
  const shown = figure.shown === 0 ? 0 : -figure.shown;
  return { exact, shown, text: shown === 0 ? figure.text : shownText(shown) };
};

const isSum = (row: StatementRow): row is StatementSumRow =>
  row.kind === 'subtotal' || row.kind === 'total';

const printsOnlyWithSeveralRows = (row: StatementSumRow): boolean =>
  row.kind === 'subtotal' && row.onlyWithSeveralRows === true;

/**
 * The rows of a statement that print. An item or note row prints when it shows a figure in a year
 * that prints (or is marked `alwaysShow`); a subtotal when a row it adds up prints, or it shows a
 * figure itself, and one marked `onlyWithSeveralRows` when more than one row it adds up prints; a
 * total always; a heading when an item prints under it, before the next heading
 * or sum. A statement with no template has no figures, and prints every row.
 */
function printedRows(
  rows: readonly StatementRow[],
  /** null when the statement has no template */
  current: StatementAmounts | null,
  /** whether the row shows a figure in a year that prints */
  showsFigure: (key: string) => boolean,
): Set<string> {
  const printed = new Set<string>();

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
    const termPrints = (term: { key: string }): boolean => {
      const termRow = byKey.get(term.key);
      return !!termRow && (isSum(termRow) ? sumPrints(termRow) : printed.has(termRow.key));
    };
    const prints = printsOnlyWithSeveralRows(row)
      ? row.terms.filter(termPrints).length > 1
      : row.kind === 'total' || !current || showsFigure(row.key) || row.terms.some(termPrints);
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

/**
 * The figure a finalized year closed its retained earnings with in print: the item of its balance
 * sheet or, when that was left out because it printed nothing, the closing balance of its movement.
 */
function closedInPrint(final: StatementsModel, balanceSheetKey: string): Figure | undefined {
  const figures = printedCurrentFigures(final);
  return figures.get(balanceSheetKey) ?? figures.get(RETAINED_EARNINGS_ROW_KEYS.closing);
}

export function presentStatements(computation: StatementsComputation): StatementsPresentation {
  const { input, current } = computation;
  const { settings, year } = input;
  const { statements, retainedEarnings } = settings;

  // The prior year prints when it was finalized here, or when its books have a figure.
  const priorFinal = settings.comparatives === 'auto' ? computation.priorFinal : null;
  const hasComparatives =
    settings.comparatives === 'auto' && (priorFinal !== null || computation.priorHasFigures);
  const printedThen = priorFinal ? printedCurrentFigures(priorFinal) : new Map<string, Figure>();

  /**
   * The prior-year figure of a row: the override of the settings, else what the finalized
   * statements of the prior year printed for the same key, else the books.
   */
  // The prior column, when it comes from the books, is rounded as the year's own column is, with
  // the overrides as they were typed. A prior year that was finalized prints what it printed then.
  const overridesShown = new Map<string, number>();
  if (hasComparatives) {
    for (const [key, override] of Object.entries(settings.priorOverrides)) {
      const typed = wholeShekels(override.amount * 100);
      // the dividend is rounded as the amount that was distributed, whichever way it prints
      overridesShown.set(
        key,
        key === RETAINED_EARNINGS_ROW_KEYS.dividend ? Math.abs(typed) : typed,
      );
    }
  }
  const priorRounded = computation.priorFinal
    ? null
    : roundColumn(settings, computation.prior, { fixed: overridesShown }).shown;
  // Asked of a finalized prior year only for a row it did not print. An amount under a shekel was
  // left out there because it rounded to nothing, beside the figures it was rounded with. The
  // retained earnings, and the equity that counts them, may have carried a shekel more to nothing.
  const carrying = carryingKeys(settings);
  const priorShown = (key: string, books: number): number =>
    priorRounded?.get(key) ??
    (computation.priorFinal && Math.abs(books) < (carrying.has(key) ? 200 : 100)
      ? 0
      : wholeShekels(books));

  const priorOf = (
    key: string,
    books: number,
    /** the whole shekels the figure prints when it comes from the books */
    booksShown: number,
    /** what a figure the finalized statements printed is here, when they printed it otherwise */
    asPrintedHere: (figureThen: Figure) => Figure = figureThen => figureThen,
    /** the amount an override prints, in shekels, when the row does not print it as typed */
    asOverridden: (amount: number) => number = amount => amount,
  ): { figure: Figure; source: PriorFigureSource; remark: string } | null => {
    if (!hasComparatives) {
      return null;
    }
    const override = Object.hasOwn(settings.priorOverrides, key)
      ? settings.priorOverrides[key]
      : undefined;
    if (override) {
      return {
        // rounded once, from the amount as it was typed
        figure: figureOf(asOverridden(override.amount) * 100),
        source: 'override',
        remark: override.remark?.trim() ?? '',
      };
    }
    const figureThen = printedThen.get(key);
    if (figureThen) {
      return { figure: { ...asPrintedHere(figureThen) }, source: 'final', remark: '' };
    }
    return { figure: figureOf(books, '-', booksShown), source: 'books', remark: '' };
  };
  const booksPrior = (statement: StatementKey, key: string): number =>
    amountsOf(computation.prior, statement)?.amounts.get(key) ?? 0;
  /**
   * The prior-year figure of a row of a statement. A statement with no template has no figures, in
   * either year.
   *
   * A subtotal that prints only over several rows may have been left out of the finalized
   * statements, or stand unseen under a row that is overridden: it then adds up the prior figures
   * of its rows as they print, not the books.
   */
  const statementPrior = (
    statement: StatementKey,
    key: string,
    /** the subtotals being added up: validation refuses one that adds itself up */
    within: readonly string[] = [],
  ): ReturnType<typeof priorOf> => {
    if (!amountsOf(current, statement)) {
      return null;
    }
    const books = booksPrior(statement, key);
    const prior = priorOf(key, books, priorShown(key, books));
    const row = statements[statement].find(candidate => candidate.key === key);
    if (
      prior?.source !== 'books' ||
      !row ||
      !isSum(row) ||
      !printsOnlyWithSeveralRows(row) ||
      within.includes(key)
    ) {
      return prior;
    }
    let exact = 0;
    let shown = 0;
    let onlyBooks = true;
    for (const term of row.terms) {
      const termPrior = statementPrior(statement, term.key, [...within, key]);
      if (termPrior) {
        exact += term.sign * agorotOf(termPrior.figure.exact);
        shown += term.sign * termPrior.figure.shown;
        onlyBooks &&= termPrior.source === 'books';
      }
    }
    return onlyBooks ? prior : { figure: figureOf(exact, '-', shown), source: 'terms', remark: '' };
  };

  // The retained earnings open the year at the figure the prior year closed with in print: the
  // one its column shows here, or the one its own statements printed. A figure the opening
  // balance of the books cannot round to is not taken: the checks name that difference. The
  // closing balance may have carried a shekel (`roundColumn`), so where the amount is the same
  // one, the figure may be a shekel further off.
  let openedAt: number | undefined;
  const openingExact = current.roll?.opening ?? null;
  if (retainedEarnings && openingExact !== null) {
    const { balanceSheetKey } = retainedEarnings;
    const closed = hasComparatives
      ? statementPrior('balanceSheet', balanceSheetKey)?.figure
      : computation.priorFinal
        ? closedInPrint(computation.priorFinal, balanceSheetKey)
        : figureOf(openingExact, '-', priorShown(balanceSheetKey, openingExact));
    if (
      closed &&
      (isRoundingOf(closed.shown, openingExact) ||
        (agorotOf(closed.exact) === wholeAgorot(openingExact) &&
          isCarriedRoundingOf(closed.shown, openingExact)))
    ) {
      openedAt = closed.shown;
    }
  }
  const { shown: currentRounded, openingMoved } = roundColumn(settings, current, { openedAt });
  const currentShown = (key: string, amount: number): number =>
    currentRounded.get(key) ?? wholeShekels(amount);

  const priorRows = new Map<string, PrintedPrior>();
  const printedPrior = (
    key: string,
    label: string,
    books: number,
    prior: ReturnType<typeof priorOf>,
  ): Figure | null => {
    if (!prior) {
      return null;
    }
    if (!priorRows.has(key)) {
      priorRows.set(key, { key, label, books, ...prior });
    }
    return prior.figure;
  };

  const printed = {} as Record<StatementKey, Set<string>>;
  for (const statement of STATEMENT_KEYS) {
    const amounts = amountsOf(current, statement);
    printed[statement] = printedRows(
      statements[statement],
      amounts,
      key =>
        currentShown(key, amounts?.amounts.get(key) ?? 0) !== 0 ||
        (statementPrior(statement, key)?.figure.shown ?? 0) !== 0,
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

  /** How zero prints beside a figure, in the statements and in the notes. */
  const zeroText = {
    statements: settings.zeroText?.statements ?? '-',
    notes: settings.zeroText?.notes ?? '-',
  } as const;
  const figure = (amounts: StatementAmounts | null, key: string, zero: ZeroText): Figure | null =>
    amounts
      ? figureOf(
          amounts.amounts.get(key) ?? 0,
          zero,
          currentShown(key, amounts.amounts.get(key) ?? 0),
        )
      : null;
  const zeroed = (shown: Figure | null, zero: ZeroText): Figure | null =>
    shown && withZero(shown, zero);

  const figureRow = (
    statement: StatementKey,
    row: {
      key: string;
      label: string;
      labelWhenNegative?: string;
      noteKey?: string;
    },
    kind: ModelRow['kind'],
    zero: ZeroText = zeroText.statements,
  ): ModelRow => {
    const currentFigure = figure(amountsOf(current, statement), row.key, zero);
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
      prior: zeroed(
        printedPrior(
          row.key,
          row.label,
          booksPrior(statement, row.key),
          statementPrior(statement, row.key),
        ),
        zero,
      ),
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
  // Before the notes, so that a row is known by its label in the statement, not in a breakdown.
  const balanceSheet = { rows: statementRows('balanceSheet') };
  const profitAndLoss = { rows: statementRows('profitAndLoss') };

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
    const finding: TextFinding = {
      noteTitle,
      unresolved: [],
      hasEmptyText: false,
      hasEmptyTable: false,
    };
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
      emptyTable: () => {
        finding.hasEmptyTable = true;
      },
      done: () => {
        if (finding.unresolved.length > 0 || finding.hasEmptyText || finding.hasEmptyTable) {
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
        // A header with no rows under it is not a table yet: left out, and the checks say so.
        if (block.rows.length === 0) {
          text.emptyTable();
          return [];
        }
        return [
          {
            type: 'table',
            columns: block.columns.map(text.fill),
            rows: block.rows.map(cells => cells.map(text.fill)),
            totalRow: block.totalRow ?? false,
            headerGroups: (block.headerGroups ?? []).map(group => ({
              label: text.fill(group.label),
              span: group.span,
            })),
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
            .map(noteRow => figureRow(statement, noteRow, 'noteRow', zeroText.notes)),
          total: figureRow(
            statement,
            { key: row.key, label: STATEMENTS_CAPTIONS.total },
            'total',
            zeroText.notes,
          ),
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
      signatureLine: settings.auditorReport.signatureLine ?? false,
    };
    text.done();
  }

  let retainedEarningsModel: StatementsModel['retainedEarnings'] = null;
  if (retainedEarnings) {
    const { labels } = retainedEarnings;
    const dividendInBrackets = retainedEarnings.dividendInBrackets ?? true;
    const rollRow = (
      key: string,
      kind: ModelRow['kind'],
      label: string,
      amountOf: (column: YearColumn) => number | null,
      asPrintedHere?: (figureThen: Figure) => Figure,
      asOverridden?: (amount: number) => number,
      /** the figure the row prints for the whole shekels its amount was rounded to */
      asShownHere: (rounded: number) => number = rounded => rounded,
    ): ModelRow => {
      const amount = amountOf(current);
      const books = amountOf(computation.prior) ?? 0;
      const shownOf = (rounded: number | undefined, exact: number): number =>
        rounded === undefined ? wholeShekels(exact) : asShownHere(rounded);
      return {
        key,
        kind,
        label,
        noteNumber: null,
        current:
          amount === null
            ? null
            : figureOf(amount, zeroText.statements, shownOf(currentRounded.get(key), amount)),
        // A movement with no figures this year has none in the prior year either.
        prior:
          amount === null
            ? null
            : zeroed(
                printedPrior(
                  key,
                  label,
                  books,
                  priorOf(
                    key,
                    books,
                    priorRounded ? shownOf(priorRounded.get(key), books) : priorShown(key, books),
                    asPrintedHere,
                    asOverridden,
                  ),
                ),
                zeroText.statements,
              ),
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
    // A deduction: the amount that was distributed prints in brackets, or, when the settings say
    // so, as a plain figure under a label that says it is deducted.
    const printedInBracketsThen = priorFinal?.retainedEarnings?.dividendInBrackets ?? true;
    const dividend = rollRow(
      RETAINED_EARNINGS_ROW_KEYS.dividend,
      'item',
      labels.dividend,
      column => {
        const distributed = column.roll?.dividend ?? null;
        return distributed === null || distributed === 0 || !dividendInBrackets
          ? distributed
          : -distributed;
      },
      // The finalized statements may have printed the dividend the other way.
      figureThen =>
        printedInBracketsThen === dividendInBrackets ? figureThen : negated(figureThen),
      // An override is the amount that was distributed, and prints as the computed dividend
      // does: in brackets, or plain. Validation refuses a negative one; one stored before that
      // rule was typed with the sign it printed with, and is read as the amount.
      amount => (amount === 0 ? 0 : dividendInBrackets ? -Math.abs(amount) : Math.abs(amount)),
      rounded => (rounded === 0 || !dividendInBrackets ? rounded : -rounded),
    );
    // Left out when nothing was distributed in a year that prints, as an item that is zero is.
    const dividendPrints =
      dividend.current === null ||
      [dividend.current, dividend.prior].some(shown => shown !== null && shown.shown !== 0);
    if (!dividendPrints) {
      priorRows.delete(dividend.key);
    }
    retainedEarningsModel = {
      title: retainedEarnings.title,
      dividendInBrackets,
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

  // The rows in the order they print: the footnotes of the overrides that have a remark are
  // numbered in it. An override with no remark is the figure as it was filed, and prints as any
  // other figure.
  const rowsInPrintOrder: ModelRow[] = [
    ...balanceSheet.rows,
    ...profitAndLoss.rows,
    ...(retainedEarningsModel?.rows ?? []),
    ...notes.flatMap(note =>
      note.blocks.flatMap(block =>
        block.type === 'breakdown' ? [...block.rows, block.total] : [],
      ),
    ),
  ];
  const markers = new Map<string, string>();
  const footnotes: StatementsModel['footnotes'] = [];
  for (const row of rowsInPrintOrder) {
    const prior = priorRows.get(row.key);
    if (!row.prior || prior?.source !== 'override' || !prior.remark) {
      continue;
    }
    let marker = markers.get(row.key);
    if (marker === undefined) {
      marker = String(markers.size + 1);
      markers.set(row.key, marker);
      footnotes.push({ marker, text: prior.remark });
    }
    row.footnote = marker;
  }

  // As a deduction, whichever way its sign prints.
  const dividendSign = (retainedEarnings?.dividendInBrackets ?? true) ? 1 : -1;
  const shownOf = (rows: readonly ModelRow[], column: 'current' | 'prior') => {
    const shown = (key: string): number | null =>
      rows.find(row => row.key === key)?.[column]?.shown ?? null;
    const opening = shown(RETAINED_EARNINGS_ROW_KEYS.opening);
    const profit = shown(RETAINED_EARNINGS_ROW_KEYS.profit);
    const closing = shown(RETAINED_EARNINGS_ROW_KEYS.closing);
    return opening === null || profit === null || closing === null
      ? null
      : {
          opening,
          profit,
          // the dividend row is left out when no year that prints has one
          dividend: dividendSign * (shown(RETAINED_EARNINGS_ROW_KEYS.dividend) ?? 0) || 0,
          closing,
        };
  };
  const movementRows = retainedEarningsModel?.rows ?? [];
  const printedColumns: PrintedColumn[] = [
    {
      year,
      shown: (statement, key) => {
        const amounts = amountsOf(current, statement);
        return amounts ? currentShown(key, amounts.amounts.get(key) ?? 0) : null;
      },
      roll: shownOf(movementRows, 'current'),
    },
    ...(hasComparatives
      ? [
          {
            year: year - 1,
            shown: (statement: StatementKey, key: string) =>
              statementPrior(statement, key)?.figure.shown ?? null,
            roll: shownOf(movementRows, 'prior'),
          },
        ]
      : []),
  ];

  return {
    company,
    hasComparatives,
    priorSource: hasComparatives ? (priorFinal ? 'finalized' : 'books') : 'none',
    // The books of a prior year that was finalized were checked when it was.
    columns: hasComparatives && !priorFinal ? [current, computation.prior] : [current],
    printedColumns,
    openingMovedFrom: openingMoved ? (openedAt ?? null) : null,
    priorRows: [...priorRows.values()],
    priorIsPresented:
      hasComparatives &&
      (priorFinal !== null || [...priorRows.values()].some(row => row.source === 'override')),
    priorFigure: (statement, key) => statementPrior(statement, key)?.figure ?? null,
    printedKeys: new Set(rowsInPrintOrder.map(row => row.key)),
    printed,
    printedNotes,
    textFindings,
    balanceSheet,
    profitAndLoss,
    retainedEarnings: retainedEarningsModel,
    notes,
    auditorReport,
    footnotes,
  };
}
