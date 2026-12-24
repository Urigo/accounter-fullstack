/**
 * @accounter/israeli-payroll: Israeli payroll calculation for any employer, with the yearly law
 * parameters and their official sources.
 */
export { calculatePayslip, calculateMonths } from './payslip.js';
export { runPayrollMonth } from './run.js';
export type { PayrollMonth, FundDeposit, BankTransfer } from './run.js';
export { emptyYtd, startTaxYear } from './ytd.js';
export type {
  BenefitInKind,
  Employee,
  FundTerms,
  PayItem,
  PayrollWarning,
  PayslipInput,
  PayslipLine,
  PayslipOptions,
  PayslipResult,
  TaxCoordination,
  YtdState,
} from './types.js';

// rules
export {
  getRules,
  getYearRules,
  describeSource,
  pickDated,
  RULES_VERSION,
  SUPPORTED_YEARS,
  YEAR_RULES,
} from './rules/index.js';
export type { Bracket, BlRates, GetRulesOptions, MonthRules } from './rules/index.js';
export { SOURCES } from './rules/sources.js';
export type { Source, SourceKey } from './rules/sources.js';
export type {
  BlCategory,
  BlPeriod,
  BlRateSet,
  ChildPointsByAge,
  CreditPointRules,
  IncomeTaxRules,
  MinimumWagePeriod,
  PensionTaxRules,
  RuleStatus,
  TaxBracket,
  YearRules,
} from './rules/types.js';

// pay items
export { BENEFIT_CATALOG, PAY_ITEM_CATALOG, carBenefitValue, payItemFlags } from './pay-items.js';
export type { KnownPayItemCode, PayItemDefinition, PayItemFlags } from './pay-items.js';

// income tax
export { bracketTax, marginalRate, scaleBrackets } from './tax/brackets.js';
export {
  cumulativeIncomeTax,
  eligibleTownCredit,
  fixedRateIncomeTax,
  monthlyIncomeTax,
  pensionCredit,
  surtax,
} from './tax/income-tax.js';
export type { CumulativeTaxInput, CumulativeTaxResult } from './tax/income-tax.js';

// credit points
export {
  annualCreditPoints,
  catchUpCreditPoints,
  childPoints,
  combatReservistPoints,
  creditPointsFromForm101,
  degreePoints,
  dischargedSoldierPoints,
  newImmigrantPoints,
} from './credit-points/compute.js';
export type {
  ChildFact,
  CreditPointsLine,
  CreditPointsResult,
  DegreeFact,
  DegreeKind,
  Form101Facts,
} from './credit-points/compute.js';

// Bituach Leumi
export {
  blBands,
  blCategory,
  blContributions,
  blRaw,
  form102Column,
  roundBl,
} from './bituach-leumi/contributions.js';
export type { BlAmounts, BlBands, BlPerson, BlRaw } from './bituach-leumi/contributions.js';
export {
  contributionsOnEarlierMonths,
  spreadAdditionalPayment,
} from './bituach-leumi/spreading.js';
export type { Attribution, BlMonthRecord, SpreadingMethod } from './bituach-leumi/spreading.js';
export { ELIGIBILITY_AGE, hasReachedAge, retirementAge } from './bituach-leumi/retirement-age.js';

// funds
export { emptyExcess, employerDepositExcess } from './funds/excess.js';
export type { ExcessMethod, ExcessState } from './funds/excess.js';
export { checkPensionObligations, MANDATORY_PENSION } from './funds/obligations.js';
export type { PensionFundTerms, PensionIssue } from './funds/obligations.js';

// labor law
export { checkMinimumWage, minimumWage, YOUTH_MINIMUM_WAGE_SHARE } from './labor/minimum-wage.js';
export type { MinimumWage, MinimumWageCheck } from './labor/minimum-wage.js';
export {
  CONVALESCENCE_REDUCTION,
  convalescenceDays,
  convalescencePay,
} from './labor/convalescence.js';
export type { ConvalescenceResult } from './labor/convalescence.js';
export { accrueSickDays, SICK_DAYS_MAX, SICK_DAYS_PER_MONTH, sickPay } from './labor/sick-leave.js';
export {
  annualLeaveCalendarDays,
  annualLeaveDays,
  monthlyLeaveAccrual,
} from './labor/annual-leave.js';
export { severancePay } from './labor/severance.js';

// forms and audit
export { buildForm102 } from './forms/form102.js';
export type { Form102, Form102AdditionalColumn, Form102Column } from './forms/form102.js';
export { buildForm106, FORM_106_CODES } from './forms/form106.js';
export type { Form106, Form106Field } from './forms/form106.js';
export { buildForm126 } from './forms/form126.js';
export type { Form126 } from './forms/form126.js';
export { auditPayslip, auditPayslips } from './audit.js';
export type {
  AuditEntry,
  AuditIssue,
  AuditOptions,
  AuditSeverity,
  RecordedPayslip,
} from './audit.js';

// law watch (network access only through the injected fetcher)
export { defaultWatchTargets } from './law-watch/targets.js';
export type { ExpectedValue, WatchTarget } from './law-watch/targets.js';
export {
  checkTarget,
  containsNumber,
  defaultFetcher,
  formatReport,
  normalizeText,
  numberPattern,
  runLawWatch,
  updatedSnapshot,
} from './law-watch/watch.js';
export type {
  FetchedDocument,
  Fetcher,
  WatchReport,
  WatchResult,
  WatchSnapshot,
  WatchStatus,
} from './law-watch/watch.js';

// helpers
export {
  addMonths,
  ageOn,
  daysInMonth,
  employedDaysInMonth,
  monthsBetween,
  monthsCountedInTaxYear,
} from './dates.js';
export type { IsoDate, YearMonth } from './dates.js';
export { roundMoney, roundTo } from './money.js';
export type { MoneyRounding } from './money.js';
export { PayrollInputError, PayrollRulesError } from './errors.js';
