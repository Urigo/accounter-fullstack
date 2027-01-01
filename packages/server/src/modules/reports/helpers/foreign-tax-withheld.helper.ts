import type { Injector } from 'graphql-modules';
import type { SecuritiesTaxCategoryIds } from '../../admin-context/helpers/securities-context.helper.js';
import { cancelledTradeType } from '../../foreign-securities/helpers/security-cancellations.helper.js';
import {
  currencyOfSecurityLabel,
  isCancelledExecution,
} from '../../foreign-securities/helpers/security-execution-enums.helper.js';
import { getWithheldTaxParts } from '../../foreign-securities/helpers/security-withheld-tax.helper.js';
import type { SecurityExecutionRow } from '../../foreign-securities/types.js';
import { classifySecurityExecution } from '../../ledger/helpers/foreign-securities-ledger.helper.js';
import type { DecoratedLedgerRecord } from './profit-and-loss.helper.js';
import { findRecordExecution } from './securities-semi-annual-report-data.helper.js';
import {
  ledgerEntityAmount,
  WITHHOLDING_SPLIT_TOLERANCE,
} from './securities-semi-annual-report.helper.js';

/*
 * What the year's ledger holds on the foreign withholding tax categories, taken apart.
 *
 * The securities ledger books the foreign tax and the Israeli tax withheld from a payment as one
 * amount, and books tax withheld on a bond redemption on the category of the bond's interest. Only
 * foreign tax on the dividends or the interest is a foreign tax credit against the Israeli tax on
 * them: Israeli tax the bank withheld is a payment on account. The bank's execution behind each
 * record says which tax it was, so the stored ledger does not have to.
 *
 * Records booked by hand have no execution. What they are taken for is a rule, and where the rule
 * could be wrong the tax report says what was assumed (see `foreignTaxCreditWarnings`).
 */

/** Below this, an amount is rounding rather than tax to report */
const MIN_AMOUNT = 0.005;

/** A foreign securities income whose foreign tax is credited, by its settings' keys */
const FOREIGN_INCOME_KINDS = [
  {
    kind: 'DIVIDEND',
    income: 'FOREIGN_DIVIDEND_INCOME',
    withholding: 'FOREIGN_DIVIDEND_WITHHOLDING_TAX',
  },
  {
    kind: 'INTEREST',
    income: 'FOREIGN_BOND_INTEREST_INCOME',
    withholding: 'FOREIGN_BOND_WITHHOLDING_TAX',
  },
] as const;

type ForeignIncomeKind = (typeof FOREIGN_INCOME_KINDS)[number]['kind'];

export type ForeignTaxOnIncome = {
  kind: ForeignIncomeKind;
  incomeTaxCategoryId: string;
  withholdingTaxCategoryId: string;
  /** The withholding category's balance for the year: every tax withheld, whoever withheld it */
  balance: number;
  /** The foreign tax withheld on this income: what may be credited */
  foreignTax: number;
};

/** Ledger lines something had to be assumed about: their total size, and the days they are booked on */
export type AssumedLines = { amount: number; dates: string[] };

export type ForeignTaxWithheld = {
  /** Per kind of income with both of its tax categories set */
  income: ForeignTaxOnIncome[];
  /** Israeli tax the bank withheld, on the income or on bond redemptions: a payment on account */
  israeliTax: number;
  /** Foreign tax withheld on bond redemptions: not credited */
  disposalForeignTax: number;
  /** Tax on the income that the bank's executions do not tell apart: taken as foreign tax */
  untracedIncome: AssumedLines;
  /** Tax on payments with no income and no execution: taken as tax on bond redemptions */
  untracedDisposals: AssumedLines;
  /** Lines that are neither the bank's whole tax nor its foreign part: split by the bank's shares */
  mismatched: AssumedLines;
  /** Lines booked by hand that may not be foreign tax: taken as changes of the foreign tax */
  byHand: AssumedLines;
  /**
   * Amounts moved by hand to the tax authority that are not the tax that is not credited, and how
   * much of them is taken as that tax. The rest is taken as a change of the foreign tax.
   */
  movedToAuthority: AssumedLines & { taken: number };
};

