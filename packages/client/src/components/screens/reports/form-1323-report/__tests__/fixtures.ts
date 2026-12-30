/** A made-up company's form 1323: every name and amount here is invented */

export const amountFixture = (field: string, over: Record<string, unknown> = {}) => ({
  id: `owner:2025:${field}`,
  field,
  amount: null,
  typed: false,
  carried: null,
  countries: [],
  ...over,
});

export const countryFixture = (field: string, country: string | null, amount: number) => ({
  country,
  cellId: `country:${field}:${country ?? 'UNKNOWN'}`,
  amount,
  typed: false,
});

export const reportFixture = (over: Record<string, unknown> = {}) => ({
  id: 'owner:2025',
  year: 2025,
  status: 'DRAFT',
  finalizedAt: null,
  finalizeReason: null,
  differsFromFinal: null,
  isYearLocked: false,
  hasContent: true,
  companyName: 'חברה לדוגמה בע"מ',
  taxFileNumber: '515000000',
  taxRate: 23,
  otherIncomeDescription: null,
  refundDeclared: null,
  amounts: [
    amountFixture('426', { amount: 750, countries: [countryFixture('426', 'US', 750)] }),
    amountFixture('404', { amount: 290, carried: 40 }),
    amountFixture('439', {
      amount: 4000,
      countries: [countryFixture('439', 'US', 3000), countryFixture('439', null, 1000)],
    }),
    amountFixture('totalIncome', { amount: 750 }),
  ],
  foreignTaxCredit: [
    {
      kind: 'DIVIDEND',
      income: 1000,
      incomeCounted: 1000,
      taxOnForm: 290,
      taxCounted: 275,
      israeliTax: 25,
      otherTax: 0,
      carriedTax: 30,
      typedTax: 10,
      credited: 230,
      unused: 20,
    },
  ],
  changedCells: [],
  unusedCells: [],
  checks: [
    { key: 'income-read', status: 'PASS', message: 'All income was read', details: [] },
    { key: 'country-known', status: 'FAIL', message: 'A country is not known', details: [] },
  ],
  ...over,
});
