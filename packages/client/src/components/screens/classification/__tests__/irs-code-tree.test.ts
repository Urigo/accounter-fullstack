import {
  BALANCE_SHEET_CODE_NAMES,
  PROFIT_LOSS_CODE_NAMES,
  TAX_ADJUSTMENT_CODE_NAMES,
} from '@accounter/shaam6111-generator/code-names';
import { describe, expect, it } from 'vitest';
import { isIrsSummaryCode } from '../../../../helpers/irs-codes.js';
import {
  BALANCE_SHEET_SECTIONS,
  buildIrsCodeTree,
  irsNodeIdForCode,
  PROFIT_LOSS_SECTIONS,
} from '../utils/irs-code-tree.js';

const nodes = buildIrsCodeTree();
const byId = new Map(nodes.map(n => [n.id, n]));

function ancestors(id: string): string[] {
  const chain: string[] = [];
  let cur = byId.get(id)?.parentId ?? null;
  while (cur) {
    chain.push(cur);
    cur = byId.get(cur)?.parentId ?? null;
  }
  return chain;
}

describe('buildIrsCodeTree', () => {
  it('is memoised', () => {
    expect(buildIrsCodeTree()).toBe(nodes);
  });

  it('has unique ids and parents before children', () => {
    expect(byId.size).toBe(nodes.length);
    const seen = new Set<string>();
    for (const n of nodes) {
      if (n.parentId !== null) expect(seen.has(n.parentId)).toBe(true);
      seen.add(n.id);
    }
  });

  it('starts with the invalid node, then the three sections in order', () => {
    expect(nodes[0]).toMatchObject({ id: 'irs-invalid', kind: 'invalid', parentId: null });
    expect(nodes[0].assignCode).toBeUndefined();
    const roots = nodes.filter(n => n.parentId === null && n.kind === 'section').map(n => n.id);
    expect(roots).toEqual(['irs-section:pl', 'irs-section:bs', 'irs-section:tax']);
  });

  it('has every assignable code exactly once as a target and no summary code', () => {
    const all = [
      ...Object.keys(PROFIT_LOSS_CODE_NAMES),
      ...Object.keys(BALANCE_SHEET_CODE_NAMES),
      ...Object.keys(TAX_ADJUSTMENT_CODE_NAMES),
    ].map(Number);
    const assignable = all.filter(c => !isIrsSummaryCode(c));
    const targets = nodes.filter(n => n.kind === 'target');
    expect(targets.map(t => t.assignCode).sort((a, b) => a! - b!)).toEqual(
      [...assignable].sort((a, b) => a - b),
    );
    for (const t of targets) {
      expect(isIrsSummaryCode(t.code!)).toBe(false);
      expect(t.id).toBe(`irs:${t.code}`);
    }
    expect(nodes.filter(n => n.kind !== 'target').every(n => n.assignCode === undefined)).toBe(
      true,
    );
  });

  it('gives 6666 no node', () => {
    expect(nodes.some(n => n.code === 6666)).toBe(false);
  });

  it('nests balance sheet codes through their groups', () => {
    expect(byId.get('irs:7110')?.parentId).toBe('irs-group:7100');
    expect(ancestors('irs:7110')).toEqual([
      'irs-group:7100',
      'irs-group:7000',
      'irs-group:8888',
      'irs-section:bs',
    ]);
    expect(ancestors('irs:9720')).toEqual([
      'irs-group:9700',
      'irs-group:9999',
      'irs-section:bs',
    ]);
    expect(ancestors('irs-group:9100')).toEqual([
      'irs-group:9000',
      'irs-group:9999',
      'irs-section:bs',
    ]);
  });

  it('nests profit & loss codes under the largest group at or below them', () => {
    expect(byId.get('irs:1450')?.parentId).toBe('irs-group:1300');
    expect(byId.get('irs:1010')?.parentId).toBe('irs-group:1000');
    expect(ancestors('irs:1010')).toEqual(['irs-group:1000', 'irs-section:pl']);
  });

  it('puts every code of a section list under the group code of that list', () => {
    const groupCodes = new Set(nodes.filter(n => n.kind === 'group').map(n => n.code!));
    let checked = 0;
    for (const section of [...PROFIT_LOSS_SECTIONS, ...BALANCE_SHEET_SECTIONS]) {
      const groups = section.filter(code => groupCodes.has(code));
      expect(groups.length).toBeLessThanOrEqual(1);
      if (groups.length === 0) continue;
      for (const code of section) {
        if (isIrsSummaryCode(code)) continue;
        expect(byId.get(`irs:${code}`)?.parentId, `code ${code}`).toBe(`irs-group:${groups[0]}`);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('agrees with the summary formulas of the 6111 computation', () => {
    const parentOf = (code: number) => byId.get(`irs:${code}`)?.parentId;
    // 9310-9370 belong to 9400 (section 1.45), not to 9200.
    for (const code of [9310, 9320, 9330, 9340, 9350, 9360, 9370, 9410, 9490]) {
      expect(parentOf(code), `code ${code}`).toBe('irs-group:9400');
    }
    expect(parentOf(9230)).toBe('irs-group:9200');
    // Sections whose list has no group code of its own follow the group below them.
    for (const code of [3067, 3068, 3190]) expect(parentOf(code)).toBe('irs-group:3000');
    for (const code of [3560, 3568, 3690]) expect(parentOf(code)).toBe('irs-group:3500');
    for (const code of [1306, 1450]) expect(parentOf(code)).toBe('irs-group:1300');
    for (const code of [2005, 2095]) expect(parentOf(code)).toBe('irs-group:2000');
    for (const code of [8010, 8190]) expect(parentOf(code)).toBe('irs-group:8000');
    for (const code of [7310, 7380]) expect(parentOf(code)).toBe('irs-group:7300');
    for (const code of [9710, 9720, 9790]) expect(parentOf(code)).toBe('irs-group:9700');
  });

  it('marks the tax adjustments section as unused by the 6111 computation', () => {
    expect(byId.get('irs-section:tax')?.hint).toMatch(/Not used/);
  });

  it('puts tax adjustment codes flat under the tax root', () => {
    expect(byId.get('irs:110')?.parentId).toBe('irs-section:tax');
    const taxTargets = nodes.filter(n => n.kind === 'target' && n.code! < 1000);
    expect(taxTargets.every(n => n.parentId === 'irs-section:tax')).toBe(true);
  });

  it('orders siblings ascending by code', () => {
    const lastCode = new Map<string | null, number>();
    for (const n of nodes) {
      if (n.code === undefined) continue;
      const prev = lastCode.get(n.parentId) ?? -1;
      expect(n.code).toBeGreaterThan(prev);
      lastCode.set(n.parentId, n.code);
    }
  });

  it('labels with code and Hebrew name', () => {
    expect(byId.get('irs:7110')?.label).toMatch(/^7110 · /);
    expect(byId.get('irs-group:7100')?.label).toMatch(/^7100 · /);
  });
});

describe('irsNodeIdForCode', () => {
  it('returns the node id for assignable codes only', () => {
    expect(irsNodeIdForCode(7110)).toBe('irs:7110');
    expect(irsNodeIdForCode(7100)).toBeNull();
    expect(irsNodeIdForCode(6666)).toBeNull();
    expect(irsNodeIdForCode(1234567)).toBeNull();
  });
});
