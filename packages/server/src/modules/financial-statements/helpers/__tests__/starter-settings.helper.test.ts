import { describe, expect, it } from 'vitest';
import { validateStatementsSettings, type StatementItemRow } from '../settings.helper.js';
import { starterStatementsSettings } from '../starter-settings.helper.js';

const items = (rows: ReturnType<typeof starterStatementsSettings>['statements']['balanceSheet']) =>
  rows.filter((row): row is StatementItemRow => row.kind === 'item');

describe('starterStatementsSettings', () => {
  it('is valid', () => {
    expect(validateStatementsSettings(starterStatementsSettings()).errors).toEqual([]);
  });

  it('has no links, no texts and no reviewed note', () => {
    const settings = starterStatementsSettings();
    const allItems = [
      ...items(settings.statements.balanceSheet),
      ...items(settings.statements.profitAndLoss),
    ];
    expect(allItems.flatMap(item => item.nodeIds)).toEqual([]);
    expect(allItems.flatMap(item => (item.noteRows ?? []).flatMap(row => row.nodeIds))).toEqual([]);
    expect(settings.retainedEarnings?.dividendNodeIds).toEqual([]);
    expect(settings.templates).toEqual({ balanceSheet: null, profitAndLoss: null });
    expect(settings.notes.every(note => !note.reviewed)).toBe(true);
    const blocks = settings.notes.flatMap(note => note.blocks);
    expect(blocks.flatMap(block => (block.type === 'text' ? [block.body] : []))).toEqual([
      '',
      '',
      '',
    ]);
    expect(blocks.flatMap(block => (block.type === 'table' ? block.rows : []))).toEqual([]);
    expect(settings.priorOverrides).toEqual({});
  });

  it('gives every item with note rows a note that breaks it down, under its label', () => {
    const settings = starterStatementsSettings();
    const withNoteRows = [
      ...items(settings.statements.balanceSheet),
      ...items(settings.statements.profitAndLoss),
    ].filter(item => item.noteRows?.length);
    expect(withNoteRows.map(item => item.key)).toEqual([
      'debtors',
      'creditors',
      'researchAndDevelopment',
      'generalAndAdministrative',
    ]);
    for (const item of withNoteRows) {
      const note = settings.notes.find(candidate => candidate.key === item.noteKey);
      expect(note?.title).toBe(item.label);
      expect(note?.blocks).toEqual([{ type: 'breakdown', itemKey: item.key }]);
    }
  });

  it('orders the notes: general, policies, the breakdowns, share capital, income tax', () => {
    const settings = starterStatementsSettings();
    expect(settings.notes.map(note => note.key)).toEqual([
      'general',
      'accountingPolicies',
      'debtors',
      'creditors',
      'researchAndDevelopment',
      'generalAndAdministrative',
      'shareCapital',
      'incomeTax',
    ]);
    const noteKeys = (rows: typeof settings.statements.balanceSheet) =>
      items(rows).flatMap(item => (item.noteKey ? [[item.key, item.noteKey]] : []));
    expect(noteKeys(settings.statements.balanceSheet)).toEqual([
      ['debtors', 'debtors'],
      ['creditors', 'creditors'],
      ['shareCapital', 'shareCapital'],
    ]);
    expect(noteKeys(settings.statements.profitAndLoss)).toEqual([
      ['researchAndDevelopment', 'researchAndDevelopment'],
      ['generalAndAdministrative', 'generalAndAdministrative'],
      ['incomeTax', 'incomeTax'],
    ]);
  });

  it('moves suppliers that were paid ahead to the advances row of the debtors', () => {
    const { balanceSheet } = starterStatementsSettings().statements;
    const suppliers = items(balanceSheet).find(item => item.key === 'suppliers');
    const debtors = items(balanceSheet).find(item => item.key === 'debtors');
    expect(suppliers?.splitBySignTo).toBe('debtors.supplierAdvances');
    expect(debtors?.noteRows?.map(row => row.key)).toContain('debtors.supplierAdvances');
  });

  it('ties the retained earnings movement to the balance sheet item and the result of the year', () => {
    const settings = starterStatementsSettings();
    expect(settings.retainedEarnings).toMatchObject({
      balanceSheetKey: 'retainedEarnings',
      profitKey: 'netProfit',
    });
    expect(settings.statements.profitAndLoss.at(-1)).toMatchObject({
      kind: 'total',
      key: 'netProfit',
      label: 'רווח לתקופה',
      labelWhenNegative: 'הפסד לתקופה',
    });
  });

  it('returns a copy of its own on every call', () => {
    const first = starterStatementsSettings();
    first.statements.balanceSheet.length = 0;
    first.notes.length = 0;
    expect(starterStatementsSettings().statements.balanceSheet.length).toBeGreaterThan(0);
    expect(starterStatementsSettings().notes).toHaveLength(8);
  });
});
