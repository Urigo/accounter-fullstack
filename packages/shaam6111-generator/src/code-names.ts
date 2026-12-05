/**
 * Browser-safe entry point exposing only the SHAAM 6111 code-name maps.
 *
 * The package root also exports the generators, parsers and file utilities, which pull in
 * `iconv-lite`. Consumers that only need the code lists (e.g. UI selects) import this subpath
 * instead: these modules have no dependencies.
 */
export { BALANCE_SHEET_CODE_NAMES, type AllowedBalanceSheetCode } from './types/balance-sheet.js';
export { PROFIT_LOSS_CODE_NAMES, type AllowedProfitLossCode } from './types/profit-and-loss.js';
export {
  TAX_ADJUSTMENT_CODE_NAMES,
  type AllowedTaxAdjustmentCode,
} from './types/tax-adjustment.js';
