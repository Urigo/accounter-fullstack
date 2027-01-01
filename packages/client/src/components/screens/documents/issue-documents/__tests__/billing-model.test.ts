import { describe, expect, it } from 'vitest';
import type { PreviewDocumentInput } from '../../../../common/forms/issue-document/types/document.js';
import {
  canIssue,
  groupBilling,
  isSelectedAtFirst,
  notesOf,
  totalOf,
  type ContractBilling,
} from '../billing-model.js';

const billing = (
  status: ContractBilling['status'],
  contract: object = {},
  documents: object[] = [],
): ContractBilling =>
  ({
    id: status,
    status,
    documents,
    contract: {
      billingCycle: 'MONTHLY',
      startDate: '2026-01-01',
      endDate: '2027-12-31',
      amount: { raw: 100, currency: 'USD' },
      issueBlocker: null,
      ...contract,
    },
  }) as unknown as ContractBilling;

const notes = (row: ContractBilling) => notesOf(row, '2026-12-01').map(({ text }) => text);

it('keeps what needs someone apart from what is done', () => {
  const rows = (['TO_ISSUE', 'ISSUED', 'UNCLEAR', 'NOT_DUE', 'BLOCKED'] as const).map(status =>
    billing(status),
  );
  const { outstanding, issued, notDue } = groupBilling(rows);
  expect(outstanding.map(({ status }) => status)).toEqual(['TO_ISSUE', 'UNCLEAR', 'BLOCKED']);
  expect(issued).toHaveLength(1);
  expect(notDue).toHaveLength(1);
  expect(rows.filter(canIssue).map(({ status }) => status)).toEqual(['TO_ISSUE', 'UNCLEAR']);
});

it('selects only the plain monthly documents before anyone touched them', () => {
  expect(isSelectedAtFirst(billing('TO_ISSUE'))).toBe(true);
  for (const other of [
    billing('UNCLEAR'),
    billing('BLOCKED'),
    billing('TO_ISSUE', { billingCycle: 'ANNUAL' }),
    billing('TO_ISSUE', { amount: { raw: 0, currency: 'USD' } }),
  ]) {
    expect(isSelectedAtFirst(other)).toBe(false);
  }
});

describe('what to know about a contract', () => {
  it('is nothing for a plain one', () => {
    expect(notes(billing('TO_ISSUE'))).toEqual([]);
    expect(notes(billing('ISSUED', {}, [{}]))).toEqual([]);
  });

  it('warns of what may be billed twice, was, or cannot be', () => {
    expect(notes(billing('ISSUED', {}, [{}, {}]))).toEqual(['Billed 2 times for this month']);
    expect(notes(billing('UNCLEAR'))[0]).toMatch(/May be billed already/);
    expect(notes(billing('BLOCKED', { issueBlocker: 'MISSING_PLAN' }))[0]).toMatch(/No plan/);
    expect(notes(billing('TO_ISSUE', { amount: { raw: 0 } }))[0]).toMatch(/no amount/);
    expect(notes(billing('TO_ISSUE', { endDate: '2026-11-30' }))).toEqual(['Ended on 30/11/26']);
  });

  it('says why one is not billed', () => {
    expect(notes(billing('NOT_DUE', { startDate: '2027-02-01' }))).toEqual(['Starts on 01/02/27']);
    expect(notes(billing('NOT_DUE', { endDate: '2025-12-31' }))[0]).toMatch(/not billed since/);
  });
});

it('totals the documents by currency, lines and quantities included', () => {
  const draft = (currency: string, ...income: [number, number][]) =>
    ({
      currency,
      income: income.map(([price, quantity]) => ({ price, quantity })),
    }) as unknown as PreviewDocumentInput;
  expect(totalOf([draft('USD', [100, 2], [50, 1]), draft('EUR', [10, 1]), draft('USD')])).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ currency: 'USD', raw: 250 }),
      expect.objectContaining({ currency: 'EUR', raw: 10 }),
    ]),
  );
});
