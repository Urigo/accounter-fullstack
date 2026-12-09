import { describe, expect, it } from 'vitest';
import { ToolInputError } from '../../errors/taxonomy.js';
import { listPaths } from '../encode.js';
import {
  describeReduction,
  partialListNote,
  reduceInputSchema,
  reduceResult,
  restOf,
  type ReduceSpec,
} from '../reduce.js';

/**
 * `reduce` answers "how many", "how much" and "per what" in the adapter, so the model never adds
 * rows up itself. A wrong total here is a wrong answer to the user, with nothing in the result to
 * give it away: these tests state the exact rows that come out.
 */

const CHARGES = [
  {
    id: 'c1',
    description: 'Office Rent',
    amount: { raw: 0.1, currency: 'ILS' },
    counterparty: { name: 'Acme' },
    tags: [{ name: 'rent' }, { name: 'office' }],
    transactions: [
      { id: 't1', amount: '10.5', date: '2026-01-05' },
      { id: 't2', amount: '-3', date: '2026-01-07' },
    ],
  },
  {
    id: 'c2',
    description: '',
    amount: { raw: 0.2, currency: 'ILS' },
    counterparty: null,
    tags: [],
    transactions: [{ id: 't3', amount: '7', date: '2026-02-01' }],
  },
  {
    id: 'c3',
    description: null,
    amount: { raw: 5, currency: 'USD' },
    counterparty: { name: 'Acme' },
    tags: [{ name: 'hosting' }],
    transactions: [],
  },
];
const DATA = { charges: { nodes: CHARGES, pageInfo: { hasNextPage: false } } };

const reduce = (spec: ReduceSpec, data: unknown = DATA) => reduceResult(data, spec);

/** The ids of the rows a spec keeps. */
const ids = (spec: ReduceSpec, data: unknown = DATA) =>
  reduce(spec, data).rows.map(row => row['id']);

const errorOf = (run: () => unknown): Error => {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
};

describe('reduceResult: from', () => {
  it('takes the rows of the list at the path, as they are', () => {
    expect(reduce({ from: 'charges.nodes' })).toEqual({
      rows: CHARGES,
      inputRows: 3,
      matchedRows: 3,
      outputRows: 3,
      keptRows: 3,
      aggregated: false,
    });
  });

  it('covers every row of a list it goes through', () => {
    expect(ids({ from: 'charges.nodes.transactions' })).toEqual(['t1', 't2', 't3']);
  });

  it('goes through several lists', () => {
    const data = {
      businesses: [
        { name: 'A', charges: [{ transactions: [{ id: 't1' }] }, { transactions: [] }] },
        { name: 'B', charges: [{ transactions: [{ id: 't2' }, { id: 't3' }] }] },
        { name: 'C', charges: [] },
      ],
    };

    expect(ids({ from: 'businesses.charges.transactions' }, data)).toEqual(['t1', 't2', 't3']);
  });

  it('reads an empty list as zero rows, not as a missing one', () => {
    expect(reduce({ from: 'charges.nodes' }, { charges: { nodes: [] } })).toMatchObject({
      rows: [],
      inputRows: 0,
    });
  });

  it('accepts every path listPaths names for the result', () => {
    const paths = listPaths(DATA);

    expect(paths).toEqual(
      expect.arrayContaining(['charges.nodes', 'charges.nodes.tags', 'charges.nodes.transactions']),
    );
    for (const path of paths) {
      expect(reduce({ from: path }).inputRows, path).toBeGreaterThan(0);
    }
  });

  it('refuses a path that is not a list, and names the lists there are', () => {
    const data = { charges: { nodes: [{ id: 'c1', transactions: [{ id: 't1' }] }] }, total: 1 };

    for (const from of ['charges', 'total', 'nodes', 'charges.pageInfo']) {
      const error = errorOf(() => reduce({ from }, data));
      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(
        `reduce.from "${from}" is not a list in the result. ` +
          'Lists in this result: charges.nodes, charges.nodes.transactions.',
      );
    }
  });

  it('says so when the result has no list at all', () => {
    expect(errorOf(() => reduce({ from: 'me' }, { me: { id: 'u1' } })).message).toBe(
      'reduce.from "me" is not a list in the result. This result has no list.',
    );
  });

  // A misspelt key after a list gives "0 rows", which reads as "there are none". Whether that is
  // an error (no row has the key at all) is a decision about `from`, so the module is left as is.
  it.fails('refuses a path whose last key no row has', () => {
    expect(() => reduce({ from: 'charges.nodes.transactoins' })).toThrow(ToolInputError);
  });

  describe('a list of scalars', () => {
    const data = { amounts: [5, 2.5, 5, null, 10] };

    it('is a list of rows with one column, "value"', () => {
      expect(reduce({ from: 'amounts' }, data).rows).toEqual([
        { value: 5 },
        { value: 2.5 },
        { value: 5 },
        { value: null },
        { value: 10 },
      ]);
    });

    it('is filtered, grouped and totalled by that column', () => {
      expect(
        reduce({ from: 'amounts', where: [{ field: 'value', op: '>=', value: 5 }] }, data).rows,
      ).toEqual([{ value: 5 }, { value: 5 }, { value: 10 }]);
      expect(reduce({ from: 'amounts', groupBy: ['value'] }, data).rows).toEqual([
        { value: null, count: 1 },
        { value: 2.5, count: 1 },
        { value: 5, count: 2 },
        { value: 10, count: 1 },
      ]);
      expect(reduce({ from: 'amounts', sum: ['value'], max: ['value'] }, data).rows).toEqual([
        { count: 5, 'sum(value)': 22.5, 'max(value)': 10 },
      ]);
    });
  });
});

