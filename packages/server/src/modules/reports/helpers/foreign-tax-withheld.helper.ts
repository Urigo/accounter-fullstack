import type { Injector } from 'graphql-modules';
import type { SecuritiesTaxCategoryIds } from '../../admin-context/helpers/securities-context.helper.js';
import { cancelledTradeType } from '../../foreign-securities/helpers/security-cancellations.helper.js';
import { isCancelledExecution } from '../../foreign-securities/helpers/security-execution-enums.helper.js';
import { getWithheldTaxParts } from '../../foreign-securities/helpers/security-withheld-tax.helper.js';
import type { SecurityExecutionRow } from '../../foreign-securities/types.js';
import { classifySecurityExecution } from '../../ledger/helpers/foreign-securities-ledger.helper.js';
import type { DecoratedLedgerRecord } from './profit-and-loss.helper.js';
import { findRecordExecution } from './securities-semi-annual-report-data.helper.js';
import {
  ledgerEntityAmount,
  splitIncomeWithholding,
} from './securities-semi-annual-report.helper.js';

/*
 * What the year's ledger holds on the foreign withholding tax categories, taken apart.
 *
 * The securities ledger books the foreign tax and the Israeli tax withheld from a payment as one
 * amount, and books tax withheld on a bond redemption on the category of the bond's interest. Only
 * foreign tax on the dividends or the interest is a foreign tax credit against the Israeli tax on
 * them: Israeli tax the bank withheld is a payment on account. The bank's execution behind each
 * record says which tax it was, so the stored ledger does not have to.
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

export type ForeignTaxWithheld = {
  incomeTaxCategoryId: string;
  withholdingTaxCategoryId: string;
  /** The withholding category's balance for the year: every tax withheld, whoever withheld it */
  balance: number;
  /** The foreign tax withheld on this income: what may be credited */
  foreignTax: number;
  /** Israeli tax the bank withheld on this income: a payment on account */
  israeliTax: number;
  /** Israeli tax withheld on bond redemptions, booked on the same category: a payment on account */
  disposalIsraeliTax: number;
  /** Foreign tax withheld on bond redemptions, booked on the same category: not credited */
  disposalForeignTax: number;
  /** The size of the lines whose tax the bank's executions do not tell apart */
  untraced: number;
};

/** The kind of payment an execution is, a cancellation by what it cancels, as the ledger books it */
const paymentKind = (execution: SecurityExecutionRow) =>
  classifySecurityExecution(
    isCancelledExecution(execution) ? { trade_type: cancelledTradeType(execution) } : execution,
  );

/**
 * The tax withheld on the foreign dividends and bond interest of the year, by kind and by who
 * withheld it. `records` are the year's, without the ones that settle a foreign tax credit.
 *
 * A record is traced to its execution as the semi-annual securities report does, and its line is
 * split by the execution's shares. A line with nothing to split it by is taken as foreign tax, as it
 * is booked. When everything withheld is foreign tax on the income, `foreignTax` is the category's
 * balance exactly.
 */
