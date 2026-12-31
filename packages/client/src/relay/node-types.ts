/**
 * The types that implement \`Node\` in the schema: the store files these under their id alone
 * (\`getDataID\` in \`environment.tsx\`). \`node-types.test.ts\` keeps the list in step with the schema.
 */
export const NODE_TYPES: ReadonlySet<string> = new Set([
  'BankDepositCharge',
  'BusinessTripCharge',
  'CommonCharge',
  'ConversionCharge',
  'CreditcardBankCharge',
  'DividendCharge',
  'FinancialCharge',
  'ForeignSecuritiesCharge',
  'InternalTransferCharge',
  'LtdFinancialEntity',
  'MonthlyVatCharge',
  'PersonalFinancialEntity',
  'SalaryCharge',
  'TaxCategory',
]);