describe('reduceResult: where', () => {
  it.each<[string, NonNullable<ReduceSpec['where']>[number], string[]]>([
    ['= on text', { field: 'id', op: '=', value: 'c2' }, ['c2']],
    ['= on a number given as a string', { field: 'amount.raw', op: '=', value: '5' }, ['c3']],
    ['= null, for an object that is null', { field: 'counterparty', op: '=', value: null }, ['c2']],
    ['!=', { field: 'amount.currency', op: '!=', value: 'ILS' }, ['c3']],
    [
      '!= keeps a row that has no value',
      { field: 'counterparty.name', op: '!=', value: 'X' },
      ['c1', 'c2', 'c3'],
    ],
    ['<', { field: 'amount.raw', op: '<', value: 0.2 }, ['c1']],
    ['<=', { field: 'amount.raw', op: '<=', value: 0.2 }, ['c1', 'c2']],
    ['>', { field: 'amount.raw', op: '>', value: 0.2 }, ['c3']],
    ['>=', { field: 'amount.raw', op: '>=', value: 0.2 }, ['c2', 'c3']],
    ['< on text', { field: 'id', op: '<', value: 'c2' }, ['c1']],
    ['in', { field: 'id', op: 'in', value: ['c1', 'c3', 'zz'] }, ['c1', 'c3']],
    ['in with one value that is not a list', { field: 'id', op: 'in', value: 'c3' }, ['c3']],
    [
      'contains, whatever the case',
      { field: 'description', op: 'contains', value: 'RENT' },
      ['c1'],
    ],
    ['empty: null and the empty string', { field: 'description', op: 'empty' }, ['c2', 'c3']],
    ['notEmpty', { field: 'description', op: 'notEmpty' }, ['c1']],
    ['empty, for a key no row has', { field: 'nothing.here', op: 'empty' }, ['c1', 'c2', 'c3']],
  ])('%s', (_name, condition, expected) => {
    const reduced = reduce({ from: 'charges.nodes', where: [condition] });

    expect(reduced.rows.map(row => row['id'])).toEqual(expected);
    expect(reduced).toMatchObject({ inputRows: 3, matchedRows: expected.length });
  });

  it('keeps only rows for which every condition holds', () => {
    expect(
      ids({
        from: 'charges.nodes',
        where: [
          { field: 'counterparty.name', op: '=', value: 'Acme' },
          { field: 'amount.currency', op: '=', value: 'USD' },
        ],
      }),
    ).toEqual(['c3']);
  });

  it('compares numbers written as strings as numbers, and dates as text', () => {
    // As text, "7" would be greater than "10.5".
    expect(
      ids({ from: 'charges.nodes.transactions', where: [{ field: 'amount', op: '>', value: 9 }] }),
    ).toEqual(['t1']);
    expect(
      ids({
        from: 'charges.nodes.transactions',
        where: [
          { field: 'date', op: '>=', value: '2026-01-07' },
          { field: 'date', op: '<', value: '2026-02-01' },
        ],
      }),
    ).toEqual(['t2']);
  });

  it('never matches a missing value with <, <=, > or >=', () => {
    const data = {
      rows: [{ id: 'a', v: null }, { id: 'b' }, { id: 'c', v: '' }, { id: 'd', v: 0 }],
    };

    for (const op of ['<', '<=', '>', '>='] as const) {
      const kept = ids({ from: 'rows', where: [{ field: 'v', op, value: 0 }] }, data);
      expect(kept, op).toEqual(op === '<=' || op === '>=' ? ['d'] : []);
    }
  });

  it('does not take 0 or false for empty', () => {
    const data = {
      rows: [
        { id: 'zero', v: 0 },
        { id: 'false', v: false },
        { id: 'null', v: null },
      ],
    };

    expect(ids({ from: 'rows', where: [{ field: 'v', op: 'notEmpty' }] }, data)).toEqual([
      'zero',
      'false',
    ]);
  });

  describe('on a path that goes through a list', () => {
    const tagged = (op: NonNullable<ReduceSpec['where']>[number]['op'], value?: unknown) =>
      ids({ from: 'charges.nodes', where: [{ field: 'tags.name', op, value }] });

    it('holds when it holds for any item', () => {
      expect(tagged('=', 'office')).toEqual(['c1']);
      expect(tagged('in', ['hosting', 'office'])).toEqual(['c1', 'c3']);
      expect(tagged('contains', 'HOST')).toEqual(['c3']);
      expect(tagged('>', 'p')).toEqual(['c1']);
    });

    it('!= holds when no item is equal', () => {
      expect(tagged('!=', 'office')).toEqual(['c2', 'c3']);
    });

    it('takes a list without items for empty', () => {
      expect(tagged('empty')).toEqual(['c2']);
      expect(tagged('notEmpty')).toEqual(['c1', 'c3']);
    });
  });
});

