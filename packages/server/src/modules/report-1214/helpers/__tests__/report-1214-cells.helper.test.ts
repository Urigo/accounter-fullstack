import { describe, expect, it } from 'vitest';
import type { Report1214ProfileProto, ShareholderProto } from '../../types.js';
import { report1214Cells } from '../report-1214-cells.helper.js';
import {
  assembleReport1214Input,
  type AssembleReport1214InputParams,
} from '../report-1214-input.helper.js';
import { mapReport1214ProfileRow } from '../report-1214-profile.helper.js';

const OWNER = '00000000-0000-4000-8000-000000000001';
const YEAR = 2024;

const business = {
  vat_number: '514000009',
  hebrew_name: 'חברה לדוגמה בע"מ',
  address_hebrew: 'רחוב הרצל 1',
  phone_number: '03-1234567',
  email: 'office@example.com',
} as AssembleReport1214InputParams['business'];

const shareholder: ShareholderProto = {
  id: '00000000-0000-4000-8000-000000000002',
  ownerId: OWNER,
  year: YEAR,
  businessId: null,
  idNumber: '123456782',
  fullName: 'ישראל ישראלי',
  isControllingShareholder: true,
  dividendRightsPercent: 100,
  votingRightsPercent: null,
  otherRightsPercent: null,
  isMaterialShareholder: null,
  salaryMonths1To9: 0,
  salaryMonths10To12: null,
  otherPayments: null,
  sortOrder: 0,
};

function cellsOf(typed: Partial<Report1214ProfileProto>, shareholders: ShareholderProto[] = []) {
  const params: AssembleReport1214InputParams = {
    year: YEAR,
    business,
    adminBusiness: null,
    profile: { ...mapReport1214ProfileRow(null, OWNER, YEAR), ...typed },
    shareholders,
  };
  const cells = report1214Cells(params, assembleReport1214Input(params));
  return Object.fromEntries(cells.map(({ cellId, ...rest }) => [cellId, rest]));
}

describe('report1214Cells', () => {
  it('gives a cell nobody typed in the value Accounter fills in', () => {
    const cells = cellsOf({});
    expect(cells['company.phone']).toEqual({
      value: '03-1234567',
      computed: '03-1234567',
      typed: false,
    });
    expect(cells['amounts["072"]']).toEqual({ value: '0', computed: '0', typed: false });
  });

  it('leaves out a declaration nobody answered', () => {
    expect(cellsOf({})).not.toHaveProperty('declarations.hasTaxPlanningAction');
    expect(
      cellsOf({ declarations: { hasTaxPlanningAction: false } })[
        'declarations.hasTaxPlanningAction'
      ],
    ).toEqual({ value: 'false', computed: null, typed: true });
  });

  it('keeps what is computed next to a typed value, equal to it or not', () => {
    const cells = cellsOf({
      company: { email: 'office@example.com', phone: { prefix: '054', number: '7654321' } },
      amountOverrides: { '072': 12, '263': 1 },
    });
    expect(cells['company.email']).toEqual({
      value: 'office@example.com',
      computed: 'office@example.com',
      typed: true,
    });
    expect(cells['company.phone']).toEqual({
      value: '054-7654321',
      computed: '03-1234567',
      typed: true,
    });
    expect(cells['amounts["072"]']).toEqual({ value: '12', computed: '0', typed: true });
  });

  it('computes nothing for a shareholder but the salary', () => {
    const cells = cellsOf({}, [shareholder]);
    expect(cells['shareholders[123456782].fullName']).toEqual({
      value: 'ישראל ישראלי',
      computed: null,
      typed: true,
    });
    expect(cells['shareholders[123456782].salaryMonths1To9']).toEqual({
      value: '0',
      computed: null,
      typed: true,
    });
    expect(cells).not.toHaveProperty('shareholders[123456782].id');
    expect(cells).not.toHaveProperty('shareholders[123456782].salaryMonths10To12');
  });

  it('names the cells of a shareholder alike after another one is removed or moved', () => {
    const [first, second] = ['ראשון', 'שני'].map(fullName => ({
      ...shareholder,
      idNumber: '999999964',
      fullName,
    }));
    const namesOf = (rows: ShareholderProto[]) =>
      Object.entries(cellsOf({}, rows))
        .filter(([cellId]) => cellId.endsWith('.fullName'))
        .map(([cellId, { value }]) => [cellId, value]);
    const all = namesOf([shareholder, first, second]);
    expect(all).toEqual([
      ['shareholders[123456782].fullName', 'ישראל ישראלי'],
      ['shareholders[999999964 ראשון].fullName', 'ראשון'],
      ['shareholders[999999964 שני].fullName', 'שני'],
    ]);
    expect(namesOf([second, shareholder])).toEqual([all[2], all[0]]);
    expect(namesOf([first, first]).map(([cellId]) => cellId)).toEqual([
      'shareholders[999999964 ראשון].fullName',
      'shareholders[999999964 ראשון 2].fullName',
    ]);
  });
});
