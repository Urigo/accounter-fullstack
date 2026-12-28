import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
import {
  AccountingMethod,
  AccountingSystem,
  AuditOpinionType,
  BusinessType,
  CurrencyType,
  IFRSReportingOption,
  IndividualOrCompanyEnum,
  ReportData,
  ReportEntry,
  ReportingMethod,
  validateData,
  YesNo,
} from '@accounter/shaam6111-generator';
import type * as SchemaTypes from '../../../__generated__/types.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { ClassificationTimeline } from '../../financial-entities/helpers/classification-history.helper.js';
import { AdminBusinessesProvider } from '../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import { IGetAllFinancialEntitiesResult } from '../../financial-entities/types.js';
import {
  loadStatementTemplateNames,
  loadStatementTemplates,
} from '../../financial-statements/helpers/templates.helper.js';
import { mapReport1214ProfileRow } from '../../report-1214/helpers/report-1214-profile.helper.js';
import { Report1214ProfileProvider } from '../../report-1214/providers/report-1214-profile.provider.js';
import type { IGetAllSortCodesResult } from '../../sort-codes/types.js';
import {
  Shaam6111SettingsProvider,
  type Shaam6111HeaderSettings,
} from '../providers/shaam6111-settings.provider.js';
import { loadAnnualTaxData } from './annual-tax-data.helper.js';
import { loadCompanyIdentity } from './company-identity.helper.js';
import { calculateDepreciationAmount } from './depreciation-report.helper.js';
import { splitReportBySign } from './dynamic-report-sign-split.helper.js';
import type { DynamicReportNodeType } from './dynamic-report.helper.js';
import {
  BALANCE_SHEET_SUMMARY_CODES,
  bookDepreciationOfYear,
  balanceSheetPlacements,
  buildBalanceSheetEntries,
  buildProfitAndLoss,
  buildTaxAdjustmentEntries,
  fileEntries,
  isBalanceSheetCode,
  isCorporateRegistrationNumber,
  isNettedBalanceSheetCode,
  isProfitLossCode,
  netAmountsByFinancialEntity,
  PROFIT_LOSS_SUMMARY_CODES,
  profitAndLossMatchesBooks,
  retainedProfitFromProfitAndLoss,
  selectWithholdingTaxFileNumber,
  SHAAM6111_MISSING_ADMIN_CONTEXT_MESSAGE,
  SHAAM6111_MISSING_VAT_NUMBER_MESSAGE,
  type Shaam6111BalanceSheetPlacement,
  type Shaam6111Counterparty,
  type Shaam6111Entry,
  type Shaam6111Issue,
  type Shaam6111TaxAdjustmentInputs,
} from './shaam6111-computation.helper.js';
import { taxRateConsistencyIssues } from './shaam6111-tax-rate.helper.js';
import { unsummarisedBusinessTripsWarning } from './tax.helper.js';

/** The SHAAM 6111 file name, per the software-houses specification (IKSP/DKASPI.DAT). */
export const SHAAM_6111_FILE_NAME = 'DKASPI.DAT';

/** Balance sheet line of retained earnings (רווח (הפסד) שנצבר). */
export const RETAINED_EARNINGS_CODE = 9980;

/** The header's business description (תאור העסק) holds up to 50 characters. */
const BUSINESS_DESCRIPTION_MAX_LENGTH = 50;

/**
 * Resolves each financial entity's 6111 code: its own IRS code, or else the default IRS code of
 * its owner's sort code (the same fallback used when an entity is created). A sort code of another
 * business with the same key never applies.
 */
export function irsCodesByEntity(
  financialEntities: readonly Pick<
    IGetAllFinancialEntitiesResult,
    'id' | 'irs_code' | 'sort_code' | 'owner_id'
  >[],
  defaultIrsCodeBySortCode: ReadonlyMap<string, number>,
): Map<string, number> {
  const irsCodes = new Map<string, number>();
  for (const entity of financialEntities) {
    const irsCode =
      entity.irs_code ??
      (entity.sort_code == null
        ? undefined
        : defaultIrsCodeBySortCode.get(`${entity.owner_id}:${entity.sort_code}`));
    if (irsCode != null) {
      irsCodes.set(entity.id, irsCode);
    }
  }
  return irsCodes;
}

/**
 * The 6111 code of every financial entity as classified in a tax year, as the report places it:
 * its own IRS code of that year, or else the default IRS code its sort code of that year had then
 * (`irsCodesByEntity`), and the admin context's dividend category, when it has no IRS code of its
 * own, as an appropriation of retained earnings (9980), never left out of the report. Anything that
 * checks the books before the report (the annual audit) must resolve codes here.
 */
export function reportIrsCodesAt({
  financialEntities,
  sortCodes,
  classificationTimeline,
  dividendTaxCategoryId,
}: {
  financialEntities: readonly IGetAllFinancialEntitiesResult[];
  sortCodes: readonly IGetAllSortCodesResult[];
  classificationTimeline: Pick<ClassificationTimeline, 'entitiesAt' | 'sortCodesAt'>;
  dividendTaxCategoryId?: string | null;
}): (classifiedYear: number) => Map<string, number> {
  return classifiedYear => {
    const defaultIrsCodeBySortCode = new Map<string, number>();
    for (const sortCode of classificationTimeline.sortCodesAt(sortCodes, classifiedYear)) {
      if (sortCode.default_irs_code != null) {
        defaultIrsCodeBySortCode.set(
          `${sortCode.owner_id}:${sortCode.key}`,
          sortCode.default_irs_code,
        );
      }
    }
    const codes = irsCodesByEntity(
      classificationTimeline.entitiesAt(financialEntities, classifiedYear),
      defaultIrsCodeBySortCode,
    );
    if (dividendTaxCategoryId && !codes.has(dividendTaxCategoryId)) {
      codes.set(dividendTaxCategoryId, RETAINED_EARNINGS_CODE);
    }
    return codes;
  };
}

/** Whether a balance reaches the report: it is filed in whole shekels, so less than half is none. */
export function hasReportBalance(amount: number): boolean {
  return Math.round(amount) !== 0;
}

/** Why the report cannot place an entity's balance on a 6111 line */
export type ReportPlacementProblem = 'NO_IRS_CODE' | 'NOT_A_REPORT_LINE';

/**
 * Whether the report can place a balance under `irsCode`: `NO_IRS_CODE` without one, and
 * `NOT_A_REPORT_LINE` for a code that is not a P&L or balance sheet line (a typo, a tax-adjustment
 * code, or a summary code, which is always computed from its lines). Null when it can.
 */
export function reportPlacementProblem(irsCode: number | undefined): ReportPlacementProblem | null {
  if (irsCode == null) {
    return 'NO_IRS_CODE';
  }
  const isLeaf =
    (isProfitLossCode(irsCode) && !PROFIT_LOSS_SUMMARY_CODES.has(irsCode)) ||
    (isBalanceSheetCode(irsCode) && !BALANCE_SHEET_SUMMARY_CODES.has(irsCode));
  return isLeaf ? null : 'NOT_A_REPORT_LINE';
}

