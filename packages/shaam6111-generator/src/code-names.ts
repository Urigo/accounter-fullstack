/**
 * Browser-safe entry point exposing only the SHAAM 6111 code-name maps, summary-code lists and
 * section code lists.
 *
 * The package root also exports the generators, parsers and file utilities, which pull in
 * `iconv-lite`. Consumers that only need the code lists (e.g. UI selects) import this subpath
 * instead: these modules have no dependencies.
 */
export {
  BALANCE_SHEET_CODE_NAMES,
  BALANCE_SHEET_SUMMARY_CODES,
  SECTION_1_21,
  SECTION_1_27,
  SECTION_1_28,
  SECTION_1_29,
  SECTION_1_30,
  SECTION_1_32,
  SECTION_1_33,
  SECTION_1_35,
  SECTION_1_36,
  SECTION_1_37,
  SECTION_1_38,
  SECTION_1_39,
  SECTION_1_40,
  SECTION_1_41,
  SECTION_1_43,
  SECTION_1_44,
  SECTION_1_45,
  SECTION_1_46,
  SECTION_1_48,
  SECTION_1_49,
  SECTION_1_50,
  SECTION_1_51,
  type AllowedBalanceSheetCode,
} from './types/balance-sheet.js';
export {
  PROFIT_LOSS_CODE_NAMES,
  SECTION_1_1,
  SECTION_1_2,
  SECTION_1_3,
  SECTION_1_4,
  SECTION_1_5,
  SECTION_1_6,
  SECTION_1_7,
  SECTION_1_8,
  SECTION_1_9,
  SECTION_1_10,
  SECTION_1_11,
  SECTION_1_12,
  SECTION_1_13,
  SECTION_1_14,
  SECTION_1_15,
  SECTION_1_16,
  _PROFIT_LOSS_SUMMARY_CODES as PROFIT_LOSS_SUMMARY_CODES,
  type AllowedProfitLossCode,
} from './types/profit-and-loss.js';
export {
  SECTION_1_20,
  SECTION_1_24,
  SECTION_1_25,
  TAX_ADJUSTMENT_CODE_NAMES,
  _TAX_ADJUSTMENTS_SUMMARY_CODES as TAX_ADJUSTMENT_SUMMARY_CODES,
  type AllowedTaxAdjustmentCode,
} from './types/tax-adjustment.js';
