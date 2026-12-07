/**
 * Browser-safe entry point exposing only the SHAAM 6111 code-name maps and summary-code lists.
 *
 * The package root also exports the generators, parsers and file utilities, which pull in
 * `iconv-lite`. Consumers that only need the code lists (e.g. UI selects) import this subpath
 * instead: these modules have no dependencies.
 */
export {
  BALANCE_SHEET_CODE_NAMES,
  BALANCE_SHEET_SUMMARY_CODES,
  type AllowedBalanceSheetCode,
} from './types/balance-sheet.js';
export {
  PROFIT_LOSS_CODE_NAMES,
  _PROFIT_LOSS_SUMMARY_CODES as PROFIT_LOSS_SUMMARY_CODES,
  type AllowedProfitLossCode,
} from './types/profit-and-loss.js';
export {
  TAX_ADJUSTMENT_CODE_NAMES,
  _TAX_ADJUSTMENTS_SUMMARY_CODES as TAX_ADJUSTMENT_SUMMARY_CODES,
  type AllowedTaxAdjustmentCode,
} from './types/tax-adjustment.js';