describe('reduceResult: grouping and totals', () => {
  it('gives one row per combination of the keys, with null for a key that is missing', () => {
    expect(
      reduce({
        from: 'charges.nodes',
        groupBy: ['amount.currency', 'counterparty.name'],
        sum: ['amount.raw'],
      }),
    ).toEqual({
      rows: [
        { 'amount.currency': 'ILS', 'counterparty.name': null, count: 1, 'sum(amount.raw)': 0.2 },
        { 'amount.currency': 'ILS', 'counterparty.name': 'Acme', count: 1, 'sum(amount.raw)': 0.1 },
        { 'amount.currency': 'USD', 'counterparty.name': 'Acme', count: 1, 'sum(amount.raw)': 5 },
      ],
      inputRows: 3,
      matchedRows: 3,
      outputRows: 3,
      keptRows: 3,
      aggregated: true,
    });
  });

  it('puts a null key and a missing key in one group', () => {
    const data = {
      rows: [{ k: null, v: 1 }, { v: 2 }, { k: 'a', v: 3 }, { k: '', v: 4 }, { k: 'a', v: 5 }],
    };

    expect(reduce({ from: 'rows', groupBy: ['k'], sum: ['v'] }, data).rows).toEqual([
      { k: null, count: 2, 'sum(v)': 3 },
      { k: '', count: 1, 'sum(v)': 4 },
      { k: 'a', count: 2, 'sum(v)': 8 },
    ]);
  });

  it('counts only, when grouping without a total', () => {
    expect(reduce({ from: 'charges.nodes', groupBy: ['amount.currency'] }).rows).toEqual([
      { 'amount.currency': 'ILS', count: 2 },
      { 'amount.currency': 'USD', count: 1 },
    ]);
  });

  it('totals into one row when there is no grouping: sum, avg, min and max', () => {
    expect(
      reduce({
        from: 'charges.nodes.transactions',
        sum: ['amount'],
        avg: ['amount'],
        min: ['amount'],
        max: ['amount'],
      }),
    ).toEqual({
      // The amounts are strings here ("10.5", "-3", "7"), as a decimal scalar comes over the wire.
      rows: [
        {
          count: 3,
          'sum(amount)': 14.5,
          'avg(amount)': 4.83333333,
          'min(amount)': -3,
          'max(amount)': 10.5,
        },
      ],
      inputRows: 3,
      matchedRows: 3,
      outputRows: 1,
      keptRows: 1,
      aggregated: true,
    });
  });

  it.each<[string, Array<number | string>, number]>([
    ['0.1 + 0.2', [0.1, 0.2], 0.3],
    ['0.1 ten times', Array.from({ length: 10 }, () => 0.1), 1],
    ['the same as strings', ['0.1', '0.2', '0.70'], 1],
    ['amounts that cancel out', [1.15, 2.35, -3.5], 0],
    ['cents on a large amount', [1234567.89, 19.99, 0.01, -0.9], 1234586.99],
    ['negative amounts', [-0.1, -0.2], -0.3],
    ['three decimals', [1.005, 2.675, 0.32], 4],
  ])('adds decimals exactly: %s', (_name, values, expected) => {
    const data = { rows: values.map(v => ({ v })) };

    expect(reduce({ from: 'rows', sum: ['v'] }, data).rows).toEqual([
      { count: values.length, 'sum(v)': expected },
    ]);
  });

  it('totals a path that goes through a list inside the row', () => {
    expect(
      reduce({ from: 'charges.nodes', groupBy: ['id'], sum: ['transactions.amount'] }).rows,
    ).toEqual([
      { id: 'c1', count: 1, 'sum(transactions.amount)': 7.5 },
      { id: 'c2', count: 1, 'sum(transactions.amount)': 7 },
      { id: 'c3', count: 1, 'sum(transactions.amount)': 0 },
    ]);
  });

  it('gives no total for a path that is null in every row: nothing is not zero', () => {
    const data = { rows: [{ v: null, k: 'a' }, { k: 'a' }, { v: 3, k: 'b' }] };

    expect(reduce({ from: 'rows', groupBy: ['k'], sum: ['v'] }, data).rows).toEqual([
      { k: 'a', count: 2, 'sum(v)': null },
      { k: 'b', count: 1, 'sum(v)': 3 },
    ]);
  });

  it('totals no rows, and a list with nothing in it, to zero', () => {
    expect(reduce({ from: 'rows', sum: ['v'] }, { rows: [] }).rows).toEqual([
      { count: 0, 'sum(v)': 0 },
    ]);
    expect(
      reduce({ from: 'rows', sum: ['items.v'] }, { rows: [{ items: [] }, { items: [] }] }).rows,
    ).toEqual([{ count: 2, 'sum(items.v)': 0 }]);
  });

  it('leaves null, missing and empty values out of a total, and out of what avg divides by', () => {
    const data = { rows: [{ v: null }, { v: 4 }, {}, { v: '' }, { v: 2 }] };

    expect(
      reduce({ from: 'rows', sum: ['v'], avg: ['v'], min: ['v'], max: ['v'] }, data).rows,
    ).toEqual([{ count: 5, 'sum(v)': 6, 'avg(v)': 3, 'min(v)': 2, 'max(v)': 4 }]);
  });

  it.each<[string, string, string]>([
    ['a money object', 'amount', '{"raw":0.1,"currency":"ILS"}'],
    ['text', 'id', '"c1"'],
    ['text inside an object', 'counterparty.name', '"Acme"'],
  ])('refuses to total or average %s, and says which value it met', (_name, path, shown) => {
    for (const [kind, verb] of [
      ['sum', 'total'],
      ['avg', 'average'],
    ] as const) {
      const error = errorOf(() => reduce({ from: 'charges.nodes', [kind]: [path] }));
      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(
        `reduce cannot ${verb} "${path}": ${shown} is not a number. ` +
          'Money is usually an object: select and name its numeric field (for example "amount.raw"). ' +
          'For the earliest or latest date, use "min" or "max".',
      );
    }
  });

  it('gives the earliest and the latest date, as the dates they are', () => {
    expect(
      reduce({
        from: 'charges.nodes.transactions',
        min: ['date'],
        max: ['date'],
      }).rows,
    ).toEqual([{ count: 3, 'min(date)': '2026-01-05', 'max(date)': '2026-02-01' }]);
  });

  it('gives the first and the last of any text, per group', () => {
    expect(
      reduce({
        from: 'charges.nodes',
        groupBy: ['amount.currency'],
        min: ['id'],
        max: ['transactions.date'],
      }).rows,
    ).toEqual([
      { 'amount.currency': 'ILS', count: 2, 'min(id)': 'c1', 'max(transactions.date)': '2026-02-01' },
      // No transaction at all: nothing to be the latest.
      { 'amount.currency': 'USD', count: 1, 'min(id)': 'c3', 'max(transactions.date)': null },
    ]);
  });

  it('keeps a numeric min and max a number, also when the values came as text', () => {
    const data = { rows: [{ v: '10' }, { v: '9' }, { v: 100 }] };

    // As text "10" sorts before "9"; as the numbers they are, 9 is the smallest.
    expect(reduce({ from: 'rows', min: ['v'], max: ['v'] }, data).rows).toEqual([
      { count: 3, 'min(v)': 9, 'max(v)': 100 },
    ]);
  });

  it('refuses the min or max of an object or a boolean, and says what to name instead', () => {
    expect(errorOf(() => reduce({ from: 'charges.nodes', min: ['amount'] })).message).toBe(
      'reduce cannot take the min of "amount": it is an object. Name one of its fields (for example "amount.raw").',
    );
    expect(
      errorOf(() => reduce({ from: 'rows', max: ['paid'] }, { rows: [{ paid: true }] })).message,
    ).toBe(
      'reduce cannot take the max of "paid": true is true or false. Count it with "where" or "groupBy".',
    );
  });

  it('refuses to total a boolean rather than count it as 1', () => {
    expect(
      errorOf(() => reduce({ from: 'rows', sum: ['paid'] }, { rows: [{ paid: true }] })).message,
    ).toContain('reduce cannot total "paid": true is not a number.');
  });

  it('answers a total over zero rows with one row: count 0, sum 0, nothing for the rest', () => {
    expect(
      reduce({
        from: 'charges.nodes',
        where: [{ field: 'id', op: '=', value: 'no such charge' }],
        sum: ['amount.raw'],
        avg: ['amount.raw'],
        min: ['amount.raw'],
        max: ['amount.raw'],
      }),
    ).toEqual({
      rows: [
        {
          count: 0,
          'sum(amount.raw)': 0,
          'avg(amount.raw)': null,
          'min(amount.raw)': null,
          'max(amount.raw)': null,
        },
      ],
      inputRows: 3,
      matchedRows: 0,
      outputRows: 1,
      keptRows: 1,
      aggregated: true,
    });
  });

  it('answers a grouping of zero rows with no rows', () => {
    expect(
      reduce(
        { from: 'charges.nodes', groupBy: ['id'], sum: ['amount.raw'] },
        { charges: { nodes: [] } },
      ),
    ).toEqual({
      rows: [],
      inputRows: 0,
      matchedRows: 0,
      outputRows: 0,
      keptRows: 0,
      aggregated: true,
    });
  });

  it.todo(
    'keeps the group key when a groupBy path is itself named "count" (the count overwrites it)',
  );
});

