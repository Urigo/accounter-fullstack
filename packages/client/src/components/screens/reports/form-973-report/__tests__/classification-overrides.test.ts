import { describe, expect, it } from 'vitest';
import {
  draftForGroup,
  groupOverrideState,
  membersOfDraft,
  MAX_RND_OVERRIDES,
  overrideListProblem,
  toRndOverrideInput,
  withGroupOverride,
  withoutGroupOverride,
  type RndOverrideValue,
} from '../classification-overrides.js';
import type { ClassificationRowView } from '../parts-bcd.js';

const CAT = 'cat-920';
const OTHER_CAT = 'cat-925';

const group = (over: Partial<ClassificationRowView> = {}): ClassificationRowView => ({
  id: 'g1',
  counterpartyId: 'vendor-1',
  counterpartyName: 'ספק בדיקה',
  taxCategoryId: CAT,
  taxCategoryName: 'מחקר ופיתוח',
  sortCode: 920,
  amount: 1000,
  row: 23,
  location: 'ABROAD',
  qualifying: true,
  source: 'DEFAULT',
  overrideYear: null,
  chargeIds: ['c1', 'c2'],
  ...over,
});

const entry = (chargeId: string, over: Partial<RndOverrideValue> = {}): RndOverrideValue => ({
  chargeId,
  taxCategoryId: CAT,
  row: null,
  location: null,
  qualifying: null,
  ...over,
});

describe('withGroupOverride', () => {
  it('adds one entry per charge of the group, keeping the rest of the year’s list', () => {
    const existing: RndOverrideValue[] = [
      entry('c9', { qualifying: false }),
      { chargeId: 'c1', taxCategoryId: OTHER_CAT, row: 20 },
    ];
    const next = withGroupOverride(existing, group(), { row: 22, location: null, qualifying: false });
    expect(next).toEqual([
      ...existing,
      { chargeId: 'c1', taxCategoryId: CAT, row: 22, location: null, qualifying: false },
      { chargeId: 'c2', taxCategoryId: CAT, row: 22, location: null, qualifying: false },
    ]);
  });

  it('replaces the group’s earlier entries instead of duplicating them', () => {
    const existing = [entry('c1', { row: 21 }), entry('c9', { row: 20 })];
    const next = withGroupOverride(existing, group(), { row: 24, location: null, qualifying: null });
    expect(next.filter(item => item.chargeId === 'c1')).toHaveLength(1);
    expect(next.find(item => item.chargeId === 'c1')?.row).toBe(24);
    expect(next.find(item => item.chargeId === 'c9')?.row).toBe(20);
  });

  it('saves an entry that sets nothing as a reset to computed', () => {
    const next = withGroupOverride([], group(), { row: null, location: null, qualifying: null });
    expect(next).toHaveLength(2);
    expect(groupOverrideState(next, group()).kind).toBe('RESET');
    // sent without any member: the server takes that as the reset
    expect(toRndOverrideInput(next)).toEqual([
      { chargeId: 'c1', taxCategoryId: CAT },
      { chargeId: 'c2', taxCategoryId: CAT },
    ]);
  });
});

describe('withoutGroupOverride', () => {
  it('removes only the entries of the group’s charges under its tax category', () => {
    const list = [
      entry('c1', { row: 21 }),
      entry('c2', { row: 21 }),
      { chargeId: 'c1', taxCategoryId: OTHER_CAT, row: 20 },
      entry('c9', { row: 20 }),
    ];
    expect(withoutGroupOverride(list, group())).toEqual([list[2], list[3]]);
  });
});

describe('groupOverrideState', () => {
  it('has none for a group without entries', () => {
    expect(groupOverrideState([entry('c9', { row: 20 })], group()).kind).toBe('NONE');
  });

  it('reads the members of an override, and whether every charge has the same one', () => {
    const same = [entry('c1', { row: 22 }), entry('c2', { row: 22 })];
    const state = groupOverrideState(same, group());
    expect(state).toMatchObject({ kind: 'SET', uniform: true, members: { row: 22 } });
    const partial = groupOverrideState([entry('c1', { row: 22 })], group());
    expect(partial).toMatchObject({ kind: 'SET', uniform: false });
  });
});

describe('draftForGroup', () => {
  it('starts as computed for a group nothing overrides', () => {
    expect(draftForGroup(group(), [])).toEqual({ row: '', location: '', qualifying: '' });
  });

  it('starts from this year’s entry, leaving the members it does not set as computed', () => {
    const draft = draftForGroup(group(), [entry('c1', { qualifying: false }), entry('c2', { qualifying: false })]);
    expect(draft).toEqual({ row: '', location: '', qualifying: 'no' });
  });

  it('starts from what an inherited override gives now, since a new entry replaces it whole', () => {
    const inherited = group({ source: 'OVERRIDE', overrideYear: 2022, row: 22, location: 'ISRAEL', qualifying: true });
    expect(draftForGroup(inherited, [])).toEqual({ row: '22', location: 'ISRAEL', qualifying: 'yes' });
  });
});

describe('membersOfDraft', () => {
  it('reads an empty select as computed', () => {
    expect(membersOfDraft({ row: '', location: 'ABROAD', qualifying: 'no' })).toEqual({
      row: null,
      location: 'ABROAD',
      qualifying: false,
    });
  });
});

describe('overrideListProblem', () => {
  it('refuses a list over the year’s limit', () => {
    const many = Array.from({ length: MAX_RND_OVERRIDES + 1 }, (_, index) => entry(`c${index}`, { row: 20 }));
    expect(overrideListProblem(many)).toContain('500');
    expect(overrideListProblem(many.slice(1))).toBeNull();
  });
});
