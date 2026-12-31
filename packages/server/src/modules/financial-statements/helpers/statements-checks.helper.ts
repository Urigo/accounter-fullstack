import { isProfitLossSortCode } from '../../financial-entities/helpers/business-transactions.helper.js';
import { printedCurrentRows } from './final-model.helper.js';
import {
  isOnlyWithSeveralRows,
  STATEMENT_KEYS,
  type StatementItemRow,
  type StatementKey,
  type StatementRow,
  type StatementsSettings,
  type StatementSumRow,
} from './settings.helper.js';
import { emptyLinks } from './statements-claims.helper.js';
import {
  asCredit,
  type StatementsComputation,
  type YearColumn,
} from './statements-computation.helper.js';
import { RETAINED_EARNINGS_ROW_KEYS, type ModelCheck } from './statements-model.helper.js';
import type { StatementsPresentation } from './statements-presentation.helper.js';
import {
  agorotOf,
  exactText,
  isNothing,
  LEDGER_DIFFERENCE_LIMIT,
  sameAmount,
  wholeAgorot,
  wholeShekels,
  wholeText,
} from './statements-text.helper.js';
import { typedYearsIn, unresolvedInWording } from './statements-wording.helper.js';

/**
 * The checks of a draft (`docs/financial-statements/spec.md`, "Checks"), on the sums as they were
 * added up, before any rounding: two sums are equal when they differ by less than half an agora.
 * Each check is one sentence, with one more sentence per offender that names the account or the
 * row. An amount of an account is shown as the dynamic report shows it: a debit balance is
 * positive.
 */

const NOT_CHECKED_MESSAGE =
  'This could not be checked, because the balance sheet or the profit and loss statement has no dynamic report template.';

const notChecked = (key: string): ModelCheck => ({
  key,
  status: 'FAIL',
  message: NOT_CHECKED_MESSAGE,
  details: [],
});

const quoted = (labels: readonly string[]): string => labels.map(label => `"${label}"`).join(', ');

/** By the account's name, then the year: the current year before the prior one. */
const byName = (
  first: { name: string; year?: number },
  second: { name: string; year?: number },
): number =>
  first.name < second.name
    ? -1
    : first.name > second.name
      ? 1
      : (second.year ?? 0) - (first.year ?? 0);

type Context = { computation: StatementsComputation; presentation: StatementsPresentation };

/** The label of a row or note row of a statement, as the settings have it. */
function labelOf(computation: StatementsComputation, statement: StatementKey, key: string): string {
  const rows = computation.input.settings.statements[statement];
  return (
    rows.find(row => row.key === key)?.label ??
    computation.claimingRows[statement].find(row => row.key === key)?.label ??
    key
  );
}

/**
 * A template node as a person finds it: the name the dynamic report shows, with its Hebrew text,
 * which the statements show, when that is another.
 */
function nodeName(computation: StatementsComputation, statement: StatementKey, id: string): string {
  const node = computation.input.templates[statement]?.nodes.find(
    candidate => String(candidate.id) === id,
  );
  if (!node) {
    return id;
  }
  const hebrew = node.data.hebrewText?.trim();
  return hebrew && hebrew !== node.text ? `${node.text} (${hebrew})` : node.text;
}

function checkLinks({ computation }: Context): ModelCheck {
  const problems: string[] = [];
  // A link that adds nothing is not broken, but the row it was meant to fill prints nothing.
  const emptyLinkWarnings: string[] = [];
  for (const statement of STATEMENT_KEYS) {
    const template = computation.templates[statement];
    const claims = computation.claims[statement];
    if (!template || !claims) {
      problems.push(
        statement === 'balanceSheet'
          ? 'The balance sheet has no dynamic report template.'
          : 'The profit and loss statement has no dynamic report template.',
      );
      continue;
    }
    for (const { rowKey, nodeId } of claims.missingNodes) {
      problems.push(
        `The row "${labelOf(computation, statement, rowKey)}" is linked to the node "${nodeId}", which is not in the template "${template.name}".`,
      );
    }
    const nodes = computation.input.templates[statement]?.nodes ?? [];
    for (const { rowKey, nodeId } of emptyLinks(computation.claimingRows[statement], nodes)) {
      emptyLinkWarnings.push(
        `The row "${labelOf(computation, statement, rowKey)}" is linked to the heading "${nodeName(computation, statement, nodeId)}", which has no accounts under it in the template "${template.name}", so the link adds nothing to the row.`,
      );
    }
    for (const { accountId, rowKeys } of claims.doubleClaims) {
      problems.push(
        `The account "${computation.accountName(accountId)}" is claimed by more than one row: ${quoted(rowKeys.map(rowKey => labelOf(computation, statement, rowKey)))}.`,
      );
    }
  }
  // With no balance sheet template, the template itself is what is missing, and it is said above.
  const balanceSheetTemplate = computation.templates.balanceSheet;
  if (balanceSheetTemplate) {
    for (const nodeId of computation.dividend.missingNodes) {
      problems.push(
        `The dividend of the retained earnings movement is linked to the node "${nodeId}", which is not in the template "${balanceSheetTemplate.name}".`,
      );
    }
  }
  if (problems.length > 0) {
    return {
      key: 'links',
      status: 'FAIL',
      message:
        "Some links between the statements' rows and the dynamic report templates are broken.",
      details: [...problems, ...emptyLinkWarnings],
    };
  }
  return {
    key: 'links',
    status: emptyLinkWarnings.length > 0 ? 'INFO' : 'PASS',
    message:
      emptyLinkWarnings.length > 0
        ? 'Every linked node exists in its template and no account is claimed by two rows, but some rows are linked to a heading that has no accounts under it.'
        : 'Every linked node exists in its template, and no account is claimed by two rows.',
    details: emptyLinkWarnings,
  };
}