describe('reduceResult: sort and limit', () => {
  it('orders groups by their keys when no sort is given', () => {
    const data = { rows: [{ k: 'b' }, { k: 'c' }, { k: 'a' }, { k: 'b' }] };

    expect(reduce({ from: 'rows', groupBy: ['k'] }, data).rows).toEqual([
      { k: 'a', count: 1 },
      { k: 'b', count: 2 },
      { k: 'c', count: 1 },
    ]);
  });

  it('keeps rows that are only filtered in the order of the list', () => {
    expect(ids({ from: 'charges.nodes', where: [{ field: 'id', op: '!=', value: 'c2' }] })).toEqual(
      ['c1', 'c3'],
    );
  });

  it('sorts groups by a total, descending with "-"', () => {
    expect(
      reduce({
        from: 'charges.nodes',
        groupBy: ['amount.currency'],
        sum: ['amount.raw'],
        sort: ['-sum(amount.raw)'],
      }).rows,
    ).toEqual([
      { 'amount.currency': 'USD', count: 1, 'sum(amount.raw)': 5 },
      { 'amount.currency': 'ILS', count: 2, 'sum(amount.raw)': 0.3 },
    ]);
  });

  it('sorts plain rows by a path inside the row', () => {
    expect(ids({ from: 'charges.nodes', sort: ['-amount.raw'] })).toEqual(['c3', 'c2', 'c1']);
    expect(ids({ from: 'charges.nodes', sort: ['amount.currency', '-id'] })).toEqual([
      'c2',
      'c1',
      'c3',
    ]);
  });

  it('sorts numbers by value, also as strings, with nothing first and text last', () => {
    const data = { rows: [{ k: 10 }, { k: 9 }, { k: null }, { k: 'b' }, { k: '8' }, {}] };

    expect(reduce({ from: 'rows', sort: ['k'] }, data).rows).toEqual([
      { k: null },
      {},
      { k: '8' },
      { k: 9 },
      { k: 10 },
      { k: 'b' },
    ]);
  });

  it('refuses to sort by something that is not a column of the output, and names the columns', () => {
    const grouped = errorOf(() =>
      reduce({
        from: 'charges.nodes',
        groupBy: ['amount.currency'],
        avg: ['amount.raw'],
        sort: ['sum(amount.raw)'],
      }),
    );
    expect(grouped).toBeInstanceOf(ToolInputError);
    expect(grouped.message).toBe(
      'reduce.sort names "sum(amount.raw)", which is not a column of the output. ' +
        'Columns: amount.currency, count, avg(amount.raw).',
    );

    expect(
      errorOf(() => reduce({ from: 'charges.nodes.transactions', sort: ['-when'] })).message,
    ).toBe(
      'reduce.sort names "when", which is not a column of the output. Columns: id, amount, date.',
    );
  });

  it('has nothing to refuse when there are no rows to sort', () => {
    expect(
      reduce({ from: 'charges.nodes', sort: ['anything'] }, { charges: { nodes: [] } }).rows,
    ).toEqual([]);
  });

  it('keeps the first rows after sorting', () => {
    expect(ids({ from: 'charges.nodes', sort: ['-amount.raw'], limit: 2 })).toEqual(['c3', 'c2']);
    expect(reduce({ from: 'charges.nodes', groupBy: ['id'], limit: 1 })).toMatchObject({
      rows: [{ id: 'c1', count: 1 }],
      // What was counted is not what is shown.
      matchedRows: 3,
    });
  });
});

