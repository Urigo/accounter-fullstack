import type { DynamicReportNodeType } from '../../reports/helpers/dynamic-report.helper.js';
import {
  STATEMENT_KEYS,
  type StatementKey,
  type StatementRow,
  type StatementsSettings,
} from './settings.helper.js';
import { computeStatementAmounts, type StatementAmounts } from './statements-amounts.helper.js';
import {
  claimAccounts,
  claimingRowsOf,
  indexTemplate,
  type ClaimingRow,
  type StatementClaims,
  type TemplateIndex,
} from './statements-claims.helper.js';
import type { StatementsModel } from './statements-model.helper.js';
import { agorotOf } from './statements-text.helper.js';

/**
 * The exact figures of the statements, for the year and the two year ends before it
 * (`docs/financial-statements/spec.md`, "How an amount is computed"). The printed document and
 * the checks are both made from this.
 */

/** Each account's sum of the ledger over a period, in shekels: credit less debit. */
export type AccountSums = Readonly<Record<string, number>>;

export type StatementsInput = {
  ownerId: string;
  year: number;
  /** validated settings (`validateStatementsSettings`) */
  settings: StatementsSettings;
  /** the dynamic report template of each statement; null when none is chosen or it is gone */
  templates: Record<StatementKey, { name: string; nodes: readonly DynamicReportNodeType[] } | null>;
  /**
   * The ledger summed per account over three periods that follow each other. A balance at a year
   * end is the sum of the periods up to it; a year's movement is its own period.
   */
  sums: {
    /** from the beginning of the books to 31 December two years before `year` */
    beforePriorYear: AccountSums;
    /** the year before `year` */
    priorYear: AccountSums;
    year: AccountSums;
  };
  /** the accounts the sums and the templates name */
  accounts: ReadonlyMap<string, { name: string; sortCode: number | null }>;
  company: { name: string; registrationNumber: string | null };
  /** the currency of the sums; shekels when omitted */
  currency?: string | null;
  /**
   * The document the prior year's statements were finalized as, when they were: the comparatives
   * are the figures it printed. Null or omitted: the prior year is computed from the books.
   */
  priorFinal?: StatementsModel | null;
};

export type RetainedEarningsRoll = {
  /** the retained earnings item at the end of the year before; null without a balance sheet */
  opening: number | null;
  /** the year's result, positive for a profit; null without a profit and loss */
  profit: number | null;
  /** what was distributed in the year, positive; null without a balance sheet */
  dividend: number | null;
  /** opening plus profit less dividend; null when any of them is */
  closing: number | null;
};

/** One year as the statements show it. Amounts are whole agorot. */
export type YearColumn = {
  year: number;
  /** each account's balance at the end of the year, credit less debit */
  balances: ReadonlyMap<string, number>;
  /** each account's movement in the year, credit less debit */
  movements: ReadonlyMap<string, number>;
  /** null when the statement has no template */
  balanceSheet: StatementAmounts | null;
  profitAndLoss: StatementAmounts | null;
  /** null when the settings have no retained earnings movement */
  roll: RetainedEarningsRoll | null;
};

export type StatementsComputation = {
  input: StatementsInput;
  templates: Record<StatementKey, { name: string; index: TemplateIndex } | null>;
  claimingRows: Record<StatementKey, ClaimingRow[]>;
  claims: Record<StatementKey, StatementClaims | null>;
  /** the accounts under the dividend nodes, and the dividend nodes the template does not have */
  dividend: { accountIds: string[]; missingNodes: string[] };
  current: YearColumn;
  /** the year before, computed from the books the same way */
  prior: YearColumn;
  /** whether any account has a balance at the end of the prior year or a movement in it */
  priorHasFigures: boolean;
  /** the finalized statements of the year before, when the input has them */
  priorFinal: StatementsModel | null;
  accountName: (accountId: string) => string;
};

const agorotMap = (sums: AccountSums): Map<string, number> =>
  new Map(
    Object.entries(sums)
      .map(([accountId, sum]) => [accountId, agorotOf(sum)] as const)
      .filter(([, agorot]) => agorot !== 0),
  );

const added = (
  first: ReadonlyMap<string, number>,
  second: ReadonlyMap<string, number>,
): Map<string, number> => {
  const total = new Map(first);
  for (const [accountId, amount] of second) {
    const sum = (total.get(accountId) ?? 0) + amount;
    if (sum === 0) {
      total.delete(accountId);
    } else {
      total.set(accountId, sum);
    }
  }
  return total;
};

