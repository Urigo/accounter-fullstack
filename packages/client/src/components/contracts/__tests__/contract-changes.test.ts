import { describe, expect, it } from 'vitest';
import { contractChanges } from '../contract-form-panel.js';

type Values = Parameters<typeof contractChanges>[0];
const values = {
  amount: 100,
  currency: 'USD',
  remarks: '',
  msCloud: '',
  isActive: false,
  purchaseOrders: ['PO-1'],
  startDate: '2026-01-01',
} as unknown as Values;

describe('contractChanges', () => {
  it('sends only what was changed', () => {
    expect(contractChanges(values, { isActive: true })).toEqual({ isActive: false });
    expect(contractChanges(values, { purchaseOrders: [true] })).toEqual({
      purchaseOrders: ['PO-1'],
    });
  });

  it('sends an amount whole when only its currency changed', () => {
    expect(contractChanges(values, { currency: true })).toEqual({
      amount: { raw: 100, currency: 'USD' },
    });
  });

  it('asks to empty a remark or a link that was cleared', () => {
    expect(contractChanges(values, { remarks: true, msCloud: true })).toEqual({
      clearFields: ['REMARKS', 'MS_CLOUD'],
    });
    expect(contractChanges({ ...values, remarks: 'Net 30' }, { remarks: true })).toEqual({
      remarks: 'Net 30',
    });
  });
});
