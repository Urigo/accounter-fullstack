import { describe, expect, it } from 'vitest';
import { encodeResult, listPaths, ResultTooLargeError, type EncodeOptions } from '../encode.js';

/**
 * The text `encodeResult` writes is what a model reads instead of JSON, so its details are the
 * contract: these tests state the exact text for small results, and two properties for larger
 * ones (no value is lost; the pages of a cut result cover every row once).
 */

/** Expected text, one argument per line. */
const lines = (...rows: string[]) => rows.join('\n');

/** A budget nothing in these tests reaches. */
const ROOMY = 100_000;

const text = (data: unknown) => encodeResult(data, { budget: ROOMY }).text;

describe('encodeResult: values outside a list', () => {
  it('writes one "path: value" line per scalar, with nested objects as dotted paths', () => {
    expect(
      text({
        count: 3,
        ratio: -0.5,
        open: true,
        closed: false,
        name: 'The Guild',
        owner: { id: 'u1', address: { city: 'Tel Aviv' } },
      }),
    ).toBe(
      lines(
        'count: 3',
        'ratio: -0.5',
        'open: true',
        'closed: false',
        'name: The Guild',
        'owner.id: u1',
        'owner.address.city: Tel Aviv',
      ),
    );
  });

  it('prints a number without the noise of binary floating point, and changes no amount', () => {
    expect(
      text({
        sum: 0.1 + 0.2,
        total: 1234.5600000000002,
        negative: -77.10000000000001,
        exact: 1234.56,
        small: 0.000001,
        long: 123456789.123456,
        whole: 9007199254740991,
        list: [0.1 + 0.7, 3],
        rows: [{ amount: 1.1 + 2.2 }, { amount: 5 }],
      }),
    ).toBe(
      lines(
        'sum: 0.3',
        'total: 1234.56',
        'negative: -77.1',
        'exact: 1234.56',
        'small: 0.000001',
        'long: 123456789.123456',
        'whole: 9007199254740991',
        'list: [0.8, 3]',
        'rows (2 rows)',
        'amount',
        '3.3',
        '5',
      ),
    );
  });

  it('rounds away the drift a long sum collects: fifteen digits ending in a run of nines or zeros', () => {
    expect(
      text({
        nines: -981.669999999998,
        zeros: 241.651560000006,
        carried: 12.9999999999998,
        small: 0.100000000000003,
        rows: [{ amount: 1500.00000000001 }, { amount: 2 }],
      }),
    ).toBe(
      lines(
        'nines: -981.67',
        'zeros: 241.65156',
        'carried: 13',
        'small: 0.1',
        'rows (2 rows)',
        'amount',
        '1500',
        '2',
      ),
    );
  });

  it('leaves alone a number with fewer digits than a double holds, whatever it looks like', () => {
    expect(
      text({
        rate: 1.000001,
        nines: 0.999999,
        price: 3.999995,
        units: 12.000005,
        amount: 100000.25,
        crypto: 0.123456789012345,
      }),
    ).toBe(
      lines(
        'rate: 1.000001',
        'nines: 0.999999',
        'price: 3.999995',
        'units: 12.000005',
        'amount: 100000.25',
        'crypto: 0.123456789012345',
      ),
    );
  });

  it('tells null, an empty string, an empty object and an empty list apart', () => {
    expect(text({ missing: null, blank: '', bare: {}, list: [] })).toBe(
      lines('missing: null', 'blank: ""', 'bare: {}', 'list: (none)'),
    );
  });

  it('writes a list of scalars on its line, quoting only the items that would be misread', () => {
    expect(
      text({ tags: ['rent', 'two words', 7, true, 'a,b', '[x]', 'p|q', '', ' padded '] }),
    ).toBe('tags: [rent, two words, 7, true, "a,b", "[x]", "p|q", "", " padded "]');
  });

  it('quotes a string only where it would be misread: a line break, or space or a quote at its edge', () => {
    expect(
      text({
        plain: 'a|b: c, d "e"',
        multiline: 'first\nsecond',
        windows: 'first\r\nsecond',
        leading: ' x',
        trailing: 'x ',
        quoted: '"x"',
      }),
    ).toBe(
      lines(
        'plain: a|b: c, d "e"',
        'multiline: "first\\nsecond"',
        'windows: "first\\r\\nsecond"',
        'leading: " x"',
        'trailing: "x "',
        'quoted: "\\"x\\""',
      ),
    );
  });

  it('names a result that is itself a scalar, null or empty "result"', () => {
    expect(text(5)).toBe('result: 5');
    expect(text(null)).toBe('result: null');
    expect(text(undefined)).toBe('result: null');
    expect(text({})).toBe('result: {}');
  });
});