describe('describeReduction', () => {
  const describeOf = (spec: ReduceSpec, data: unknown = DATA) =>
    describeReduction(spec, reduce(spec, data));

  it('says how many rows the list had', () => {
    expect(describeOf({ from: 'charges.nodes' })).toBe('charges.nodes: 3 rows.');
  });

  it('says how many rows passed the conditions', () => {
    expect(
      describeOf({
        from: 'charges.nodes',
        where: [{ field: 'amount.currency', op: '=', value: 'ILS' }],
      }),
    ).toBe('charges.nodes: 3 rows; 2 match the conditions.');
  });

  it('says what the rows were grouped by', () => {
    expect(
      describeOf({
        from: 'charges.nodes',
        where: [{ field: 'description', op: 'notEmpty' }],
        groupBy: ['amount.currency', 'counterparty.name'],
      }),
    ).toBe(
      'charges.nodes: 3 rows; 1 match the conditions; grouped by amount.currency, counterparty.name.',
    );
  });

  it('says a total without grouping is one row', () => {
    expect(describeOf({ from: 'charges.nodes.transactions', sum: ['amount'] })).toBe(
      'charges.nodes.transactions: 3 rows; totalled into one row.',
    );
  });

  it('says when "limit" cut the output', () => {
    expect(describeOf({ from: 'charges.nodes', limit: 2 })).toBe(
      'charges.nodes: 3 rows; first 2 shown.',
    );
    expect(describeOf({ from: 'charges.nodes', limit: 5 })).toBe('charges.nodes: 3 rows.');
  });

  it('does not say "first N shown" when the limit left nothing out', () => {
    expect(describeOf({ from: 'charges.nodes', limit: 3 })).toBe('charges.nodes: 3 rows.');
  });

  it('says how many groups passed "having"', () => {
    expect(
      describeOf({
        from: 'charges.nodes',
        groupBy: ['amount.currency'],
        having: [{ field: 'count', op: '>', value: 1 }],
      }),
    ).toBe('charges.nodes: 3 rows; grouped by amount.currency; 1 of 2 groups pass "having".');
  });
});

