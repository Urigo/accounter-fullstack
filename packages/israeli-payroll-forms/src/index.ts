/**
 * @accounter/israeli-payroll-forms: Israeli payroll forms from structured data. PDFs of Forms 101,
 * 106, 102 and 126 (summary) and payslips; the Form 126 annual file; the pension uniform employer
 * interface (ממשק מעסיקים) XML; a Bituach Leumi monthly per-employee sheet.
 */
export {
  detectDirection,
  hasRtl,
  resolveLevels,
  toVisual,
  type TextDirection,
} from '@accounter/tax-form-pdf';
export {
  formatAddress,
  GENDER_LABELS,
  MARITAL_STATUS_LABELS,
  type Address,
  type EmployerDetails,
  type Gender,
  type IsoDate,
  type MaritalStatus,
  type YearMonth,
} from './common.js';
export { PayrollFormValidationError, type PayrollFormIssue } from './errors.js';
export { isValidIsraeliId } from './validate.js';

export {
  FORM_101_INCOME_TYPE_LABELS,
  renderForm101,
  validateForm101,
  type Form101ChildCounts,
  type Form101Data,
  type Form101Exemptions,
  type Form101IncomeType,
  type Form101OtherPayer,
  type Form101TaxCoordination,
} from './forms/form101.js';
export {
  form102Totals,
  renderForm102,
  renderForm102Reports,
  validateForm102,
  type Form102Data,
  type Form102NationalInsuranceColumn,
} from './forms/form102.js';
export {
  form106DeductionLines,
  form106PaymentLines,
  renderForm106,
  validateForm106,
  type Form106Data,
  type Form106Deductions,
  type Form106Payments,
} from './forms/form106.js';
export { renderForm126Summary } from './forms/form126-summary.js';
export {
  payslipTotalDeductions,
  renderPayslip,
  validatePayslip,
  type PayslipBalance,
  type PayslipData,
  type PayslipFundDeduction,
  type PayslipPayment,
} from './forms/payslip.js';

export { encodeReportFile, type FieldSpec, type FieldType } from './files/fixed-width.js';
export {
  FORM_126_RECORD_LENGTH,
  form126Allowances,
  form126EmployeeTotal,
  form126Totals,
  generateForm126File,
  validateForm126,
  type Form126Data,
  type Form126Employee,
  type Form126EmployeeAmounts,
  type Form126Month,
  type Form126Totals,
} from './files/form126.js';
export { FORM_126_LAYOUTS } from './files/form126-layout.js';
export {
  generatePensionDepositFile,
  PENSION_COMPONENT_CODES,
  PENSION_EMPLOYEE_STATUS,
  PENSION_ID_TYPES,
  PENSION_INTERFACE_VERSION,
  pensionDepositFileName,
  pensionDepositTotal,
  validatePensionDepositFile,
  type PensionComponentKind,
  type PensionContact,
  type PensionDeposit,
  type PensionDepositComponent,
  type PensionDepositEmployee,
  type PensionDepositFileData,
  type PensionIdType,
} from './files/pension-interface.js';
export {
  BITUACH_LEUMI_MONTHLY_COLUMNS,
  bituachLeumiMonthlyTotals,
  generateBituachLeumiMonthlyFile,
  validateBituachLeumiMonthly,
  type BituachLeumiMonthlyData,
  type BituachLeumiMonthlyEmployee,
} from './files/bituach-leumi-monthly.js';