describe('encodeResult: a list of objects is a table', () => {
  it('renders the example of the module header', () => {
    const data = {
      charges: {
        // Before `pageInfo` on purpose: the lines come first whatever the order of the keys.
        nodes: [
          {
            id: 'c1',
            userDescription: 'Office rent',
            totalAmount: { raw: -5000, currency: 'ILS' },
          },
          { id: 'c2', userDescription: 'Hosting', totalAmount: { raw: -120.5, currency: 'ILS' } },
          { id: 'c3', userDescription: null, totalAmount: { raw: -80, currency: 'ILS' } },
        ],
        pageInfo: { hasNextPage: true },
      },
    };

    expect(encodeResult(data, { budget: ROOMY })).toEqual({
      text: lines(
        'charges.pageInfo.hasNextPage: true',
        'charges.nodes (3 rows)',
        'same for all rows: totalAmount.currency=ILS',
        'id|userDescription|totalAmount.raw',
        'c1|Office rent|-5000',
        'c2|Hosting|-120.5',
        'c3||-80',
      ),
    });
  });

  it('keeps a list of one object a table, with "row" in the singular', () => {
    expect(text({ charge: [{ id: 'c1', amount: { raw: 5 } }] })).toBe(
      lines('charge (1 row)', 'id|amount.raw', 'c1|5'),
    );
  });

  it('gives a column to every key any row has, in the order they first appear', () => {
    expect(
      text({
        rows: [
          { id: 1, a: 'x' },
          { id: 2, b: 'y' },
        ],
      }),
    ).toBe(lines('rows (2 rows)', 'id|a|b', '1|x|', '2||y'));
  });

  it('leaves a null cell empty and writes an empty string as ""', () => {
    expect(
      text({
        rows: [
          { id: 1, note: null },
          { id: 2, note: '' },
        ],
      }),
    ).toBe(lines('rows (2 rows)', 'id|note', '1|', '2|""'));
  });

  it('quotes a cell that holds the column separator, a line break, or space or a quote at its edge', () => {
    expect(
      text({
        rows: [
          {
            pipe: 'a|b',
            multiline: 'first\nsecond',
            windows: 'first\r\nsecond',
            leading: ' x',
            trailing: 'x ',
            quoted: '"x"',
            inner: 'say "x", ok',
          },
          {
            pipe: 'a',
            multiline: 'b',
            windows: 'c',
            leading: 'd',
            trailing: 'e',
            quoted: 'f',
            inner: 'g',
          },
        ],
      }),
    ).toBe(
      lines(
        'rows (2 rows)',
        'pipe|multiline|windows|leading|trailing|quoted|inner',
        '"a|b"|"first\\nsecond"|"first\\r\\nsecond"|" x"|"x "|"\\"x\\""|say "x", ok',
        'a|b|c|d|e|f|g',
      ),
    );
  });

  it('says once, above the table, a value every row shares: from three rows on', () => {
    const row = (id: number) => ({ id, currency: 'ILS', paid: false, note: '' });

    expect(text({ rows: [row(1), row(2), row(3)] })).toBe(
      lines(
        'rows (3 rows)',
        'same for all rows: currency=ILS, paid=false, note=""',
        'id',
        '1',
        '2',
        '3',
      ),
    );
    // Two rows that agree are no pattern yet: the column stays.
    expect(text({ rows: [row(1), row(2)] })).toBe(
      lines('rows (2 rows)', 'id|currency|paid|note', '1|ILS|false|""', '2|ILS|false|""'),
    );
  });

  it('quotes a shared value that holds a comma, so the pairs of the line stay apart', () => {
    const row = (id: number) => ({ id, name: 'Acme, Inc.', city: 'Tel Aviv' });

    expect(text({ rows: [row(1), row(2), row(3)] })).toBe(
      lines('rows (3 rows)', 'same for all rows: name="Acme, Inc.", city=Tel Aviv', 'id', '1', '2', '3'),
    );
  });

  it('says once a column that is empty in every row, whatever the number of rows', () => {
    expect(
      text({
        rows: [
          { id: 1, note: null, tag: null },
          { id: 2, note: null, tag: null },
        ],
      }),
    ).toBe(lines('rows (2 rows)', 'empty for all rows: note, tag', 'id', '1', '2'));
  });

  it('prints no header and no rows when every column was said above the table', () => {
    expect(text({ rows: [{ currency: 'ILS' }, { currency: 'ILS' }, { currency: 'ILS' }] })).toBe(
      lines('rows (3 rows)', 'same for all rows: currency=ILS'),
    );
  });

  it('shows an object that is null in some rows as empty cells of its columns', () => {
    expect(
      text({
        rows: [
          { id: 1, amount: null },
          { id: 2, amount: { raw: 5, currency: 'ILS' } },
        ],
      }),
    ).toBe(lines('rows (2 rows)', 'id|amount.raw|amount.currency', '1||', '2|5|ILS'));
  });

  it('names an object that is null in every row once, as empty', () => {
    expect(
      text({
        rows: [
          { id: 1, amount: null },
          { id: 2, amount: null },
        ],
      }),
    ).toBe(lines('rows (2 rows)', 'empty for all rows: amount', 'id', '1', '2'));
  });

  it('puts the items of a list that mixes scalars and objects in a "value" column', () => {
    expect(text({ rows: [1, { a: 2 }, 'x'] })).toBe(
      lines('rows (3 rows)', 'value|a', '1|', '|2', 'x|'),
    );
  });

  it('keeps a null among objects as a row, and says which rows are null', () => {
    expect(text({ nodes: [{ id: 'a', name: 'A' }, null, { id: 'c', name: 'C' }, null] })).toBe(
      lines(
        'nodes (4 rows)',
        'null rows: 2, 4 (nothing came back there: for a lookup by ids, that id does not exist)',
        'id|name',
        'a|A',
        '|',
        'c|C',
        '|',
      ),
    );
  });

  it('counts null rows by their place in the whole list when the list is cut', () => {
    const nodes = Array.from({ length: 40 }, (_, index) =>
      index % 10 === 3 ? null : { id: `node-${index + 1}`, note: 'x'.repeat(40) },
    );
    const page = encodeResult({ nodes }, { budget: 900, offset: 10 });

    expect(page.window!.from).toBe(11);
    expect(page.text).toMatch(/^nodes \(rows 11-\d+ of 40\)\nnull rows: 14[,\s]/);
    expect(page.text).toContain('\n14||\n');
  });

  describe('the # column', () => {
    const rows = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ id: `r${index + 1}` }));

    it('numbers the rows of a table of ten rows or more', () => {
      expect(text({ rows: rows(10) })).toBe(
        lines(
          'rows (10 rows)',
          '#|id',
          ...Array.from({ length: 10 }, (_, index) => `${index + 1}|r${index + 1}`),
        ),
      );
    });

    it('leaves a shorter table without numbers', () => {
      expect(text({ rows: rows(9) })).toBe(
        lines('rows (9 rows)', 'id', ...Array.from({ length: 9 }, (_, index) => `r${index + 1}`)),
      );
    });
  });
});

