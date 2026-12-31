import { describe, expect, it } from 'vitest';
import { buildDemoCompany, DEMO_AS_OF, DEMO_VAT_RATE, DEMO_YEAR } from '../company.js';
import { coreEntityId, inventedNumber, round2 } from '../helpers.js';

const en = buildDemoCompany({ locale: 'en' });
const he = buildDemoCompany({ locale: 'he' });

const sum = (values: number[]) => round2(values.reduce((total, value) => total + value, 0));

/** The check digit Israeli identity and company numbers share. */
function passesCheckDigit(number: string): boolean {
  let total = 0;
  for (let index = 0; index < 9; index++) {
    const product = Number(number[index]) * (index % 2 === 0 ? 1 : 2);
    total += product > 9 ? product - 9 : product;
  }
  return total % 10 === 0;
}

describe('the demo company', () => {
  it('is the same on every run', () => {
    expect(buildDemoCompany({ locale: 'en' })).toEqual(en);
  });

  it('has the same figures, dates and ids in both languages', () => {
    const figures = (company: typeof en) => ({
      charges: company.charges.map(({ id, date, type, accountantStatus }) => ({
        id,
        date,
        type,
        accountantStatus,
      })),
      transactions: company.transactions.map(({ description: _description, ...rest }) => rest),
      documents: company.documents.map(
        ({ description: _description, imageUrl: _image, fileUrl: _file, ...rest }) => rest,
      ),
      payroll: company.payroll.months.map(month => month.totals),
    });
    expect(figures(he)).toEqual(figures(en));
    // ... and the words are translated.
    expect(he.profile.name).not.toBe(en.profile.name);
    expect(he.tags.map(tag => tag.name)).not.toEqual(en.tags.map(tag => tag.name));
  });

  it('covers a year of activity and stops at its last day', () => {
    const months = new Set(en.charges.map(charge => charge.date.slice(0, 7)));
    expect(months.size).toBe(12);
    expect(en.charges.length).toBeGreaterThan(200);
    const dates = [
      ...en.transactions.flatMap(transaction => [transaction.eventDate, transaction.debitDate]),
      ...en.documents.flatMap(document => (document.date ? [document.date] : [])),
    ];
    expect(dates.every(date => date >= `${DEMO_YEAR}-01-01` && date <= DEMO_AS_OF)).toBe(true);
  });

  it('refers only to rows it holds', () => {
    const chargeIds = new Set(en.charges.map(charge => charge.id));
    const accountIds = new Set(en.accounts.map(account => account.id));
    const taxCategoryIds = new Set(en.taxCategories.map(category => category.id));
    const businessIds = new Set([
      en.ownerId,
      ...en.businesses.map(business => business.id),
      // The authorities `seedAdminCore` creates.
      ...['VAT', 'Tax', 'Social Security'].map(name => coreEntityId('business', name, en.ownerId)),
    ]);
    expect(new Set(en.charges.map(charge => charge.id)).size).toBe(en.charges.length);
    expect(new Set(en.transactions.map(t => t.id)).size).toBe(en.transactions.length);
    expect(new Set(en.documents.map(document => document.id)).size).toBe(en.documents.length);
    // The loader keys a transaction by its day and the bank's reference.
    expect(new Set(en.transactions.map(t => `${t.debitDate}-${t.reference}`)).size).toBe(
      en.transactions.length,
    );

    for (const transaction of en.transactions) {
      expect(chargeIds.has(transaction.chargeId)).toBe(true);
      expect(accountIds.has(transaction.accountId)).toBe(true);
      if (transaction.businessId) {
        expect(businessIds.has(transaction.businessId)).toBe(true);
      }
    }
    for (const document of en.documents) {
      expect(chargeIds.has(document.chargeId)).toBe(true);
      for (const party of [document.creditorId, document.debtorId]) {
        if (party) {
          expect(businessIds.has(party)).toBe(true);
        }
      }
    }
    for (const business of en.businesses) {
      if (business.taxCategoryId) {
        expect(taxCategoryIds.has(business.taxCategoryId)).toBe(true);
      }
    }
    // Every charge has something in it.
    const used = new Set([
      ...en.transactions.map(transaction => transaction.chargeId),
      ...en.documents.map(document => document.chargeId),
    ]);
    expect(en.charges.every(charge => used.has(charge.id))).toBe(true);
  });

  it('invoices customers at home with VAT and customers abroad without, in their currency', () => {
    const issued = en.documents.filter(
      document => document.type === 'INVOICE' && document.creditorId === en.ownerId,
    );
    expect(new Set(issued.map(document => document.currency))).toEqual(
      new Set(['ILS', 'USD', 'EUR']),
    );
    for (const invoice of issued) {
      const net = round2(invoice.totalAmount! - invoice.vatAmount!);
      expect(invoice.vatAmount).toBe(
        invoice.currency === 'ILS' ? round2(net * DEMO_VAT_RATE) : 0,
      );
    }
    // Serial numbers of the company's own invoices run without a gap.
    const serials = issued.map(document => Number(document.serialNumber)).sort((a, b) => a - b);
    expect(serials.at(-1)! - serials[0]!).toBe(serials.length - 1);
  });

  it('pays each month the VAT its documents come to', () => {
    const vatBusiness = coreEntityId('business', 'VAT', en.ownerId);
    const payments = en.transactions.filter(transaction => transaction.businessId === vatBusiness);
    expect(payments).toHaveLength(11);
    for (const payment of payments) {
      const charge = en.charges.find(candidate => candidate.id === payment.chargeId)!;
      // The month is in the description, which is where the ledger reads it from.
      const [, month, year] = /(\d{2})\/(\d{4})/.exec(charge.description!)!;
      const due = en.documents
        .filter(
          document =>
            document.date?.startsWith(`${year}-${month}-`) &&
            (document.type === 'INVOICE' || document.type === 'INVOICE_RECEIPT'),
        )
        .reduce(
          (total, document) =>
            total +
            (document.creditorId === en.ownerId ? 1 : -1) * Math.round(document.vatAmount ?? 0),
          0,
        );
      expect(-payment.amount).toBe(due);
      expect(due).toBeGreaterThan(0);
    }
  });

  it('settles the credit card each month for what was bought with it', () => {
    const card = en.accounts.find(account => account.type === 'CREDIT_CARD')!;
    const onCard = en.transactions.filter(transaction => transaction.accountId === card.id);
    const settlements = onCard.filter(transaction => transaction.amount > 0);
    expect(settlements).toHaveLength(11);
    for (const settlement of settlements) {
      const paidOn = new Date(`${settlement.debitDate}T00:00:00Z`);
      paidOn.setUTCMonth(paidOn.getUTCMonth() - 1);
      const bought = paidOn.toISOString().slice(0, 7);
      const purchases = onCard.filter(
        transaction => transaction.amount < 0 && transaction.debitDate.startsWith(bought),
      );
      expect(settlement.amount).toBe(-sum(purchases.map(transaction => transaction.amount)));
    }
  });

  it('carries a running balance on every account and never overdraws the bank', () => {
    const balances = new Map<string, number>();
    for (const account of en.accounts) {
      for (const [currency, opening] of Object.entries(account.openingBalances)) {
        balances.set(`${account.id}:${currency}`, opening);
      }
    }
    const bank = en.accounts.find(account => account.type === 'BANK_ACCOUNT')!;
    for (const transaction of en.transactions) {
      const slot = `${transaction.accountId}:${transaction.currency}`;
      const balance = round2((balances.get(slot) ?? 0) + transaction.amount);
      expect(transaction.currentBalance).toBe(balance);
      balances.set(slot, balance);
      if (transaction.accountId === bank.id) {
        expect(balance).toBeGreaterThan(0);
      }
    }
  });

  it('pays every payroll month exactly what its payslips say', () => {
    const { months, employees } = en.payroll;
    expect(months.map(month => month.month)).toEqual(
      Array.from({ length: 11 }, (_, index) => `${DEMO_YEAR}-${String(index + 1).padStart(2, '0')}`),
    );
    for (const month of months) {
      expect(month.payslips).toHaveLength(employees.length);
      const results = month.payslips.map(payslip => payslip.result);
      const paid = en.transactions.filter(transaction => transaction.chargeId === month.chargeId);
      expect(-sum(paid.map(transaction => transaction.amount))).toBe(
        sum(
          results.map(
            result =>
              result.netToPay +
              result.incomeTax +
              result.nationalInsuranceEmployee +
              result.nationalInsuranceEmployer +
              result.healthInsurance +
              result.pensionEmployee +
              result.pensionEmployer +
              result.severance +
              result.trainingFundEmployee +
              result.trainingFundEmployer,
          ),
        ),
      );
      for (const result of results) {
        const transfer = paid.find(transaction => transaction.businessId === result.workerId)!;
        expect(-transfer.amount).toBe(result.netToPay);
        expect(result.gross).toBe(
          employees.find(employee => employee.id === result.workerId)!.terms.baseSalary,
        );
      }
      // One salary record per payslip, for the same charge.
      expect(month.salaries.map(record => record.employeeId)).toEqual(
        results.map(result => result.workerId),
      );
      expect(month.salaries.every(record => record.chargeId === month.chargeId)).toBe(true);
    }
  });

  it('leaves a handful of charges for a person to finish, and only recent ones', () => {
    const open = en.charges.filter(charge => charge.attention);
    expect(open.length).toBeGreaterThanOrEqual(5);
    expect(open.length).toBeLessThanOrEqual(12);
    expect(open.every(charge => charge.date >= `${DEMO_YEAR}-12-01`)).toBe(true);
    expect(open.every(charge => charge.accountantStatus === 'UNAPPROVED')).toBe(true);
    // An invoice with no payment, a payment with no invoice, and a file nobody has read.
    const transactionsOf = (id: string) => en.transactions.filter(t => t.chargeId === id);
    const documentsOf = (id: string) => en.documents.filter(d => d.chargeId === id);
    expect(open.some(c => documentsOf(c.id).length && !transactionsOf(c.id).length)).toBe(true);
    expect(open.some(c => transactionsOf(c.id).length && !documentsOf(c.id).length)).toBe(true);
    expect(open.some(c => documentsOf(c.id).some(d => d.type === 'UNPROCESSED'))).toBe(true);
  });

  it('holds the charge the landing page draws as its example', () => {
    // `landing-content.ts`: Shaked Office Supplies, 12 Nov 2026, tax invoice 2291, 400 + 72.
    const charge = en.charges.find(candidate => candidate.id === en.landmarks.exampleChargeId)!;
    const [invoice] = en.documents.filter(document => document.chargeId === charge.id);
    const [payment] = en.transactions.filter(transaction => transaction.chargeId === charge.id);
    const supplier = en.businesses.find(business => business.id === invoice!.creditorId)!;
    expect(supplier.name).toBe('Shaked Office Supplies Ltd.');
    expect(invoice).toMatchObject({
      type: 'INVOICE',
      serialNumber: '2291',
      date: '2026-11-12',
      totalAmount: 472,
      vatAmount: 72,
      currency: 'ILS',
    });
    expect(payment).toMatchObject({ amount: -472, currency: 'ILS', debitDate: '2026-11-12' });
    expect(charge.attention).toBeNull();
  });

  it('gives every document a picture that says the figures are invented', () => {
    for (const company of [en, he]) {
      for (const document of company.documents) {
        expect(document.imageUrl.startsWith('data:image/svg+xml;base64,')).toBe(true);
      }
    }
    const svg = Buffer.from(en.documents[0]!.imageUrl.split(',')[1]!, 'base64').toString('utf8');
    expect(svg).toContain('Demo document. The figures are invented.');
  });

  it('uses identity numbers that pass the check digit and belong to nobody', () => {
    const companies = [
      en.profile.vatNumber,
      ...en.businesses.flatMap(business => (business.vatNumber ? [business.vatNumber] : [])),
    ];
    // 519…: the companies registrar has not reached it. 4…: no identity number starts there.
    expect(companies.every(number => /^519\d{6}$/.test(number) && passesCheckDigit(number))).toBe(
      true,
    );
    const people = en.payroll.employees.map(employee => employee.nationalId);
    expect(people.every(number => /^4\d{8}$/.test(number) && passesCheckDigit(number))).toBe(true);
    expect(new Set([...companies, ...people]).size).toBe(companies.length + people.length);
    expect(en.payroll.employer.deductionFileNumber).toMatch(/^95190\d{4}$/);
    expect(inventedNumber('51900109')).toBe(en.profile.vatNumber);
  });

  it('has an exchange rate for every day of the books, in every currency', () => {
    const dates = new Set(en.exchangeRates.map(rate => rate.date));
    expect(dates.has(`${DEMO_YEAR}-01-01`) && dates.has(DEMO_AS_OF)).toBe(true);
    expect(dates.size).toBe(en.exchangeRates.length);
    for (const rate of en.exchangeRates) {
      const { date: _date, ...currencies } = rate;
      expect(Object.values(currencies).every(value => value > 0)).toBe(true);
    }
  });
});