describe('reduceResult: having', () => {
  it('keeps the groups for which every condition holds: the duplicates', () => {
    expect(
      reduce({
        from: 'charges.nodes',
        groupBy: ['amount.currency'],
        sum: ['amount.raw'],
        having: [{ field: 'count', op: '>', value: 1 }],
      }),
    ).toEqual({
      rows: [{ 'amount.currency': 'ILS', count: 2, 'sum(amount.raw)': 0.3 }],
      inputRows: 3,
      matchedRows: 3,
      outputRows: 2,
      keptRows: 1,
      aggregated: true,
    });
  });

  it('tests a total by the name of its column', () => {
    expect(
      reduce({
        from: 'charges.nodes',
        groupBy: ['amount.currency'],
        sum: ['amount.raw'],
        having: [{ field: 'sum(amount.raw)', op: '>=', value: 1 }],
      }).rows,
    ).toEqual([{ 'amount.currency': 'USD', count: 1, 'sum(amount.raw)': 5 }]);
  });

  it('is applied before "limit", so the limit counts groups that passed', () => {
    const data = { rows: ['a', 'a', 'b', 'c', 'c', 'c'].map(k => ({ k })) };

    expect(
      reduce(
        {
          from: 'rows',
          groupBy: ['k'],
          having: [{ field: 'count', op: '>', value: 1 }],
          sort: ['-count'],
          limit: 1,
        },
        data,
      ),
    ).toMatchObject({ rows: [{ k: 'c', count: 3 }], outputRows: 3, keptRows: 2 });
  });

  it('refuses a column the output does not have, and names the ones it has', () => {
    expect(
      errorOf(() =>
        reduce({
          from: 'charges.nodes',
          groupBy: ['amount.currency'],
          having: [{ field: 'total', op: '>', value: 1 }],
        }),
      ).message,
    ).toBe(
      'reduce.having names "total", which is not a column of the output. Columns: amount.currency, count.',
    );
  });
});