describe('encodeResult: a list inside a row', () => {
  it('keeps a list of scalars in its cell, an empty one as [] and a null one as an empty cell', () => {
    expect(
      text({
        rows: [
          { id: 1, tags: ['rent', 'a|b', 'x, y', ''] },
          { id: 2, tags: [] },
          { id: 3, tags: null },
        ],
      }),
    ).toBe(lines('rows (3 rows)', 'id|tags', '1|[rent, "a|b", "x, y", ""]', '2|[]', '3|'));
  });

  it('collapses a list of one-field objects to a list cell named after the field', () => {
    expect(
      text({
        charges: [
          { id: 'c1', tags: [{ name: 'rent' }, { name: 'office' }] },
          { id: 'c2', tags: [] },
          { id: 'c3', tags: [{ name: 'hosting' }] },
        ],
      }),
    ).toBe(lines('charges (3 rows)', 'id|tags.name', 'c1|[rent, office]', 'c2|[]', 'c3|[hosting]'));
  });

  it('collapses a list of objects with one value each, however deep, to a list cell', () => {
    expect(
      text({
        charges: [
          { id: 'c1', parts: [{ amount: { raw: 10 } }, { amount: { raw: -2.5 } }] },
          { id: 'c2', parts: [{ amount: { raw: 7 } }] },
        ],
      }),
    ).toBe(lines('charges (2 rows)', 'id|parts.amount.raw', 'c1|[10, -2.5]', 'c2|[7]'));
  });

  it('keeps the place of an item whose one object is null in that list cell', () => {
    expect(
      text({
        charges: [
          { id: 'c1', parts: [{ amount: { raw: 10 } }, { amount: null }] },
          { id: 'c2', parts: [{ amount: { raw: 7 } }] },
        ],
      }),
    ).toBe(lines('charges (2 rows)', 'id|parts.amount.raw', 'c1|[10, ]', 'c2|[7]'));
  });

  it('does not collapse items that hold their one value in different places', () => {
    expect(
      text({
        charges: [
          { id: 'c1', parts: [{ amount: { raw: 10 } }] },
          { id: 'c2', parts: [{ amount: { formatted: '7' } }] },
        ],
      }),
    ).toBe(
      lines(
        'charges (2 rows)',
        '#|id',
        '1|c1',
        '2|c2',
        'charges.parts (2 rows; ^ is the # of its charges row)',
        '^|amount.raw|amount.formatted',
        '1|10|',
        '2||7',
      ),
    );
  });

  it('says once, as empty, a list that is empty in every row', () => {
    expect(
      text({
        charges: [
          { id: 'c1', tags: [], documents: [] },
          { id: 'c2', tags: [], documents: [] },
        ],
      }),
    ).toBe(lines('charges (2 rows)', 'empty for all rows: tags, documents', 'id', 'c1', 'c2'));
  });

  it('moves a list of objects to a table of its own, tied to its row by ^', () => {
    expect(
      text({
        charges: [
          {
            id: 'c1',
            transactions: [
              { id: 't1', amount: 5 },
              { id: 't2', amount: 6 },
            ],
          },
          { id: 'c2', transactions: [] },
          { id: 'c3', transactions: [{ id: 't3', amount: 7 }] },
        ],
      }),
    ).toBe(
      lines(
        // Three rows, and numbered all the same: the table below refers to them.
        'charges (3 rows)',
        '#|id',
        '1|c1',
        '2|c2',
        '3|c3',
        'charges.transactions (3 rows; ^ is the # of its charges row)',
        '^|id|amount',
        '1|t1|5',
        '1|t2|6',
        '3|t3|7',
      ),
    );
  });

  it('ties a list two levels down to the # of the table in between', () => {
    expect(
      text({
        charges: [
          {
            id: 'c1',
            transactions: [
              { id: 't1', splits: [{ account: 'bank', amount: 5 }] },
              { id: 't2', splits: [] },
            ],
          },
          {
            id: 'c2',
            transactions: [
              {
                id: 't3',
                splits: [
                  { account: 'card', amount: 6 },
                  { account: 'cash', amount: 7 },
                ],
              },
            ],
          },
        ],
      }),
    ).toBe(
      lines(
        'charges (2 rows)',
        '#|id',
        '1|c1',
        '2|c2',
        'charges.transactions (3 rows; ^ is the # of its charges row)',
        '#|^|id',
        '1|1|t1',
        '2|1|t2',
        '3|2|t3',
        'charges.transactions.splits (3 rows; ^ is the # of its charges.transactions row)',
        '^|account|amount',
        '1|bank|5',
        '3|card|6',
        '3|cash|7',
      ),
    );
  });

  // `[null]` and `[]` both come out as `[]`. What a null item should look like is a format
  // decision (an empty slot reads as nothing at all), so the module is left as it is.
  it.fails('tells a list that holds only null from an empty list', () => {
    const cellOf = (tags: unknown[]) =>
      text({
        rows: [
          { id: 1, tags },
          { id: 2, tags: ['x'] },
        ],
      }).split('\n')[2];

    expect(cellOf([null])).not.toBe(cellOf([]));
  });
});