/** The kind of payment an execution is, a cancellation by what it cancels, as the ledger books it */
const paymentKind = (execution: SecurityExecutionRow) =>
  classifySecurityExecution(
    isCancelledExecution(execution) ? { trade_type: cancelledTradeType(execution) } : execution,
  );

const near = (a: number, b: number) => Math.abs(a - b) <= WITHHOLDING_SPLIT_TOLERANCE;

function recordSlots(record: DecoratedLedgerRecord) {
  return (
    [
      [record.debit_entity1, record.debit_local_amount1, record.debit_foreign_amount1],
      [record.debit_entity2, record.debit_local_amount2, record.debit_foreign_amount2],
      [record.credit_entity1, record.credit_local_amount1, record.credit_foreign_amount1],
      [record.credit_entity2, record.credit_local_amount2, record.credit_foreign_amount2],
    ] as const
  ).flatMap(([entity, local, foreign]) =>
    entity
      ? [{ entity, local: Number(local ?? 0), foreign: foreign == null ? null : Number(foreign) }]
      : [],
  );
}

/**
 * The rate from the execution's settlement currency to the record's local amounts, read off the
 * lines beside the withholding one: that one may have been edited. Null when the record is in
 * another currency, or its lines do not agree on a rate.
 */
function settlementRate(
  record: DecoratedLedgerRecord,
  execution: SecurityExecutionRow,
  withholdingTaxCategoryId: string,
): number | null {
  if (currencyOfSecurityLabel(execution.settlement_currency) !== record.currency) {
    return null;
  }
  const lines = recordSlots(record).filter(({ entity }) => entity !== withholdingTaxCategoryId);
  // a record in the local currency has no foreign amounts
  if (lines.every(({ foreign }) => foreign == null)) {
    return 1;
  }
  const [largest] = lines
    .filter(({ foreign }) => !!foreign)
    .toSorted((a, b) => Math.abs(b.local) - Math.abs(a.local));
  if (!largest?.foreign || !largest.local) {
    return null;
  }
  const rate = largest.local / largest.foreign;
  return lines.every(({ local, foreign }) => near((foreign ?? 0) * rate, local)) ? rate : null;
}

/**
 * The Israeli part of a withholding line, by the execution behind it, and what is unsure about it.
 *
 * The line is split by the execution's shares while it is the tax the bank reports. A line edited
 * down to the foreign tax alone is all foreign, and one that is neither is still split by the
 * shares, and reported: also when the bank withheld one kind of tax only.
 */
function israeliPart(
  record: DecoratedLedgerRecord,
  execution: SecurityExecutionRow | null,
  withholdingTaxCategoryId: string,
  withheld: number,
): { israeli: number; doubt: 'UNTRACED' | 'MISMATCHED' | null } {
  const parts = execution && getWithheldTaxParts(execution);
  const total = parts ? parts.foreign + parts.israeli : 0;
  if (!execution || !parts || total === 0) {
    return { israeli: 0, doubt: 'UNTRACED' };
  }
  const byShares = (withheld * parts.israeli) / total;
  const rate = settlementRate(record, execution, withholdingTaxCategoryId);
  if (rate == null) {
    // one kind of tax needs no split, so an amount that cannot be compared leaves no doubt in it
    const oneKind = parts.foreign === 0 || parts.israeli === 0;
    return { israeli: byShares, doubt: oneKind ? null : 'MISMATCHED' };
  }
  if (near(withheld, total * rate)) {
    return { israeli: byShares, doubt: null };
  }
  // of two parts of one size, nothing says which was left
  if (near(withheld, parts.foreign * rate) && !near(parts.foreign * rate, parts.israeli * rate)) {
    return { israeli: 0, doubt: null };
  }
  return { israeli: byShares, doubt: 'MISMATCHED' };
}

/**
 * Whether a withholding line holds the foreign tax alone although the bank withheld Israeli tax too:
 * someone edited the Israeli tax out of it. Form 1323 reads such a line as the tax credit does.
 */
