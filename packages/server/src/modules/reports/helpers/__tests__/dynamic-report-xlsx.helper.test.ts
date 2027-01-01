import { describe, expect, it } from 'vitest';
import { dynamicReportSheets, type DynamicReportXlsxInput } from '../dynamic-report-xlsx.helper.js';
import type { DynamicReportNodeType } from '../dynamic-report.helper.js';
import { writeAndRead } from './read-workbook.js';

const heading = (id: string, parent: string | number, text: string): DynamicReportNodeType => ({
  id,
  parent,
  text,
  droppable: true,
  data: { nodeType: 'synthetic-branch', isOpen: true },
});

const account = (id: string, parent: string): DynamicReportNodeType => ({
  id,
  parent,
  text: `${id} when it was saved`,
  droppable: false,
  data: { nodeType: 'financial-entity', isOpen: false },
});

const INPUT: DynamicReportXlsxInput = {
  currency: 'ILS',
  template: [
    heading('assets', 'report', 'Assets'),
    heading('cash', 'assets', 'Cash'),
    account('bank', 'cash'),
    account('empty', 'cash'),
    account('client', 'assets'),
    // an older template, whose top nodes have the parent 0
    heading('equity', 0, 'Equity'),
    account('shares', 'equity'),
  ],
  // credit minus debit, as the ledger sums them
  balances: [
    { id: 'bank', balance: -800 },
    { id: 'client', balance: -300 },
    { id: 'empty', balance: 0.001 },
    { id: 'shares', balance: 1000 },
    { id: 'deferred-tax', balance: 60 },
    { id: 'reserve', balance: 40 },
    { id: 'closed', balance: 0 },
  ],
  entities: [
    { id: 'bank', name: 'Bank', sort_code: 100, irs_code: 7110 },
    { id: 'client', name: 'Client', sort_code: 120, irs_code: null },
    { id: 'empty', name: 'Empty', sort_code: 100, irs_code: null },
    { id: 'shares', name: 'Shares', sort_code: null, irs_code: null },
    { id: 'deferred-tax', name: 'Deferred tax', sort_code: 150, irs_code: null },
    { id: 'reserve', name: 'Reserve', sort_code: 130, irs_code: null },
    { id: 'closed', name: 'Closed', sort_code: 130, irs_code: null },
  ],
  sortCodes: [
    { key: 100, name: 'Banks', default_irs_code: 7100 },
    { key: 120, name: 'Clients', default_irs_code: 7200 },
  ],
};

describe('dynamicReportSheets', () => {
  it('lists the accounts under each heading, with the totals of the headings', async () => {
    const { Report } = await writeAndRead(dynamicReportSheets(INPUT));
    expect(
      Report.map(row => [row['Report line'], row['Name'], row['Account ID'], row['Amount (ILS)']]),
    ).toEqual([
      ['Assets', 'Assets', null, 1100],
      ['Assets > Cash', 'Cash', null, 800],
      ['Assets > Cash', 'Bank', 'bank', 800],
      ['Assets', 'Client', 'client', 300],
      ['Equity', 'Equity', null, -1000],
      ['Equity', 'Shares', 'shares', -1000],
    ]);
  });

  it("uses the account's own 6111 code, or else its sort code's", async () => {
    const { Report } = await writeAndRead(dynamicReportSheets(INPUT));
    const codes = new Map(Report.map(row => [row['Account ID'], row['IRS code (6111)']]));
    expect(codes.get('bank')).toBe(7110);
    expect(codes.get('client')).toBe(7200);
    expect(codes.get('shares')).toBeNull();
  });

  it('lists the accounts with a balance that the report leaves out, and their total', async () => {
    const { 'Not in the report': rows } = await writeAndRead(dynamicReportSheets(INPUT));
    expect(rows.map(row => [row['Name'], row['Account ID'], row['Amount (ILS)']])).toEqual([
      ['Reserve', 'reserve', -40],
      ['Deferred tax', 'deferred-tax', -60],
      ['Total', null, -100],
    ]);
  });

  it('shows the accounts a branch sends to the other side where the report shows them', async () => {
    const suppliers: DynamicReportNodeType = {
      ...heading('suppliers', 'liabilities', 'Suppliers'),
      data: {
        nodeType: 'synthetic-branch',
        isOpen: true,
        oppositeSide: { side: 'debit', branchId: 'advances' },
      },
    };
    const { Report } = await writeAndRead(
      dynamicReportSheets({
        ...INPUT,
        template: [
          heading('assets', 'report', 'Assets'),
          heading('advances', 'assets', 'Advances to suppliers'),
          heading('liabilities', 'report', 'Liabilities'),
          suppliers,
          account('owed', 'suppliers'),
          account('paid-ahead', 'suppliers'),
        ],
        balances: [
          { id: 'owed', balance: 500 },
          { id: 'paid-ahead', balance: -120 },
        ],
        entities: [
          { id: 'owed', name: 'Owed', sort_code: null, irs_code: null },
          { id: 'paid-ahead', name: 'Paid ahead', sort_code: null, irs_code: null },
        ],
      }),
    );
    expect(
      Report.map(row => [
        row['Report line'],
        row['Name'],
        row['Amount (ILS)'],
        row['Placed in the template under'],
      ]),
    ).toEqual([
      ['Assets', 'Assets', 120, null],
      ['Assets > Advances to suppliers', 'Advances to suppliers', 120, null],
      ['Assets > Advances to suppliers', 'Paid ahead', 120, 'Suppliers (debit balance shown here)'],
      ['Liabilities', 'Liabilities', -500, null],
      ['Liabilities > Suppliers', 'Suppliers', -500, null],
      ['Liabilities > Suppliers', 'Owed', -500, null],
    ]);
  });

  it('says so when the report leaves nothing out', async () => {
    const { 'Not in the report': rows } = await writeAndRead(
      dynamicReportSheets({ ...INPUT, balances: INPUT.balances.slice(0, 4) }),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      Name: 'Every account with a balance is in the report',
      'Amount (ILS)': 0,
    });
  });
});