/**
 * The entities whose balance the report leaves out: a balance up to year end (credit − debit,
 * `cumulativeNetByEntity`) that `reportPlacementProblem` cannot place under its code of the report
 * year. Without a usable code an entity's section is unknown, and either way the balance is
 * missing from the balance sheet, on its own line or through retained earnings. Anything that
 * checks the books before the report (the annual audit) must use this.
 */
export function unplacedReportBalances(
  cumulativeNetByEntity: ReadonlyMap<string, number>,
  irsCodeByEntity: ReadonlyMap<string, number>,
): Map<string, { amount: number; problem: ReportPlacementProblem }> {
  const unplaced = new Map<string, { amount: number; problem: ReportPlacementProblem }>();
  for (const [entityId, amount] of cumulativeNetByEntity) {
    if (!hasReportBalance(amount)) {
      continue;
    }
    const problem = reportPlacementProblem(irsCodeByEntity.get(entityId));
    if (problem) {
      unplaced.set(entityId, { amount, problem });
    }
  }
  return unplaced;
}

/**
 * The net amount of every entity from the start of the books, split by the 6111 code each year's
 * amounts belong to, for books where a classification changed from some tax year on. An amount of
 * a year in which the entity had a profit and loss code keeps that code: it was reported as
 * profit or loss, and is part of the retained earnings whatever the entity is now. Any other
 * amount is a balance, and the whole balance sits on the entity's balance sheet line of the
 * report year. When the report year's code is not a balance sheet line, the balance sits on the
 * last balance sheet line the entity had: an entity has one balance, which the balance sheet then
 * places by its sign, so its parts must not stay on the lines of each earlier year. The keys of
 * both maps are an entity and a code, not an entity alone.
 */
export function cumulativeNetByYearlyClassification(
  ledgerByYear: ReadonlyMap<number, Parameters<typeof netAmountsByFinancialEntity>[0]>,
  reportYearIrsCodes: ReadonlyMap<string, number>,
  irsCodesAt: (year: number) => ReadonlyMap<string, number>,
): { net: Map<string, number>; irsCodes: Map<string, number> } {
  const net = new Map<string, number>();
  const irsCodes = new Map<string, number>();
  const years = [...ledgerByYear.keys()].sort((a, b) => a - b);
  const codesByYear = new Map(years.map(year => [year, irsCodesAt(year)]));
  // The balance sheet line of each entity in the last year it had one
  const lastBalanceSheetCode = new Map<string, number>();
  for (const year of years) {
    for (const [entityId, code] of codesByYear.get(year)!) {
      if (isBalanceSheetCode(code)) {
        lastBalanceSheetCode.set(entityId, code);
      }
    }
  }
  for (const recordsYear of years) {
    const yearIrsCodes = codesByYear.get(recordsYear)!;
    for (const [entityId, amount] of netAmountsByFinancialEntity(ledgerByYear.get(recordsYear)!)) {
      const then = yearIrsCodes.get(entityId);
      const now = reportYearIrsCodes.get(entityId);
      const code =
        then != null && isProfitLossCode(then)
          ? then
          : now != null && isBalanceSheetCode(now)
            ? now
            : (lastBalanceSheetCode.get(entityId) ?? then ?? now);
      const key = `${entityId}:${code ?? ''}`;
      net.set(key, (net.get(key) ?? 0) + amount);
      if (code != null) {
        irsCodes.set(key, code);
      }
    }
  }
  return { net, irsCodes };
}

/** The entity of a balance's key: the keys of a yearly classification are an entity and a code. */
const entityIdOfKey = (entityKey: string): string => entityKey.split(':')[0];

/**
 * What the balance sheet knows about each business: whether it is in the reporting business's
 * country, and whether it is one of its customers. Tax categories have no entry.
 */
export function counterpartiesById(
  businesses: ReadonlyArray<{ id: string; country: string | null }>,
  clientBusinessIds: Iterable<string>,
  locality: string | null | undefined,
): Map<string, Shaam6111Counterparty> {
  const clients = new Set(clientBusinessIds);
  const counterparties = new Map<string, Shaam6111Counterparty>();
  if (!locality) {
    // without the reporting business's own country nothing is local or abroad
    return counterparties;
  }
  for (const { id, country } of businesses) {
    if (country) {
      counterparties.set(id, { isLocal: country === locality, isClient: clients.has(id) });
    }
  }
  return counterparties;
}

/**
 * A warning for the debit balances mapped to advances from customers (9370) that were reported as
 * local customers (7310) because nothing says who the counterparty is.
 */
export function assumedPlacementIssues(
  placements: readonly Shaam6111BalanceSheetPlacement[],
  nameOf: (entityId: string) => string,
): Shaam6111Issue[] {
  const assumed = placements.filter(placement => placement.isAssumed);
  if (assumed.length === 0) {
    return [];
  }
  const names = assumed.map(placement => nameOf(entityIdOfKey(placement.entityKey)));
  return [
    {
      severity: 'WARNING',
      path: 'mapping',
      message: `Accounts mapped to advances from customers (9370) that have a debit balance and are not businesses are reported as local customers (7310), because nothing says whether each is a customer or a supplier: ${names.slice(0, 10).join(', ')}${names.length > 10 ? ', …' : ''}`,
    },
  ];
}

/**
 * The accounts that form 6111 and a balance sheet template of the dynamic report put on different
 * sides: form 6111 reports the account on the other side of the line it is mapped to and the
 * template shows it where it is placed, or the other way round. The financial statements are built
 * from the same template, so they differ from the form in the same accounts.
 *
 * Only accounts the template has are compared. The accounts of the positions with the state are
 * left out: form 6111 nets them (income tax, other government institutions), so one account's
 * side says nothing.
 *
 * @param debitPositiveBalance the balance of an account at the year's end, as the template shows it
 * @returns the entity ids, in the order of `placements`
 */
export function balanceSheetSideMismatches(
  placements: readonly Shaam6111BalanceSheetPlacement[],
  template: readonly DynamicReportNodeType[],
  debitPositiveBalance: (entityId: string) => number | undefined,
): string[] {
  const leaves = new Set(template.filter(node => !node.droppable).map(node => String(node.id)));
  const movedByTemplate = new Set(
    splitReportBySign(template, debitPositiveBalance)
      .filter(node => 'shownFrom' in node && node.shownFrom)
      .map(node => String(node.id)),
  );
  const mismatches: string[] = [];
  for (const placement of placements) {
    const entityId = entityIdOfKey(placement.entityKey);
    if (
      leaves.has(entityId) &&
      !isNettedBalanceSheetCode(placement.code) &&
      placement.isOnOtherSide !== movedByTemplate.has(entityId) &&
      !mismatches.includes(entityId)
    ) {
      mismatches.push(entityId);
    }
  }
  return mismatches;
}

/**
 * A warning when form 6111 and the year's balance sheet template (the annual audit's final one,
 * else its working one) put accounts on different sides. No template for the year: nothing to
 * compare, and no issue.
 */
