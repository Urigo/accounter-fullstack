import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { YearEndFinancialChargeInputKind } from '../../../__generated__/types.js';
import type { Currency } from '../../../shared/enums.js';
import {
  compareTimelessDates,
  getTimelessDateYear,
  todayTimelessDate,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import { BankDepositsProvider } from '../../bank-deposits/providers/bank-deposits.provider.js';
import {
  FINANCIAL_CHARGE_KINDS,
  financialChargeName,
  financialChargeTaxCategories,
  findYearEndFinancialCharges,
  type FinancialChargeKind,
} from '../../charges/helpers/financial-charge-lookup.helper.js';
import { CorporateTaxesProvider } from '../../corporate-taxes/providers/corporate-taxes.provider.js';
import { EmployeesProvider } from '../../salaries/providers/employees.provider.js';
import { SalariesProvider } from '../../salaries/providers/salaries.provider.js';
import type { IGetEmployeesByEmployerResult } from '../../salaries/types.js';
import { getHeldForeignCurrencies } from './multi-currency-revaluation.helper.js';
import {
  isInRecoveryReserve,
  isSalaryMonthInEmployment,
  loadRecoveryDayValues,
  recoveryDayValueOfMonth,
} from './recovery-reserve.helper.js';
import { loadRevaluedBalances, loadRevaluedEntities } from './revalued-entities.helper.js';
import { loadSecuritiesFairValueInputs } from './securities-fair-value-inputs.helper.js';
import {
  assessYearEndHoldings,
  missingFairValueTaxCategories,
  pickFairValuePrice,
  type YearEndHolding,
} from './securities-fair-value-ledger.helper.js';
import { buildVacationReserveSchedule } from './vacation-reserve.helper.js';
import { yearEndRateIssue } from './year-end-rate.helper.js';

/** The `extensions.code` of the refusal to generate an entry that lacks a required input */
export const YEAR_END_INPUTS_MISSING_CODE = 'YEAR_END_INPUTS_MISSING';

/** Something a year-end entry is computed from, that someone has to have entered before */
export type YearEndInput = {
  /** Unique within the slot */
  id: string;
  kind: YearEndFinancialChargeInputKind;
  /** Generating without it is refused; otherwise it is only pointed out */
  required: boolean;
  /** What it is of, by name: a security, an employee, a currency, a year; null for the year's own */
  subject: string | null;
  /** The ID of the security or employee it is of */
  subjectId: string | null;
  /** What is missing, a sentence for the user; null when the input is there */
  issue: string | null;
};

/** A business's year-end slot, as far as its inputs go */
export type YearEndInputsSlot = {
  ownerId: string;
  kind: FinancialChargeKind;
  /** The revaluation date, or December 31 of the year */
  period: TimelessDateString;
};

/**
 * The inputs a year-end entry of a business needs, each with what is missing of it.
 *
 * Empty for a kind the business has not set up (its tax categories are not set): it has no such
 * entry, and generating one is refused for the settings.
 */
export async function yearEndInputs(
  { ownerId, kind, period }: YearEndInputsSlot,
  adminContext: AdminContext,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<YearEndInput[]> {
  if (!financialChargeTaxCategories(adminContext)[kind]) {
    return [];
  }
  const { injector } = context;
  switch (kind) {
    case 'securitiesFairValue':
      return securitiesInputs(injector, ownerId, period, adminContext);
    case 'vacationReserve':
      return vacationInputs(injector, ownerId, period, adminContext);
    case 'recoveryReserve':
      return recoveryInputs(injector, ownerId, period);
    case 'revaluation':
      return revaluationInputs(ownerId, period, adminContext, context, info);
    case 'bankDepositsRevaluation':
      return bankDepositsInputs(injector, ownerId, period, adminContext);
    case 'depreciation':
      return [assetRegisterInput(period)];
    case 'taxExpenses':
      return taxExpensesInputs(injector, ownerId, period, adminContext);
  }
}

/** The required inputs that are missing: with any, the entry is not to be generated */
export function missingRequiredInputs(inputs: readonly YearEndInput[]): YearEndInput[] {
  return inputs.filter(input => input.required && input.issue);
}

/**
 * The refusal to generate an entry whose required inputs are missing, naming each.
 *
 * An employee is named by ID: error messages are logged, and names are not. The slot's `inputs`
 * have the names.
 */
export function yearEndInputsMissingError(
  { kind, period }: YearEndInputsSlot,
  missing: readonly YearEndInput[],
): GraphQLError {
  const message = `${financialChargeName(kind, period)} was not generated, because data it is computed from is missing`;
  return new GraphQLError([message, ...missing.map(input => namedInputIssue(input))].join('\n'), {
    extensions: {
      code: YEAR_END_INPUTS_MISSING_CODE,
      kind,
      missingInputs: missing.map(input => ({ kind: input.kind, subjectId: input.subjectId })),
    },
  });
}

/** What is missing, with what it is missing of */
function namedInputIssue({ kind, subject, subjectId, issue }: YearEndInput): string {
  if (EMPLOYEE_INPUT_KINDS.has(kind)) {
    return `Employee ${subjectId}: ${issue}`;
  }
  // the sentences about a rate or a year name it themselves
  return kind === 'SECURITY_PRICE' ? `${subject}: ${issue}` : (issue ?? '');
}

/** Throws `yearEndInputsMissingError` when the slot's entry lacks a required input */
export async function assertYearEndInputs(
  slot: YearEndInputsSlot,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<void> {
  const adminContext = await context.injector
    .get(AdminContextProvider)
    .adminContextByOwnerIdLoader.load(slot.ownerId);
  if (!adminContext) {
    return;
  }
  const missing = missingRequiredInputs(await yearEndInputs(slot, adminContext, context, info));
  if (missing.length > 0) {
    throw yearEndInputsMissingError(slot, missing);
  }
}

const EMPLOYEE_INPUT_KINDS: ReadonlySet<YearEndFinancialChargeInputKind> = new Set([
  'VACATION_BALANCE',
  'DECEMBER_WAGE',
  'DECEMBER_SALARY',
]);

// ---------------------------------------------------------------------------------------------
// Exchange rates
// ---------------------------------------------------------------------------------------------

/** The rate of each foreign currency on the date, in the currencies' order */
function exchangeRateInputs(
  injector: Injector,
  currencies: Iterable<Currency>,
  date: TimelessDateString,
  adminContext: AdminContext,
): Promise<YearEndInput[]> {
  return Promise.all(
    [...new Set(currencies)]
      .filter(currency => currency !== adminContext.defaultLocalCurrency)
      .sort()
      .map(async currency => ({
        id: `rate-${currency}`,
        kind: 'EXCHANGE_RATE' as const,
        required: true,
        subject: currency,
        subjectId: null,
        issue: await yearEndRateIssue(injector, currency, date, adminContext),
      })),
  );
}

async function revaluationInputs(
  ownerId: string,
  date: TimelessDateString,
  adminContext: AdminContext,
  context: GraphQLModules.Context,
  info: GraphQLResolveInfo,
): Promise<YearEndInput[]> {
  const { injector } = context;
  const { defaultLocalCurrency } = adminContext;
  const { foreignAccounts, revaluedTaxCategories } = await loadRevaluedEntities(
    injector,
    ownerId,
    defaultLocalCurrency,
  );
  const currencies = new Set(foreignAccounts.map(({ currency }) => currency as Currency));
  if (revaluedTaxCategories.length > 0) {
    // a flagged tax category has no currency of its own: only its balance tells what it holds
    const balances = await loadRevaluedBalances(
      ownerId,
      revaluedTaxCategories.map(({ id }) => id),
      date,
      context,
      info,
    );
    for (const balance of balances) {
      for (const currency of getHeldForeignCurrencies(balance, defaultLocalCurrency)) {
        currencies.add(currency);
      }
    }
  }
  return exchangeRateInputs(injector, currencies, date, adminContext);
}

async function bankDepositsInputs(
  injector: Injector,
  ownerId: string,
  date: TimelessDateString,
  adminContext: AdminContext,
): Promise<YearEndInput[]> {
  const deposits = await injector.get(BankDepositsProvider).getAllBankDeposits();
  // only this business's: the read scope may span several. One closed by the date holds nothing
  const held = deposits.filter(
    deposit =>
      deposit.owner_id === ownerId &&
      !(deposit.open_date && deposit.open_date > date) &&
      !(deposit.close_date && deposit.close_date <= date),
  );
  return exchangeRateInputs(
    injector,
    held.flatMap(({ currency }) => (currency ? [currency as Currency] : [])),
    date,
    adminContext,
  );
}

// ---------------------------------------------------------------------------------------------
// Securities
// ---------------------------------------------------------------------------------------------

async function securitiesInputs(
  injector: Injector,
  ownerId: string,
  date: TimelessDateString,
  adminContext: AdminContext,
): Promise<YearEndInput[]> {
  if (missingFairValueTaxCategories(adminContext.foreignSecurities.taxCategories).length > 0) {
    return [];
  }
  const holdings = assessYearEndHoldings(
    await loadSecuritiesFairValueInputs(injector, ownerId, date),
    date,
  );
  const inputs = holdings.flatMap((holding): YearEndInput[] => {
    const { name, securityBusinessId } = holding.input;
    const of = { subject: name, subjectId: securityBusinessId };
    const cost: YearEndInput = {
      ...of,
      id: `cost-${securityBusinessId}`,
      kind: 'SECURITY_COST',
      required: false,
      issue: holdingCostIssue(holding),
    };
    // without a currency there is no telling whether any units are held
    return holding.currency
      ? [
          {
            ...of,
            id: `price-${securityBusinessId}`,
            kind: 'SECURITY_PRICE',
            required: true,
            issue: yearEndPriceIssue(holding, date),
          },
          cost,
        ]
      : [cost];
  });
  const rates = await exchangeRateInputs(
    injector,
    holdings.flatMap(({ currency }) => (currency ? [currency] : [])),
    date,
    adminContext,
  );
  return [...inputs, ...rates];
}

function holdingCostIssue({ issue }: YearEndHolding): string | null {
  return issue ? `It is left out of the entry: ${issue}` : null;
}

/** Why the holding has no price for the date, or null when it has one */
function yearEndPriceIssue(holding: YearEndHolding, date: TimelessDateString): string | null {
  const price = pickFairValuePrice(holding.input, date);
  if ('issue' in price) {
    return `No price is set for ${date}, and ${price.issue}. Set it on the year-end prices screen`;
  }
  if (price.currency !== holding.currency) {
    return `Its price for ${date} is in ${price.currency}, but the holding is in ${holding.currency}. Set it on the year-end prices screen`;
  }
  if (price.source !== 'MANUAL' && compareTimelessDates(date, todayTimelessDate()) >= 0) {
    return `There is no market price for ${date} yet: the latest one is of ${price.date}`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Employees
// ---------------------------------------------------------------------------------------------

function employeeName(
  employee: Pick<IGetEmployeesByEmployerResult, 'first_name' | 'last_name'> | undefined,
): string | null {
  return [employee?.first_name, employee?.last_name].filter(Boolean).join(' ') || null;
}

async function vacationInputs(
  injector: Injector,
  ownerId: string,
  date: TimelessDateString,
  adminContext: AdminContext,
): Promise<YearEndInput[]> {
  if (!adminContext.salaries.vacationReserveExpensesTaxCategoryId) {
    return [];
  }
  const year = getTimelessDateYear(date);
  const december = `${year}-12`;
  const [schedule, employees] = await Promise.all([
    buildVacationReserveSchedule(injector, year, adminContext),
    injector.get(EmployeesProvider).getEmployeesByEmployerLoader.load(ownerId),
  ]);
  const byId = new Map(employees.map(employee => [employee.business_id, employee]));

  return schedule.lines.flatMap((line): YearEndInput[] => {
    const of = {
      subject: employeeName(byId.get(line.employeeId)) ?? line.employeeId,
      subjectId: line.employeeId,
      required: true,
    };
    // Recorded for December, or an employee hired in December: anything else is rebuilt from the
    // months after an earlier balance, or from the start of work
    const isRecorded = line.days !== null && line.anchor?.month === december;
    return [
      {
        ...of,
        id: `vacation-balance-${line.employeeId}`,
        kind: 'VACATION_BALANCE',
        issue: isRecorded ? null : vacationBalanceIssue(december, line.anchor?.month),
      },
      {
        ...of,
        id: `wage-${line.employeeId}`,
        kind: 'DECEMBER_WAGE',
        // the wage's problem is the last one listed
        issue: line.dailyWage === null ? (line.problems.at(-1) ?? null) : null,
      },
    ];
  });
}

function vacationBalanceIssue(december: string, anchorMonth: string | undefined): string {
  return anchorMonth
    ? `No vacation balance is recorded for ${december}. It would be computed from the months since ${anchorMonth}, which can give another number`
    : `No vacation balance is recorded for ${december}, and it cannot be computed from earlier months`;
}

async function recoveryInputs(
  injector: Injector,
  ownerId: string,
  date: TimelessDateString,
): Promise<YearEndInput[]> {
  const year = getTimelessDateYear(date);
  const december = `${year}-12`;
  const [allEmployees, salaries, dayValues] = await Promise.all([
    injector.get(EmployeesProvider).getEmployeesByEmployerLoader.load(ownerId),
    injector
      .get(SalariesProvider)
      .getSalaryRecordsByDates({ ownerId, fromDate: '2000-01', toDate: december }),
    loadRecoveryDayValues(injector),
  ]);
  const employees = new Map(
    allEmployees
      .filter(employee => isInRecoveryReserve(employee, year))
      .map(employee => [employee.business_id, employee]),
  );

  const withDecember = new Set<string>();
  const valueYears = new Map<number, ReturnType<typeof recoveryDayValueOfMonth>>();
  for (const { employee_id, month } of salaries) {
    const employee = employees.get(employee_id);
    if (
      !employee ||
      !isSalaryMonthInEmployment(month, employee.start_work_date, employee.end_work_date)
    ) {
      continue;
    }
    if (month === december) {
      withDecember.add(employee_id);
    }
    const [salaryYear, salaryMonth] = month.split('-').map(Number);
    const value = recoveryDayValueOfMonth(dayValues, salaryYear!, salaryMonth!);
    const known = valueYears.get(value.valueYear);
    // one month without any value decides it, over another that has a stand-in
    if (!known || !value.dayValue) {
      valueYears.set(value.valueYear, value);
    }
  }

  return [
    ...[...employees.values()].map((employee): YearEndInput => ({
      id: `salary-${employee.business_id}`,
      kind: 'DECEMBER_SALARY',
      required: true,
      subject: employeeName(employee) ?? employee.business_id,
      subjectId: employee.business_id,
      issue: withDecember.has(employee.business_id) ? null : decemberSalaryIssue(december),
    })),
    ...[...valueYears.values()]
      .sort((a, b) => a.valueYear - b.valueYear)
      .map((value): YearEndInput => ({
        id: `recovery-day-value-${value.valueYear}`,
        kind: 'RECOVERY_DAY_VALUE',
        // the generation itself takes the earlier year's value until the new one is published
        required: value.fallbackYear === null,
        subject: String(value.valueYear),
        subjectId: null,
        issue: recoveryDayValueIssue(value),
      })),
  ];
}

function decemberSalaryIssue(december: string): string {
  return `There is no salary record for ${december}, so the month would not be counted`;
}

function recoveryDayValueIssue({
  valueYear,
  dayValue,
  fallbackYear,
}: ReturnType<typeof recoveryDayValueOfMonth>): string | null {
  if (!dayValue) {
    return `The recovery day value of ${valueYear} is not stored`;
  }
  return fallbackYear === null
    ? null
    : `The recovery day value of ${valueYear} is not stored yet, so the one of ${fallbackYear} is used`;
}

// ---------------------------------------------------------------------------------------------
// Depreciation and tax
// ---------------------------------------------------------------------------------------------

/**
 * That the asset register is complete for the year. Nothing records that someone reviewed it, so it
 * is always pointed out and never required.
 */
function assetRegisterInput(date: TimelessDateString): YearEndInput {
  return {
    id: 'asset-register',
    kind: 'ASSET_REGISTER',
    required: false,
    subject: null,
    subjectId: null,
    issue: assetRegisterIssue(getTimelessDateYear(date)),
  };
}

function assetRegisterIssue(year: number): string {
  return `Check that the assets bought, sold and scrapped in ${year} are in the asset register: a missing one is left out of the entry`;
}

async function taxExpensesInputs(
  injector: Injector,
  ownerId: string,
  date: TimelessDateString,
  adminContext: AdminContext,
): Promise<YearEndInput[]> {
  const year = getTimelessDateYear(date);
  const taxCategories = financialChargeTaxCategories(adminContext);
  const otherKinds = FINANCIAL_CHARGE_KINDS.filter(
    kind => kind !== 'taxExpenses' && taxCategories[kind],
  );
  const [rate, { registered }] = await Promise.all([
    // the date the tax calculation reads the year's rate on
    injector
      .get(CorporateTaxesProvider)
      .getCorporateTaxByCorporateIdAndDate(ownerId, `${year}-01-01` as TimelessDateString),
    findYearEndFinancialCharges(injector, ownerId, adminContext, date, otherKinds),
  ]);
  return [
    {
      id: 'corporate-tax-rate',
      kind: 'CORPORATE_TAX_RATE',
      required: true,
      subject: String(year),
      subjectId: null,
      issue: rate ? null : corporateTaxRateIssue(year),
    },
    ...otherKinds.map((kind): YearEndInput => ({
      id: `charge-${kind}`,
      kind: 'YEAR_END_CHARGE',
      required: false,
      subject: financialChargeName(kind, date),
      subjectId: null,
      issue: registered[kind] ? null : otherChargeIssue(),
    })),
  ];
}

function corporateTaxRateIssue(year: number): string {
  return `No corporate tax rate is stored for ${year}`;
}

function otherChargeIssue(): string {
  return 'It is not generated yet, and the tax is computed from the profit after it';
}