export function isForeignTaxAlone(
  record: DecoratedLedgerRecord,
  execution: SecurityExecutionRow,
  withholdingTaxCategoryId: string,
  withheld: number,
): boolean {
  if (getWithheldTaxParts(execution).israeli === 0) {
    return false;
  }
  const { israeli, doubt } = israeliPart(record, execution, withholdingTaxCategoryId, withheld);
  return israeli === 0 && doubt === null;
}

/**
 * The tax withheld on the foreign dividends and bond interest of the year, by kind and by who
 * withheld it. `records` are the year's, without the ones that settle a foreign tax credit.
 *
 * A record is traced to its execution as the semi-annual securities report does. What has no
 * execution is taken for:
 * - on a record of the income: foreign tax, as it is booked;
 * - on a payment of several lines with no income: tax on a bond redemption;
 * - by hand, against the tax authority: the tax that is not credited, up to its amount, being moved
 *   to where it is a payment on account; beyond it, a change of the foreign tax;
 * - by hand, against any other account: a change of the foreign tax.
 *
 * When all that is withheld is foreign tax on the income, `foreignTax` is the category's balance.
 */
export async function collectForeignTaxWithheld(
  injector: Injector,
  params: {
    ownerId: string;
    taxBusinessId: string;
    taxCategories: SecuritiesTaxCategoryIds;
    records: readonly DecoratedLedgerRecord[];
  },
): Promise<ForeignTaxWithheld> {
  const { ownerId, taxBusinessId, taxCategories, records } = params;
  const income = FOREIGN_INCOME_KINDS.flatMap(
    ({ kind, income, withholding }): ForeignTaxOnIncome[] => {
      const incomeTaxCategoryId = taxCategories[income];
      const withholdingTaxCategoryId = taxCategories[withholding];
      return incomeTaxCategoryId && withholdingTaxCategoryId
        ? [{ kind, incomeTaxCategoryId, withholdingTaxCategoryId, balance: 0, foreignTax: 0 }]
        : [];
    },
  );
  const noLines = (): AssumedLines => ({ amount: 0, dates: [] });
  const result: ForeignTaxWithheld = {
    income,
    israeliTax: 0,
    disposalForeignTax: 0,
    untracedIncome: noLines(),
    untracedDisposals: noLines(),
    mismatched: noLines(),
    byHand: noLines(),
    movedToAuthority: { ...noLines(), taken: 0 },
  };
  const assume = (lines: AssumedLines, amount: number, dates: readonly string[]) => {
    lines.amount += Math.abs(amount);
    lines.dates.push(...dates);
  };

  // The settings accept one withholding category for both kinds of income, so the lines are read
  // by category: each once
  const byCategory = Map.groupBy(income, kind => kind.withholdingTaxCategoryId);
  for (const [withholdingTaxCategoryId, kinds] of byCategory) {
    const withheldOf = (record: DecoratedLedgerRecord) =>
      -ledgerEntityAmount(record, withholdingTaxCategoryId);
    const lines = await Promise.all(
      records
        .filter(record => withheldOf(record) !== 0)
        .map(async record => ({
          record,
          withheld: withheldOf(record),
          execution: await findRecordExecution(injector, record, ownerId),
        })),
    );

    let israeliTax = 0;
    let disposalForeignTax = 0;
    let untracedDisposalTax = 0;
    let moved = 0;
    let byHand = 0;
    let foreignTaxOnly = kinds.length === 1;
    const movedDates: string[] = [];
    const byHandLines: { withheld: number; date: string }[] = [];
    for (const { record, withheld, execution } of lines) {
      for (const kind of kinds) {
        kind.balance += withheld;
      }
      const slots = recordSlots(record);
      const touches = (id: string) => slots.some(({ entity }) => entity === id);
      // only the ledger's own records carry a reference to what they book
      const executionKind = execution && record.reference1 ? paymentKind(execution) : null;
      const kind =
        kinds.find(({ incomeTaxCategoryId }) => touches(incomeTaxCategoryId)) ??
        kinds.find(({ kind }) => kind === executionKind) ??
        // the other income, booked on this category under other settings: as it is booked
        (executionKind === 'DIVIDEND' ||
        executionKind === 'INTEREST' ||
        income.some(({ incomeTaxCategoryId }) => touches(incomeTaxCategoryId))
          ? kinds[0]
          : undefined);
      const date = record.invoice_date;
      if (execution && getWithheldTaxParts(execution).israeli !== 0) {
        foreignTaxOnly = false;
      }

      if (kind) {
        const { israeli, doubt } = israeliPart(
          record,
          execution,
          withholdingTaxCategoryId,
          withheld,
        );
        israeliTax += israeli;
        kind.foreignTax += withheld - israeli;
        if (doubt) {
          assume(doubt === 'UNTRACED' ? result.untracedIncome : result.mismatched, withheld, [
            date,
          ]);
        }
        continue;
      }

      // redemptions are of bonds, so their tax is on the category of the interest
      const isDisposal =
        !!executionKind || (slots.length > 2 && kinds.some(({ kind }) => kind === 'INTEREST'));
      if (isDisposal) {
        const { israeli, doubt } = israeliPart(
          record,
          execution,
          withholdingTaxCategoryId,
          withheld,
        );
        if (doubt === 'UNTRACED') {
          // whose tax it was is not known, only that it is not on the income
          untracedDisposalTax += withheld;
          assume(result.untracedDisposals, withheld, [date]);
          continue;
        }
        israeliTax += israeli;
        disposalForeignTax += withheld - israeli;
        if (doubt) {
          assume(result.mismatched, withheld, [date]);
        }
        continue;
      }

      if (touches(taxBusinessId)) {
        moved -= withheld;
        movedDates.push(date);
      } else {
        byHand += withheld;
        // a booking and its reversal leave nothing to say
        const reversed = byHandLines.findIndex(
          line => Math.abs(line.withheld + withheld) < MIN_AMOUNT,
        );
        if (reversed === -1) {
          byHandLines.push({ withheld, date });
        } else {
          byHandLines.splice(reversed, 1);
        }
      }
    }

    const notCredited = israeliTax + disposalForeignTax + untracedDisposalTax;
    const taken = Math.min(Math.max(0, moved), Math.max(0, notCredited));
    const change = byHand - (moved - taken);
    // a change of the foreign tax does not say of which income: it is shared by what each has
    const weights = kinds.map(({ foreignTax }) => Math.max(0, foreignTax));
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    for (const [index, kind] of kinds.entries()) {
      const share = totalWeight > 0 ? weights[index] / totalWeight : index === 0 ? 1 : 0;
      kind.foreignTax += change * share;
    }

    result.israeliTax += israeliTax;
    result.disposalForeignTax += disposalForeignTax;
    // beside foreign tax on one kind of income only, there is no other tax a record by hand could
    // give back. One that adds tax may still be adding Israeli tax
    const certain = Math.abs(notCredited) < MIN_AMOUNT && foreignTaxOnly;
    for (const { withheld, date } of byHandLines) {
      if (!certain || withheld > 0) {
        assume(result.byHand, withheld, [date]);
      }
    }
    // more than this year's tax that is not credited, such as Israeli tax of an earlier year
    if (Math.abs(moved) >= MIN_AMOUNT && !near(moved, israeliTax) && !near(moved, notCredited)) {
      assume(result.movedToAuthority, moved, movedDates);
      result.movedToAuthority.taken += taken;
    }
  }

  return result;
}