async function balanceSheetTemplateIssues(
  injector: Injector,
  ownerId: string,
  year: number,
  placements: readonly Shaam6111BalanceSheetPlacement[],
  cumulativeNetByEntity: ReadonlyMap<string, number>,
  nameOf: (entityId: string) => string,
): Promise<Shaam6111Issue[]> {
  const names = await loadStatementTemplateNames(injector, ownerId, year);
  if (!names.balanceSheet) {
    return [];
  }
  const { balanceSheet: template } = await loadStatementTemplates(injector, ownerId, {
    balanceSheet: names.balanceSheet,
    profitAndLoss: null,
  });
  if (!template) {
    return [];
  }
  const mismatches = balanceSheetSideMismatches(placements, template, entityId => {
    const net = cumulativeNetByEntity.get(entityId);
    // the ledger nets credit less debit; the template shows a debit as positive
    return net === undefined || net === 0 ? net : -net;
  });
  if (mismatches.length === 0) {
    return [];
  }
  const accounts = mismatches.map(nameOf);
  return [
    {
      severity: 'WARNING',
      path: 'balanceSheet',
      message: `Form 6111 and the dynamic report template "${names.balanceSheet}", which the financial statements are built from, show these accounts on different sides of the balance sheet. In the template, set "Accounts on the other side" on the branch of each, or change its IRS code: ${accounts.slice(0, 10).join(', ')}${accounts.length > 10 ? ', …' : ''}`,
    },
  ];
}

const formatAmount = (amount: number) =>
  Math.round(amount).toLocaleString('en-US', { maximumFractionDigits: 0 });

/**
 * Flags entities whose balance can't reach the report: no IRS code at all, or an IRS code that
 * is not a P&L / balance sheet line (a typo, a tax-adjustment code, or a summary code, which is
 * always computed from its lines). Groups them per sort code so a large client list stays short.
 */
function mappingIssues(
  cumulativeNetByEntity: ReadonlyMap<string, number>,
  financialEntitiesById: ReadonlyMap<string, IGetAllFinancialEntitiesResult>,
  irsCodeByEntity: ReadonlyMap<string, number>,
  sortCodeNames: ReadonlyMap<number, string>,
): Shaam6111Issue[] {
  const unmappedBySortCode = new Map<number | null, { total: number; names: string[] }>();
  const invalidCodes: string[] = [];
  for (const [entityId, { amount, problem }] of unplacedReportBalances(
    cumulativeNetByEntity,
    irsCodeByEntity,
  )) {
    const entity = financialEntitiesById.get(entityId);
    if (problem === 'NOT_A_REPORT_LINE') {
      invalidCodes.push(`${entity?.name ?? entityId} (${irsCodeByEntity.get(entityId)})`);
      continue;
    }
    const sortCode = entity?.sort_code ?? null;
    const group = unmappedBySortCode.get(sortCode) ?? { total: 0, names: [] };
    group.total += amount;
    group.names.push(entity?.name ?? entityId);
    unmappedBySortCode.set(sortCode, group);
  }

  const issues: Shaam6111Issue[] = [];
  for (const [sortCode, { total, names }] of [...unmappedBySortCode.entries()].sort(
    ([a], [b]) => (a ?? 0) - (b ?? 0),
  )) {
    const sortCodeLabel =
      sortCode == null
        ? 'without a sort code'
        : `in sort code ${sortCode}${sortCodeNames.has(sortCode) ? ` (${sortCodeNames.get(sortCode)})` : ''}`;
    const examples = names.slice(0, 5).join(', ') + (names.length > 5 ? ', …' : '');
    issues.push({
      severity: 'WARNING',
      path: 'mapping',
      message: `${names.length} ${names.length === 1 ? 'entity' : 'entities'} ${sortCodeLabel} with a balance of ${formatAmount(total)} (credit − debit, up to year end) have no IRS code and are left out of the report: ${examples}`,
    });
  }
  if (invalidCodes.length) {
    issues.push({
      severity: 'WARNING',
      path: 'mapping',
      message: `Entities mapped to an IRS code that is not a 6111 P&L or balance sheet line (or is a total, which is always computed) are left out of the report: ${invalidCodes.slice(0, 10).join(', ')}${invalidCodes.length > 10 ? ', …' : ''}`,
    });
  }
  return issues;
}

/**
 * Accounter's software registration number for the 6111 header. Accounter has none yet, and the
 * form's "no registration" value is used until the accountant confirms what to report (Open
 * items, 6111). A property of the software, not of a business.
 */
export const ACCOUNTER_SOFTWARE_REGISTRATION_NUMBER = '99999999';

/** The facts of the 6111 header that other forms share, each read from its one home. */
export type Shaam6111SharedHeaderFacts = {
  /** The admin business: facts about the business, not the year */
  adminBusiness?: {
    industry_code?: string | null;
    business_type?: string | null;
    reporting_method?: string | null;
    accounting_method?: string | null;
    accounting_system?: string | null;
  } | null;
  /** The admin context's local currency (ILS, or USD under the dollar regulations) */
  localCurrency?: string | null;
  /** The year's 1214 declarations: 882 (applies accounting standards) and 876 (partner) */
  declarations1214?: {
    appliesAccountingStandards?: boolean | null;
    partnerInPartnership?: boolean | null;
  } | null;
};

/**
 * The 6111 header fields that the books can't supply. Each shared fact comes from its home:
 * industry code, business type, reporting and accounting methods and accounting system from the
 * admin business; the currency from the admin context; whether accounting standards (IFRS) apply
 * and whether the company is a partner in a partnership from the year's 1214 declarations. The
 * stored 6111 settings add only what 6111 alone prints: the audit opinion, amounts in thousands,
 * the IFRS option and year, the partnership count and share. Every unset fact is reported. The
 * business description is not one of them: it comes from the company identity.
 */
