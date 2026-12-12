import { describe, expect, it } from 'vitest';
import {
  camelToSnake,
  diffStoredRow,
  sameValue,
  storedRowChanges,
  type StoredRowSpec,
} from '../stored-row-changes.helper.js';

const spec: StoredRowSpec = { table: 'example', identity: ['account_number', 'ref'] };

describe('camelToSnake', () => {
  it('turns the upload keys into column names', () => {
    expect(camelToSnake('trnIntId')).toBe('trn_int_id');
    expect(camelToSnake('tokenNumberPart4')).toBe('token_number_part4');
  });
});

describe('sameValue', () => {
  it.each([
    [100, '100.00'],
    ['2026-01-10', '2026-01-10T00:00:00+02:00'],
    [null, ''],
    [true, 'true'],
    ['  a ', 'a'],
  ])('takes %j and %j for the same value', (stored, incoming) => {
    expect(sameValue(stored, incoming)).toBe(true);
  });

  it.each([
    [100, '100.01'],
    ['2026-01-10', '2026-01-11'],
    [null, 'x'],
    ['a', 'b'],
  ])('tells %j from %j', (stored, incoming) => {
    expect(sameValue(stored, incoming)).toBe(false);
  });
});

describe('diffStoredRow', () => {
  it('compares the columns the upload sends, apart from the identity and bookkeeping', () => {
    const stored = { id: '1', owner_id: 'o', account_number: '1', ref: 'a', name: 'x', amount: 5 };
    expect(
      diffStoredRow(
        stored,
        { owner_id: 'p', account_number: '1', ref: 'a', name: 'y', amount: '5', missing: 1 },
        spec,
      ),
    ).toEqual([{ field: 'name', oldValue: 'x', newValue: 'y' }]);
  });

  it('skips what the upload leaves out', () => {
    expect(diffStoredRow({ name: 'x' }, { name: undefined }, spec)).toEqual([]);
  });
});

describe('storedRowChanges', () => {
  it('reports each changed record once, against the closest stored row', () => {
    const stored = [
      { id: '1', account_number: '0012', ref: 'a', name: 'x', amount: 5 },
      { id: '2', account_number: '0012', ref: 'a', name: 'y', amount: 6 },
    ];
    const changes = storedRowChanges(spec, stored, [
      { account_number: '0012', ref: 'a', name: 'y', amount: 7 },
      { account_number: '0012', ref: 'a', name: 'y', amount: 7 },
    ]);
    expect(changes).toEqual([
      { id: '2', changedFields: [{ field: 'amount', oldValue: '6', newValue: '7' }] },
    ]);
  });

  it('says nothing when an incoming row matches a stored one exactly', () => {
    const stored = [
      { id: '1', account_number: '12', ref: 'a', amount: 5 },
      { id: '2', account_number: '12', ref: 'a', amount: 6 },
    ];
    expect(
      storedRowChanges(spec, stored, [{ account_number: '12', ref: 'a', amount: '6.00' }]),
    ).toEqual([]);
  });
});
