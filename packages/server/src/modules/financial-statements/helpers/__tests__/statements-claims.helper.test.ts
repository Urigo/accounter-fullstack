import { describe, expect, it } from 'vitest';
import {
  claimAccounts,
  claimingRowsOf,
  emptyLinks,
  indexTemplate,
  type ClaimingRow,
} from '../statements-claims.helper.js';
import { account, heading, settings } from './statements-fixture.js';

const row = (key: string, nodeIds: string[]): ClaimingRow => ({
  key,
  kind: 'item',
  label: key,
  side: 'debit',
  itemKey: key,
  nodeIds,
});

/** top > middle > bottom, with an account at each level and one outside. */
const NODES = [
  heading('top', 'report'),
  account('a-top', 'top'),
  heading('middle', 'top'),
  account('a-middle', 'middle'),
  heading('bottom', 'middle'),
  account('a-bottom', 'bottom'),
  heading('other', 'report'),
  account('a-other', 'other'),
];

describe('indexTemplate', () => {
  const index = indexTemplate(NODES);

  it('lists the accounts and every node', () => {
    expect(index.accountIds).toEqual(['a-top', 'a-middle', 'a-bottom', 'a-other']);
    expect([...index.nodeIds]).toHaveLength(8);
  });

  it('finds the accounts anywhere under a heading, and an account under itself', () => {
    expect(index.accountsUnder('top').sort()).toEqual(['a-bottom', 'a-middle', 'a-top']);
    expect(index.accountsUnder('bottom')).toEqual(['a-bottom']);
    expect(index.accountsUnder('a-other')).toEqual(['a-other']);
    expect(index.accountsUnder('nowhere')).toEqual([]);
  });

  it('walks from an account up to the top', () => {
    expect(index.ancestorsOf('a-bottom')).toEqual([['bottom', 'middle', 'top']]);
    expect(index.ancestorsOf('a-top')).toEqual([['top']]);
  });

  it('stops at a parent that is not a node, and in a loop', () => {
    const looped = indexTemplate([
      heading('one', 'two'),
      heading('two', 'one'),
      account('a-loop', 'one'),
      account('a-orphan', 'gone'),
    ]);
    expect(looped.ancestorsOf('a-loop')).toEqual([['one', 'two']]);
    expect(looped.ancestorsOf('a-orphan')).toEqual([[]]);
  });
});

describe('claimAccounts', () => {
  const index = indexTemplate(NODES);

  it('gives each account to the nearest linked node above it', () => {
    const claims = claimAccounts([row('outer', ['top']), row('inner', ['bottom'])], index);
    expect(Object.fromEntries(claims.rowOf)).toEqual({
      'a-top': 'outer',
      'a-middle': 'outer',
      'a-bottom': 'inner',
    });
    expect(claims.unclaimed).toEqual(['a-other']);
    expect(claims.doubleClaims).toEqual([]);
    expect(claims.missingNodes).toEqual([]);
  });

  it('lets a row linked to an account take it from the row linked above', () => {
    const claims = claimAccounts([row('outer', ['top']), row('one', ['a-middle'])], index);
    expect(claims.rowOf.get('a-middle')).toBe('one');
    expect(claims.rowOf.get('a-bottom')).toBe('outer');
    expect(claims.doubleClaims).toEqual([]);
  });

  it('reports the accounts under a node that two rows are linked to', () => {
    const claims = claimAccounts(
      [row('first', ['middle']), row('second', ['middle', 'other'])],
      index,
    );
    expect(claims.doubleClaims).toEqual([
      { accountId: 'a-middle', rowKeys: ['first', 'second'] },
      { accountId: 'a-bottom', rowKeys: ['first', 'second'] },
    ]);
    expect(claims.rowOf.get('a-middle')).toBe('first');
    expect(claims.rowOf.get('a-other')).toBe('second');
  });

  it('does not count a row linked to a heading and to one under it as two claims', () => {
    const claims = claimAccounts([row('only', ['top', 'bottom', 'top'])], index);
    expect(claims.doubleClaims).toEqual([]);
    expect(claims.rowOf.size).toBe(3);
  });

  it('reports a link to a node the template does not have', () => {
    const claims = claimAccounts([row('lost', ['gone', 'top'])], index);
    expect(claims.missingNodes).toEqual([{ rowKey: 'lost', nodeId: 'gone' }]);
    expect(claims.rowOf.get('a-top')).toBe('lost');
  });

  it('reports an account that sits in two places claimed by different rows', () => {
    const twice = indexTemplate([...NODES, account('a-top', 'other')]);
    const claims = claimAccounts([row('first', ['top']), row('second', ['other'])], twice);
    expect(claims.doubleClaims).toEqual([{ accountId: 'a-top', rowKeys: ['first', 'second'] }]);
  });
});

describe('claimingRowsOf', () => {
  it('lists the items and their note rows, a note row on the side of its item', () => {
    const rows = claimingRowsOf(settings().statements.balanceSheet);
    expect(rows.map(({ key }) => key)).toEqual([
      'cash',
      'customers',
      'debtors',
      'debtors.advances',
      'fixedAssets',
      'suppliers',
      'creditors',
      'creditors.employees',
      'creditors.government',
      'capital',
      'retained',
    ]);
    expect(rows.find(({ key }) => key === 'creditors.employees')).toMatchObject({
      kind: 'noteRow',
      side: 'credit',
      itemKey: 'creditors',
      nodeIds: ['bs-employees'],
    });
    expect(rows.find(({ key }) => key === 'suppliers')).toMatchObject({
      kind: 'item',
      splitBySignTo: 'debtors.advances',
    });
  });
});

describe('emptyLinks', () => {
  const rows = [row('outer', ['top', 'empty']), row('inner', ['hollow', 'a-bottom', 'gone'])];

  it('lists the links to a heading that has no accounts anywhere under it', () => {
    const nodes = [...NODES, heading('empty', 'top'), heading('hollow', 'empty')];
    expect(emptyLinks(rows, nodes)).toEqual([
      { rowKey: 'outer', nodeId: 'empty' },
      { rowKey: 'inner', nodeId: 'hollow' },
    ]);
  });

  it('does not list a heading that a rule sends balances of one side to, or one above it', () => {
    const sending = heading('sending', 'other');
    const nodes = [
      ...NODES,
      heading('empty', 'top'),
      heading('hollow', 'empty'),
      { ...sending, data: { ...sending.data, oppositeSide: { side: 'debit', branchId: 'hollow' } } },
    ] satisfies Parameters<typeof emptyLinks>[1];
    expect(emptyLinks(rows, nodes)).toEqual([]);
  });
});