export function headerFromSettings(
  settings: Shaam6111HeaderSettings,
  shared: Shaam6111SharedHeaderFacts = {},
): {
  header: Pick<
    SchemaTypes.Shaam6111Header,
    | 'industryCode'
    | 'businessType'
    | 'reportingMethod'
    | 'accountingMethod'
    | 'accountingSystem'
    | 'softwareRegistrationNumber'
    | 'isPartnership'
    | 'partnershipCount'
    | 'partnershipProfitShare'
    | 'ifrsImplementationYear'
    | 'ifrsReportingOption'
    | 'currencyType'
    | 'amountsInThousands'
    | 'auditOpinionType'
  >;
  issues: Shaam6111Issue[];
} {
  const issues: Shaam6111Issue[] = [];
  const admin = shared.adminBusiness ?? {};
  const adminHint = 'Set it in the business admin settings (SHAAM 6111 header).';
  const reportHint = 'Set it on the 6111 report header tab (עריכת פרטי הכותרת).';
  const declarationsHint = "Answer it in the year's form 1214 profile (declarations).";

  if (!admin.industry_code) {
    issues.push({
      severity: 'WARNING',
      path: 'header.industryCode',
      message: `The industry code (מספר ענף) is not set. ${adminHint}`,
    });
  }
  if (!admin.business_type) {
    issues.push({
      severity: 'WARNING',
      path: 'header.businessType',
      message: `The business type (סוג עסק) is not set. ${adminHint}`,
    });
  }
  // the audit opinion is the year's own fact, and the form is wrong without it
  if (!settings.auditOpinionType) {
    issues.push({
      severity: 'ERROR',
      path: 'header.auditOpinionType',
      message: `This year's audit opinion (חוות דעת) is not set. ${reportHint}`,
    });
  }

  // nothing divides the amounts by a thousand, so a file that declares thousands would carry
  // whole amounts: refuse the answer until the report can scale them
  if (settings.amountsInThousands) {
    issues.push({
      severity: 'ERROR',
      path: 'header.amountsInThousands',
      message: `The report is set to amounts in thousands (הסכום באלפי שקלים / דולרים), which Accounter does not support yet: it writes whole amounts. Set it to no on the 6111 report header tab (עריכת פרטי הכותרת).`,
    });
  }

  const defaults = {
    reportingMethod: 'ACCRUAL',
    accountingMethod: 'DOUBLE_ENTRY',
    accountingSystem: 'COMPUTERIZED',
  } as const;
  const defaulted = (
    [
      ['reportingMethod', admin.reporting_method],
      ['accountingMethod', admin.accounting_method],
      ['accountingSystem', admin.accounting_system],
    ] as const
  ).filter(([, value]) => !value);
  if (defaulted.length) {
    issues.push({
      severity: 'WARNING',
      path: 'header',
      message: `Header fields not set, using their defaults: ${defaulted.map(([field]) => `${field} = ${defaults[field]}`).join(', ')}. ${adminHint}`,
    });
  }

  // the currency of the books: dollars only for books kept under the dollar regulations
  const currencyType: SchemaTypes.CurrencyType =
    shared.localCurrency === 'USD' ? 'DOLLARS' : 'SHEKELS';
  if (shared.localCurrency && shared.localCurrency !== 'ILS' && shared.localCurrency !== 'USD') {
    issues.push({
      severity: 'WARNING',
      path: 'header.currencyType',
      message: `The books' local currency is ${shared.localCurrency}, which 6111 can't report; amounts are reported as shekels.`,
    });
  }

  // IFRS: 882 says whether standards apply; the option and year are 6111's own detail
  const appliesStandards = shared.declarations1214?.appliesAccountingStandards;
  if (appliesStandards == null) {
    issues.push({
      severity: 'WARNING',
      path: 'header.ifrsReportingOption',
      message: `Whether the company applies accounting standards (882) is not answered; taken as no (no IFRS). ${declarationsHint}`,
    });
  } else if (
    appliesStandards &&
    (!settings.ifrsReportingOption ||
      settings.ifrsReportingOption === 'NONE' ||
      !settings.ifrsImplementationYear)
  ) {
    issues.push({
      severity: 'ERROR',
      path: 'header.ifrsReportingOption',
      message: `The year's 1214 declares that the company applies accounting standards (882), but the IFRS option and implementation year are not set. ${reportHint}`,
    });
  }

  // partnership: 876 says whether the company is a partner; the count and share are 6111's own
  const isPartnership = shared.declarations1214?.partnerInPartnership ?? false;

  return {
    header: {
      industryCode: admin.industry_code ?? '',
      businessType: (admin.business_type ?? undefined) as SchemaTypes.BusinessType | undefined,
      reportingMethod: (admin.reporting_method ??
        defaults.reportingMethod) as SchemaTypes.ReportingMethod,
      accountingMethod: (admin.accounting_method ??
        defaults.accountingMethod) as SchemaTypes.AccountingMethod,
      accountingSystem: (admin.accounting_system ??
        defaults.accountingSystem) as SchemaTypes.AccountingSystem,
      softwareRegistrationNumber: ACCOUNTER_SOFTWARE_REGISTRATION_NUMBER,
      isPartnership,
      partnershipCount: isPartnership ? settings.partnershipCount : undefined,
      partnershipProfitShare: isPartnership ? settings.partnershipProfitShare : undefined,
      ifrsImplementationYear: appliesStandards
        ? (settings.ifrsImplementationYear ?? '9999')
        : '9999',
      ifrsReportingOption: (appliesStandards
        ? (settings.ifrsReportingOption ?? 'NONE')
        : 'NONE') as SchemaTypes.IfrsReportingOption,
      currencyType,
      amountsInThousands: settings.amountsInThousands ?? false,
      auditOpinionType: settings.auditOpinionType as SchemaTypes.AuditOpinionType | undefined,
    },
    issues,
  };
}

/**
 * Tax adjustment lines with the year's manual amounts applied. A line whose amount the manual
 * amounts changed (the overridden line itself, or a total) keeps its computed amount alongside.
 */
export function taxAdjustmentWithOverrides(
  inputs: Shaam6111TaxAdjustmentInputs,
  overrides: Record<string, number>,
): Array<Shaam6111Entry & { computedAmount?: number }> {
  const computed = buildTaxAdjustmentEntries(inputs);
  const overrideMap = new Map(
    Object.entries(overrides).map(([code, amount]) => [Number(code), amount]),
  );
  if (overrideMap.size === 0) {
    return computed;
  }
  const computedByCode = new Map(computed.map(entry => [entry.code, entry.amount]));
  return buildTaxAdjustmentEntries({ ...inputs, overrides: overrideMap }).map(entry => {
    const computedAmount = computedByCode.get(entry.code) ?? 0;
    return computedAmount === entry.amount ? entry : { ...entry, computedAmount };
  });
}

type DepreciationType = 'rnd' | 'gnm' | 'marketing';

/** The depreciation expense settings, as the locked-year settings guard names them */
const DEPRECIATION_EXPENSES_LABELS: Record<DepreciationType, string> = {
  rnd: 'R&D depreciation expenses',
  gnm: 'general and management depreciation expenses',
  marketing: 'marketing depreciation expenses',
};

/**
 * Warnings on book depreciation (line 120), which follows the ledger and not the depreciation
 * report:
 * - the two totals differ by a shekel or more: a catch-up of another year, a charge not booked in
 *   full, or depreciation booked elsewhere. Both figures are named
 * - the ledger total is negative: the line is reported as 0, and the warning names the figure
 * With a manual amount on line 120 the line shows that amount: the two warnings above then say so,
 * next to the ledger figure, and do not claim the line is the ledger total or 0
 * - the depreciation report has an amount for a type of asset whose expense category is not set,
 *   so the ledger total leaves that type out
 *
 * A business with no depreciation expense category (`bookDepreciation` null) has the depreciation
 * report's total on line 120: the only warning is for a negative total, which is reported as 0.
 */
