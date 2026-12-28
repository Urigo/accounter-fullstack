import { describe, expect, it } from 'vitest';
import { balanceSide, splitReportBySign } from '../dynamic-report-sign-split.helper.js';
import type { DynamicReportNodeType } from '../dynamic-report.helper.js';

type Rule = { side: 'debit' | 'credit'; branchId: string | number };

const branch = (id: string | number, parent: string | number, oppositeSide?: Rule) =>
  ({
    id,
    parent,
    text: `Branch ${id}`,
    droppable: true,
    data: { nodeType: 'synthetic-branch', isOpen: true, ...(oppositeSide ? { oppositeSide } : {}) },
  }) satisfies DynamicReportNodeType;

const leaf = (id: string, parent: string | number) =>
  ({
    id,
    parent,
    text: id,
    droppable: false,
    data: { nodeType: 'financial-entity', isOpen: false },
  }) satisfies DynamicReportNodeType;

/** Debit-positive balances by account */
const balances = (values: Record<string, number>) => (id: string) => values[id];

const placement = (nodes: readonly { id: string | number; parent: string | number }[]) =>
  Object.fromEntries(nodes.filter(n => typeof n.id === 'string' && !n.id.startsWith('b')).map(n => [n.id, String(n.parent)]));

describe('balanceSide', () => {
  it('reads a debit-positive balance, and calls rounding residue no side', () => {
    expect(balanceSide(10)).toBe('debit');
    expect(balanceSide(-10)).toBe('credit');
    expect(balanceSide(0.004)).toBeNull();
    expect(balanceSide(undefined)).toBeNull();
  });
});

describe('splitReportBySign', () => {
  it('returns the template itself when no branch has a rule', () => {
    const template = [branch('b-suppliers', 'report'), leaf('s1', 'b-suppliers')];
    expect(splitReportBySign(template, balances({ s1: 50 }))).toBe(template);
  });

  it("moves the accounts on the rule's side to the rule's branch, after the other nodes", () => {
    const template = [
      branch('b-advances', 'report'),
      branch('b-suppliers', 'report', { side: 'debit', branchId: 'b-advances' }),
      leaf('owed', 'b-suppliers'),
      leaf('paid-ahead', 'b-suppliers'),
      leaf('zero', 'b-suppliers'),
    ];
    const shown = splitReportBySign(template, balances({ owed: -500, 'paid-ahead': 120, zero: 0 }));
    expect(placement(shown)).toEqual({ owed: 'b-suppliers', 'paid-ahead': 'b-advances', zero: 'b-suppliers' });
    expect(shown.at(-1)).toMatchObject({
      id: 'paid-ahead',
      shownFrom: { branchId: 'b-suppliers', branchText: 'Branch b-suppliers', side: 'debit' },
    });
  });

  it('applies the rule of the nearest ancestor, and moves an account once', () => {
    const template = [
      branch('b-advances', 'report', { side: 'credit', branchId: 'b-suppliers' }),
      branch('b-suppliers', 'report', { side: 'debit', branchId: 'b-advances' }),
      branch('b-abroad', 'b-suppliers'),
      leaf('abroad-ahead', 'b-abroad'),
      leaf('advance-owed', 'b-advances'),
    ];
    const shown = splitReportBySign(
      template,
      balances({ 'abroad-ahead': 30, 'advance-owed': -20 }),
    );
    expect(placement(shown)).toEqual({ 'abroad-ahead': 'b-advances', 'advance-owed': 'b-suppliers' });
  });

  it('moves nothing for a rule whose branch is missing, a leaf, or the branch itself', () => {
    const template = [
      branch('b-missing', 'report', { side: 'debit', branchId: 'nowhere' }),
      leaf('m', 'b-missing'),
      branch('b-to-leaf', 'report', { side: 'debit', branchId: 'm' }),
      leaf('l', 'b-to-leaf'),
      branch('b-self', 'report', { side: 'debit', branchId: 'b-self' }),
      leaf('s', 'b-self'),
    ];
    expect(splitReportBySign(template, balances({ m: 5, l: 5, s: 5 }))).toBe(template);
  });

  it('compares numeric ids of older templates as text', () => {
    const template = [
      branch(1, 0),
      branch(2, 0, { side: 'debit', branchId: '1' }),
      leaf('x', 2),
    ];
    const shown = splitReportBySign(template, balances({ x: 9 }));
    expect(shown.find(node => node.id === 'x')?.parent).toBe(1);
  });

  it('survives a cycle in a malformed template', () => {
    const template = [branch('b1', 'b2'), branch('b2', 'b1'), leaf('x', 'b1')];
    expect(splitReportBySign(template, balances({ x: 1 }))).toBe(template);
  });
});