function checkAllPlaced({ computation, presentation }: Context): ModelCheck {
  // An account is listed once for each year in which it has a figure.
  type Unplaced = { name: string; year: number; message: string };
  const outsideTemplate: Unplaced[] = [];
  const underNoRow: Unplaced[] = [];
  const movedUnderNoRow: Unplaced[] = [];
  const movedOutsideTemplate: Unplaced[] = [];

  const balanceSheet = computation.templates.balanceSheet;
  if (balanceSheet && computation.claims.balanceSheet) {
    const inTemplate = new Set(balanceSheet.index.accountIds);
    for (const column of presentation.columns) {
      const { year } = column;
      // the year's own claims: the template may place an account elsewhere by its balance
      const claims = column.balanceSheet?.claims ?? computation.claims.balanceSheet;
      for (const [accountId, balance] of column.balances) {
        if (isNothing(balance) || claims.rowOf.has(accountId)) {
          continue;
        }
        const name = computation.accountName(accountId);
        const branch = column.balanceSheet?.movedByTemplate.get(accountId);
        if (branch !== undefined) {
          underNoRow.push({
            name,
            year,
            message: `"${name}" has a balance of ${exactText(-balance)} at the end of ${column.year}, which the balance sheet template shows under "${branch}", and no row is linked to that branch.`,
          });
        } else if (inTemplate.has(accountId)) {
          underNoRow.push({
            name,
            year,
            message: `"${name}" has a balance of ${exactText(-balance)} at the end of ${column.year} and sits in the balance sheet template under no linked row.`,
          });
        } else {
          outsideTemplate.push({
            name,
            year,
            message: `"${name}" has a balance of ${exactText(-balance)} at the end of ${column.year} and is not in the balance sheet template.`,
          });
        }
      }
    }
  }

  const profitAndLoss = computation.templates.profitAndLoss;
  if (profitAndLoss && computation.claims.profitAndLoss) {
    const inTemplate = new Set(profitAndLoss.index.accountIds);
    const { accounts } = computation.input;
    for (const column of presentation.columns) {
      const { year } = column;
      const claims = column.profitAndLoss?.claims ?? computation.claims.profitAndLoss;
      for (const [accountId, movement] of column.movements) {
        if (isNothing(movement) || claims.rowOf.has(accountId)) {
          continue;
        }
        const name = computation.accountName(accountId);
        const branch = column.profitAndLoss?.movedByTemplate.get(accountId);
        if (branch !== undefined) {
          movedUnderNoRow.push({
            name,
            year,
            message: `"${name}" has a movement of ${exactText(-movement)} in ${column.year}, which the profit and loss template shows under "${branch}", and no row is linked to that branch.`,
          });
        } else if (inTemplate.has(accountId)) {
          movedUnderNoRow.push({
            name,
            year,
            message: `"${name}" has a movement of ${exactText(-movement)} in ${column.year} and sits in the profit and loss template under no linked row.`,
          });
        } else if (isProfitLossSortCode(accounts.get(accountId)?.sortCode)) {
          // An account the template does not know is a profit and loss one by its sort code.
          movedOutsideTemplate.push({
            name,
            year,
            message: `"${name}" has a profit and loss sort code and a movement of ${exactText(-movement)} in ${column.year}, and is not in the profit and loss template.`,
          });
        }
      }
    }
  }

  const problems = [outsideTemplate, underNoRow, movedOutsideTemplate, movedUnderNoRow].flatMap(
    group => group.sort(byName).map(({ message }) => message),
  );
  return {
    key: 'all-placed',
    status: problems.length > 0 ? 'FAIL' : 'PASS',
    message:
      problems.length > 0
        ? 'Some accounts with a balance sit under no row of their statement, so the statements leave them out.'
        : 'Every account with a balance sits under a row of its statement.',
    details: problems,
  };
}

const isItem = (row: StatementRow): row is StatementItemRow => row.kind === 'item';

/** What the balance sheet items of each side add up to. */
function sidesOf(
  rows: readonly StatementRow[],
  column: YearColumn,
): { debit: number; credit: number } {
  const sides = { debit: 0, credit: 0 };
  for (const row of rows.filter(isItem)) {
    sides[row.side] += column.balanceSheet?.amounts.get(row.key) ?? 0;
  }
  return sides;
}

type Side = StatementItemRow['side'];

const otherSide = (side: Side): Side => (side === 'debit' ? 'credit' : 'debit');

/**
 * The row each side of the balance sheet closes with: its last row of kind `total`, such as total
 * assets and total liabilities and equity. A side with no such row prints no total to check.
 */
function grandTotalsOf(rows: readonly StatementRow[]): Partial<Record<Side, StatementSumRow>> {
  const totals: Partial<Record<Side, StatementSumRow>> = {};
  for (const row of rows) {
    if (row.kind === 'total') {
      totals[row.side] = row;
    }
  }
  return totals;
}

/** How a total counts each item, through the subtotals it adds up: 1 added once, -1 deducted. */
function coefficientsOf(
  rows: readonly StatementRow[],
  total: StatementSumRow,
): Map<string, number> {
  const byKey = new Map(rows.map(row => [row.key, row]));
  const coefficients = new Map<string, number>();
  const open = new Set<string>();
  const walk = (sum: StatementSumRow, sign: number): void => {
    // Validation refuses a sum that adds itself up; this keeps a stored one from looping.
    if (open.has(sum.key)) {
      return;
    }
    open.add(sum.key);
    for (const term of sum.terms) {
      const row = byKey.get(term.key);
      if (row?.kind === 'item') {
        coefficients.set(row.key, (coefficients.get(row.key) ?? 0) + sign * term.sign);
      } else if (row?.kind === 'subtotal' || row?.kind === 'total') {
        walk(row, sign * term.sign);
      }
    }
    open.delete(sum.key);
  };
  walk(total, 1);
  return coefficients;
}

/**
 * How the two totals of the balance sheet count its items. Every item belongs in one total, once:
 * added in the total of its own side, or deducted in the total of the other side, where it is
 * netted. An item in no total, in a total with the wrong sign or counted twice makes a total print
 * a figure that is not what its side adds up to, and the two totals differ, while the items of the
 * two sides are still equal.
 */