export function bookDepreciationIssues(
  bookDepreciation: number | null,
  depreciationReport: {
    totalDepreciationYearlyAmount: number;
    rndDepreciationYearlyAmount: number;
    gnmDepreciationYearlyAmount: number;
    marketingDepreciationYearlyAmount: number;
  },
  categories: readonly (readonly [
    taxCategoryId: string | null | undefined,
    type: DepreciationType,
  ])[],
  /** The manual amount on line 120, when the year has one: the line shows it, not the ledger total */
  manualBookDepreciation: number | null = null,
): Shaam6111Issue[] {
  const issues: Shaam6111Issue[] = [];
  const path = 'taxAdjustment.120';
  /** Whole shekels, and never the -0 that rounding a small negative amount gives */
  const whole = (amount: number) => formatAmount(Math.round(amount) + 0);
  const reportTotal = depreciationReport.totalDepreciationYearlyAmount;
  if (bookDepreciation == null) {
    // no depreciation expense category: the line is the depreciation report's total, never below 0
    if (Math.round(reportTotal) < 0 && manualBookDepreciation == null) {
      issues.push({
        severity: 'WARNING',
        path,
        message: `The depreciation report's total for the year is negative (${whole(reportTotal)}), so book depreciation (120) and tax depreciation (130) are reported as 0.`,
      });
    }
    return issues;
  }
  const manual = manualBookDepreciation == null ? null : whole(manualBookDepreciation);
  if (Math.round(bookDepreciation) < 0) {
    issues.push({
      severity: 'WARNING',
      path,
      message:
        manual == null
          ? `The depreciation expense in the ledger for the year is negative (${whole(bookDepreciation)}), so book depreciation (120) and tax depreciation (130) are reported as 0. The depreciation report shows ${whole(reportTotal)} for the year. Check the records booked to the depreciation expense tax categories.`
          : `The depreciation expense in the ledger for the year is negative (${whole(bookDepreciation)}), and book depreciation (120) takes the manual amount ${manual}. The depreciation report shows ${whole(reportTotal)} for the year. Check the records booked to the depreciation expense tax categories.`,
    });
  } else if (Math.abs(bookDepreciation - reportTotal) >= 1) {
    issues.push({
      severity: 'WARNING',
      path,
      message:
        manual == null
          ? `Book depreciation (120) is the depreciation expense in the ledger for the year, ${whole(bookDepreciation)}. The depreciation report shows ${whole(reportTotal)} for the year: the two differ when depreciation of another year was booked in this one, when the year's depreciation is not booked in full, or when it was booked to another account.`
          : `The depreciation expense in the ledger for the year is ${whole(bookDepreciation)}, and book depreciation (120) takes the manual amount ${manual}. The depreciation report shows ${whole(reportTotal)} for the year: the ledger and the report differ when depreciation of another year was booked in this one, when the year's depreciation is not booked in full, or when it was booked to another account.`,
    });
  }
  const reportByType: Record<DepreciationType, number> = {
    rnd: depreciationReport.rndDepreciationYearlyAmount,
    gnm: depreciationReport.gnmDepreciationYearlyAmount,
    marketing: depreciationReport.marketingDepreciationYearlyAmount,
  };
  for (const [taxCategoryId, type] of categories) {
    if (taxCategoryId == null && Math.abs(reportByType[type]) >= 1) {
      issues.push({
        severity: 'WARNING',
        path,
        message: `The depreciation report has ${whole(reportByType[type])} for the year on assets whose depreciation is booked to the ${DEPRECIATION_EXPENSES_LABELS[type]} tax category, which is not set in the admin settings (Depreciation), so the ledger total that book depreciation (120) is read from leaves it out.`,
      });
    }
  }
  return issues;
}

/**
 * Notes on the tax adjustment section that follow from how it is computed:
 * - manual amounts that move taxable income (400, 500) away from the computed amount: the tax
 *   computation (tax report, tax expense charge) keeps the computed one, so the file would state
 *   a taxable income the booked tax was not computed on. An error, which blocks the file
 * - tax depreciation (130) is taken as equal to book depreciation (120), a manual 120 included,
 *   unless 130 has a manual amount of its own: then the two no longer cancel, and a warning says by
 *   how much taxable income moved
 */
export function taxAdjustmentIssues(
  taxAdjustment: ReadonlyArray<Shaam6111Entry & { computedAmount?: number }>,
  overrides: Record<string, number>,
): Shaam6111Issue[] {
  const issues: Shaam6111Issue[] = [];
  for (const code of [400, 500]) {
    const entry = taxAdjustment.find(line => line.code === code);
    if (entry?.computedAmount != null) {
      issues.push({
        severity: 'ERROR',
        path: `taxAdjustment.${code}`,
        message: `Manual amounts change line ${code} to ${formatAmount(entry.amount)}, but the tax report and the tax expense charge are computed on ${formatAmount(entry.computedAmount)}. The file can't be downloaded until the two agree: correct or remove the manual amounts.`,
      });
    }
  }
  // Until excess expenses moved to line 110 they were part of the computed 190, so a manual amount
  // typed for 190 back then holds them too, and line 110 now counts them a second time. Taxable
  // income (500) is then off the tax computation, which the error above reports without saying
  // why. With 500 on its computed amount the manual amounts count nothing twice.
  const excessExpenses = taxAdjustment.find(line => line.code === 110)?.amount ?? 0;
  const taxableIncomeMoved = taxAdjustment.find(line => line.code === 500)?.computedAmount != null;
  if ('190' in overrides && !('110' in overrides) && excessExpenses !== 0 && taxableIncomeMoved) {
    issues.push({
      severity: 'WARNING',
      path: 'taxAdjustment.190',
      message: `Line 190 has a manual amount, and the excess expenses of ${formatAmount(excessExpenses)} are now reported on line 110 instead of inside line 190. If the manual amount of line 190 includes them, they are counted twice: enter line 190 again without the excess expenses.`,
    });
  }
  const bookDepreciation = taxAdjustment.find(line => line.code === 120)?.amount ?? 0;
  const taxDepreciation = taxAdjustment.find(line => line.code === 130)?.amount ?? 0;
  if ('130' in overrides && taxDepreciation !== bookDepreciation) {
    issues.push({
      severity: 'WARNING',
      path: 'taxAdjustment.130',
      message: `A manual amount sets tax depreciation (130) to ${formatAmount(taxDepreciation)}, while book depreciation (120) is ${formatAmount(bookDepreciation)}: taxable income moves by ${formatAmount(bookDepreciation - taxDepreciation + 0)} against the tax computation.`,
    });
  }
  if (bookDepreciation !== 0 && !('130' in overrides)) {
    issues.push({
      severity: 'INFO',
      path: 'taxAdjustment.130',
      message:
        "Tax depreciation (130) is taken as equal to book depreciation (120). If the tax rates differ from the book rates, the file is not right for this year: a manual amount on 130 can't correct it yet, because it would move taxable income away from the tax computation and block the file.",
    });
  }
  return issues;
}

export type Shaam6111ComputedReport = {
  reportData: SchemaTypes.Shaam6111Data;
  issues: Shaam6111Issue[];
  taxAdjustmentOverrides: Record<string, number>;
};

