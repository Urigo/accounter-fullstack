import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { issue, RULES, ruleMeta, type RuleId } from '../index.js';
import { RULE_CASES } from './rule-cases.js';

const ids = RULES.map(rule => rule.id);

describe('RULES', () => {
  it('has unique IDs in the 973.<area>.<name> form', () => {
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^973\.[A-Za-z]+\.[A-Za-z0-9]+$/);
    }
  });

  it('gives every rule a description and a severity', () => {
    for (const rule of RULES) {
      expect(rule.description.length).toBeGreaterThan(10);
      expect(['ERROR', 'WARNING', 'INFO']).toContain(rule.severity);
    }
  });

  it('prefixes a part rule with its part', () => {
    const prefix = {
      A: 'partA',
      B: 'partB',
      C: 'partC',
      D: 'partD',
      E: 'partE',
      F: 'partF',
    } as const;
    for (const rule of RULES) {
      if (rule.part !== null && rule.part in prefix) {
        expect(rule.id.split('.')[1]).toBe(prefix[rule.part as keyof typeof prefix]);
      }
    }
  });

  it('builds issues with the registry severity and part', () => {
    const built = issue('973.partE.zeroBaseline', 'message', 'E.r31.changeRate');
    expect(built).toEqual({
      ruleId: '973.partE.zeroBaseline',
      severity: ruleMeta('973.partE.zeroBaseline').severity,
      message: 'message',
      path: 'E.r31.changeRate',
      part: 'E',
    });
    expect(issue('973.version.unknownYear', 'm')).not.toHaveProperty('part');
    expect(issue('973.version.unknownYear', 'm')).not.toHaveProperty('path');
  });
});

describe('RULE_CASES', () => {
  it('has cases for every rule and no stray ones', () => {
    expect(Object.keys(RULE_CASES).toSorted()).toEqual([...ids].toSorted());
  });

  it.each(ids)('%s: the pass case does not raise the rule', id => {
    const issues = RULE_CASES[id].pass();
    expect(issues.filter(found => found.ruleId === id)).toEqual([]);
  });

  it.each(ids)('%s: the fail case raises the rule with its severity', id => {
    const found = RULE_CASES[id].fail().filter(candidate => candidate.ruleId === id);
    expect(found.length).toBeGreaterThan(0);
    for (const hit of found) {
      expect(hit.severity).toBe(ruleMeta(id).severity);
    }
  });
});

describe('RULES and docs/form-973/knowledge.md §5', () => {
  const doc = readFileSync(
    new URL('../../../../../../../docs/form-973/knowledge.md', import.meta.url),
    'utf8',
  );

  /** The rows of the "Rule IDs" table: ID, severity and part cells. */
  function docRows(): Map<string, { severity: string; part: string }> {
    const start = doc.indexOf('\n### Rule IDs');
    const end = doc.indexOf('\n## 6. ', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const rows = new Map<string, { severity: string; part: string }>();
    for (const line of doc.slice(start, end).split('\n')) {
      if (!line.startsWith('|')) {
        continue;
      }
      const cells = line.split('|').map(cell => cell.trim());
      const id = cells[1]?.replaceAll('`', '') ?? '';
      if (!id.startsWith('973.')) {
        continue;
      }
      expect(rows.has(id), `${id} is listed twice`).toBe(false);
      rows.set(id, { severity: cells[2] ?? '', part: cells[3] ?? '' });
    }
    return rows;
  }

  it('lists exactly the rules of RULES, with the same severity and part', () => {
    const rows = docRows();
    expect([...rows.keys()].toSorted()).toEqual([...ids].toSorted());
    for (const rule of RULES) {
      expect(rows.get(rule.id), rule.id).toEqual({
        severity: rule.severity,
        part: rule.part ?? '-',
      });
    }
  });

  it('has a RuleId type that covers the table', () => {
    const typed: RuleId[] = [...docRows().keys()] as RuleId[];
    expect(typed.length).toBe(RULES.length);
  });
});