function totalsOfBalanceSheet(rows: readonly StatementRow[]) {
  const totals = grandTotalsOf(rows);
  const coefficients = {
    debit: totals.debit ? coefficientsOf(rows, totals.debit) : null,
    credit: totals.credit ? coefficientsOf(rows, totals.credit) : null,
  };
  const items = rows.filter(isItem).map(row => {
    const own = coefficients[row.side]?.get(row.key) ?? 0;
    const other = coefficients[otherSide(row.side)]?.get(row.key) ?? 0;
    return {
      row,
      own,
      other,
      // netted in the other side's total and in nothing else
      nettedInOther: own === 0 && other !== 0,
    };
  });

  /** What a side's total should come to: the items that belong in it, each on the total's side. */
  const expected = (side: Side, amountOf: (key: string) => number): number =>
    items.reduce((sum, { row, nettedInOther }) => {
      if (row.side === side) {
        return nettedInOther ? sum : sum + amountOf(row.key);
      }
      return nettedInOther ? sum - amountOf(row.key) : sum;
    }, 0);

  /** One sentence per item with a figure that a total does not count as its side says. */
  const itemProblems = (
    year: number,
    amountOf: (key: string) => number,
    hasFigure: (key: string) => boolean,
  ): string[] => {
    const problems: string[] = [];
    for (const { row, own, other } of items) {
      const ownTotal = totals[row.side];
      const otherTotal = totals[otherSide(row.side)];
      const counted = (own === 1 && other === 0) || (own === 0 && other === -1);
      if (counted || !hasFigure(row.key)) {
        continue;
      }
      const amount = exactText(amountOf(row.key));
      if (own === 0 && other === 0) {
        // With no total on the item's side there is no total it is missing from.
        if (ownTotal) {
          problems.push(
            `In ${year} no total of the balance sheet adds up "${row.label}", which has ${amount}: "${ownTotal.label}" is short of it.`,
          );
        }
        continue;
      }
      let named = false;
      if (own < 0 && ownTotal) {
        named = true;
        problems.push(
          `In ${year} "${ownTotal.label}" deducts "${row.label}", which has ${amount} and is on the total's own side, where it should add it.`,
        );
      }
      if (other > 0 && otherTotal) {
        named = true;
        problems.push(
          `In ${year} "${otherTotal.label}" adds "${row.label}", which has ${amount} and is on the other side of the balance sheet, where it could only deduct it.`,
        );
      }
      if (!named) {
        problems.push(
          `In ${year} the totals of the balance sheet count "${row.label}", which has ${amount}, more than once.`,
        );
      }
    }
    return problems;
  };

  return { totals, expected, itemProblems };
}

function checkBalanceSheetEqual({ computation, presentation }: Context): ModelCheck {
  if (!computation.claims.balanceSheet) {
    return notChecked('balance-sheet-equal');
  }
  const rows = computation.input.settings.statements.balanceSheet;
  const { totals, expected, itemProblems } = totalsOfBalanceSheet(rows);
  const problems: string[] = [];
  /** What is said of a ledger that is off by less than a shekel: it fails nothing by itself. */
  const ledgerWarnings: string[] = [];
  let first: { year: number; difference: number } | null = null;
  let ledger: { year: number; difference: number } | null = null;
  let total: { label: string; year: number; difference: number } | null = null;
  let hasItemProblems = false;
  let printed: string | null = null;
  for (const column of presentation.columns) {
    const { year } = column;
    const found = problems.length;
    // Books whose debits and credits differ cannot give a balance sheet that balances. A
    // difference of under a shekel is what many charges, each balanced to under half an agora,
    // can add up to: it is said, and what decides is whether the totals print the same figure.
    const ledgerDifference = Math.abs(column.ledgerDifference);
    const ledgerIsOff = ledgerDifference >= LEDGER_DIFFERENCE_LIMIT;
    const ledgerIsNearlyOff = !ledgerIsOff && !isNothing(ledgerDifference);
    if (ledgerIsOff) {
      ledger ??= { year, difference: ledgerDifference };
      problems.push(
        `In the ledger up to the end of ${year} the debits and the credits of all the accounts differ by ${exactText(ledgerDifference)}, so the ledger itself does not balance.`,
      );
    } else if (ledgerIsNearlyOff) {
      ledgerWarnings.push(
        `In the ledger up to the end of ${year} the debits and the credits of all the accounts differ by ${exactText(ledgerDifference)}, which is under one shekel and fails nothing by itself.`,
      );
    }
    const { debit, credit } = sidesOf(rows, column);
    // The items are compared apart from what the ledger itself is off by, when that is tolerated.
    const explained = ledgerIsOff ? 0 : column.ledgerDifference;
    if (!sameAmount(credit - debit, explained)) {
      first ??= { year, difference: Math.abs(debit - credit) };
      problems.push(
        `In ${year} the debit side items of the balance sheet add up to ${exactText(debit)} and the credit side items to ${exactText(credit)}, a difference of ${exactText(Math.abs(debit - credit))}.`,
      );
    }

    // The printed totals: each against the items of its side, and then against each other.
    const amountOf = (key: string): number => column.balanceSheet?.amounts.get(key) ?? 0;
    for (const side of ['debit', 'credit'] as const) {
      const row = totals[side];
      if (!row) {
        continue;
      }
      const shouldBe = expected(side, amountOf);
      if (!sameAmount(amountOf(row.key), shouldBe)) {
        const difference = Math.abs(amountOf(row.key) - shouldBe);
        total ??= { label: row.label, year, difference };
        problems.push(
          `In ${year} "${row.label}" comes to ${exactText(amountOf(row.key))}, and the items it should add up come to ${exactText(shouldBe)}, a difference of ${exactText(difference)}.`,
        );
      }
    }
    const ofItems = itemProblems(year, amountOf, key => !isNothing(amountOf(key)));
    hasItemProblems ||= ofItems.length > 0;
    problems.push(...ofItems);

    // Said only when nothing above explains it: what is left is rounding on either side of a
    // ledger that is off by less than a shekel.
    const shown = presentation.printedColumns.find(candidate => candidate.year === year);
    if (problems.length === found && shown && totals.debit && totals.credit) {
      const debitTotal = shown.shown('balanceSheet', totals.debit.key) ?? 0;
      const creditTotal = shown.shown('balanceSheet', totals.credit.key) ?? 0;
      if (debitTotal !== creditTotal) {
        const difference = wholeText(Math.abs(debitTotal - creditTotal));
        const sentence = ledgerIsNearlyOff
          ? `Up to the end of ${year} the debits and the credits of the ledger itself differ by ${exactText(ledgerDifference)}, and the two totals of the balance sheet round to either side of it: "${totals.debit.label}" prints ${wholeText(debitTotal)} and "${totals.credit.label}" prints ${wholeText(creditTotal)}.`
          : `In ${year} "${totals.debit.label}" prints ${wholeText(debitTotal)} and "${totals.credit.label}" prints ${wholeText(creditTotal)}, a difference of ${difference}.`;
        printed ??= sentence;
        problems.push(sentence);
      }
    }
  }
  const details = [...problems, ...ledgerWarnings];
  const failed = (message: string): ModelCheck => ({
    key: 'balance-sheet-equal',
    status: 'FAIL',
    message,
    details,
  });
  if (ledger) {
    return failed(
      `The ledger itself does not balance: up to the end of ${ledger.year} its debits and its credits differ by ${exactText(ledger.difference)}, so the balance sheet cannot balance.`,
    );
  }
  if (first) {
    return failed(
      `The balance sheet does not balance: its debit side and its credit side differ by ${exactText(first.difference)} in ${first.year}.`,
    );
  }
  if (total) {
    return failed(
      `The totals of the balance sheet are not what its items add up to: "${total.label}" is off by ${exactText(total.difference)} in ${total.year}.`,
    );
  }
  if (hasItemProblems) {
    return failed('The totals of the balance sheet do not count every item once, on its own side.');
  }
  if (printed) {
    return failed(`The two totals of the balance sheet print different figures. ${printed}`);
  }
  return {
    key: 'balance-sheet-equal',
    status: 'PASS',
    message:
      'The debit side and the credit side of the balance sheet are equal in every year that prints.',
    details,
  };
}