/** The figures of a year kept as it was reported, and as they would be with only foreign tax on income credited */
export type LockedForeignTaxCredit = Record<
  'reported' | 'corrected',
  { foreignTaxCredit: number; currentTaxExpense: number; capitalLoss: number }
>;

/**
 * What the reports say about the tax withheld on foreign securities. None in a year whose withheld
 * tax is all foreign tax on income, by the bank's executions.
 * - `warnings`: what may make the credit wrong, or needs a decision.
 * - `notes`: Israeli tax that is not credited and where it goes; nothing is wrong with the figures.
 */
export function foreignTaxCreditWarnings(
  year: number,
  withheld: ForeignTaxWithheld,
  locked: LockedForeignTaxCredit | null,
): { warnings: string[]; notes: string[] } {
  const shown = (amount: number) => (Math.round(amount * 100) / 100).toFixed(2);
  const shownDates = (dates: readonly string[]) => [...new Set(dates)].toSorted().join(', ');
  const some = (amount: number) => Math.abs(amount) >= MIN_AMOUNT;
  const warnings: string[] = [];
  // the name ends in "Warnings" for the check of the Hebrew texts, which finds messages by it
  const noteWarnings: string[] = [];
  const { israeliTax, disposalForeignTax } = withheld;

  if (locked) {
    const { reported, corrected } = locked;
    if (
      some(reported.foreignTaxCredit - corrected.foreignTaxCredit) ||
      some(reported.currentTaxExpense - corrected.currentTaxExpense) ||
      some(reported.capitalLoss - corrected.capitalLoss)
    ) {
      warnings.push(
        `The foreign tax credit of ${year}, ${shown(reported.foreignTaxCredit)}, is of everything booked on the withholding tax categories of foreign securities. Of the foreign tax on dividends and bond interest alone it is ${shown(corrected.foreignTaxCredit)}, the annual tax before it is ${shown(corrected.currentTaxExpense)} instead of ${shown(reported.currentTaxExpense)}, and the capital loss to carry forward is ${shown(corrected.capitalLoss)} instead of ${shown(reported.capitalLoss)}. The ledger of ${year} is locked, so the year stays as it was reported: decide with the accountant whether to amend it`,
      );
    }
  } else {
    if (some(israeliTax)) {
      noteWarnings.push(
        `The bank withheld ${shown(israeliTax)} of Israeli tax on foreign securities in ${year}. It is a payment on account of the year's tax (code 010 of form 1214), so it is not part of the foreign tax credit`,
      );
    }
    if (some(disposalForeignTax)) {
      warnings.push(
        `Foreign tax of ${shown(disposalForeignTax)} was withheld on bond redemptions in ${year}. It is not credited: decide with the accountant whether it can be credited against the tax on the gain`,
      );
    }
  }

  const { untracedIncome, untracedDisposals, mismatched, byHand, movedToAuthority } = withheld;
  if (some(untracedIncome.amount)) {
    warnings.push(
      `Tax of ${shown(untracedIncome.amount)} withheld on foreign dividends or bond interest (booked on ${shownDates(untracedIncome.dates)}) could not be matched to the tax the bank reports. It is taken as foreign tax: check that none of it is Israeli tax`,
    );
  }
  if (some(untracedDisposals.amount)) {
    warnings.push(
      `Tax of ${shown(untracedDisposals.amount)} withheld on payments that are neither dividends nor interest (booked on ${shownDates(untracedDisposals.dates)}) could not be matched to the tax the bank reports. It is taken as tax on bond redemptions, which is not foreign tax on income: check what it was withheld on`,
    );
  }
  if (some(mismatched.amount)) {
    warnings.push(
      `Tax of ${shown(mismatched.amount)} withheld on foreign securities (booked on ${shownDates(mismatched.dates)}) is not the amount the bank reports. It is split into foreign and Israeli tax by the bank's shares: check how much of it is foreign tax`,
    );
  }
  if (some(byHand.amount)) {
    warnings.push(
      `Records of ${shown(byHand.amount)} on the withholding tax categories of foreign securities (booked on ${shownDates(byHand.dates)}) belong to no dividend, interest or redemption. They are taken as changes of the foreign tax on dividends and interest: check that they are not Israeli tax or tax on redemptions`,
    );
  }
  if (some(movedToAuthority.amount)) {
    warnings.push(
      `Records booked on ${shownDates(movedToAuthority.dates)} moved ${shown(movedToAuthority.amount)} between the withholding tax categories of foreign securities and the tax authority. Of it, ${shown(movedToAuthority.taken)} is taken as tax that is not credited, and the rest as a change of the foreign tax: check which tax was moved, and of which year`,
    );
  }

  return { warnings, notes: noteWarnings };
}