describe('restOf', () => {
  it('keeps what was selected next to the reduced list', () => {
    const data = {
      charges: { totalCount: 40, pageInfo: { hasNextPage: true }, nodes: [{ id: 'c1' }] },
      businesses: [{ id: 'b1' }],
    };

    expect(restOf(data, 'charges.nodes')).toEqual({
      charges: { totalCount: 40, pageInfo: { hasNextPage: true } },
      businesses: [{ id: 'b1' }],
    });
  });

  it('leaves out the first list on the way, when the path goes through one', () => {
    const data = { charges: { totalCount: 2, nodes: [{ transactions: [{ id: 't1' }] }] } };

    expect(restOf(data, 'charges.nodes.transactions')).toEqual({ charges: { totalCount: 2 } });
  });

  it('is nothing when the list was all there was', () => {
    expect(restOf({ charges: { nodes: [] } }, 'charges.nodes')).toBeNull();
    expect(restOf({ each: [{ charges: { nodes: [] } }] }, 'each.charges.nodes')).toBeNull();
  });
});

describe('partialListNote', () => {
  it('says nothing when the list is whole, or when the result cannot tell', () => {
    expect(partialListNote(DATA, 'charges.nodes')).toBeNull();
    expect(partialListNote({ charges: { nodes: [{ id: 'c1' }] } }, 'charges.nodes')).toBeNull();
    expect(
      partialListNote({ charges: { totalCount: 1, nodes: [{ id: 'c1' }] } }, 'charges.nodes'),
    ).toBeNull();
  });

  it('warns when the page info says there is a next page', () => {
    const data = { charges: { pageInfo: { hasNextPage: true }, nodes: [{ id: 'c1' }, { id: 'c2' }] } };

    expect(partialListNote(data, 'charges.nodes')).toBe(
      'INCOMPLETE: charges.nodes holds 2 rows, one page of more, so every count and total below covers only that page. ' +
        'Ask for all of the rows (a larger "first") or go on from the cursor before you report a total.',
    );
  });

  it('says how many rows there are when the total count is known', () => {
    const data = { charges: { totalCount: 40, nodes: [{ id: 'c1' }, { id: 'c2' }] } };

    expect(partialListNote(data, 'charges.nodes')).toContain(
      'charges.nodes holds 2 of 40 rows, one page of more',
    );
  });

  it('warns about the list on the way too: half the charges is half their transactions', () => {
    const data = {
      charges: { pageInfo: { hasNextPage: true }, nodes: [{ transactions: [{ id: 't1' }] }] },
    };

    expect(partialListNote(data, 'charges.nodes.transactions')).toContain(
      'charges.nodes holds 1 rows, one page of more',
    );
  });

  it('counts the entries of an "each" call that are one page of more', () => {
    const data = {
      each: [
        { charges: { totalCount: 5, nodes: [{ id: 'a' }, { id: 'b' }] } },
        { charges: { totalCount: 1, nodes: [{ id: 'c' }] } },
        { charges: { totalCount: 9, nodes: [{ id: 'd' }] } },
      ],
    };

    expect(partialListNote(data, 'each.charges.nodes')).toBe(
      'INCOMPLETE: 2 of the lists at each.charges.nodes are one page of more (3 of 14 rows read), so the counts and totals below are short. ' +
        'Ask for all of the rows (a larger "first") or go on from the cursor before you report a total.',
    );
  });
});