function checkRetainedEarnings({ computation, presentation }: Context): ModelCheck {
  const { retainedEarnings } = computation.input.settings;
  if (!retainedEarnings) {
    return {
      key: 'retained-earnings',
      status: 'INFO',
      message:
        'The settings have no retained earnings movement, so it is not checked against the balance sheet.',
      details: [],
    };
  }
  if (!computation.claims.balanceSheet || !computation.claims.profitAndLoss) {
    return notChecked('retained-earnings');
  }
  const problems: string[] = [];
  let first: { year: number; difference: number } | null = null;
  for (const column of presentation.columns) {
    const closing = column.roll?.closing ?? 0;
    const balance = column.balanceSheet?.amounts.get(retainedEarnings.balanceSheetKey) ?? 0;
    if (!sameAmount(closing, balance)) {
      first ??= { year: column.year, difference: Math.abs(closing - balance) };
      problems.push(
        `In ${column.year} the opening balance is ${exactText(column.roll?.opening ?? 0)}, the result ${exactText(column.roll?.profit ?? 0)} and the dividend ${exactText(column.roll?.dividend ?? 0)}, which gives ${exactText(closing)}; the balance sheet has ${exactText(balance)}.`,
      );
    }
  }
  return {
    key: 'retained-earnings',
    status: first ? 'FAIL' : 'PASS',
    message: first
      ? `The retained earnings movement does not end at the retained earnings of the balance sheet: they differ by ${exactText(first.difference)} in ${first.year}.`
      : "Opening retained earnings plus the year's result less the dividend equal the retained earnings of the balance sheet in every year that prints.",
    details: problems,
  };
}

/**
 * The retained earnings at 1 January against the retained earnings at 31 December of the year
 * before: the closing balance the finalized statements of that year printed, or, when it is not
 * finalized, the closing balance of its movement as the books give it. The amounts are compared,
 * and so are the figures as they print. (`retained-earnings` is another thing: that the movement
 * of a year ends at the balance sheet of the same year.)
 */
function checkOpeningRetainedEarnings({ computation, presentation }: Context): ModelCheck {
  const key = 'opening-retained-earnings';
  const { year, settings } = computation.input;
  const priorYear = year - 1;
  const { retainedEarnings } = settings;
  if (!retainedEarnings) {
    return {
      key,
      status: 'INFO',
      message:
        'The settings have no retained earnings movement, so its opening balance is not checked against the prior year.',
      details: [],
    };
  }
  const opening = computation.current.roll?.opening ?? null;
  if (!computation.claims.balanceSheet || !computation.claims.profitAndLoss || opening === null) {
    return notChecked(key);
  }
  const movement = presentation.retainedEarnings?.rows ?? [];
  const rowOf = (rowKey: string) => movement.find(row => row.key === rowKey);
  const openingShown =
    rowOf(RETAINED_EARNINGS_ROW_KEYS.opening)?.current?.shown ?? wholeShekels(opening);

  const final = computation.priorFinal;
  /** the closing balance of the prior year: agorot, and the whole shekels it prints */
  let closing: { exact: number; shown: number };
  if (final) {
    const closedAt =
      final.retainedEarnings?.rows.find(row => row.key === RETAINED_EARNINGS_ROW_KEYS.closing)
        ?.current ?? printedCurrentRows(final).get(retainedEarnings.balanceSheetKey)?.figure;
    if (!closedAt) {
      return {
        key,
        status: 'INFO',
        message: `The finalized statements of ${priorYear} print no retained earnings, so the opening balance of ${year} is not compared with them.`,
        details: [],
      };
    }
    closing = { exact: agorotOf(closedAt.exact), shown: closedAt.shown };
  } else if (computation.priorHasFigures) {
    const closedAt = computation.prior.roll?.closing ?? null;
    if (closedAt === null) {
      return notChecked(key);
    }
    closing = {
      exact: closedAt,
      // as the prior column prints it, when it prints
      shown: rowOf(RETAINED_EARNINGS_ROW_KEYS.closing)?.prior?.shown ?? wholeShekels(closedAt),
    };
  } else {
    return {
      key,
      status: 'PASS',
      message: `There is no prior year to open from: the books have no figures up to the end of ${priorYear}.`,
      details: [],
    };
  }

  // The finalized copy printed whole agorot, so the books are compared as they would print.
  const amountsDiffer = final
    ? wholeAgorot(opening) !== closing.exact
    : !sameAmount(opening, closing.exact);
  const difference = exactText(Math.abs(opening - closing.exact));
  const shownDifference = wholeText(Math.abs(openingShown - closing.shown));
  // The year opens at the same amount, and the rounding had to print it a shekel away.
  if (
    !amountsDiffer &&
    openingShown !== closing.shown &&
    presentation.openingMovedFrom === closing.shown
  ) {
    return {
      key,
      status: 'INFO',
      message: `The retained earnings open ${year} at ${exactText(opening)}, the amount they closed ${priorYear} with, and only the rounding differs: the opening balance prints ${wholeText(openingShown)} and the closing balance of ${priorYear} ${wholeText(closing.shown)}, because the printed figures of ${year} could not add up otherwise.`,
      details: [],
    };
  }
  const problems: string[] = [];
  if (amountsDiffer) {
    problems.push(
      final
        ? `The retained earnings open ${year} at ${exactText(opening)} and closed ${priorYear} at ${exactText(closing.exact)}, a difference of ${difference}; the closing balance is the one the finalized statements of ${priorYear} printed.`
        : `The retained earnings open ${year} at ${exactText(opening)} and closed ${priorYear} at ${exactText(closing.exact)}, a difference of ${difference}; the closing balance is computed from the books of ${priorYear}, which is not finalized.`,
    );
  }
  if (openingShown !== closing.shown) {
    problems.push(
      final
        ? `The opening balance of the retained earnings prints ${wholeText(openingShown)} for ${year} and the closing balance printed ${wholeText(closing.shown)} for ${priorYear}, a difference of ${shownDifference}; the closing balance is the one the finalized statements of ${priorYear} printed.`
        : `The opening balance of the retained earnings prints ${wholeText(openingShown)} for ${year} and the closing balance prints ${wholeText(closing.shown)} for ${priorYear}, a difference of ${shownDifference}; the closing balance is computed from the books of ${priorYear}, which is not finalized.`,
    );
  }
  if (problems.length > 0) {
    const [message, ...details] = problems;
    return { key, status: 'FAIL', message: message!, details };
  }
  return {
    key,
    status: 'PASS',
    message: final
      ? `The retained earnings open ${year} at ${exactText(opening)}, the closing balance the finalized statements of ${priorYear} printed.`
      : `The retained earnings open ${year} at ${exactText(opening)}, the closing balance of ${priorYear} as computed from the books; ${priorYear} is not finalized.`,
    details: [],
  };
}

