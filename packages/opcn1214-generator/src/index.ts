/**
 * @accounter/opcn1214-generator: SHAAM form 1214 (OPCN) generator, validator and parser.
 * Public API (SPEC §6.4).
 */
export { generate1214, generate1214Batch, type GenerateResult } from './api/generate.js';
export { parse1214, parse1214Batch, type ParseResult } from './api/parse.js';
export { parseResponseFile, type ResponseRecord } from './api/response.js';
export { validate1214, type ValidationResult } from './api/validate.js';
export { getLayout, supportedTaxYears } from './layout/registry.js';
export {
  Opcn1214Error,
  Opcn1214InternalError,
  Opcn1214ParseError,
  Opcn1214UnsupportedYearError,
  Opcn1214ValidationError,
} from './errors.js';
export {
  earliestNoticeDate,
  withholdingFileNumberProblem,
  type WithholdingFileNumberProblem,
} from './validate/main-rules.js';
export { RULES, type RuleId, type RuleMeta } from './validate/rules.js';
export type {
  CodeDef,
  CodeKind,
  EnumValue,
  FieldDef,
  FieldKind,
  RecordDef,
  RecordType,
  Requirement,
  YearLayout,
} from './layout/types.js';
export type {
  AssetLocation,
  BettermentTaxAppendix,
  CapitalGainsAppendix,
  CompanyDetails,
  CountryBreakdown,
  CountryIncome,
  Declarations,
  ForcedVirtualCurrencyAppendix,
  ForeignAppendix,
  IsoDate,
  NoWithholding1322Appendix,
  NoWithholding1326Appendix,
  OilPartnershipAppendix,
  OtherTransactionsAppendix,
  Phone,
  PhonePrefix,
  PreparerDetails,
  RdInvestment,
  ReitAppendix,
  RelatedCompany,
  Report1214Input,
  Section6SecuritiesAppendix,
  SecuritiesAppendix,
  Shareholder,
  SharesAppendix,
  SupportedTaxYear,
  Withholder,
  WithholdingStatus,
} from './model/input.js';
export type {
  CapitalGains27Amounts,
  CapitalGains27InputAmounts,
  CapitalGains50Amounts,
  CapitalGains50InputAmounts,
  CapitalGains51Amounts,
  CapitalGains51InputAmounts,
  CapitalGains54Amounts,
  CapitalGains54InputAmounts,
  CapitalGains60Amounts,
  CapitalGains60InputAmounts,
  CapitalGains63Amounts,
  CapitalGains63InputAmounts,
  CapitalGains64Amounts,
  CapitalGains64InputAmounts,
  CapitalGains65Amounts,
  CapitalGains65InputAmounts,
  CapitalGains66Amounts,
  CapitalGains66InputAmounts,
  CapitalGains77Amounts,
  CapitalGains77InputAmounts,
  CapitalGainsCode,
  CapitalGainsSymbol,
  CountryBreakdownAmounts,
  CountryBreakdownCode,
  CountryCode,
  DerivedMainCode,
  ForeignAppendixAmounts,
  ForeignAppendixCode,
  MainFormAmounts,
  MainFormCode,
  MainFormInputAmounts,
  MainFormInputCode,
} from './model/codes.generated.js';
export type { GenerateOptions, ParseOptions, ValidateOptions } from './model/options.js';
export type { Issue, Severity } from './validate/issue.js';