describe('encodeResult: a result over the budget', () => {
  /** 25 rows of 8-13 characters each, next to a value that is not part of the list. */
  const data = {
    list: Array.from({ length: 25 }, (_, index) => ({ id: `row-${index + 1}`, v: index + 1 })),
    other: 'x',
  };
  const rowLines = (from: number, to: number, numbered: boolean) =>
    Array.from({ length: to - from + 1 }, (_, index) => {
      const number = from + index;
      return `${numbered ? `${number}|` : ''}row-${number}|${number}`;
    });

  it('returns the whole result, and no window, when it fits', () => {
    const encoded = encodeResult(data, { budget: ROOMY });

    expect(encoded.window).toBeUndefined();
    expect(encoded.text).toBe(
      lines('other: x', 'list (25 rows)', '#|id|v', ...rowLines(1, 25, true)),
    );
  });

  it('cuts the list to the rows that fit and says in its title which rows they are', () => {
    const encoded = encodeResult(data, { budget: 120 });

    expect(encoded.text).toBe(
      lines('other: x', 'list (rows 1-9 of 25)', 'id|v', ...rowLines(1, 9, false)),
    );
    expect(encoded.window).toEqual({ path: 'list', from: 1, to: 9, total: 25 });
    expect(encoded.text.length).toBeLessThanOrEqual(120);
  });

  it('continues from "offset", numbering the rows by their place in the whole list', () => {
    const encoded = encodeResult(data, { budget: 120, offset: 9 });

    expect(encoded.text).toBe(
      lines('other: x', 'list (rows 10-15 of 25)', '#|id|v', ...rowLines(10, 15, true)),
    );
    expect(encoded.window).toEqual({ path: 'list', from: 10, to: 15, total: 25 });
  });

  it('reports the last page as a window that ends at the total', () => {
    const encoded = encodeResult(data, { budget: ROOMY, offset: 22 });

    expect(encoded.text).toBe(
      lines('other: x', 'list (rows 23-25 of 25)', '#|id|v', ...rowLines(23, 25, true)),
    );
    expect(encoded.window).toEqual({ path: 'list', from: 23, to: 25, total: 25 });
  });

  it.each([25, 26, 1000])('says there are no more rows at offset %i, past the end', offset => {
    expect(encodeResult(data, { budget: ROOMY, offset })).toEqual({
      text: 'list: no more rows (25 in all).',
      window: { path: 'list', from: 26, to: 25, total: 25 },
    });
  });

  it('cuts the list that weighs most and leaves the others whole', () => {
    const encoded = encodeResult(
      {
        tags: [
          { id: 'g1', name: 'rent' },
          { id: 'g2', name: 'office' },
        ],
        ...data,
      },
      { budget: 160 },
    );

    expect(encoded.window).toMatchObject({ path: 'list', from: 1, total: 25 });
    expect(encoded.window!.to).toBeLessThan(25);
    expect(encoded.text).toContain(lines('tags (2 rows)', 'id|name', 'g1|rent', 'g2|office'));
  });

  it('cuts a list of scalars as well, when that is the heaviest list', () => {
    const encoded = encodeResult(
      { ids: Array.from({ length: 50 }, (_, index) => index) },
      { budget: 40 },
    );

    expect(encoded.text).toBe('ids: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]');
    expect(encoded.window).toEqual({ path: 'ids', from: 1, to: 11, total: 50 });
  });

  it('cuts a list whose key has a dot in it, as the rows "reduce" hands over do', () => {
    const reduced = {
      'charges.nodes': Array.from({ length: 25 }, (_, index) => ({
        'amount.currency': `CUR${index + 1}`,
        count: index + 1,
      })),
    };

    const table = encodeResult(reduced, { budget: 200, offset: 20 });
    expect(table).toEqual({
      text: lines(
        'charges.nodes (rows 21-25 of 25)',
        '#|amount.currency|count',
        '21|CUR21|21',
        '22|CUR22|22',
        '23|CUR23|23',
        '24|CUR24|24',
        '25|CUR25|25',
      ),
      window: { path: 'charges.nodes', from: 21, to: 25, total: 25 },
    });

    const json = encodeResult(reduced, { budget: 120, format: 'json' });
    expect(json.window).toMatchObject({ path: 'charges.nodes', from: 1 });
    expect(JSON.parse(json.text)).toEqual({
      'charges.nodes': reduced['charges.nodes'].slice(0, json.window!.to),
    });
  });

  it('keeps ^ pointing at the # of the cut rows when the list has a table inside', () => {
    const charges = Array.from({ length: 4 }, (_, index) => ({
      id: `c${index + 1}`,
      transactions: [
        { id: `t${index + 1}a`, amount: index },
        { id: `t${index + 1}b`, amount: -index },
      ],
    }));

    expect(encodeResult({ charges }, { budget: ROOMY, offset: 2 }).text).toBe(
      lines(
        'charges (rows 3-4 of 4)',
        '#|id',
        '3|c3',
        '4|c4',
        'charges.transactions (4 rows; ^ is the # of its charges row)',
        '^|id|amount',
        '3|t3a|2',
        '3|t3b|-2',
        '4|t4a|3',
        '4|t4b|-3',
      ),
    );
  });

  it('keeps ^ right two levels down when the cut list is itself inside a one-item list', () => {
    // One business, so its charges are the list that is cut: a table that has a parent (the
    // business) and a child (the transactions).
    const data = {
      businesses: [
        {
          name: 'Acme',
          charges: [
            { id: 'c1', transactions: [{ id: 't1', amount: 1 }] },
            {
              id: 'c2',
              transactions: [
                { id: 't2', amount: 2 },
                { id: 't3', amount: 3 },
              ],
            },
            { id: 'c3', transactions: [{ id: 't4', amount: 4 }] },
          ],
        },
      ],
    };

    const encoded = encodeResult(data, { budget: ROOMY, offset: 1 });

    expect(encoded.window).toEqual({ path: 'businesses.charges', from: 2, to: 3, total: 3 });
    expect(encoded.text).toBe(
      lines(
        'businesses (1 row)',
        '#|name',
        '1|Acme',
        'businesses.charges (rows 2-3 of 3; ^ is the # of its businesses row)',
        '#|^|id',
        '2|1|c2',
        '3|1|c3',
        'businesses.charges.transactions (3 rows; ^ is the # of its businesses.charges row)',
        '^|id|amount',
        '2|t2|2',
        '2|t3|3',
        '3|t4|4',
      ),
    );
  });

  describe('format: json', () => {
    it('gives the result as minified JSON', () => {
      const small = { charges: [{ id: 'c1', tags: ['a'] }], total: null };

      expect(encodeResult(small, { budget: ROOMY, format: 'json' })).toEqual({
        text: '{"charges":[{"id":"c1","tags":["a"]}],"total":null}',
      });
    });

    it('cuts the heaviest list in the same way, and stays valid JSON', () => {
      const encoded = encodeResult(data, { budget: 120, format: 'json' });

      expect(encoded.window).toEqual({ path: 'list', from: 1, to: 4, total: 25 });
      expect(encoded.text.length).toBeLessThanOrEqual(120);
      expect(JSON.parse(encoded.text)).toEqual({ list: data.list.slice(0, 4), other: 'x' });
    });

    it('continues from "offset"', () => {
      const encoded = encodeResult(data, { budget: 120, format: 'json', offset: 23 });

      expect(encoded.window).toEqual({ path: 'list', from: 24, to: 25, total: 25 });
      expect(JSON.parse(encoded.text)).toEqual({ list: data.list.slice(23), other: 'x' });
    });
  });

  describe('ResultTooLargeError', () => {
    const caught = (value: unknown, options: EncodeOptions): ResultTooLargeError => {
      try {
        encodeResult(value, options);
      } catch (error) {
        if (error instanceof ResultTooLargeError) {
          return error;
        }
        throw error;
      }
      throw new Error('encodeResult did not throw');
    };

    it('is thrown with no list path when the result has no list to cut', () => {
      const error = caught({ note: 'x'.repeat(200) }, { budget: 100 });

      // `note: ` and the 200 characters.
      expect(error).toMatchObject({ size: 206, budget: 100, listPath: null });
      expect(error).toBeInstanceOf(Error);
      expect(error.name).toBe('ResultTooLargeError');
    });

    it('is thrown with no list path for a one-row list, which cannot be cut', () => {
      expect(caught({ list: [{ note: 'x'.repeat(200) }] }, { budget: 100 }).listPath).toBeNull();
    });

    it('names the list, and the size of the result with one row of it, when not even one row fits', () => {
      const error = caught(
        { list: [{ note: 'x'.repeat(200) }, { note: 'y'.repeat(200) }] },
        { budget: 100 },
      );

      expect(error).toMatchObject({
        size: lines('list (rows 1-1 of 2)', 'note', 'x'.repeat(200)).length,
        budget: 100,
        listPath: 'list',
      });
    });

    // Only the heaviest list is cut. When a second list is what does not fit, the error still
    // names the first, and its size is the whole text with one row of it, not the size of a row.
    it.todo('a result with two heavy lists (today: blames one row of the heavier one)');

    it('is thrown for JSON as well', () => {
      expect(caught({ note: 'x'.repeat(200) }, { budget: 100, format: 'json' })).toMatchObject({
        size: '{"note":""}'.length + 200,
        listPath: null,
      });
    });
  });
});