function checkProfitEqualsLedger({ computation }: Context): ModelCheck {
  const { settings, accounts, year } = computation.input;
  const rows = settings.statements.profitAndLoss;
  const resultKey =
    settings.retainedEarnings?.profitKey ?? rows.findLast(row => row.kind === 'total')?.key;
  if (resultKey === undefined) {
    return {
      key: 'profit-equals-ledger',
      status: 'INFO',
      message:
        "The profit and loss statement has no total row, so the year's result is not checked against the ledger.",
      details: [],
    };
  }
  const { profitAndLoss, movements } = computation.current;
  if (!profitAndLoss || !computation.claims.profitAndLoss) {
    return notChecked('profit-equals-ledger');
  }
  // the claims of the year, as the template places its accounts by this year's movement
  const { claims } = profitAndLoss;
  const result = asCredit(rows, resultKey, profitAndLoss.amounts.get(resultKey) ?? 0);
  const isProfitLoss = (accountId: string): boolean =>
    isProfitLossSortCode(accounts.get(accountId)?.sortCode);
  let ledger = 0;
  const offenders: { name: string; message: string }[] = [];
  for (const [accountId, movement] of movements) {
    const name = computation.accountName(accountId);
    if (isProfitLoss(accountId)) {
      ledger += movement;
    }
    // An account with under half an agora explains no difference.
    if (isNothing(movement)) {
      continue;
    }
    if (isProfitLoss(accountId)) {
      if (!claims.rowOf.has(accountId)) {
        offenders.push({
          name,
          message: `"${name}" has a profit and loss sort code and a movement of ${exactText(-movement)}, and sits under no row of the profit and loss statement.`,
        });
      }
    } else if (claims.rowOf.has(accountId)) {
      offenders.push({
        name,
        message: `"${name}" sits under a row of the profit and loss statement with a movement of ${exactText(-movement)}, and its sort code is not a profit and loss one.`,
      });
    }
  }
  const differs = !sameAmount(result, ledger);
  const problems: string[] = [];
  const resultRow = rows.find(row => row.key === resultKey);
  if (differs && (resultRow?.kind === 'subtotal' || resultRow?.kind === 'total')) {
    // A row that was added to the statement and to none of the sums that lead to the result.
    // One whose terms cancel out is among them, and is not named here; nor is one that holds no
    // profit and loss account, because counting it would not bring the result to the ledger.
    const counted = coefficientsOf(rows, resultRow);
    for (const row of rows.filter(isItem)) {
      const amount = profitAndLoss.amounts.get(row.key) ?? 0;
      const ofLedger = [row, ...(row.noteRows ?? [])]
        .flatMap(({ key }) => profitAndLoss.accounts.get(key) ?? [])
        .some(account => isProfitLoss(account.accountId) && !isNothing(account.amount));
      if (!counted.has(row.key) && ofLedger && !isNothing(amount)) {
        problems.push(
          `"${resultRow.label}" leaves out "${row.label}", which has ${exactText(amount)}: neither it nor a subtotal it counts has this row among its terms.`,
        );
      }
    }
  }
  if (differs) {
    problems.push(...offenders.sort(byName).map(({ message }) => message));
  }
  return {
    key: 'profit-equals-ledger',
    status: differs ? 'FAIL' : 'PASS',
    message: differs
      ? `The result of ${year} is ${exactText(result)} in the statements, and the profit and loss accounts of the ledger add up to ${exactText(ledger)}, a difference of ${exactText(Math.abs(result - ledger))}.`
      : `The result of ${year} equals the year's sum of all the profit and loss accounts of the ledger.`,
    details: problems,
  };
}

/** The items of both statements, by key. */
function itemsOf(
  computation: StatementsComputation,
): Map<string, { statement: StatementKey; row: StatementItemRow }> {
  const items = new Map<string, { statement: StatementKey; row: StatementItemRow }>();
  for (const statement of STATEMENT_KEYS) {
    for (const row of computation.input.settings.statements[statement].filter(isItem)) {
      items.set(row.key, { statement, row });
    }
  }
  return items;
}

function checkNoteTotals({ computation, presentation }: Context): ModelCheck {
  const items = itemsOf(computation);
  const problems: string[] = [];
  const brokenDown = new Set(
    computation.input.settings.notes.flatMap(note =>
      note.blocks.flatMap(block => (block.type === 'breakdown' ? [block.itemKey] : [])),
    ),
  );
  for (const itemKey of brokenDown) {
    const item = items.get(itemKey);
    if (!item) {
      continue;
    }
    for (const column of presentation.columns) {
      // What the item counts itself, outside its note rows, is what the breakdown is short of.
      const own = column[item.statement]?.accounts.get(itemKey) ?? [];
      const named = own.filter(({ amount }) => !isNothing(amount));
      for (const { accountId, amount } of named) {
        problems.push(
          `"${computation.accountName(accountId)}" (${exactText(amount)} in ${column.year}) is counted in "${item.row.label}" and in none of its note rows.`,
        );
      }
      // Accounts of under half an agora each can still add up to a difference.
      const short = own.reduce((total, { amount }) => total + amount, 0);
      if (named.length === 0 && !isNothing(short)) {
        problems.push(
          `The note rows of "${item.row.label}" add up to ${exactText(short)} less than the item in ${column.year}, in accounts of under half an agora each that sit under none of its note rows.`,
        );
      }
    }
  }
  return {
    key: 'note-totals',
    status: problems.length > 0 ? 'FAIL' : 'PASS',
    message:
      problems.length > 0
        ? 'Some note breakdowns do not add up to their item, because accounts of the item sit under none of its note rows.'
        : 'The rows of every note breakdown add up to their item.',
    details: problems,
  };
}