export async function collectForeignTaxWithheld(
  injector: Injector,
  params: {
    ownerId: string;
    taxCategories: SecuritiesTaxCategoryIds;
    records: readonly DecoratedLedgerRecord[];
  },
): Promise<ForeignTaxWithheld[]> {
  const { ownerId, taxCategories, records } = params;
  const configured = FOREIGN_INCOME_KINDS.flatMap(({ kind, income, withholding }) => {
    const incomeTaxCategoryId = taxCategories[income];
    const withholdingTaxCategoryId = taxCategories[withholding];
    return incomeTaxCategoryId && withholdingTaxCategoryId
      ? [{ kind, incomeTaxCategoryId, withholdingTaxCategoryId }]
      : [];
  });

  return Promise.all(
    configured.map(async ({ kind, incomeTaxCategoryId, withholdingTaxCategoryId }) => {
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

      const result: ForeignTaxWithheld = {
        incomeTaxCategoryId,
        withholdingTaxCategoryId,
        balance: 0,
        foreignTax: 0,
        israeliTax: 0,
        disposalIsraeliTax: 0,
        disposalForeignTax: 0,
        untraced: 0,
      };
      const otherIncomeTaxCategoryIds = configured
        .filter(other => other.kind !== kind)
        .map(other => other.incomeTaxCategoryId);
      const touches = (record: DecoratedLedgerRecord, taxCategoryId: string | undefined) =>
        !!taxCategoryId && ledgerEntityAmount(record, taxCategoryId) !== 0;
      const sourceOf = (record: DecoratedLedgerRecord, execution: SecurityExecutionRow | null) => {
        if (touches(record, incomeTaxCategoryId)) {
          return kind;
        }
        // the settings accept one withholding category for both kinds of income
        if (otherIncomeTaxCategoryIds.some(id => touches(record, id))) {
          return 'OTHER_INCOME';
        }
        if (execution) {
          const executionKind = paymentKind(execution);
          return executionKind === kind
            ? kind
            : executionKind === 'DIVIDEND' || executionKind === 'INTEREST'
              ? 'OTHER_INCOME'
              : 'DISPOSAL';
        }
        return touches(record, taxCategories.FOREIGN_SECURITIES_SALE_GAIN) ? 'DISPOSAL' : 'BY_HAND';
      };

      let otherIncomeTax = 0;
      let bookedByHand = 0;
      let bookedByHandSize = 0;
      for (const { record, withheld, execution } of lines) {
        result.balance += withheld;
        const source = sourceOf(record, execution);
        if (source === 'BY_HAND') {
          bookedByHand += withheld;
          bookedByHandSize += Math.abs(withheld);
          continue;
        }
        // redemptions are of bonds: on a category shared by both kinds they are the interest's
        if (source === 'OTHER_INCOME' || (source === 'DISPOSAL' && kind === 'DIVIDEND')) {
          otherIncomeTax += withheld;
          continue;
        }
        const parts = execution && getWithheldTaxParts(execution);
        if (!parts || parts.foreign + parts.israeli === 0) {
          result.untraced += Math.abs(withheld);
        }
        const israeli =
          parts && parts.israeli !== 0
            ? splitIncomeWithholding({ locality: 'FOREIGN', withheld, parts, rate: null }).israeli
            : 0;
        if (source === 'DISPOSAL') {
          result.disposalIsraeliTax += israeli;
          result.disposalForeignTax += withheld - israeli;
        } else {
          result.israeliTax += israeli;
        }
      }

      const notCredited =
        result.israeliTax + result.disposalIsraeliTax + result.disposalForeignTax + otherIncomeTax;
      // a credit booked by hand beside tax that is not credited is most likely that tax being moved
      // to the tax authority, so it is not taken off the foreign tax before that tax is used up
      const movedByHand = Math.min(Math.max(0, -bookedByHand), Math.max(0, notCredited));
      if (notCredited >= MIN_AMOUNT) {
        result.untraced += bookedByHandSize;
      }
      result.foreignTax = result.balance - notCredited + movedByHand;
      return result;
    }),
  );
}

/** A locked year's figures as reported, and as they would be with only foreign tax on income credited */
export type LockedForeignTaxCredit = {
  foreignTaxCredit: number;
  currentTaxExpense: number;
  /** The same, as the year was reported */
  reportedForeignTaxCredit: number;
  reportedCurrentTaxExpense: number;
};

/**
 * The warnings of the tax report about the tax withheld on foreign securities: what is not credited
 * as foreign tax and where it goes, and what could not be told apart. None in a year with foreign
 * tax on income only.
 */
export function foreignTaxCreditWarnings(
  year: number,
  withheld: readonly ForeignTaxWithheld[],
  locked: LockedForeignTaxCredit | null,
): string[] {
  const total = (amountOf: (kind: ForeignTaxWithheld) => number) =>
    withheld.reduce((sum, kind) => sum + amountOf(kind), 0);
  const shown = (amount: number) => (Math.round(amount * 100) / 100).toFixed(2);
  const warnings: string[] = [];

  if (locked) {
    const same = (a: number, b: number) => Math.abs(a - b) < MIN_AMOUNT;
    if (
      same(locked.foreignTaxCredit, locked.reportedForeignTaxCredit) &&
      same(locked.currentTaxExpense, locked.reportedCurrentTaxExpense)
    ) {
      return [];
    }
    warnings.push(
      `The foreign tax credit of ${year}, ${shown(locked.reportedForeignTaxCredit)}, counts Israeli tax or tax withheld on bond redemptions. Without them the credit is ${shown(locked.foreignTaxCredit)}, and the annual tax before it is ${shown(locked.currentTaxExpense)} instead of ${shown(locked.reportedCurrentTaxExpense)}. The ledger of ${year} is locked, so the year stays as it was reported: decide with the accountant whether to amend it`,
    );
  } else {
    const israeli = total(kind => kind.israeliTax + kind.disposalIsraeliTax);
    if (Math.abs(israeli) >= MIN_AMOUNT) {
      warnings.push(
        `The bank withheld ${shown(israeli)} of Israeli tax on foreign securities in ${year}. It is a payment on account of the year's tax (code 010 of form 1214), so it is not part of the foreign tax credit`,
      );
    }
    const disposals = total(kind => kind.disposalForeignTax);
    if (Math.abs(disposals) >= MIN_AMOUNT) {
      warnings.push(
        `Foreign tax of ${shown(disposals)} was withheld on bond redemptions in ${year}. It is not credited: decide with the accountant whether it can be credited against the tax on the gain`,
      );
    }
    const untraced = total(kind => kind.untraced);
    if (untraced >= MIN_AMOUNT) {
      warnings.push(
        `Tax of ${shown(untraced)} on the withholding tax categories of foreign securities in ${year} could not be matched to the tax the bank reports, so the foreign tax credit may be wrong: check whether it is foreign or Israeli tax`,
      );
    }
  }

  return warnings;
}
