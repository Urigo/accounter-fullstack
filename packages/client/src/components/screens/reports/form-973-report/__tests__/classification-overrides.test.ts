import { describe, expect, it } from 'vitest';
import {
  describeMembers,
  draftForGroup,
  groupOverrideState,
  inheritedOverride,
  sharedGroups,
  staleOverrides,
  withoutEntries,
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

  it('starts from the inherited entry’s own members, not from what the table shows', () => {
    // the table shows row 22, Israel, qualifying, but the 2022 entry only sets the row
    const inherited = group({ source: 'OVERRIDE', overrideYear: 2022, row: 22, location: 'ISRAEL', qualifying: true });
    const effective = [
      entry('c1', { row: 22, year: 2022 }),
      entry('c2', { row: 22, year: 2022 }),
    ];
    expect(draftForGroup(inherited, [], effective, 2024)).toEqual({ row: '22', location: '', qualifying: '' });
  });

  it('prefers this year’s entry over an inherited one', () => {
    const effective = [entry('c1', { row: 22, year: 2022 }), entry('c2', { row: 22, year: 2022 })];
    const own = [entry('c1', { qualifying: false }), entry('c2', { qualifying: false })];
    expect(draftForGroup(group(), own, effective, 2024)).toEqual({ row: '', location: '', qualifying: 'no' });
  });

  it('starts as computed when the entry in force is a reset, or belongs to another group', () => {
    const effective = [entry('c1', { year: 2022 }), entry('c2', { year: 2022 }), entry('c9', { row: 21, year: 2021 })];
    expect(draftForGroup(group(), [], effective, 2024)).toEqual({ row: '', location: '', qualifying: '' });
  });
});

describe('inheritedOverride', () => {
  it('reads the members and the years of the entries of earlier years', () => {
    const effective = [
      entry('c1', { row: 21, year: 2021 }),
      entry('c2', { row: 21, year: 2023 }),
      entry('c3', { row: 20, year: 2024 }),
    ];
    const result = inheritedOverride(effective, group(), 2024);
    expect(result).toEqual({
      members: { row: 21, location: null, qualifying: null },
      uniform: true,
      years: [2021, 2023],
    });
    expect(inheritedOverride(effective, group({ chargeIds: ['c1'] }), 2024)).toMatchObject({
      years: [2021],
    });
    // an entry of this year is the year's own, not inherited
    expect(inheritedOverride(effective, group({ chargeIds: ['c3'] }), 2024)).toBeNull();
  });

  it('is null without an entry that sets a member', () => {
    expect(inheritedOverride([], group(), 2024)).toBeNull();
    expect(inheritedOverride([entry('c1', { year: 2022 })], group(), 2024)).toBeNull();
  });

  it('says when the lines of the group have different entries', () => {
    const effective = [entry('c1', { row: 21, year: 2022 }), entry('c2', { row: 22, year: 2022 })];
    expect(inheritedOverride(effective, group(), 2024)).toMatchObject({ uniform: false });
  });
});

describe('describeMembers', () => {
  it('words each member, null as computed', () => {
    expect(describeMembers({ row: 22, location: null, qualifying: false })).toBe(
      'row 22, place as computed, not qualifying',
    );
    expect(describeMembers({ row: null, location: 'ABROAD', qualifying: true })).toBe(
      'row as computed, abroad, qualifying',
    );
  });
});

describe('sharedGroups', () => {
  // a salary charge with one record per employee under one tax category is one group per employee
  const salary1 = group({ id: 'a', counterpartyName: 'עובד א', taxCategoryId: 'cat-930', chargeIds: ['pay-1', 'pay-2'] });
  const salary2 = group({ id: 'b', counterpartyName: 'עובד ב', taxCategoryId: 'cat-930', chargeIds: ['pay-2', 'pay-3'] });
  const salary3 = group({ id: 'c', counterpartyName: 'עובד ג', taxCategoryId: 'cat-930', chargeIds: ['pay-9'] });
  const otherCategory = group({ id: 'd', taxCategoryId: 'cat-920', chargeIds: ['pay-2'] });
  const rows = [salary1, salary2, salary3, otherCategory];

  it('finds the other groups of the same tax category that share a charge', () => {
    expect(sharedGroups(rows, salary1).map(row => row.id)).toEqual(['b']);
    expect(sharedGroups(rows, salary2).map(row => row.id)).toEqual(['a']);
  });

  it('finds none when no charge is shared, and never lists the group itself', () => {
    expect(sharedGroups(rows, salary3)).toEqual([]);
    expect(sharedGroups([salary1], salary1)).toEqual([]);
  });

  it('does not count a group under another tax category, even with the same charge', () => {
    expect(sharedGroups(rows, otherCategory)).toEqual([]);
  });
});

describe('staleOverrides', () => {
  const rows = [group({ chargeIds: ['c1', 'c2'] })];

  it('lists the entries whose charge and tax category are not in the table', () => {
    const list = [
      entry('c1', { row: 21 }),
      entry('gone', { row: 21 }),
      { chargeId: 'c2', taxCategoryId: OTHER_CAT, row: 20 },
    ];
    expect(staleOverrides(list, rows)).toEqual([list[1], list[2]]);
    expect(staleOverrides([list[0]], rows)).toEqual([]);
  });

  it('removes entries by key, leaving the rest', () => {
    const list = [entry('c1', { row: 21 }), entry('gone', { row: 21 }), entry('c2', { row: 22 })];
    expect(withoutEntries(list, [list[1]])).toEqual([list[0], list[2]]);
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
    expect(overrideListProblem(many, 3)).toContain('3 of this year');
  });
});
