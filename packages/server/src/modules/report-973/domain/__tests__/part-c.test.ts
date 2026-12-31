import { describe, expect, it } from 'vitest';
import {
  activeAssetsOf,
  buildForm973,
  buildPartC,
  CHECKBOX_CHECKED,
  CHECKBOX_UNCHECKED,
  describeAssets,
  FORM_LAYOUT_2021_10,
  isAssetActiveIn,
  PART_C_KINDS,
  partCBoxCellId,
  productGroupKey,
  partCDescriptionCellId,
  type BenefitedAssetKind,
  type Form973Cell,
  type Form973Input,
  type PartCInput,
} from '../index.js';
import {
  benefitedAsset,
  partAInput,
  partCInput,
  partEInput,
  partFInput,
  PFE,
  PTE,
  SPTE,
} from './fixtures.js';

function build(overrides: Partial<PartCInput> = {}) {
  const result = buildPartC(partCInput(overrides));
  const cell = (id: string): Form973Cell => {
    const found = result.cells.find(candidate => candidate.id === id);
    if (!found) {
      throw new Error(`No cell ${id}`);
    }
    return found;
  };
  const ruleIds = result.issues.map(found => found.ruleId);
  return { ...result, cell, ruleIds };
}

describe('cell IDs and layout', () => {
  it('names the checkbox and the description of each box', () => {
    expect(PART_C_KINDS.map(partCBoxCellId)).toEqual([
      'C.f18.patent',
      'C.f18.software',
      'C.f18.plantBreedersRight',
      'C.f18.otherKnowhow',
    ]);
    expect(partCDescriptionCellId('PLANT_BREEDERS_RIGHT')).toBe(
      'C.f18.plantBreedersRight.description',
    );
  });

  it('has eight Part C cells in the layout with the footnote of field 18', () => {
    const layoutCells = FORM_LAYOUT_2021_10.cells.filter(cell => cell.part === 'C');
    expect(layoutCells).toHaveLength(8);
    expect(layoutCells.every(cell => cell.footnote === 18)).toBe(true);
    expect(layoutCells.filter(cell => cell.kind === 'checkbox')).toHaveLength(4);
    expect(layoutCells.filter(cell => cell.kind === 'text')).toHaveLength(4);
    expect(layoutCells.find(cell => cell.id === 'C.f18.software')?.label).toBe('תוכנת מחשב');
  });
});