/** A row's amount as a credit: the year's result is positive for a profit whatever its row's side. */
export function asCredit(rows: readonly StatementRow[], key: string, amount: number): number {
  const row = rows.find(candidate => candidate.key === key);
  return row && row.kind !== 'heading' && row.side === 'debit' && amount !== 0 ? -amount : amount;
}

export function computeStatements(input: StatementsInput): StatementsComputation {
  const { settings, year } = input;
  const { statements, retainedEarnings } = settings;

  const templates = {} as StatementsComputation['templates'];
  const claimingRows = {} as StatementsComputation['claimingRows'];
  const claims = {} as StatementsComputation['claims'];
  for (const statement of STATEMENT_KEYS) {
    const template = input.templates[statement];
    templates[statement] = template
      ? { name: template.name, index: indexTemplate(template.nodes) }
      : null;
    claimingRows[statement] = claimingRowsOf(statements[statement]);
    claims[statement] = templates[statement]
      ? claimAccounts(claimingRows[statement], templates[statement].index)
      : null;
  }

  const dividendNodes = [...new Set(retainedEarnings?.dividendNodeIds ?? [])];
  const balanceSheetIndex = templates.balanceSheet?.index;
  const dividend = {
    accountIds: balanceSheetIndex
      ? [...new Set(dividendNodes.flatMap(nodeId => balanceSheetIndex.accountsUnder(nodeId)))]
      : [],
    missingNodes: balanceSheetIndex
      ? dividendNodes.filter(nodeId => !balanceSheetIndex.nodeIds.has(nodeId))
      : [],
  };

  const amountsOf = (
    statement: StatementKey,
    sums: ReadonlyMap<string, number>,
  ): StatementAmounts | null =>
    claims[statement]
      ? computeStatementAmounts(
          statements[statement],
          claimingRows[statement],
          claims[statement],
          accountId => sums.get(accountId) ?? 0,
        )
      : null;

  const movementsBefore = agorotMap(input.sums.beforePriorYear);
  const priorMovements = agorotMap(input.sums.priorYear);
  const currentMovements = agorotMap(input.sums.year);
  const balancesBefore = movementsBefore;
  const priorBalances = added(balancesBefore, priorMovements);
  const currentBalances = added(priorBalances, currentMovements);

  const balanceSheetBefore = amountsOf('balanceSheet', balancesBefore);

  const column = (
    columnYear: number,
    balances: ReadonlyMap<string, number>,
    movements: ReadonlyMap<string, number>,
    balanceSheetAtOpening: StatementAmounts | null,
  ): YearColumn => {
    const balanceSheet = amountsOf('balanceSheet', balances);
    const profitAndLoss = amountsOf('profitAndLoss', movements);
    let roll: RetainedEarningsRoll | null = null;
    if (retainedEarnings) {
      const opening = balanceSheetAtOpening
        ? (balanceSheetAtOpening.amounts.get(retainedEarnings.balanceSheetKey) ?? 0)
        : null;
      const profit = profitAndLoss
        ? asCredit(
            statements.profitAndLoss,
            retainedEarnings.profitKey,
            profitAndLoss.amounts.get(retainedEarnings.profitKey) ?? 0,
          )
        : null;
      // Dividend accounts are debited when a dividend is declared, so their movement is negative.
      const distributed = dividend.accountIds.reduce(
        (total, accountId) => total - (movements.get(accountId) ?? 0),
        0,
      );
      const dividendOfYear = balanceSheet ? distributed : null;
      roll = {
        opening,
        profit,
        dividend: dividendOfYear,
        closing:
          opening === null || profit === null || dividendOfYear === null
            ? null
            : opening + profit - dividendOfYear,
      };
    }
    return { year: columnYear, balances, movements, balanceSheet, profitAndLoss, roll };
  };

  const prior = column(year - 1, priorBalances, priorMovements, balanceSheetBefore);
  const current = column(year, currentBalances, currentMovements, prior.balanceSheet);

  return {
    input,
    templates,
    claimingRows,
    claims,
    dividend,
    current,
    prior,
    priorHasFigures: priorBalances.size > 0 || priorMovements.size > 0,
    // A copy of another year is not this year's prior year.
    priorFinal: input.priorFinal && input.priorFinal.year === year - 1 ? input.priorFinal : null,
    accountName: accountId => input.accounts.get(accountId)?.name ?? accountId,
  };
}
