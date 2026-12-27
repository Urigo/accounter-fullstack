import { isProfitLossSortCode } from '../../financial-entities/helpers/business-transactions.helper.js';
import { printedCurrentRows } from './final-model.helper.js';
import {
  STATEMENT_KEYS,
  type StatementItemRow,
  type StatementKey,
  type StatementRow,
} from './settings.helper.js';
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
  sameAmount,
  wholeAgorot,
  wholeText,
} from './statements-text.helper.js';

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

function checkLinks({ computation }: Context): ModelCheck {
  const problems: string[] = [];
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
  return {
    key: 'links',
    status: problems.length > 0 ? 'FAIL' : 'PASS',
    message:
      problems.length > 0
        ? "Some links between the statements' rows and the dynamic report templates are broken."
        : 'Every linked node exists in its template, and no account is claimed by two rows.',
    details: problems,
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

function checkBalanceSheetEqual({ computation, presentation }: Context): ModelCheck {
  if (!computation.claims.balanceSheet) {
    return notChecked('balance-sheet-equal');
  }
  const rows = computation.input.settings.statements.balanceSheet;
  const problems: string[] = [];
  let first: { year: number; difference: number } | null = null;
  let ledger: { year: number; difference: number } | null = null;
  for (const column of presentation.columns) {
    // Books whose debits and credits differ cannot give a balance sheet that balances.
    if (!isNothing(column.ledgerDifference)) {
      ledger ??= { year: column.year, difference: Math.abs(column.ledgerDifference) };
      problems.push(
        `In the ledger up to the end of ${column.year} the debits and the credits of all the accounts differ by ${exactText(Math.abs(column.ledgerDifference))}, so the ledger itself does not balance.`,
      );
    }
    const { debit, credit } = sidesOf(rows, column);
    if (!sameAmount(debit, credit)) {
      first ??= { year: column.year, difference: Math.abs(debit - credit) };
      problems.push(
        `In ${column.year} the debit side items of the balance sheet add up to ${exactText(debit)} and the credit side items to ${exactText(credit)}, a difference of ${exactText(Math.abs(debit - credit))}.`,
      );
    }
  }
  if (ledger) {
    return {
      key: 'balance-sheet-equal',
      status: 'FAIL',
      message: `The ledger itself does not balance: up to the end of ${ledger.year} its debits and its credits differ by ${exactText(ledger.difference)}, so the balance sheet cannot balance.`,
      details: problems,
    };
  }
  return {
    key: 'balance-sheet-equal',
    status: first ? 'FAIL' : 'PASS',
    message: first
      ? `The balance sheet does not balance: its debit side and its credit side differ by ${exactText(first.difference)} in ${first.year}.`
      : 'The debit side and the credit side of the balance sheet are equal in every year that prints.',
    details: problems,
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
  const problems = differs ? offenders.sort(byName).map(({ message }) => message) : [];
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

function checkNotesReviewed({ computation, presentation }: Context): ModelCheck {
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
  if (!approval.date) {
    problems.push('The date the statements were approved on is missing.');
  }
  if (!approval.signatories.some(signatory => signatory.name.trim())) {
    problems.push('Nobody is set to sign the statements.');
  }
  return {
    key: 'notes-reviewed',
    status: problems.length > 0 ? 'FAIL' : 'PASS',
    message:
      problems.length > 0
        ? 'Some notes and texts of the statements are not ready to print.'
        : 'Every note is reviewed, every variable has a value, and the approval date and a signatory are set.',
    details: problems,
  };
}

function checkShownSums({ computation, presentation }: Context): ModelCheck {
  const { settings } = computation.input;
  const problems: string[] = [];
  /** @param terms how many figures were added up: each can be half a shekel off, as the sum can */
  const compare = (label: string, year: number, parts: number, figure: number, terms: number) => {
    // A larger gap is not rounding. The books cannot produce one; the prior-year check names it.
    if (parts !== figure && Math.abs(parts - figure) <= terms) {
      problems.push(
        `"${label}" in ${year}: the printed rows add up to ${wholeText(parts)} and the printed figure is ${wholeText(figure)}, a difference of ${wholeText(Math.abs(parts - figure))}.`,
      );
    }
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

  return {
    key: 'shown-sums',
    status: problems.length > 0 ? 'INFO' : 'PASS',
    message:
      problems.length > 0
        ? 'Some printed figures do not add up to their printed total, because each figure is rounded on its own.'
        : 'Every printed total equals the sum of its printed rows.',
    details: problems,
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
  const { year, settings } = computation.input;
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
  const opening = computation.current.roll?.opening ?? null;
  const closingThen = final.retainedEarnings?.rows.find(
    row => row.key === RETAINED_EARNINGS_ROW_KEYS.closing,
  )?.current;
  if (settings.retainedEarnings && opening !== null && closingThen) {
    const closing = agorotOf(closingThen.exact);
    // The copy printed whole agorot, so the books are compared as they would print.
    if (wholeAgorot(opening) !== closing) {
      problems.push(
        `The retained earnings of ${year} open at ${exactText(opening)} in the books, and the finalized statements of ${priorYear} closed at ${exactText(closing)}, a difference of ${exactText(Math.abs(opening - closing))}.`,
      );
    }
  }
  // A row the finalized statements printed and this year's do not: deleted, or given another key.
  if (presentation.hasComparatives) {
    for (const [rowKey, { label, figure }] of printedCurrentRows(final)) {
      if (figure.shown !== 0 && !presentation.printedKeys.has(rowKey)) {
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
    message: `The prior-year figures are those the finalized statements of ${priorYear} printed, and the year opens at their closing retained earnings.`,
    details: overrideWarnings,
  };
}

export function checkStatements(
  computation: StatementsComputation,
  presentation: StatementsPresentation,
): ModelCheck[] {
  const context = { computation, presentation };
  return [
    checkLinks(context),
    checkAllPlaced(context),
    checkBalanceSheetEqual(context),
    checkRetainedEarnings(context),
    checkProfitEqualsLedger(context),
    checkNoteTotals(context),
    checkPriorYear(context),
    checkNotesReviewed(context),
    checkShownSums(context),
  ];
}