describe('isAssetActiveIn / activeAssetsOf', () => {
  it('includes both end years, and an open asset stays active', () => {
    const closed = benefitedAsset({ fromYear: 2022, toYear: 2024 });
    expect([2021, 2022, 2024, 2025].map(year => isAssetActiveIn(closed, year))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    const open = benefitedAsset({ fromYear: 2022, toYear: null });
    expect(isAssetActiveIn(open, 2021)).toBe(false);
    expect(isAssetActiveIn(open, 2040)).toBe(true);
  });

  it('keeps the order given', () => {
    const assets = [
      benefitedAsset({ id: 'b', fromYear: 2023 }),
      benefitedAsset({ id: 'a', fromYear: 2020, toYear: 2021 }),
      benefitedAsset({ id: 'c', fromYear: 2022 }),
    ];
    expect(activeAssetsOf(assets, 2024).map(asset => asset.id)).toEqual(['b', 'c']);
  });
});

describe('productGroupKey', () => {
  it('trims and lowercases a label, and is null for none or blank', () => {
    expect(productGroupKey({ productGroup: '  Platform ' })).toBe('platform');
    expect(productGroupKey({ productGroup: '   ' })).toBeNull();
    expect(productGroupKey({ productGroup: null })).toBeNull();
  });
});

describe('describeAssets', () => {
  it('is null without assets', () => {
    expect(describeAssets([])).toBeNull();
  });

  it('lists ungrouped assets as separate entries', () => {
    expect(
      describeAssets([
        benefitedAsset({ id: 'a', description: 'מערכת א' }),
        benefitedAsset({ id: 'b', description: 'מערכת ב' }),
      ]),
    ).toBe('מערכת א; מערכת ב');
  });

  it('writes the assets of one product group as one entry, and a description once', () => {
    expect(
      describeAssets([
        benefitedAsset({ id: 'a', description: 'Engine', productGroup: 'Platform' }),
        benefitedAsset({ id: 'b', description: 'Engine', productGroup: 'Platform' }),
        benefitedAsset({ id: 'c', description: 'Dashboard', productGroup: 'Platform' }),
        benefitedAsset({ id: 'd', description: 'Standalone tool' }),
      ]),
    ).toBe('Platform: Engine, Dashboard; Standalone tool');
  });

  it('trims, and skips an asset with a blank description', () => {
    expect(
      describeAssets([
        benefitedAsset({ id: 'a', description: '  Engine  ', productGroup: '  Platform ' }),
        benefitedAsset({ id: 'b', description: '   ' }),
      ]),
    ).toBe('Platform: Engine');
  });
});

describe('buildPartC', () => {
  it('ticks the box of the active asset and writes its description', () => {
    const { cell, issues, applicable, activeAssets } = build();
    expect(applicable).toBe(true);
    expect(activeAssets.map(asset => asset.id)).toEqual(['asset-1']);
    expect(cell('C.f18.software')).toMatchObject({
      value: CHECKBOX_CHECKED,
      source: 'COMPUTED',
      computedValue: CHECKBOX_CHECKED,
    });
    expect(cell('C.f18.software.description').value).toBe('מערכת דוגמה לניהול מלאי');
    for (const id of ['patent', 'plantBreedersRight', 'otherKnowhow']) {
      expect(cell(`C.f18.${id}`).value).toBe(CHECKBOX_UNCHECKED);
      expect(cell(`C.f18.${id}.description`).value).toBeNull();
    }
    expect(issues).toEqual([]);
  });

  it('returns the eight cells in print order, a checkbox then its text per box', () => {
    const { cells } = build();
    expect(cells.map(found => found.id)).toEqual([
      'C.f18.patent',
      'C.f18.patent.description',
      'C.f18.software',
      'C.f18.software.description',
      'C.f18.plantBreedersRight',
      'C.f18.plantBreedersRight.description',
      'C.f18.otherKnowhow',
      'C.f18.otherKnowhow.description',
    ]);
  });

  it('fills a box for each kind of asset', () => {
    const kinds: BenefitedAssetKind[] = [...PART_C_KINDS];
    const { cell, ruleIds } = build({
      assets: kinds.map(kind =>
        benefitedAsset({ id: kind, kind, description: kind.toLowerCase(), productGroup: 'Suite' }),
      ),
    });
    for (const kind of kinds) {
      expect(cell(partCBoxCellId(kind)).value).toBe(CHECKBOX_CHECKED);
      expect(cell(partCDescriptionCellId(kind)).value).toBe(`Suite: ${kind.toLowerCase()}`);
    }
    // four assets, one product group: one asset as the form counts them
    expect(ruleIds).toEqual([]);
  });

  it('uses only the assets active in the tax year', () => {
    const { cell, activeAssets, ruleIds } = build({
      assets: [
        benefitedAsset({ id: 'old', kind: 'PATENT', fromYear: 2018, toYear: 2023 }),
        benefitedAsset({ id: 'future', kind: 'OTHER_KNOWHOW', fromYear: 2025 }),
        benefitedAsset({ id: 'now', kind: 'SOFTWARE', fromYear: 2024, toYear: 2024 }),
      ],
    });
    expect(activeAssets.map(asset => asset.id)).toEqual(['now']);
    expect(cell('C.f18.patent').value).toBe(CHECKBOX_UNCHECKED);
    expect(cell('C.f18.otherKnowhow').value).toBe(CHECKBOX_UNCHECKED);
    expect(cell('C.f18.software').value).toBe(CHECKBOX_CHECKED);
    expect(ruleIds).toEqual([]);
  });

  it('works for a special technological enterprise and for one that also holds a preferred regime', () => {
    expect(build({ regimes: [SPTE] }).applicable).toBe(true);
    const mixed = build({ regimes: [PFE, PTE] });
    expect(mixed.applicable).toBe(true);
    expect(mixed.cell('C.f18.software').value).toBe(CHECKBOX_CHECKED);
  });

  describe('a company without a technological regime', () => {
    it('is crossed out: no cells, no assets, no issue, even with assets and overrides', () => {
      for (const regimes of [[PFE], []]) {
        const result = buildPartC(
          partCInput({ regimes, overrides: { 'C.f18.software': CHECKBOX_UNCHECKED } }),
        );
        expect(result).toEqual({ applicable: false, cells: [], activeAssets: [], issues: [] });
      }
    });
  });

  describe('973.partC.noAsset', () => {
    it('warns for a technological enterprise with no asset at all', () => {
      const { issues, cell } = build({ assets: [] });
      expect(issues).toEqual([
        expect.objectContaining({
          ruleId: '973.partC.noAsset',
          severity: 'WARNING',
          part: 'C',
          path: 'C.assets',
        }),
      ]);
      expect(issues[0]?.message).toContain('2024');
      expect(cell('C.f18.software').value).toBe(CHECKBOX_UNCHECKED);
    });

    it('warns when the assets exist but none is active in the year', () => {
      const { ruleIds } = build({
        assets: [benefitedAsset({ fromYear: 2018, toYear: 2020 }), benefitedAsset({ fromYear: 2026 })],
      });
      expect(ruleIds).toEqual(['973.partC.noAsset']);
    });

    it('is not cleared by an override: the assets table is the source of Part D', () => {
      const { ruleIds, cell } = build({
        assets: [],
        overrides: { 'C.f18.software': CHECKBOX_CHECKED },
      });
      expect(ruleIds).toEqual(['973.partC.noAsset']);
      expect(cell('C.f18.software').source).toBe('OVERRIDE');
    });
  });

  describe('973.partC.multipleAssets', () => {
    it('warns for two active assets with no product group', () => {
      const { issues } = build({
        assets: [benefitedAsset({ id: 'a' }), benefitedAsset({ id: 'b', kind: 'PATENT' })],
      });
      expect(issues).toEqual([
        expect.objectContaining({
          ruleId: '973.partC.multipleAssets',
          severity: 'WARNING',
          part: 'C',
          path: 'C.assets',
        }),
      ]);
      expect(issues[0]?.message).toContain('2 benefited intangible assets');
    });

    it('does not warn for several assets under one product group', () => {
      const { ruleIds } = build({
        assets: [
          benefitedAsset({ id: 'a', productGroup: 'Platform' }),
          benefitedAsset({ id: 'b', productGroup: 'Platform', kind: 'PATENT' }),
          benefitedAsset({ id: 'c', productGroup: 'Platform', kind: 'OTHER_KNOWHOW' }),
        ],
      });
      expect(ruleIds).toEqual([]);
    });

    it.each([
      [
        'two product groups',
        [
          benefitedAsset({ id: 'a', productGroup: 'Platform' }),
          benefitedAsset({ id: 'b', productGroup: 'Tools' }),
        ],
      ],
      [
        'a grouped and an ungrouped asset',
        [benefitedAsset({ id: 'a', productGroup: 'Platform' }), benefitedAsset({ id: 'b' })],
      ],
    ])('warns for %s', (_name, assets) => {
      expect(build({ assets }).ruleIds).toEqual(['973.partC.multipleAssets']);
    });

    it('counts only the assets active in the year', () => {
      const { ruleIds } = build({
        assets: [benefitedAsset({ id: 'a' }), benefitedAsset({ id: 'old', toYear: 2023, fromYear: 2020 })],
      });
      expect(ruleIds).toEqual([]);
    });

    it('compares product groups trimmed and without regard to case', () => {
      const assets = [
        benefitedAsset({ id: 'a', productGroup: 'Platform', description: 'First' }),
        benefitedAsset({ id: 'b', productGroup: '  platform ', description: 'Second' }),
      ];
      const { ruleIds, cell } = build({ assets });
      expect(ruleIds).toEqual([]);
      // one entry, named as first written
      expect(cell('C.f18.software.description').value).toBe('Platform: First, Second');
    });

    it('treats a blank product group as none', () => {
      const { ruleIds } = build({
        assets: [
          benefitedAsset({ id: 'a', productGroup: '   ' }),
          benefitedAsset({ id: 'b', productGroup: '   ' }),
        ],
      });
      expect(ruleIds).toEqual(['973.partC.multipleAssets']);
    });
  });

  describe('973.partC.developmentNotStarted', () => {
    it('warns for an active asset whose development starts after the tax year', () => {
      const { ruleIds, issues } = build({
        assets: [benefitedAsset({ developmentStartDate: '2025-01-01' })],
      });
      expect(ruleIds).toEqual(['973.partC.developmentNotStarted']);
      expect(issues[0]?.path).toBe('C.assets');
    });

    it('does not warn for a start in the tax year, or for an asset not active in the year', () => {
      expect(
        build({ assets: [benefitedAsset({ developmentStartDate: '2024-12-31' })] }).ruleIds,
      ).toEqual([]);
      expect(
        build({
          assets: [
            benefitedAsset({ id: 'a' }),
            benefitedAsset({ id: 'later', fromYear: 2026, developmentStartDate: '2026-02-01' }),
          ],
        }).ruleIds,
      ).toEqual([]);
    });
  });

  describe('overrides', () => {
    it('replace a cell and keep the computed value', () => {
      const { cell } = build({
        overrides: {
          'C.f18.patent': CHECKBOX_CHECKED,
          'C.f18.software.description': 'תיאור אחר',
        },
      });
      expect(cell('C.f18.patent')).toMatchObject({
        value: CHECKBOX_CHECKED,
        source: 'OVERRIDE',
        computedValue: CHECKBOX_UNCHECKED,
      });
      expect(cell('C.f18.software.description')).toMatchObject({
        value: 'תיאור אחר',
        source: 'OVERRIDE',
        computedValue: 'מערכת דוגמה לניהול מלאי',
      });
      expect(cell('C.f18.software').source).toBe('COMPUTED');
    });
  });
});

describe('Part C in buildForm973', () => {
  function input(overrides: Partial<Form973Input> = {}): Form973Input {
    const { taxYear, area, ...partA } = partAInput();
    const { regimes, ...rest } = partA;
    void regimes;
    const { taxableIncomeAmount, specialTaxableIncomeAmount, statutoryRates } = partFInput();
    return {
      taxYear,
      regimes: [PTE],
      area,
      partA: rest,
      partE: partEInput().rows,
      partF: { taxableIncomeAmount, specialTaxableIncomeAmount, statutoryRates },
      partC: { assets: [benefitedAsset()] },
      declaration: { signerName: null, signerRole: null, signedOn: null },
      ...overrides,
    };
  }

  it('builds Part C and exposes the active assets', () => {
    const form = buildForm973(input());
    expect(form.parts.C.map(found => found.id)).toHaveLength(8);
    expect(form.parts.C.find(found => found.id === 'C.f18.software')?.value).toBe(CHECKBOX_CHECKED);
    expect(form.activeAssets.map(asset => asset.id)).toEqual(['asset-1']);
    expect(form.cells).toEqual(expect.arrayContaining(form.parts.C));
    expect(form.applicableParts.parts.C).toBe('AVAILABLE');
    expect(form.issues.map(found => found.ruleId)).not.toContain('973.partC.noAsset');
  });

  it('treats a missing partC as no assets', () => {
    const { partC, ...rest } = input();
    void partC;
    const form = buildForm973(rest);
    expect(form.issues.map(found => found.ruleId)).toContain('973.partC.noAsset');
    expect(form.activeAssets).toEqual([]);
  });

  it('has no Part C cells for a preferred enterprise, and raises nothing', () => {
    const form = buildForm973(input({ regimes: [PFE] }));
    expect(form.parts.C).toEqual([]);
    expect(form.activeAssets).toEqual([]);
    expect(form.applicableParts.parts.C).toBe('NOT_APPLICABLE');
    expect(form.issues.map(found => found.ruleId).filter(id => id.startsWith('973.partC.'))).toEqual(
      [],
    );
  });

  it('applies an override of a Part C cell through the layout check', () => {
    const form = buildForm973(
      input({ overrides: { 'C.f18.patent': 'true', 'C.f18.software.description': 'טקסט' } }),
    );
    expect(form.parts.C.find(found => found.id === 'C.f18.patent')).toMatchObject({
      value: CHECKBOX_CHECKED,
      source: 'OVERRIDE',
    });
    expect(form.parts.C.find(found => found.id === 'C.f18.software.description')?.value).toBe(
      'טקסט',
    );
    expect(form.issues.map(found => found.ruleId)).not.toContain('973.override.unknownCell');
  });

  it('reports an invalid override of a Part C checkbox and ignores it', () => {
    const form = buildForm973(input({ overrides: { 'C.f18.patent': 'maybe' } }));
    expect(form.issues.map(found => found.ruleId)).toContain('973.override.invalidValue');
    expect(form.parts.C.find(found => found.id === 'C.f18.patent')?.value).toBe(CHECKBOX_UNCHECKED);
  });

  it('puts the Part C issues after Part A and before Part E', () => {
    const form = buildForm973(
      input({
        area: { area: null },
        partC: { assets: [] },
        partE: partEInput({ 31: { baselineYear1: 0, baselineYear2: 0, taxYear: 5 } }).rows,
      }),
    );
    const ids = form.issues.map(found => found.ruleId);
    expect(ids.indexOf('973.partA.areaUnanswered')).toBeLessThan(
      ids.indexOf('973.partC.noAsset'),
    );
    expect(ids.indexOf('973.partC.noAsset')).toBeLessThan(ids.indexOf('973.partE.zeroBaseline'));
  });
});
