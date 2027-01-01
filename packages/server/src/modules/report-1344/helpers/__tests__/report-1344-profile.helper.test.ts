import { describe, expect, it } from 'vitest';
import type { Report1344CellInput } from '../../../../__generated__/types.js';
import { currentTenantYear } from '../../../../shared/helpers/index.js';
import {
  assertReport1344Year,
  mapReport1344ProfileRow,
  normalizeReport1344Input,
} from '../report-1344-profile.helper.js';

const cell = (amount: number | null | undefined, over: Partial<Report1344CellInput> = {}) =>
  ({ column: 'BUSINESS', row: 'OPENING', amount, ...over }) as Report1344CellInput;

describe('assertReport1344Year', () => {
  it('accepts a tax year up to the current one', () => {
    expect(() => assertReport1344Year(2000)).not.toThrow();
    expect(() => assertReport1344Year(currentTenantYear())).not.toThrow();
  });

  it.each([1999, currentTenantYear() + 1, 2024.5])('refuses %s', year => {
    expect(() => assertReport1344Year(year)).toThrow(/tax year of form 1344/);
  });
});

describe('normalizeReport1344Input', () => {
  it('keeps everything it is not told about', () => {
    expect(normalizeReport1344Input({})).toEqual({
      setAmounts: {},
      clearAmounts: [],
      otherLossDetails: undefined,
    });
  });

  it('sets whole shekels, and clears a cell given as null', () => {
    expect(
      normalizeReport1344Input({
        cells: [cell(1000.6), cell(20.5, { column: 'CAPITAL' }), cell(null, { row: 'UTILIZED' }), cell(0, { column: 'OTHER' })],
      }),
    ).toMatchObject({
      // a half goes down, as form 6111 rounds a loss
      setAmounts: { 'BUSINESS.OPENING': 1001, 'CAPITAL.OPENING': 20, 'OTHER.OPENING': 0 },
      clearAmounts: ['BUSINESS.UTILIZED'],
    });
  });

  it.each([-1, Infinity, Number.NaN, 1e16])('refuses the amount %s', amount => {
    expect(() => normalizeReport1344Input({ cells: [cell(amount)] })).toThrow(/between 0 and/);
  });

  it('refuses a cell given twice', () => {
    expect(() => normalizeReport1344Input({ cells: [cell(1), cell(null)] })).toThrow(
      /BUSINESS.OPENING is given more than once/,
    );
  });

  it('trims the details, and clears them when empty', () => {
    expect(normalizeReport1344Input({ otherLossDetails: ' x ' }).otherLossDetails).toBe('x');
    expect(normalizeReport1344Input({ otherLossDetails: '  ' }).otherLossDetails).toBeNull();
    expect(normalizeReport1344Input({ otherLossDetails: null }).otherLossDetails).toBeNull();
    expect(() => normalizeReport1344Input({ otherLossDetails: 'x'.repeat(201) })).toThrow(
      /at most 200 characters/,
    );
  });
});

describe('mapReport1344ProfileRow', () => {
  it('reads nothing typed from a missing row', () => {
    expect(mapReport1344ProfileRow(null)).toEqual({ amounts: {}, otherLossDetails: null });
  });

  it('ignores keys and values the form does not have', () => {
    expect(
      mapReport1344ProfileRow({
        amounts: { 'BUSINESS.OPENING': 5, 'BUSINESS.TOTAL': 6, 'OTHER.OPENING': 'x' },
        other_loss_details: 'Example',
      }),
    ).toEqual({ amounts: { 'BUSINESS.OPENING': 5 }, otherLossDetails: 'Example' });
  });
});