describe('reduceInputSchema', () => {
  it('accepts a spec that uses everything', () => {
    const spec = {
      from: 'charges.nodes',
      where: [
        { field: 'amount.raw', op: '>=', value: 100 },
        { field: 'id', op: 'in', value: ['c1', 'c2'] },
        { field: 'description', op: 'notEmpty' },
      ],
      groupBy: ['amount.currency'],
      sum: ['amount.raw'],
      avg: ['amount.raw'],
      min: ['amount.raw'],
      max: ['amount.raw'],
      having: [{ field: 'count', op: '>', value: 1 }],
      sort: ['-sum(amount.raw)'],
      limit: 10,
    };

    expect(reduceInputSchema.parse(spec)).toEqual(spec);
  });

  it('needs only "from"', () => {
    expect(reduceInputSchema.parse({ from: 'charges.nodes' })).toEqual({ from: 'charges.nodes' });
  });

  it.each<[string, unknown]>([
    ['no from', {}],
    ['an empty from', { from: '' }],
    ['an unknown key', { from: 'a', distinct: ['x'] }],
    ['an unknown key in a "having" condition', { from: 'a', having: [{ field: 'count', op: '>', value: 1, not: true }] }],
    ['a misspelt key', { from: 'a', groupby: ['x'] }],
    [
      'an unknown key in a condition',
      { from: 'a', where: [{ field: 'x', op: '=', value: 1, not: true }] },
    ],
    ['an unknown operator', { from: 'a', where: [{ field: 'x', op: '==', value: 1 }] }],
    ['a condition without a field', { from: 'a', where: [{ op: 'empty' }] }],
    ['a limit of 0', { from: 'a', limit: 0 }],
    ['a limit over 1000', { from: 'a', limit: 1001 }],
    ['a limit that is not whole', { from: 'a', limit: 1.5 }],
    ['more than 5 groupBy paths', { from: 'a', groupBy: ['a', 'b', 'c', 'd', 'e', 'f'] }],
    ['an empty path to total', { from: 'a', sum: [''] }],
  ])('rejects %s', (_name, spec) => {
    expect(reduceInputSchema.safeParse(spec).success).toBe(false);
  });

  it('names the key it does not know', () => {
    const parsed = reduceInputSchema.safeParse({ from: 'a', orderBy: ['x'] });

    expect(parsed.success).toBe(false);
    expect(JSON.stringify(parsed.error?.issues)).toContain('orderBy');
  });
});