export async function getShaam6111Data(
  injector: Injector,
  businessId: string,
  year: number,
): Promise<Shaam6111ComputedReport> {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new Error(`Invalid year. Must be between 2000 and 2100. Received: ${year}`);
  }

  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const financialEntityId = businessId || ownerId;
  const [
    business,
    adminBusiness,
    ownerAdminContext,
    companyIdentity,
    profile1214Row,
    settings,
    depreciation,
  ] = await Promise.all([
    injector.get(BusinessesProvider).getBusinessByIdLoader.load(financialEntityId),
    injector.get(AdminBusinessesProvider).getAdminBusinessByIdLoader.load(financialEntityId),
    // tax categories and rates of the reported business, not the session's default one
    injector.get(AdminContextProvider).adminContextByOwnerIdLoader.load(financialEntityId),
    loadCompanyIdentity(injector, financialEntityId, year),
    // the year's 1214 declarations (882, 876); the loader is shared with the identity above
    injector
      .get(Report1214ProfileProvider)
      .getProfileByOwnerAndYearLoader.load({ ownerId: financialEntityId, year }),
    injector.get(Shaam6111SettingsProvider).getSettings(financialEntityId, year),
    calculateDepreciationAmount(injector, year, financialEntityId),
  ]);

  if (!business) {
    throw new Error('Business not found');
  }

  if (!business?.vat_number) {
    throw new Error(SHAAM6111_MISSING_VAT_NUMBER_MESSAGE);
  }

  // Without its own admin context the tax computation would fall back to the session's categories
  // (fines, gifts, donations, securities) and report another business's figures
  if (!ownerAdminContext) {
    throw new Error(SHAAM6111_MISSING_ADMIN_CONTEXT_MESSAGE);
  }

  const {
    ledgerRecords,
    ledgerByYear,
    financialEntities,
    financialEntitiesById,
    sortCodes,
    classificationTimeline,
    profitLoss: { profitBeforeTax },
    researchAndDevelopmentAddBack,
    taxAmounts,
  } = await loadAnnualTaxData(injector, financialEntityId, year, undefined, ownerAdminContext);

  const sortCodeNames = new Map<number, string>();
  for (const sortCode of sortCodes) {
    if (sortCode.owner_id === financialEntityId || !sortCodeNames.has(sortCode.key)) {
      sortCodeNames.set(sortCode.key, sortCode.name);
    }
  }
  // Declared dividends are debited to the admin context's dividend category: without an IRS code
  // of its own it is an appropriation of retained earnings (9980), never left out of the report
  const dividendTaxCategoryId = ownerAdminContext.dividends.dividendTaxCategoryId ?? null;
  // The 6111 code of every entity as it was classified in a tax year
  const irsCodesAt = reportIrsCodesAt({
    financialEntities,
    sortCodes,
    classificationTimeline,
    dividendTaxCategoryId,
  });
  const irsCodeByEntity = irsCodesAt(year);

  const issues: Shaam6111Issue[] = [];

  // P&L for the tax year, and retained earnings from the P&L of every year up to it
  const yearNetByEntity = netAmountsByFinancialEntity(ledgerByYear.get(year) ?? []);
  const {
    entries: profitAndLoss,
    roundedLineCount: profitAndLossRoundedLines,
    moves: profitAndLossMoves,
  } = buildProfitAndLoss(yearNetByEntity, irsCodeByEntity);
  const cumulativeNetByEntity = netAmountsByFinancialEntity(ledgerRecords);
  // Where an entity or a sort code was classified differently in an earlier year, the amounts of
  // that year keep the nature they were reported with: what was profit or loss then stays in the
  // retained earnings, and what was a balance moves to the line the entity has in the report year.
  const cumulative =
    classificationTimeline.hasEntityHistory || classificationTimeline.hasSortCodeHistory
      ? cumulativeNetByYearlyClassification(ledgerByYear, irsCodeByEntity, irsCodesAt)
      : { net: cumulativeNetByEntity, irsCodes: irsCodeByEntity };
  const cumulativeProfitAndLoss = buildProfitAndLoss(cumulative.net, cumulative.irsCodes);
  // Who each counterparty is decides the line of a supplier's and a customer's balance
  const [businesses, clients] = await Promise.all([
    injector.get(BusinessesProvider).getAllBusinesses(),
    injector.get(ClientsProvider).getAllClients(),
  ]);
  const counterparties = counterpartiesById(
    businesses,
    clients.map(client => client.business_id),
    ownerAdminContext.locality,
  );
  const counterpartyOf = (entityKey: string) => counterparties.get(entityIdOfKey(entityKey));
  const balanceSheet = buildBalanceSheetEntries(
    cumulative.net,
    cumulative.irsCodes,
    retainedProfitFromProfitAndLoss(cumulativeProfitAndLoss.entries),
    cumulativeProfitAndLoss.roundedLineCount,
    counterpartyOf,
  );
  const placements = balanceSheetPlacements(cumulative.net, cumulative.irsCodes, counterpartyOf);
  const entityName = (entityId: string) => financialEntitiesById.get(entityId)?.name ?? entityId;

  // Lines 120 / 130 follow the books: the year's ledger total of the depreciation expense
  // categories, which includes a correction of an earlier year booked in this one. The depreciation
  // report's total stands in only for a business with no such category configured.
  const depreciationCategories = ownerAdminContext.depreciation;
  const bookDepreciation = bookDepreciationOfYear(yearNetByEntity, [
    depreciationCategories?.rndDepreciationExpensesTaxCategoryId,
    depreciationCategories?.gnmDepreciationExpensesTaxCategoryId,
    depreciationCategories?.marketingDepreciationExpensesTaxCategoryId,
  ]);

  // Tax adjustments use the same computation as the tax report (annual workflow step 13)
  const taxAdjustment = taxAdjustmentWithOverrides(
    {
      profitBeforeTax: profitBeforeTax.amount,
      // rule 3.7 (100 = 6666) holds whenever the two differ only by rounding
      profitAndLossTotal: profitAndLossMatchesBooks(
        profitAndLoss,
        profitBeforeTax.amount,
        profitAndLossRoundedLines,
      )
        ? profitAndLoss.find(entry => entry.code === 6666)?.amount
        : undefined,
      researchAndDevelopmentAddBack,
      researchAndDevelopmentForTax: taxAmounts.researchAndDevelopmentExpensesForTax,
      fines: taxAmounts.fines.amount,
      untaxableGifts: taxAmounts.untaxableGifts.amount,
      businessTripsExcessExpenses: taxAmounts.businessTripsExcessExpensesAmount,
      salaryExcessExpenses: taxAmounts.salaryExcessExpensesAmount,
      reserves: taxAmounts.reserves.amount,
      nontaxableLinkage: taxAmounts.nontaxableLinkage.amount,
      securitiesFairValue: taxAmounts.securitiesFairValue.amount,
      depreciation: bookDepreciation ?? depreciation.totalDepreciationYearlyAmount,
      donations: taxAmounts.donations.amount,
      // the tax computation leaves donations out of taxable income until the section 46 credit is
      // computed; the 6111 adds them back on 183, so 510 follows 400
      taxableIncome: taxAmounts.taxableIncomeAmount + taxAmounts.donations.amount,
      hasPreferredTaxRate: taxAmounts.taxRate !== taxAmounts.specialTaxRate,
      // 585: the year's net debit of the dividend category (credit − debit, negated)
      dividendsDistributed: dividendTaxCategoryId
        ? -(yearNetByEntity.get(dividendTaxCategoryId) ?? 0)
        : 0,
    },
    settings.taxAdjustmentOverrides,
  );

  issues.push(
    ...mappingIssues(cumulativeNetByEntity, financialEntitiesById, irsCodeByEntity, sortCodeNames),
  );
  issues.push(
    ...assumedPlacementIssues(placements, entityName),
    ...(await balanceSheetTemplateIssues(
      injector,
      financialEntityId,
      year,
      placements,
      cumulativeNetByEntity,
      entityName,
    )),
  );
  for (const move of profitAndLossMoves) {
    issues.push({
      severity: 'INFO',
      path: `profitAndLoss.${move.to}`,
      message: `The accounts of line ${move.from} net to the other side this year, so their ${formatAmount(move.amount)} is reported on line ${move.to}.`,
    });
  }
  issues.push(...taxAdjustmentIssues(taxAdjustment, settings.taxAdjustmentOverrides));
  const unsummarisedTrips = unsummarisedBusinessTripsWarning(
    year,
    taxAmounts.unsummarisedBusinessTrips,
  );
  if (unsummarisedTrips) {
    issues.push({ severity: 'WARNING', path: 'taxAdjustment.110', message: unsummarisedTrips });
  }
  issues.push(
    ...bookDepreciationIssues(
      bookDepreciation,
      depreciation,
      [
        [depreciationCategories?.rndDepreciationExpensesTaxCategoryId, 'rnd'],
        [depreciationCategories?.gnmDepreciationExpensesTaxCategoryId, 'gnm'],
        [depreciationCategories?.marketingDepreciationExpensesTaxCategoryId, 'marketing'],
      ],
      settings.taxAdjustmentOverrides['120'] ?? null,
    ),
  );
  if (!dividendTaxCategoryId) {
    issues.push({
      severity: 'INFO',
      path: 'taxAdjustment.585',
      message:
        'No dividend tax category is set in the admin context, so dividends distributed (585) are left empty. Set it in the admin settings (Dividends) if the company declared dividends.',
    });
  }
  const declarations1214 = mapReport1214ProfileRow(profile1214Row, financialEntityId, year)
    .declarations as Shaam6111SharedHeaderFacts['declarations1214'];
  const { header: headerSettings, issues: headerIssues } = headerFromSettings(settings.header, {
    adminBusiness,
    localCurrency: ownerAdminContext.defaultLocalCurrency,
    declarations1214,
  });
  issues.push(...headerIssues);

  issues.push(
    ...(await taxRateConsistencyIssues(injector, {
      ownerId: financialEntityId,
      year,
      taxRate: taxAmounts.taxRate,
      regularTaxRate: taxAmounts.specialTaxRate,
    })),
  );

  const profitLossTotal = profitAndLoss.find(entry => entry.code === 6666)?.amount ?? 0;
  const booksProfitBeforeTax = Math.round(profitBeforeTax.amount);
  // each 6666 line is rounded to the shekel on its own: only a gap beyond that is a mapping problem
  if (
    !profitAndLossMatchesBooks(profitAndLoss, profitBeforeTax.amount, profitAndLossRoundedLines)
  ) {
    issues.push({
      severity: 'ERROR',
      path: 'profitAndLoss.6666',
      message: `Profit before tax per IRS codes (6666: ${formatAmount(profitLossTotal)}) differs from the books (code 100: ${formatAmount(booksProfitBeforeTax)}) by ${formatAmount(profitLossTotal - booksProfitBeforeTax)}. Check the IRS codes of the P&L entities listed above.`,
    });
  }

  const isCompany = isCorporateRegistrationNumber(business.vat_number);
  // The withholding (ניכויים) file is a separate 9-digit file, never the company's own number
  const withholdingTaxFileNumber = selectWithholdingTaxFileNumber(
    adminBusiness,
    business.vat_number,
  );
  if (isCompany && !withholdingTaxFileNumber) {
    issues.push({
      severity: 'WARNING',
      path: 'header.withholdingTaxFileNumber',
      message:
        'No valid withholding tax (ניכויים) file number is set for the business; it is mandatory when one exists. Set it in the business admin settings (Withholding Tax → Company Tax ID).',
    });
  }

  const businessDescription = companyIdentity.occupationDescription
    ?.trim()
    .slice(0, BUSINESS_DESCRIPTION_MAX_LENGTH);
  if (!businessDescription) {
    issues.push({
      severity: 'WARNING',
      path: 'header.businessDescription',
      message: `No business description (תאור העסק) for ${year}: it is taken from the occupation description of the year's form 1214 profile. Set it there.`,
    });
  }
  // the file numbers come from the company identity, like forms 1214, 1342, 901א and 973
  const fileNumber = companyIdentity.fileNumber ?? business.vat_number;
  const header: SchemaTypes.Shaam6111Header = {
    taxFileNumber: fileNumber,
    taxYear: year.toString(),
    idNumber: fileNumber,
    vatFileNumber: fileNumber,
    withholdingTaxFileNumber,
    businessDescription,
    ...headerSettings,
    includesProfitLoss: true,
    includesTaxAdjustment: true,
    includesBalanceSheet: true,
    profitLossEntryCount: fileEntries(profitAndLoss, 'profitAndLoss').length,
    taxAdjustmentEntryCount: fileEntries(taxAdjustment, 'taxAdjustment').length,
    balanceSheetEntryCount: fileEntries(balanceSheet, 'balanceSheet').length,
  };

  const reportData: SchemaTypes.Shaam6111Data = {
    id: `shaam6111-${business.vat_number}-${year}-data`,
    header,
    profitAndLoss,
    taxAdjustment,
    balanceSheet,
    individualOrCompany: isCompany ? 'COMPANY' : 'INDIVIDUAL',
  };
  return { reportData, issues, taxAdjustmentOverrides: settings.taxAdjustmentOverrides };
}