function checkNotesReviewed(
  { computation, presentation }: Context,
  typedSettings: StatementsSettings,
): ModelCheck {
  const { approval } = computation.input.settings;
  const problems: string[] = [];
  for (const note of presentation.printedNotes) {
    if (!note.reviewed) {
      problems.push(`The note "${note.title}" is not marked as reviewed.`);
    }
  }
  for (const { noteTitle, unresolved, hasEmptyText, hasEmptyTable } of presentation.textFindings) {
    for (const variable of unresolved) {
      problems.push(
        noteTitle === null
          ? `The auditor's report uses ${variable}, which has no value.`
          : `The note "${noteTitle}" uses ${variable}, which has no value.`,
      );
    }
    if (hasEmptyText && noteTitle !== null) {
      problems.push(`The note "${noteTitle}" has a text with nothing in it.`);
    }
    if (hasEmptyTable && noteTitle !== null) {
      problems.push(
        `The note "${noteTitle}" has a table with no rows, which is left out of the document.`,
      );
    }
  }
  for (const { text, variable } of unresolvedInWording(computation.input.settings, presentation)) {
    problems.push(`The text "${text}" uses ${variable}, which has no value.`);
  }
  if (!approval.date) {
    problems.push('The date the statements were approved on is missing.');
  }
  if (!approval.signatories.some(signatory => signatory.name.trim())) {
    problems.push('Nobody is set to sign the statements.');
  }
  // Not a fault: a text may well name another year (when the company was founded). But one that was
  // meant to follow the year does not, and it is easy to miss in settings copied from last year.
  const yearWarnings: string[] = [];
  const typedYears = typedYearsIn(typedSettings, presentation, computation.input.year);
  for (const { place, years } of typedYears) {
    const written = years.join(', ');
    switch (place.kind) {
      case 'note':
        yearWarnings.push(`The note "${place.title}" names ${written}, typed by hand.`);
        break;
      case 'auditorReport':
        yearWarnings.push(`The auditor's report names ${written}, typed by hand.`);
        break;
      case 'text':
        yearWarnings.push(`The text "${place.text}" names ${written}, typed by hand.`);
        break;
    }
  }
  const key = 'notes-reviewed';
  if (problems.length > 0) {
    return {
      key,
      status: 'FAIL',
      message: 'Some notes and texts of the statements are not ready to print.',
      details: [...problems, ...yearWarnings],
    };
  }
  if (yearWarnings.length > 0) {
    return {
      key,
      status: 'INFO',
      message:
        'The notes and texts are ready to print. Some name years typed by hand, which do not change when the settings are copied to another year: where the year should follow the statements, write {{year}}, {{priorYear}}, {{periodEnd}} or {{priorPeriodEnd}}.',
      details: yearWarnings,
    };
  }
  return {
    key,
    status: 'PASS',
    message:
      'Every note is reviewed, every variable has a value, and the approval date and a signatory are set.',
    details: [],
  };
}

function checkShownSums({ computation, presentation }: Context): ModelCheck {
  const { settings, year: currentYear } = computation.input;
  // What this document rounds must add up. A prior column that prints the figures of the
  // finalized statements, or overrides, prints them as they are, and is listed for information.
  const failures: string[] = [];
  const priorWarnings: string[] = [];
  const isAsPresented = (year: number): boolean =>
    year !== currentYear && presentation.priorIsPresented;
  /** @param terms how many figures were added up */
  const compare = (label: string, year: number, parts: number, figure: number, terms: number) => {
    if (parts === figure) {
      return;
    }
    // A larger gap in a column that is printed as it is, is not rounding: the prior-year check
    // names it.
    if (isAsPresented(year) && Math.abs(parts - figure) > terms) {
      return;
    }
    const problems = isAsPresented(year) ? priorWarnings : failures;
    problems.push(
      `"${label}" in ${year}: the printed rows add up to ${wholeText(parts)} and the printed figure is ${wholeText(figure)}, a difference of ${wholeText(Math.abs(parts - figure))}.`,
    );
  };

  for (const column of presentation.printedColumns) {
    for (const statement of STATEMENT_KEYS) {
      if (!computation.claims[statement]) {
        continue;
      }
      const shown = (key: string): number => column.shown(statement, key) ?? 0;
      for (const row of settings.statements[statement]) {
        if (!presentation.printed[statement].has(row.key)) {
          continue;
        }
        if (row.kind === 'subtotal' || row.kind === 'total') {
          compare(
            row.label,
            column.year,
            row.terms.reduce((total, term) => total + term.sign * shown(term.key), 0),
            shown(row.key),
            row.terms.length,
          );
        }
      }
    }
    if (settings.retainedEarnings && column.roll) {
      const { opening, profit, dividend, closing } = column.roll;
      // the dividend prints as a deduction, so it is already negative
      compare(
        settings.retainedEarnings.labels.closing,
        column.year,
        opening + profit + dividend,
        closing,
        3,
      );
    }
  }

  // A figure that prints in two places prints the same in both: the retained earnings in the
  // balance sheet and at the end of the movement, the result in the profit and loss and in the
  // movement. Compared where the exact amounts are the same; the other checks name them otherwise.
  const { retainedEarnings } = settings;
  if (retainedEarnings && computation.claims.balanceSheet && computation.claims.profitAndLoss) {
    const rowLabel = (statement: StatementKey, key: string): string =>
      settings.statements[statement].find(row => row.key === key)?.label ?? key;
    for (const exact of presentation.columns) {
      const column = presentation.printedColumns.find(({ year }) => year === exact.year);
      if (!column?.roll || !exact.roll) {
        continue;
      }
      const problems = isAsPresented(exact.year) ? priorWarnings : failures;
      const balance = column.shown('balanceSheet', retainedEarnings.balanceSheetKey);
      const balanceExact = exact.balanceSheet?.amounts.get(retainedEarnings.balanceSheetKey) ?? 0;
      if (
        balance !== null &&
        exact.roll.closing !== null &&
        sameAmount(exact.roll.closing, balanceExact) &&
        balance !== column.roll.closing
      ) {
        problems.push(
          `In ${exact.year} the retained earnings movement prints a closing balance of ${wholeText(column.roll.closing)}, and the balance sheet prints ${wholeText(balance)} for "${rowLabel('balanceSheet', retainedEarnings.balanceSheetKey)}".`,
        );
      }
      const result = column.shown('profitAndLoss', retainedEarnings.profitKey);
      const resultAsCredit =
        result === null
          ? null
          : asCredit(settings.statements.profitAndLoss, retainedEarnings.profitKey, result);
      if (resultAsCredit !== null && resultAsCredit !== column.roll.profit) {
        problems.push(
          `In ${exact.year} the retained earnings movement prints a result of ${wholeText(column.roll.profit)}, and the profit and loss statement prints ${wholeText(resultAsCredit)} for "${rowLabel('profitAndLoss', retainedEarnings.profitKey)}".`,
        );
      }
    }
  }

  const items = itemsOf(computation);
  for (const note of presentation.printedNotes) {
    for (const block of note.blocks) {
      const item = block.type === 'breakdown' ? items.get(block.itemKey) : undefined;
      if (!item || !presentation.printed[item.statement].has(item.row.key)) {
        continue;
      }
      if (!computation.claims[item.statement]) {
        continue;
      }
      for (const column of presentation.printedColumns) {
        const shown = (key: string): number => column.shown(item.statement, key) ?? 0;
        compare(
          `${note.title}: ${item.row.label}`,
          column.year,
          (item.row.noteRows ?? []).reduce((total, noteRow) => total + shown(noteRow.key), 0),
          shown(item.row.key),
          (item.row.noteRows ?? []).length,
        );
      }
    }
  }

  if (failures.length > 0) {
    return {
      key: 'shown-sums',
      status: 'FAIL',
      message:
        'Some printed figures do not add up to their printed total, and rounding could not make them: the amounts themselves do not add up, or a figure that is fixed stands in the way.',
      details: [...failures, ...priorWarnings],
    };
  }
  if (priorWarnings.length > 0) {
    return {
      key: 'shown-sums',
      status: 'INFO',
      message:
        'Some prior-year figures do not add up to their printed total: they are printed as the finalized statements or the overrides have them, and are not rounded again.',
      details: priorWarnings,
    };
  }
  return {
    key: 'shown-sums',
    status: 'PASS',
    message: 'Every printed total equals the sum of its printed rows.',
    details: [],
  };
}

