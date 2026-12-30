import { GraphQLError, type GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { YearEndFinancialChargeInputKind } from '../../../__generated__/types.js';
import type { Currency } from '../../../shared/enums.js';
import { getTimelessDateYear } from '../../../shared/helpers/index.js';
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
import {
  buildVacationReserveSchedule,
  type VacationReserveLineProto,
} from './vacation-reserve.helper.js';
import { isYearEndEstimate } from './year-end-estimate.helper.js';
import { yearEndRateIssue, type YearEndValueIssue } from './year-end-rate.helper.js';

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
  /**
   * It cannot be there yet, as the period has not ended, and the latest known value stands in for
   * it: the issue says which. Never refused, required or not
   */
  estimated: boolean;
};

/** A business's year-end slot, as far as its inputs go */
export type YearEndInputsSlot = {
  ownerId: string;
  kind: FinancialChargeKind;
  /** The revaluation date, or December 31 of the year */
  period: TimelessDateString;
};

/**
 * The inputs a year-end entry of a business needs, each with what is missing of it. Until the
 * period ends, a value that is only known at its end is estimated from the latest known one; it is
 * missing only when nothing can stand in for it.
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

/**
 * The required inputs that are missing: with any, the entry is not to be generated. One that is only
 * estimated is not missing: the entry is then an estimate.
 */
export function missingRequiredInputs(inputs: readonly YearEndInput[]): YearEndInput[] {
  return inputs.filter(input => input.required && input.issue && !input.estimated);
}

/**
 * The refusal to generate an entry whose required inputs are missing, naming each, and then what to
 * do about each kind.
 *
 * An employee is named by ID: error messages are logged, and names are not. The slot's `inputs`
 * have the names.
 */
export function yearEndInputsMissingError(
  { kind, period }: YearEndInputsSlot,
  missing: readonly YearEndInput[],
): GraphQLError {
  const message = `${financialChargeName(kind, period)} was not generated, because data it is computed from is missing`;
  const notes = new Set(missing.flatMap(({ kind }) => missingInputNote(kind) ?? []));
  const lines = [message, ...missing.map(input => namedInputIssue(input)), ...notes];
  return new GraphQLError(lines.join('\n'), {
    extensions: {
      code: YEAR_END_INPUTS_MISSING_CODE,
      kind,
      missingInputs: missing.map(input => ({ kind: input.kind, subjectId: input.subjectId })),
    },
  });
}