describe('encodeResult: nothing is lost', () => {
  const RESULTS: Record<string, unknown> = {
    'a page of charges': {
      charges: {
        pageInfo: { hasNextPage: true, endCursor: 'cursor-77' },
        nodes: [
          { id: 'c-001', description: 'Office rent', amount: { raw: -5000.25, currency: 'ILS' } },
          { id: 'c-002', description: '', amount: { raw: 120.5, currency: 'ILS' } },
          { id: 'c-003', description: null, amount: { raw: -80, currency: 'ILS' } },
        ],
      },
    },
    'lists inside rows': {
      charges: [
        {
          id: 'c-101',
          tags: [{ name: 'rent' }, { name: 'office' }],
          labels: ['urgent', 'q4'],
          transactions: [
            { id: 't-201', amount: 11.5, splits: [{ account: 'bank-9', share: 0.25 }] },
            { id: 't-202', amount: 22.75, splits: [] },
          ],
        },
        {
          id: 'c-102',
          tags: [],
          labels: [],
          transactions: [
            { id: 't-203', amount: 33.125, splits: [{ account: 'card-4', share: 0.75 }] },
          ],
        },
      ],
    },
    'text that needs quoting': {
      rows: [
        { id: 'q-1', text: 'a|b', note: 'line one\nline two' },
        { id: 'q-2', text: ' padded ', note: '"quoted"' },
        { id: 'q-3', text: 'comma, here', note: 'טקסט בעברית' },
      ],
      memo: 'ends with space ',
    },
    'one object holding lists': {
      business: {
        name: 'The Guild',
        active: true,
        accounts: [
          { number: '12-345', balance: 1500.75 },
          { number: '67-890', balance: -42 },
        ],
        owners: ['Dana', 'Noa'],
      },
    },
    'a list reached through a one-item list': {
      businesses: [
        {
          name: 'Acme',
          charges: [
            { id: 'c-301', total: 301.5 },
            { id: 'c-302', total: 302.5 },
            { id: 'c-303', total: 303.5 },
          ],
        },
      ],
    },
    'rows that share values': {
      rows: Array.from({ length: 12 }, (_, index) => ({
        id: `s-${String(index + 1).padStart(3, '0')}`,
        currency: 'USD',
        approved: false,
        reviewer: null,
      })),
    },
  };

  /** Every string, number and boolean in a value. Null has no text of its own in a row. */
  const scalarsOf = (value: unknown): Array<string | number | boolean> => {
    if (Array.isArray(value)) {
      return value.flatMap(scalarsOf);
    }
    if (typeof value === 'object' && value !== null) {
      return Object.values(value).flatMap(scalarsOf);
    }
    return value === null || value === undefined ? [] : [value as string | number | boolean];
  };

  it.each(Object.keys(RESULTS))('shows every scalar value of %s', name => {
    const data = RESULTS[name];
    const shown = text(data);

    for (const value of scalarsOf(data)) {
      const forms = typeof value === 'string' ? [value, JSON.stringify(value)] : [String(value)];
      expect(
        forms.some(form => form !== '' && shown.includes(form)),
        `${JSON.stringify(value)} is missing from:\n${shown}`,
      ).toBe(true);
    }
  });

  describe('following "offset" to the end', () => {
    /** 40 charges, each with one or two transactions named after the charge they belong to. */
    const charges = Array.from({ length: 40 }, (_, index) => {
      const number = index + 1;
      return {
        id: `charge-${String(number).padStart(3, '0')}`,
        currency: 'ILS',
        transactions: Array.from({ length: (index % 2) + 1 }, (_unused, at) => ({
          id: `tx-${String(number).padStart(3, '0')}-${at + 1}`,
          amount: number * 10 + at,
        })),
      };
    });
    const data = { charges: { nodes: charges, total: 40 } };

    const pages = (budget: number, format: 'table' | 'json') => {
      const result: Array<{ text: string; from: number; to: number }> = [];
      let offset = 0;
      // The loop a caller runs: repeat with offset = window.to until the window reaches the end.
      for (;;) {
        const encoded = encodeResult(data, { budget, offset, format });
        expect(encoded.text.length).toBeLessThanOrEqual(budget);
        expect(encoded.window).toMatchObject({
          path: 'charges.nodes',
          from: offset + 1,
          total: 40,
        });
        result.push({ text: encoded.text, from: encoded.window!.from, to: encoded.window!.to });
        if (encoded.window!.to >= encoded.window!.total) {
          return result;
        }
        expect(encoded.window!.to).toBeGreaterThan(offset);
        offset = encoded.window!.to;
        expect(result.length).toBeLessThan(100);
      }
    };

    const occurrences = (haystack: string, needle: string) => haystack.split(needle).length - 1;

    it.each([200, 300, 700, 1500])('shows every row exactly once with a budget of %i', budget => {
      const all = pages(budget, 'table');
      const joined = all.map(page => page.text).join('\n');

      expect(all.length).toBeGreaterThan(1);
      expect(all.at(-1)!.to).toBe(40);
      for (const charge of charges) {
        expect(occurrences(joined, `|${charge.id}`), charge.id).toBe(1);
        for (const transaction of charge.transactions) {
          expect(occurrences(joined, `|${transaction.id}|`), transaction.id).toBe(1);
        }
      }
    });

    /** The rows of the table with the given path, read back from the text as column → cell. */
    const tableOf = (shown: string, path: string): Array<Record<string, string>> => {
      const all = shown.split('\n');
      const body = all
        .slice(all.findIndex(line => line.startsWith(`${path} (`)) + 1)
        .filter(line => !/^(same|empty) for all rows: /.test(line));
      const header = body[0]!.split('|');
      const rows: Array<Record<string, string>> = [];
      for (const line of body.slice(1)) {
        if (!line.includes('|')) {
          break;
        }
        const cells = line.split('|');
        rows.push(Object.fromEntries(header.map((column, index) => [column, cells[index]!])));
      }
      return rows;
    };

    it('numbers rows the same on every page, and points each transaction at its charge', () => {
      for (const page of pages(300, 'table')) {
        const parents = tableOf(page.text, 'charges.nodes');
        const children = tableOf(page.text, 'charges.nodes.transactions');

        expect(parents.map(row => row['#'])).toEqual(
          Array.from({ length: page.to - page.from + 1 }, (_, index) => String(page.from + index)),
        );
        for (const row of parents) {
          expect(row['id']).toBe(`charge-${row['#']!.padStart(3, '0')}`);
        }
        expect(children.length).toBeGreaterThanOrEqual(parents.length);
        for (const row of children) {
          expect(row['id']!.startsWith(`tx-${row['^']!.padStart(3, '0')}-`), row['id']).toBe(true);
        }
      }
    });

    it('gives the same rows page by page as JSON', () => {
      const all = pages(700, 'json');
      const rows = all.flatMap(page => (JSON.parse(page.text) as typeof data).charges.nodes);

      expect(all.length).toBeGreaterThan(1);
      expect(rows).toEqual(charges);
    });
  });
});

describe('listPaths', () => {
  it('lists every list of objects by its path, also the ones inside rows', () => {
    expect(
      listPaths({
        charges: {
          pageInfo: { hasNextPage: false },
          nodes: [
            { id: 'c1', labels: ['a'], transactions: [{ id: 't1', tags: [{ name: 'x' }] }] },
            { id: 'c2', labels: [], transactions: [{ id: 't2', tags: [] }] },
          ],
        },
        tags: [{ name: 'rent' }],
        names: ['a', 'b'],
      }),
    ).toEqual([
      'charges.nodes',
      'charges.nodes.transactions',
      'charges.nodes.transactions.tags',
      'tags',
    ]);
  });

  it('finds a list that sits under an object inside a row', () => {
    expect(listPaths({ charges: [{ id: 'c1', ledger: { records: [{ id: 'r1' }] } }] })).toContain(
      'charges.ledger.records',
    );
  });

  it('returns nothing for a result without a list of objects', () => {
    expect(listPaths({ me: { id: 'u1', roles: ['owner'] }, count: 3 })).toEqual([]);
    expect(listPaths(null)).toEqual([]);
    expect(listPaths(undefined)).toEqual([]);
    expect(listPaths('text')).toEqual([]);
  });
});