/**
 * Where a prior column that does not come from the books contradicts itself: figures of the
 * finalized statements and overrides are printed as they are, so nothing makes them add up.
 * A sum may differ from its printed rows by what rounding explains, a shekel a row, and no more.
 */
function priorColumnProblems({ computation, presentation }: Context): string[] {
  const problems: string[] = [];
  const { settings, year } = computation.input;
  const priorYear = year - 1;
  if (!presentation.priorIsPresented) {
    return problems;
  }
  const shownOf = (statement: StatementKey, key: string): number =>
    presentation.priorFigure(statement, key)?.shown ?? 0;
  const compare = (label: string, parts: number, figure: number, terms: number) => {
    if (Math.abs(parts - figure) > terms) {
      problems.push(
        `"${label}" in ${priorYear}: the printed figure of ${wholeText(figure)} is not the sum of its printed rows, ${wholeText(parts)}; they differ by ${wholeText(Math.abs(parts - figure))}, which is more than rounding explains.`,
      );
    }
  };

  for (const statement of STATEMENT_KEYS) {
    if (!computation.claims[statement]) {
      continue;
    }
    for (const row of settings.statements[statement]) {
      if (!presentation.printed[statement].has(row.key)) {
        continue;
      }
      if (row.kind === 'subtotal' || row.kind === 'total') {
        compare(
          row.label,
          row.terms.reduce((total, term) => total + term.sign * shownOf(statement, term.key), 0),
          shownOf(statement, row.key),
          row.terms.length,
        );
      }
    }
  }
  const items = itemsOf(computation);
  for (const note of presentation.printedNotes) {
    for (const block of note.blocks) {
      const item = block.type === 'breakdown' ? items.get(block.itemKey) : undefined;
      if (
        !item ||
        !presentation.printed[item.statement].has(item.row.key) ||
        !computation.claims[item.statement]
      ) {
        continue;
      }
      const noteRows = item.row.noteRows ?? [];
      compare(
        `${note.title}: ${item.row.label}`,
        noteRows.reduce((total, noteRow) => total + shownOf(item.statement, noteRow.key), 0),
        shownOf(item.statement, item.row.key),
        noteRows.length,
      );
    }
  }

  if (computation.claims.balanceSheet) {
    const sides = { debit: 0, credit: 0 };
    const balanceSheetItems = settings.statements.balanceSheet.filter(isItem);
    for (const row of balanceSheetItems) {
      sides[row.side] += shownOf('balanceSheet', row.key);
    }
    const difference = Math.abs(sides.debit - sides.credit);
    if (difference > balanceSheetItems.length) {
      problems.push(
        `In ${priorYear} the debit side items of the balance sheet print ${wholeText(sides.debit)} and the credit side items ${wholeText(sides.credit)}, which differ by ${wholeText(difference)}, more than rounding explains.`,
      );
    }
  }

  if (computation.claims.balanceSheet) {
    // The totals of this year's layout over the figures the prior column prints.
    const { totals, itemProblems } = totalsOfBalanceSheet(settings.statements.balanceSheet);
    problems.push(
      ...itemProblems(
        priorYear,
        key => agorotOf(presentation.priorFigure('balanceSheet', key)?.exact ?? 0),
        key => shownOf('balanceSheet', key) !== 0,
      ),
    );
    if (totals.debit && totals.credit) {
      const debitTotal = shownOf('balanceSheet', totals.debit.key);
      const creditTotal = shownOf('balanceSheet', totals.credit.key);
      if (debitTotal !== creditTotal) {
        problems.push(
          `In ${priorYear} "${totals.debit.label}" prints ${wholeText(debitTotal)} and "${totals.credit.label}" prints ${wholeText(creditTotal)}, a difference of ${wholeText(Math.abs(debitTotal - creditTotal))}.`,
        );
      }
    }
  }

  // The movement as it prints: opening plus the result less the dividend is the closing balance.
  const printedRoll = presentation.printedColumns.find(column => column.year === priorYear)?.roll;
  if (printedRoll) {
    const { opening, profit, dividend, closing } = printedRoll;
    // the dividend is negative here, a deduction, however its sign prints
    const adds = opening + profit + dividend;
    if (Math.abs(adds - closing) > 3) {
      problems.push(
        `The retained earnings movement of ${priorYear} does not add up: an opening balance of ${wholeText(opening)}, a result of ${wholeText(profit)} and a dividend of ${wholeText(dividend === 0 ? 0 : -dividend)} give ${wholeText(adds)}, and the closing balance prints ${wholeText(closing)}; they differ by ${wholeText(Math.abs(adds - closing))}, which is more than rounding explains.`,
      );
    }
  }

  const { retainedEarnings } = settings;
  const movement = presentation.retainedEarnings?.rows ?? [];
  const movementPrior = (key: string): number | null => {
    const figure = movement.find(row => row.key === key)?.prior;
    return figure ? agorotOf(figure.exact) : null;
  };
  if (retainedEarnings) {
    const profit = movementPrior(RETAINED_EARNINGS_ROW_KEYS.profit);
    const statementProfit = presentation.priorFigure('profitAndLoss', retainedEarnings.profitKey);
    if (profit !== null && statementProfit) {
      const result = asCredit(
        settings.statements.profitAndLoss,
        retainedEarnings.profitKey,
        agorotOf(statementProfit.exact),
      );
      if (profit !== result) {
        problems.push(
          `The retained earnings movement prints a result of ${exactText(profit)} for ${priorYear}, and the profit and loss statement prints ${exactText(result)}.`,
        );
      }
    }
    const closing = movementPrior(RETAINED_EARNINGS_ROW_KEYS.closing);
    const balance = presentation.priorFigure('balanceSheet', retainedEarnings.balanceSheetKey);
    if (closing !== null && balance && closing !== agorotOf(balance.exact)) {
      problems.push(
        `The retained earnings movement prints a closing balance of ${exactText(closing)} for ${priorYear}, and the balance sheet prints ${exactText(agorotOf(balance.exact))}.`,
      );
    }
  }
  return problems;
}