/** What to do about a missing input; null when its issue says so itself */
function missingInputNote(kind: YearEndFinancialChargeInputKind): string | null {
  switch (kind) {
    case 'VACATION_BALANCE':
      return "Record a missing vacation balance as an opening balance on the employee's leave tab";
    case 'DECEMBER_WAGE':
      return "Add or correct the salary record, or set the employee's end date if they left";
    case 'DECEMBER_SALARY':
      return "Add the salary record, a zero one for a month without pay, or set the employee's end date if they left";
    case 'EXCHANGE_RATE':
      return 'Exchange rates are loaded automatically: if one stays missing, ask support to add it';
    case 'RECOVERY_DAY_VALUE':
    case 'CORPORATE_TAX_RATE':
      return 'No screen enters recovery day values or corporate tax rates yet: ask support to add a missing one';
    default:
      return null;
  }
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

/** The issue of an input that is there, missing or estimated, as its fields */
function inputIssue(issue: YearEndValueIssue): Pick<YearEndInput, 'issue' | 'estimated'> {
  return issue ?? { issue: null, estimated: false };
}

/** The rate of each foreign currency on the date, in the currencies' order */
function exchangeRateInputs(
  injector: Injector,
  currencies: Iterable<Currency>,
  date: TimelessDateString,
  adminContext: AdminContext,
): Promise<YearEndInput[]> {
  // of the slot's business, not of the request's primary one
  const { defaultLocalCurrency } = adminContext;
  return Promise.all(
    [...new Set(currencies)]
      .filter(currency => currency !== defaultLocalCurrency)
      .sort()
      .map(async currency => ({
        id: `rate-${currency}`,
        kind: 'EXCHANGE_RATE' as const,
        required: true,
        subject: currency,
        subjectId: null,
        ...inputIssue(await yearEndRateIssue(injector, currency, date, adminContext)),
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
    await loadSecuritiesFairValueInputs(injector, ownerId, date, {
      estimate: isYearEndEstimate(date),
    }),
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
      estimated: false,
    };
    // without a currency there is no telling whether any units are held
    return holding.currency
      ? [
          {
            ...of,
            id: `price-${securityBusinessId}`,
            kind: 'SECURITY_PRICE',
            // a holding left out of the entry for its cost is not measured at any price
            required: !holding.issue,
            ...inputIssue(yearEndPriceIssue(holding, date)),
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

function noPriceIssue(date: TimelessDateString, reason: string): string {
  return `No price is set for ${date}, and ${reason}. Set it on the year-end prices screen`;
}

function priceCurrencyIssue(
  date: TimelessDateString,
  priceCurrency: string,
  holdingCurrency: string | null,
): string {
  return `Its price for ${date} is in ${priceCurrency}, but the holding is in ${holdingCurrency}. Set it on the year-end prices screen`;
}

function estimatedPriceIssue(date: TimelessDateString, usedDate: string): string {
  return `There is no price for ${date} yet: the one of ${usedDate} is used`;
}

function holdingCostIssue({ issue }: YearEndHolding): string | null {
  return issue ? `It is left out of the entry: ${issue}` : null;
}

/** Why the holding has no price for the date, or null when it has one */
function yearEndPriceIssue(holding: YearEndHolding, date: TimelessDateString): YearEndValueIssue {
  const estimate = isYearEndEstimate(date);
  const price = pickFairValuePrice(holding.input, date, { estimate });
  if ('issue' in price) {
    return {
      issue: noPriceIssue(date, price.issue),
      estimated: false,
    };
  }
  if (price.currency !== holding.currency) {
    return {
      issue: priceCurrencyIssue(date, price.currency, holding.currency),
      estimated: false,
    };
  }
  if (estimate && price.date !== date) {
    return {
      issue: estimatedPriceIssue(date, price.date),
      estimated: true,
    };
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
  const estimate = isYearEndEstimate(date);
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
        ...inputIssue(
          isRecorded
            ? null
            : estimate && line.days !== null
              ? {
                  issue: estimatedBalanceIssue(december, lastKnownMonth(line)),
                  estimated: true,
                }
              : { issue: vacationBalanceIssue(december, line.anchor?.month), estimated: false },
        ),
      },
      {
        ...of,
        id: `wage-${line.employeeId}`,
        kind: 'DECEMBER_WAGE',
        ...inputIssue(
          line.dailyWage === null
            ? // the wage's problem is the last one listed
              { issue: line.problems.at(-1) ?? wageIssue(december), estimated: false }
            : line.wageMonth && line.wageMonth !== december
              ? { issue: estimatedWageIssue(december, line.wageMonth), estimated: true }
              : null,
        ),
      },
    ];
  });
}

/** The month a running year's balance is known up to: its latest salary record or opening balance */
function lastKnownMonth({ anchor, wageMonth }: VacationReserveLineProto): string {
  return [anchor?.month ?? '', wageMonth ?? ''].sort().at(-1)!;
}

function estimatedBalanceIssue(december: string, month: string): string {
  return `There is no vacation balance for ${december} yet: the one at the end of ${month} is used`;
}

function wageIssue(december: string): string {
  return `The daily wage of ${december} cannot be calculated`;
}

function estimatedWageIssue(december: string, month: string): string {
  return `There is no salary record for ${december} yet: the wage of ${month} is used`;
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
  const estimate = isYearEndEstimate(date);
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

  /** The latest month with a salary record, per employee */
  const lastMonths = new Map<string, string>();
  const valueYears = new Map<number, ReturnType<typeof recoveryDayValueOfMonth>>();
  for (const { employee_id, month } of salaries) {
    const employee = employees.get(employee_id);
    if (
      !employee ||
      !isSalaryMonthInEmployment(month, employee.start_work_date, employee.end_work_date)
    ) {
      continue;
    }
    if (month > (lastMonths.get(employee_id) ?? '')) {
      lastMonths.set(employee_id, month);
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
      ...inputIssue(
        lastMonths.get(employee.business_id) === december
          ? null
          : estimate
            ? {
                issue: estimatedSalaryIssue(december, lastMonths.get(employee.business_id)),
                estimated: true,
              }
            : { issue: decemberSalaryIssue(december), estimated: false },
      ),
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
        estimated: estimate && !!value.dayValue && value.fallbackYear !== null,
      })),
  ];
}

function decemberSalaryIssue(december: string): string {
  return `There is no salary record for ${december}, so the month would not be counted`;
}

function estimatedSalaryIssue(december: string, lastMonth: string | undefined): string {
  return lastMonth
    ? `There is no salary record for ${december} yet: the months up to ${lastMonth} are counted`
    : `There is no salary record for ${december} yet, nor for an earlier month, so nothing is counted`;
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
    estimated: false,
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
      estimated: false,
    },
    ...otherKinds.map((kind): YearEndInput => ({
      id: `charge-${kind}`,
      kind: 'YEAR_END_CHARGE',
      required: false,
      subject: financialChargeName(kind, date),
      subjectId: null,
      issue: registered[kind] ? null : otherChargeIssue(),
      estimated: false,
    })),
  ];
}

function corporateTaxRateIssue(year: number): string {
  return `No corporate tax rate is stored for ${year}`;
}

function otherChargeIssue(): string {
  return 'It is not generated yet, and the tax is computed from the profit after it';
}
