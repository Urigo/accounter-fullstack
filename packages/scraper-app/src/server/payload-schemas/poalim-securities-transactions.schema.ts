import { z } from 'zod';

/**
 * Asserts the `Account.Execution[]` payload before `poalimSecuritiesTransactionsVars` maps it onto
 * the upload mutation: a loose copy of `HapoalimSecuritiesTransactionsCoreSchema` in
 * `@accounter/modern-poalim-scraper`. The scraper reports every change in the bank's response
 * against its strict schema; this guards what reaches the server. Keep the two in step —
 * `__tests__/validate-payload.test.ts` covers this copy.
 *
 * `Security`, `TradeDate`, `TradeType` and `TransactionType` are what the server requires; every
 * other uploaded field may be null but must be there: the server overwrites a stored execution's
 * value with what is uploaded, so a key the bank renamed would null stored data. A missing key
 * makes the executions unusable, and nothing uploads. Timestamps are checked in full, on a real
 * calendar day, as the scraper's core checks them; the server keeps their date. The payment block
 * is checked because the upload's dedup key is built from it.
 *
 * Field names are the bank's own, misspellings included (`IsraeTaxValue`, `PeymentPecentage`,
 * `TradeCurrnecyRate`, `LastTranactionDate`, `FundPlusAccumulatedInerestValue`).
 */

/** `.NET` round-trip timestamps, with an optional offset: `2026-08-11T00:00:00.0000000+03:00`. */
const POALIM_DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{7}([+-]\d{2}:\d{2})?$/;

/** Whether a string that starts `yyyy-MM-dd` names a real calendar day (year 1 included). */
function isCalendarDate(value: string): boolean {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const timestamp = z
  .string()
  .regex(POALIM_DATE_TIME_RE, { error: 'not a Poalim timestamp' })
  .refine(isCalendarDate, { error: 'not a real calendar date' });
const text = z.string().nullable();
const num = z.number().nullable();

const ExecutionItemSchema = z
  .looseObject({
    Security: z.string().min(1),
    TradeDate: timestamp,
    TradeType: z.string().min(1),
    TransactionType: z.string().min(1),
    ValueDate: timestamp.nullable(),
    SettlementDate: timestamp.nullable(),
    PaymentDate: timestamp.nullable(),
    ExDate: timestamp.nullable(),
    CancelDate: timestamp.nullable(),
    ExecutionDate: timestamp.nullable(),
    LastTranactionDate: timestamp.nullable(),
    PaymentType: text,
    NV: num,
    TradePrice: num,
    NetValueTradeCurrency: num,
    AccountName: text,
    ExecutingBranch: text,
    FinancialAccountBranch: text,
    FinancialAccountNumber: text,
    ISIN: text,
    Symbol: text,
    SymbolOSI: text,
    EngName: text,
    HebName: text,
    EngNameFull: text,
    HebNameFull: text,
    SecurityGroup: text,
    SecuritySubGroup: text,
    IssueCurrency: text,
    IssuerCountry: text,
    IssuerCountryCode: text,
    IssuerExchange: text,
    ExchangeCountry: text,
    IsTradable: text,
    IsUSEquity: text,
    IsJumbo: z.boolean().nullable(),
    ImpliedAssetMult: num,
    ExpiryDate: text,
    TradeCurrency: text,
    SettlementCurrency: text,
    CommissionsCurrency: text,
    PaymentCurrency: text,
    TradeGrossValueTradeCurrency: num,
    TradeGrossValueNIS: num,
    NetValueNIS: num,
    NetValueSettlementCurrency: num,
    SettlementPrice: num,
    TradeCommissionPercent: num,
    TradeCommissionValueNIS: num,
    TradeCommissionValueTradeCurrency: num,
    AgentCommissionValueTradeCurrency: num,
    ManagementFeesPercent: num,
    ManagementFeesValueNIS: num,
    ManagementFeesValueTradeCurrency: num,
    IsraeTaxValue: num,
    IsraelTaxPercent: num,
    IsraelTaxValueByPaymentsSettlementCurrency: num,
    ForeignTaxPercent: num,
    ForeignTaxValueSettlementCurrency: num,
    CapitalTaxPercent: num,
    CapitalTaxValueSettlementCurrency: num,
    PostDeductionTaxValueNIS: num,
    PreviousActionsDeductions: num,
    PostActionDeductionBalance: num,
    NominalProfitLossNIS: num,
    NominalProfitLossLinkage: num,
    RealProfitLossNIS: num,
    AccumulatedInterest: num,
    FundPlusAccumulatedInerestValue: num,
    PeymentPecentage: num,
    PaymentLinkingValue: num,
    ExDateBalance: num,
    IssueCurrencyToTradeCurrencyRate: num,
    TradeCurrnecyRate: num,
    PersonalCurrencyRate: num,
    PaymentName: text,
    OrderOrigin: text,
    OrderType: text,
    OrderSubject: text,
    OrderedNV: num,
    ExecutedNV: num,
    OrderedValue: num,
    IsCancelTransaction: text,
  })
  .superRefine((row, ctx) => {
    // The upload's dedup key is built from the payment block: all three set, or none.
    const paymentFields = ['PaymentType', 'PaymentDate', 'ExDate'] as const;
    const set = paymentFields.filter(field => row[field] != null);
    if (set.length > 0 && set.length < paymentFields.length) {
      for (const field of paymentFields) {
        if (row[field] == null) {
          ctx.addIssue({
            code: 'custom',
            path: [field],
            message: `${field} is null while ${set.join(' and ')} ${set.length === 1 ? 'is' : 'are'} set`,
          });
        }
      }
    }
  });

export const PoalimSecuritiesTransactionsPayloadSchema = z.looseObject({
  // A missing list is an empty one only when the account carries nothing but its paging cursor:
  // next to other keys it was most likely renamed, and an empty list would pass for no activity.
  Account: z
    .looseObject({
      Execution: z.array(ExecutionItemSchema).optional(),
    })
    .superRefine((account, ctx) => {
      if (account.Execution !== undefined) return;
      const others = Object.keys(account).filter(key => key !== 'PageState');
      if (others.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['Execution'],
          message: `missing while the account has ${others.join(', ')}`,
        });
      }
    })
    .transform(account => ({ ...account, Execution: account.Execution ?? [] })),
});

export type PoalimSecuritiesTransactionsPayload = z.infer<
  typeof PoalimSecuritiesTransactionsPayloadSchema
>;
