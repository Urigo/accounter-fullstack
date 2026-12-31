import { describe, expect, it } from 'vitest';
import {
  NetSuitePayableProblem,
  NetSuitePayableType,
  NetSuitePaymentMethod,
} from '../../../gql/schema-types.js';
import { readPaymentsFilters } from '../netsuite-payments/filters.js';
import {
  editProblem,
  fitsBankFile,
  isPaidBack,
  isPayable,
  matchesSearch,
  newBatchName,
  ofKind,
  problemText,
  toPay,
  type Payable,
} from '../netsuite-payments/payment-model.js';

const withheldAt = (rate: number): Payable['withholding'] => ({
  rate,
  certificateUntil: null,
  group: null,
});

const payable = (changes: Partial<Payable> = {}): Payable =>
  ({
    id: '1:1',
    type: NetSuitePayableType.Bill,
    entityName: 'Example Supplies',
    legalName: 'Example Supplies Ltd',
    number: 'INV-1',
    memo: null,
    isEmployee: false,
    open: 1000,
    unusedCredit: 0,
    withholding: withheldAt(0),
    problems: [],
    batchName: null,
    paymentMethod: null,
    ...changes,
  }) as Payable;

describe('what a bank file can pay', () => {
  it('never pays what another batch has', () => {
    const taken = payable({
      problems: [NetSuitePayableProblem.InAnotherBatch],
      batchName: 'masav-2026-12-30',
    });
    expect(isPayable(taken)).toBe(false);
    expect(fitsBankFile(taken)).toBe(false);
    expect(problemText(NetSuitePayableProblem.InAnotherBatch, taken)).toBe(
      'Already in masav-2026-12-30',
    );
  });

  it.each([
    NetSuitePayableProblem.NoBankAccount,
    NetSuitePayableProblem.NoTaxId,
    NetSuitePayableProblem.OtherCurrency,
    NetSuitePayableProblem.AlreadyPaid,
  ])('pays another way what has %s', problem => {
    const lacking = payable({ problems: [problem] });
    expect(isPayable(lacking)).toBe(true);
    expect(fitsBankFile(lacking)).toBe(false);
  });

  it.each([NetSuitePayableProblem.OtherMethod, NetSuitePayableProblem.CertificateUnreadable])(
    'may pay what only needs a second look because of %s',
    problem => {
      expect(fitsBankFile(payable({ problems: [problem] }))).toBe(true);
    },
  );
});

describe('isPaidBack', () => {
  it('knows the money that only NetSuite did not hear of', () => {
    const paid = payable({ problems: [NetSuitePayableProblem.AlreadyPaid] });
    expect(isPaidBack(paid)).toBe(true);
    expect(isPaidBack(payable())).toBe(false);
    expect(problemText(NetSuitePayableProblem.AlreadyPaid, paid)).toBe('Already paid back');
  });
});

describe('toPay', () => {
  it('pays everything that is owed, less the tax of the vendor', () => {
    expect(toPay(payable({ open: 2_500, withholding: withheldAt(20) }), undefined)).toEqual({
      gross: 2_500,
      rate: 20,
      withheld: 500,
      amount: 2_000,
    });
  });

  it('withholds from the part that is paid', () => {
    expect(toPay(payable(), { gross: 333.33, withholdingRate: 5 })).toEqual({
      gross: 333.33,
      rate: 5,
      withheld: 16.67,
      amount: 316.66,
    });
  });
});

describe('editProblem', () => {
  it('accepts what was not edited, and a part of what is owed', () => {
    expect(editProblem(payable(), undefined)).toBeNull();
    expect(editProblem(payable(), { gross: 1000, withholdingRate: 0 })).toBeNull();
    expect(editProblem(payable(), { gross: 0.01, withholdingRate: 99.9 })).toBeNull();
  });

  it('names the field that is wrong', () => {
    expect(editProblem(payable(), { gross: 1000.01 })?.field).toBe('gross');
    expect(editProblem(payable(), { gross: 0 })?.field).toBe('gross');
    expect(editProblem(payable(), { gross: Number.NaN })?.field).toBe('gross');
    expect(editProblem(payable(), { withholdingRate: 100 })?.field).toBe('withholdingRate');
    expect(editProblem(payable(), { withholdingRate: -1 })?.field).toBe('withholdingRate');
  });
});

describe('finding what to pay', () => {
  const vendor = payable();
  const employee = payable({
    id: '2:0',
    entityName: 'Maya Example',
    legalName: null,
    number: 'EXP-7',
    memo: 'Robotics fair',
    isEmployee: true,
  });

  it('shows vendors, employees or both', () => {
    expect(ofKind([vendor, employee], 'all')).toEqual([vendor, employee]);
    expect(ofKind([vendor, employee], 'vendors')).toEqual([vendor]);
    expect(ofKind([vendor, employee], 'employees')).toEqual([employee]);
  });

  it('searches names, numbers and notes', () => {
    expect(matchesSearch(vendor, ' supplies ltd ')).toBe(true);
    expect(matchesSearch(employee, 'exp-7')).toBe(true);
    expect(matchesSearch(employee, 'robotics')).toBe(true);
    expect(matchesSearch(employee, 'supplies')).toBe(false);
    expect(matchesSearch(employee, '')).toBe(true);
  });
});

describe('newBatchName', () => {
  it('is the method and the date, and counts when that was used', () => {
    const name = (names: string[]) => newBatchName(NetSuitePaymentMethod.Masav, '2026-12-30', names);
    expect(name([])).toBe('masav-2026-12-30');
    expect(name(['masav-2026-12-30'])).toBe('masav-2026-12-30-2');
    expect(name(['masav-2026-12-30', 'masav-2026-12-30-2'])).toBe('masav-2026-12-30-3');
    expect(newBatchName(NetSuitePaymentMethod.Other, '2026-12-30', [])).toBe('payment-2026-12-30');
  });
});

describe('the filters of the payments screen', () => {
  const read = (address: string) => readPaymentsFilters(new URLSearchParams(address), '2026-12-30');

  it('starts with everything that is due today', () => {
    expect(read('')).toEqual({
      tab: 'open',
      dueBy: '2026-12-30',
      payOn: '2026-12-30',
      kind: 'all',
      search: '',
    });
  });

  it('reads the address, and leaves out what it cannot be', () => {
    expect(read('show=batches&due=2027-01-31&pay=2027-01-05&to=vendors&q=rent')).toEqual({
      tab: 'batches',
      dueBy: '2027-01-31',
      payOn: '2027-01-05',
      kind: 'vendors',
      search: 'rent',
    });
    expect(read('show=else&due=tomorrow&to=nobody')).toMatchObject({
      tab: 'open',
      dueBy: '2026-12-30',
      kind: 'all',
    });
  });
});
