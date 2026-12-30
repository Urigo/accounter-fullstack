import { Opcn1214UnsupportedYearError } from '../../src/errors.js';
import { getLayout, supportedTaxYears } from '../../src/layout/registry.js';

describe('layout registry', () => {
  it('supports the tax years 2024 and 2025', () => {
    expect(supportedTaxYears()).toEqual([2024, 2025]);
  });

  it('returns the layout of the requested year', () => {
    expect(getLayout(2024).taxYear).toBe(2024);
    expect(getLayout(2025).taxYear).toBe(2025);
  });

  it('gives each year the form 6111 turnover threshold its form prints at 834', () => {
    for (const year of supportedTaxYears()) {
      const layout = getLayout(year);
      const declaration = layout.records['1000'].fields.find(
        field => field.key === 'declarations.form6111Obligation',
      );
      const printed = /מעל\s+([\d,]+)\s*₪/.exec(declaration?.nameHe ?? '');
      expect(printed, `${year}: the name of 834`).not.toBeNull();
      expect(layout.form6111TurnoverThreshold, `${year}`).toBe(
        Number(printed![1]!.replaceAll(',', '')),
      );
    }
    expect(getLayout(2024).form6111TurnoverThreshold).toBe(256_410);
    expect(getLayout(2025).form6111TurnoverThreshold).toBe(256_410);
  });

  it('gives 2025 its own layout: what the 2025 specification changed (SPEC §14)', () => {
    const main2024 = getLayout(2024).records['1000'];
    const main2025 = getLayout(2025).records['1000'];
    const field = (def: typeof main2024, position: number) =>
      def.fields.find(candidate => candidate.position === position);
    expect(field(main2024, 1032)).toMatchObject({ kind: 'flag', required: 'no' });
    expect(field(main2025, 1032)).toMatchObject({ kind: 'yesNo', required: 'yes' });
    expect(field(main2024, 1103)).toMatchObject({ kind: 'filler', length: 1082 });
    expect(field(main2025, 1103)).toMatchObject({
      key: 'declarations.undistributedProfitsSection6Applies',
      kind: 'yesNo',
      required: 'no',
      length: 1,
    });
    expect(field(main2025, 1104)).toMatchObject({ kind: 'filler', length: 1081 });
    const codes2024 = new Set(main2024.codes.map(code => code.code));
    const added = main2025.codes.filter(code => !codes2024.has(code.code));
    expect(added.map(code => code.code)).toEqual([
      '073',
      '166',
      '167',
      '169',
      '170',
      '171',
      '173',
      '175',
    ]);
    expect(added.every(code => code.kind === 'amount' && code.zeroAllowed)).toBe(true);
    expect(main2025.codes).toHaveLength(main2024.codes.length + added.length);
    // Every other record has the same fields and codes in both years, spec pages aside.
    const shape = (taxYear: number) =>
      Object.values(getLayout(taxYear).records)
        .filter(record => record.type !== '1000')
        .map(record => ({
          ...record,
          fields: record.fields.map(({ specPage: _page, ...rest }) => rest),
          codes: record.codes.map(({ specPage: _page, ...rest }) => rest),
        }));
    expect(shape(2025)).toEqual(shape(2024));
    expect(getLayout(2025).countries).toEqual(getLayout(2024).countries);
  });

  it.each([2023, 2026])('throws Opcn1214UnsupportedYearError for %i', taxYear => {
    let thrown: unknown;
    try {
      getLayout(taxYear);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Opcn1214UnsupportedYearError);
    const error = thrown as Opcn1214UnsupportedYearError;
    expect(error.taxYear).toBe(taxYear);
    expect(error.message).toContain(String(taxYear));
    expect(error.issues).toHaveLength(1);
    expect(error.issues[0]).toMatchObject({
      ruleId: 'struct.taxYear.unsupported',
      severity: 'error',
      path: 'taxYear',
      value: taxYear,
      expected: 'one of 2024, 2025',
    });
  });

  it.each(supportedTaxYears().map(taxYear => [taxYear]))(
    'returns a deeply frozen layout for %i',
    taxYear => {
      const layout = getLayout(taxYear);
      expect(Object.isFrozen(layout)).toBe(true);
      expect(Object.isFrozen(layout.records)).toBe(true);
      expect(Object.isFrozen(layout.limits)).toBe(true);
      for (const record of Object.values(layout.records)) {
        expect(Object.isFrozen(record)).toBe(true);
        expect(Object.isFrozen(record.fields)).toBe(true);
        expect(Object.isFrozen(record.codes)).toBe(true);
        if (record.section) {
          expect(Object.isFrozen(record.section)).toBe(true);
        }
        for (const def of [...record.fields, ...record.codes]) {
          expect(Object.isFrozen(def)).toBe(true);
          if (def.values) {
            expect(Object.isFrozen(def.values)).toBe(true);
            expect(def.values.every(value => Object.isFrozen(value))).toBe(true);
          }
        }
      }
    },
  );

  it('returns a frozen list of supported years', () => {
    expect(Object.isFrozen(supportedTaxYears())).toBe(true);
  });
});

describe('2024 layout: shopcn findings of FIX-2 (SPEC §15 A-29, A-31)', () => {
  const records = getLayout(2024).records;
  const field = (record: '1010' | '1030', key: string) =>
    records[record].fields.find(def => def.key === key);

  it.each([
    ['1010', 139],
    ['1030', 138],
  ] as const)('%s company name is hebrewText', (record, position) => {
    expect(field(record, 'companyName')).toMatchObject({ position, kind: 'hebrewText' });
  });

  it('3077 code 092 is an enum whose only value is 1', () => {
    expect(records['3077'].codes.find(def => def.code === '092')).toMatchObject({
      kind: 'enum',
      values: [{ value: 1 }],
    });
  });

  it('1000@225 (withholding file) stays an id9', () => {
    expect(
      records['1000'].fields.find(def => def.key === 'company.withholdingFileNumber'),
    ).toMatchObject({ position: 225, kind: 'id9' });
  });
});
