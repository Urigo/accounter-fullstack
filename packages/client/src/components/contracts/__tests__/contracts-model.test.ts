import { describe, expect, it } from 'vitest';
import {
  contractsFilterParams,
  describeContracts,
  isInView,
  matchesFilter,
  nextTerm,
  readContractsFilter,
  sortContracts,
  summarizeContracts,
  type Contract,
} from '../contracts-model.js';

const TODAY = '2026-12-28';

function contract(
  id: string,
  { client = id, amount = 100, ...fields }: Record<string, unknown> & { client?: string } = {},
): Contract {
  const cycle = fields['billingCycle'] ?? 'ANNUAL';
  return {
    id,
    isActive: true,
    client: { id: client, originalBusiness: { id: client, name: client } },
    purchaseOrders: [],
    startDate: '2026-07-01',
    endDate: '2027-06-30',
    amount: { raw: amount, currency: 'USD' },
    annualValue: { raw: cycle === 'MONTHLY' ? Number(amount) * 12 : amount, currency: 'USD' },
    billingCycle: cycle,
    documentType: 'PROFORMA',
    product: 'HIVE',
    plan: 'ENTERPRISE',
    operationsLimit: '0',
    msCloud: null,
    remarks: null,
    issueBlocker: null,
    ...fields,
  } as unknown as Contract;
}

const attentionOf = (...contracts: Contract[]) =>
  Object.fromEntries(
    describeContracts(contracts, TODAY).map(({ contract, attention }) => [
      contract.id,
      attention.map(({ kind }) => kind),
    ]),
  );

describe('describeContracts', () => {
  it('flags an active contract past its end, and none that is retired', () => {
    expect(
      attentionOf(
        contract('last day', { endDate: TODAY }),
        contract('ended', { endDate: '2026-12-27' }),
        contract('retired', { endDate: '2020-01-01', isActive: false, amount: 0 }),
      ),
    ).toEqual({ 'last day': ['ending'], ended: ['ended'], retired: [] });
  });

  it('flags one that ends within 90 days, unless the client has the next one', () => {
    const next = { startDate: '2027-02-01', endDate: '2028-01-31' };
    expect(
      attentionOf(
        contract('day 90', { endDate: '2027-03-28' }),
        contract('day 91', { endDate: '2027-03-29' }),
        contract('renewed', { client: 'a', endDate: '2027-01-31' }),
        contract('renewal', { client: 'a', ...next }),
        contract('other product', { client: 'b', endDate: '2027-01-31' }),
        contract('stellate', { client: 'b', product: 'STELLATE', ...next }),
        contract('dropped', { client: 'c', endDate: '2027-01-31' }),
        contract('inactive next', { client: 'c', isActive: false, ...next }),
      ),
    ).toMatchObject({
      'day 90': ['ending'],
      'day 91': [],
      renewed: [],
      'other product': ['ending'],
      dropped: ['ending'],
    });
  });

  it('flags what cannot be billed and what bills nothing', () => {
    expect(attentionOf(contract('both', { issueBlocker: 'MISSING_PLAN', amount: 0 }))).toEqual({
      both: ['blocked', 'zero'],
    });
  });
});

describe('summarizeContracts', () => {
  it('counts a client once while its renewal waits, and keeps currencies apart', () => {
    const euro = { raw: 500, currency: 'EUR' };
    const summary = summarizeContracts(
      describeContracts(
        [
          contract('old', { client: 'a', endDate: '2027-01-31' }),
          contract('new', { client: 'a', startDate: '2027-02-01', endDate: '2028-01-31' }),
          contract('monthly', { billingCycle: 'MONTHLY', amount: 10 }),
          contract('euro', { amount: 500, annualValue: euro }),
          contract('later', { startDate: '2027-01-01', endDate: '2027-12-31' }),
          contract('retired', { isActive: false }),
        ],
        TODAY,
      ),
    );
    expect(summary).toMatchObject({
      current: 4,
      upcoming: 1,
      annualValue: [euro, { raw: 320, currency: 'USD' }],
      monthlyBilling: [{ raw: 10, currency: 'USD' }],
      monthlyCount: 1,
      ending: { count: 0, annualValue: [] },
      attention: 0,
    });
  });
});

describe('the filters', () => {
  const read = (search: string) => readContractsFilter(new URLSearchParams(search));

  it('go to the address and back, and leave out what is the default', () => {
    const address = 'view=all&q=acme&product=HIVE&plan=PRO&cycle=MONTHLY&sort=-value';
    expect(contractsFilterParams(read(address)).toString()).toBe(address);
    expect(contractsFilterParams(read('')).toString()).toBe('');
  });

  it('ignore what they do not know', () => {
    expect(read('view=x&product=y&sort=z')).toEqual(read(''));
  });

  it('search the client, every purchase order and the remark, in any order', () => {
    const [item] = describeContracts(
      [contract('Acme Corp', { purchaseOrders: ['PO-1', 'PO-2'], remarks: 'Net 30' })],
      TODAY,
    );
    const found = (search: string) => matchesFilter(item, { view: 'all', search });
    expect(['corp acme', 'po-1', 'net 30 acme', '  '].map(found)).toEqual([true, true, true, true]);
    expect(found('acme globex')).toBe(false);
  });

  it('put each contract in its views', () => {
    const [active, ended, retired] = describeContracts(
      [contract('1'), contract('2', { endDate: '2026-01-01' }), contract('3', { isActive: false })],
      TODAY,
    );
    const inView = (view: 'active' | 'attention' | 'inactive' | 'all') =>
      [active, ended, retired].map(item => isInView(item, view));
    expect(inView('active')).toEqual([true, true, false]);
    expect(inView('attention')).toEqual([false, true, false]);
    expect(inView('inactive')).toEqual([false, false, true]);
    expect(inView('all')).toEqual([true, true, true]);
  });
});

describe('sortContracts', () => {
  it('sorts by value inside a currency, never across them', () => {
    const items = describeContracts(
      [
        contract('usd 5', { amount: 5 }),
        contract('sek 900', { annualValue: { raw: 900, currency: 'SEK' } }),
        contract('usd 7', { amount: 7 }),
      ],
      TODAY,
    );
    expect(
      sortContracts(items, { by: 'value', descending: true }).map(({ contract }) => contract.id),
    ).toEqual(['sek 900', 'usd 7', 'usd 5']);
  });
});

describe('nextTerm', () => {
  it.each([
    ['a year', '2026-01-01', '2026-12-31', '2027-01-01', '2027-12-31'],
    ['a year up to its anniversary', '2023-01-01', '2024-01-01', '2024-01-02', '2025-01-01'],
    ['three months', '2026-10-01', '2026-12-31', '2027-01-01', '2027-03-31'],
    ['two years', '2025-03-15', '2027-03-14', '2027-03-15', '2029-03-14'],
    ['a term over a leap day', '2027-03-01', '2028-02-29', '2028-03-01', '2029-02-28'],
  ])('follows %s', (_name, startDate, endDate, start, end) => {
    expect(nextTerm(startDate, endDate)).toEqual({ startDate: start, endDate: end });
  });
});
