import { describe, expect, it } from 'vitest';
import { subsidiariesOfTaxCode } from '../netsuite-lists.helper.js';

describe('subsidiariesOfTaxCode', () => {
  const subsidiary = (id: string, parentId: string | null, countryCode: string | null) =>
    [id, { id, parentId, countryCode }] as const;
  // the parent of 10 is a company that the role may not see
  const visible = new Map([
    subsidiary('10', '1', 'IL'),
    subsidiary('11', '10', 'IL'),
    subsidiary('12', '11', 'IL'),
    subsidiary('20', '10', 'GB'),
  ]);
  const taxCode = {
    countryCode: 'IL',
    includesChildren: false,
    isForSales: false,
    subsidiaryIds: ['10'],
  };

  it('is for the companies it lists', () => {
    expect(subsidiariesOfTaxCode(taxCode, visible)).toEqual(['10']);
    // a company can also be registered for VAT in another country
    expect(subsidiariesOfTaxCode({ ...taxCode, subsidiaryIds: ['11', '20'] }, visible)).toEqual([
      '11',
      '20',
    ]);
  });

  it('is for those below them too when it says so, in its own country', () => {
    const inherited = { ...taxCode, includesChildren: true };
    expect(subsidiariesOfTaxCode(inherited, visible)).toEqual(['10', '11', '12']);
    expect(subsidiariesOfTaxCode({ ...inherited, subsidiaryIds: ['11'] }, visible)).toEqual([
      '11',
      '12',
    ]);
  });

  it('may be for a company whose parents are hidden, if one of its own is hidden as well', () => {
    const ofParent = { ...taxCode, includesChildren: true, subsidiaryIds: ['1'] };
    expect(subsidiariesOfTaxCode(ofParent, visible)).toEqual(['10', '11', '12']);
    expect(subsidiariesOfTaxCode({ ...ofParent, includesChildren: false }, visible)).toEqual([]);
  });

  it('is for its whole country when NetSuite names no company', () => {
    const unknown = { ...taxCode, subsidiaryIds: [] };
    expect(subsidiariesOfTaxCode(unknown, visible)).toEqual(['10', '11', '12']);
    expect(subsidiariesOfTaxCode({ ...unknown, countryCode: null }, visible)).toHaveLength(4);
  });

  it('is for nobody who buys when it is a code of sales', () => {
    expect(subsidiariesOfTaxCode({ ...taxCode, isForSales: true }, visible)).toEqual([]);
  });
});