/**
 * Validates the report the way SHAAM will (the generator's rules on the lines that go into the
 * file), and merges in the report's own diagnostics.
 */
export function validateShaam6111Report(
  reportData: SchemaTypes.Shaam6111Data,
  issues: readonly Shaam6111Issue[] = [],
): { isValid: boolean; issues: Shaam6111Issue[] } {
  const { errors } = validateData(convertLocalReportDataToShaam6111ReportData(reportData));
  const validationIssues: Shaam6111Issue[] = (errors ?? []).map(error => ({
    severity: 'ERROR',
    path: error.path,
    message: error.message,
  }));
  const allIssues = [...validationIssues, ...issues];
  return {
    isValid: !allIssues.some(issue => issue.severity === 'ERROR'),
    issues: allIssues,
  };
}

export function accountingMethodSafeParser(
  accountingMethod: SchemaTypes.AccountingMethod,
): AccountingMethod {
  switch (accountingMethod) {
    case 'DOUBLE_ENTRY':
      return AccountingMethod.DOUBLE_ENTRY;
    case 'SINGLE_ENTRY':
      return AccountingMethod.SINGLE_ENTRY;
    default:
      throw new GraphQLError(`Unknown accounting method: ${accountingMethod}`);
  }
}

export function accountingSystemSafeParser(
  accountingSystem: SchemaTypes.AccountingSystem,
): AccountingSystem {
  switch (accountingSystem) {
    case 'COMPUTERIZED':
      return AccountingSystem.COMPUTERIZED;
    case 'MANUAL':
      return AccountingSystem.MANUAL;
    default:
      throw new GraphQLError(`Unknown accounting system: ${accountingSystem}`);
  }
}

export function auditOpinionTypeSafeParser(
  auditOpinionType?: SchemaTypes.AuditOpinionType | null,
): AuditOpinionType | undefined {
  if (auditOpinionType == null) {
    return undefined;
  }
  switch (auditOpinionType) {
    case 'UNQUALIFIED':
      return AuditOpinionType.UNQUALIFIED;
    case 'UNQUALIFIED_WITH_GOING_CONCERN':
      return AuditOpinionType.UNQUALIFIED_WITH_GOING_CONCERN;
    case 'UNQUALIFIED_WITH_OTHER_EMPHASES':
      return AuditOpinionType.UNQUALIFIED_WITH_OTHER_EMPHASES;
    case 'QUALIFIED':
      return AuditOpinionType.QUALIFIED;
    case 'ADVERSE':
      return AuditOpinionType.ADVERSE;
    case 'DISCLAIMER':
      return AuditOpinionType.DISCLAIMER;
    case 'NONE':
      return AuditOpinionType.NONE;
    default:
      throw new GraphQLError(`Unknown audit opinion type: ${auditOpinionType}`);
  }
}