function checkPriorYear({ computation, presentation }: Context): ModelCheck {
  const { year } = computation.input;
  const priorYear = year - 1;
  const final = computation.priorFinal;
  const key = 'prior-year';

  // For information: nothing here is wrong with the books.
  const overrideWarnings: string[] = [];
  for (const { source, label, figure, remark } of presentation.priorRows) {
    if (source === 'override') {
      const amount = exactText(agorotOf(figure.exact));
      overrideWarnings.push(
        remark
          ? `"${label}" prints a prior-year figure of ${amount} that the settings override, with the remark "${remark}".`
          : `"${label}" prints a prior-year figure of ${amount} that the settings override, with no remark.`,
      );
    }
  }

  if (!final) {
    if (computation.priorHasFigures) {
      return {
        key,
        status: 'FAIL',
        message: `The books of ${priorYear} have figures and its financial statements are not finalized: finalize ${priorYear} first, or accept prior-year figures computed from the books.`,
        // overrides over the books can leave the column not adding up
        details: [...priorColumnProblems({ computation, presentation }), ...overrideWarnings],
      };
    }
    return {
      key,
      status: overrideWarnings.length > 0 ? 'INFO' : 'PASS',
      message: `There is no prior year to compare with: the books have no figures up to the end of ${priorYear}.`,
      details: overrideWarnings,
    };
  }

  const problems: string[] = [];
  // A row the finalized statements printed and this year's do not: deleted, or given another key.
  // A subtotal that is left out for want of several rows is not: its rows are looked at themselves.
  if (presentation.hasComparatives) {
    const leftOut = new Set(
      STATEMENT_KEYS.flatMap(statement => computation.input.settings.statements[statement])
        .filter(isOnlyWithSeveralRows)
        .map(row => row.key),
    );
    for (const [rowKey, { label, figure }] of printedCurrentRows(final)) {
      if (figure.shown !== 0 && !presentation.printedKeys.has(rowKey) && !leftOut.has(rowKey)) {
        problems.push(
          `The finalized statements of ${priorYear} printed ${exactText(agorotOf(figure.exact))} for "${label}", and the statements of ${year} have no row with its key "${rowKey}".`,
        );
      }
    }
  }
  problems.push(...priorColumnProblems({ computation, presentation }));
  const changedWarnings: string[] = [];
  for (const row of presentation.priorRows) {
    // A row the finalized statements left out because it had nothing to show is not missing.
    if (row.source === 'books' && row.figure.shown !== 0) {
      problems.push(
        `"${row.label}" prints a prior-year figure of ${exactText(row.books)} computed from the books, because the finalized statements of ${priorYear} have no row with the key "${row.key}".`,
      );
    }
    const printedThen = agorotOf(row.figure.exact);
    if (row.source === 'final' && printedThen !== wholeAgorot(row.books)) {
      changedWarnings.push(
        `"${row.label}": the finalized statements of ${priorYear} printed ${exactText(printedThen)}, and the books of ${priorYear} now give ${exactText(row.books)}.`,
      );
    }
  }

  if (problems.length > 0) {
    return {
      key,
      status: 'FAIL',
      message: `The prior-year figures do not agree with the finalized statements of ${priorYear}, or with each other.`,
      details: [...problems, ...changedWarnings, ...overrideWarnings],
    };
  }
  if (changedWarnings.length > 0) {
    return {
      key,
      status: 'INFO',
      message: `The prior-year figures are those the finalized statements of ${priorYear} printed, and the books of ${priorYear} have changed since: the comparatives were not changed.`,
      details: [...changedWarnings, ...overrideWarnings],
    };
  }
  return {
    key,
    status: overrideWarnings.length > 0 ? 'INFO' : 'PASS',
    message: `The prior-year figures are those the finalized statements of ${priorYear} printed.`,
    details: overrideWarnings,
  };
}

export function checkStatements(
  computation: StatementsComputation,
  presentation: StatementsPresentation,
  /** the settings as they were typed, before the variables of their texts were filled in */
  typedSettings: StatementsSettings,
): ModelCheck[] {
  const context = { computation, presentation };
  return [
    checkLinks(context),
    checkAllPlaced(context),
    checkBalanceSheetEqual(context),
    checkRetainedEarnings(context),
    checkOpeningRetainedEarnings(context),
    checkProfitEqualsLedger(context),
    checkNoteTotals(context),
    checkPriorYear(context),
    checkNotesReviewed(context, typedSettings),
    checkShownSums(context),
  ];
}