export function businessTypeSafeParser(businessType: SchemaTypes.BusinessType): BusinessType {
  switch (businessType) {
    case 'COMMERCIAL':
      return BusinessType.COMMERCIAL;
    case 'INDUSTRIAL':
      return BusinessType.INDUSTRIAL;
    case 'SERVICE':
      return BusinessType.SERVICE;
    case 'MULTIPLE':
      return BusinessType.MULTIPLE;
    case 'COMBINATION':
      return BusinessType.COMBINATION;
    default:
      throw new GraphQLError(`Unknown business type: ${businessType}`);
  }
}

export function currencyTypeSafeParser(currencyType: SchemaTypes.CurrencyType): CurrencyType {
  switch (currencyType) {
    case 'SHEKELS':
      return CurrencyType.SHEKELS;
    case 'DOLLARS':
      return CurrencyType.DOLLARS;
    default:
      throw new GraphQLError(`Unknown currency type: ${currencyType}`);
  }
}

export function ifrsReportingOptionSafeParser(
  ifrsReportingOption?: SchemaTypes.IfrsReportingOption,
): IFRSReportingOption | undefined {
  if (ifrsReportingOption == null) {
    return undefined;
  }
  switch (ifrsReportingOption) {
    case 'OPTION_1':
      return IFRSReportingOption.OPTION_1;
    case 'OPTION_2_ADJUSTMENTS':
      return IFRSReportingOption.OPTION_2_ADJUSTMENTS;
    case 'OPTION_3_ADJUSTMENTS':
      return IFRSReportingOption.OPTION_3_ADJUSTMENTS;
    case 'NONE':
      return IFRSReportingOption.NONE;
    default:
      throw new GraphQLError(`Unknown IFRS reporting option: ${ifrsReportingOption}`);
  }
}

export function reportingMethodSafeParser(
  reportingMethod: SchemaTypes.ReportingMethod,
): ReportingMethod {
  switch (reportingMethod) {
    case 'CASH':
      return ReportingMethod.CASH;
    case 'ACCRUAL':
      return ReportingMethod.ACCRUAL;
    case 'DOLLAR_REGULATIONS':
      return ReportingMethod.DOLLAR_REGULATIONS;
    default:
      throw new GraphQLError(`Unknown reporting method: ${reportingMethod}`);
  }
}

export function yesNoSafeParser(yesNo: boolean): YesNo {
  switch (yesNo) {
    case true:
      return YesNo.YES;
    case false:
      return YesNo.NO;
    default:
      throw new GraphQLError(`Unknown Yes/No value: ${yesNo}`);
  }
}

export function yesNoOptionalSafeParser(yesNo?: boolean | null): YesNo | undefined {
  if (yesNo == null) {
    return undefined;
  }
  return yesNoSafeParser(yesNo);
}

export function individualOrCompanySafeParser(
  individualOrCompany: SchemaTypes.IndividualOrCompany,
): IndividualOrCompanyEnum {
  switch (individualOrCompany) {
    case 'INDIVIDUAL':
      return IndividualOrCompanyEnum.INDIVIDUAL;
    case 'COMPANY':
      return IndividualOrCompanyEnum.COMPANY;
    default:
      throw new GraphQLError(`Unknown individual or company type: ${individualOrCompany}`);
  }
}

export function yesNoToBoolean(yesNo: YesNo): boolean {
  switch (yesNo) {
    case YesNo.YES:
      return true;
    case YesNo.NO:
      return false;
    default:
      throw new GraphQLError(`Unknown Yes/No value: ${yesNo}`);
  }
}

export function yesNoToOptionalBoolean(yesNo?: YesNo): boolean | undefined {
  if (yesNo == null) {
    return undefined;
  }
  return yesNoToBoolean(yesNo);
}

export function convertLocalReportDataToShaam6111ReportData(
  localReportData: SchemaTypes.Shaam6111Data,
): ReportData {
  const toReportEntries = (entries: readonly SchemaTypes.Shaam6111ReportEntry[]): ReportEntry[] =>
    entries.map(entry => ({ code: entry.code, amount: entry.amount }));
  // Only the non-zero lines (and mandatory totals) go into the file: a section holds 150 lines
  const profitAndLoss = toReportEntries(
    fileEntries(localReportData.profitAndLoss, 'profitAndLoss'),
  );
  const taxAdjustment = toReportEntries(
    fileEntries(localReportData.taxAdjustment, 'taxAdjustment'),
  );
  const balanceSheet = localReportData.balanceSheet
    ? toReportEntries(fileEntries(localReportData.balanceSheet, 'balanceSheet'))
    : [];
  const adjustedReportData: ReportData = {
    profitAndLoss,
    taxAdjustment,
    balanceSheet,
    header: {
      ...localReportData.header,
      vatFileNumber: localReportData.header.vatFileNumber || undefined,
      withholdingTaxFileNumber: localReportData.header.withholdingTaxFileNumber || undefined,
      businessDescription: localReportData.header.businessDescription || undefined,
      // a missing business type is left for the SHAAM validation to report
      businessType: (localReportData.header.businessType
        ? businessTypeSafeParser(localReportData.header.businessType)
        : undefined) as BusinessType,
      reportingMethod: reportingMethodSafeParser(localReportData.header.reportingMethod),
      accountingMethod: accountingMethodSafeParser(localReportData.header.accountingMethod),
      accountingSystem: accountingSystemSafeParser(localReportData.header.accountingSystem),
      isPartnership: yesNoOptionalSafeParser(localReportData.header.isPartnership),
      includesProfitLoss: yesNoSafeParser(profitAndLoss.length > 0),
      includesTaxAdjustment: yesNoSafeParser(taxAdjustment.length > 0),
      includesBalanceSheet: yesNoSafeParser(balanceSheet.length > 0),
      profitLossEntryCount: profitAndLoss.length,
      taxAdjustmentEntryCount: taxAdjustment.length,
      balanceSheetEntryCount: balanceSheet.length,
      ifrsImplementationYear: localReportData.header.ifrsImplementationYear || undefined,
      ifrsReportingOption: localReportData.header.ifrsReportingOption
        ? ifrsReportingOptionSafeParser(localReportData.header.ifrsReportingOption)
        : undefined,
      softwareRegistrationNumber: localReportData.header.softwareRegistrationNumber || undefined,
      partnershipCount: localReportData.header.partnershipCount || undefined,
      partnershipProfitShare: localReportData.header.partnershipProfitShare || undefined,
      currencyType: currencyTypeSafeParser(localReportData.header.currencyType),
      auditOpinionType: auditOpinionTypeSafeParser(localReportData.header.auditOpinionType),
      amountsInThousands: yesNoSafeParser(localReportData.header.amountsInThousands),
    },
    individualOrCompany: individualOrCompanySafeParser(
      localReportData.individualOrCompany ?? 'COMPANY',
    ),
  };

  return adjustedReportData;
}
