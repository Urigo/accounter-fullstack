import { GraphQLError } from 'graphql';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Report973ProfileInput } from '../../../../__generated__/types.js';
import type { IGetReport973ProfilesByOwnerAndYearsResult } from '../../types.js';
import { REPORT_973_ROLES } from '../owner.helper.js';
import {
  assertReport973Year,
  cellOverridesToGql,
  emptyToNull,
  mapReport973ProfileRow,
  MAX_CELL_OVERRIDES,
  normalizeCellOverrides,
  normalizePartDInputs,
  normalizeRndClassificationOverrides,
  mergePartDProfiles,
  effectivePartDInputsToGql,
  effectiveRndClassificationOverridesToGql,
  partDInputsToGql,
  rndClassificationOverridesToGql,
  MAX_KNOWLEDGE_ACQUISITIONS,
  MAX_RND_CLASSIFICATION_OVERRIDES,
  normalizeReport973ProfileInput,
  translateReport973ProfileWriteError,
} from '../report-973-profile.helper.js';

function badUserInput(fn: () => unknown): GraphQLError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    return error as GraphQLError;
  }
  throw new Error('expected a BAD_USER_INPUT error');
}

const normalize = (input: Report973ProfileInput) => normalizeReport973ProfileInput(input);

describe('normalizeReport973ProfileInput', () => {
  it('keeps omitted blocks out of the patch and clears null blocks to {} / []', () => {
    expect(normalize({})).toEqual({});
    expect(
      normalize({
        groupFigures: null,
        partEBaseline: null,
        competitiveEnterprise: null,
        regulation10: null,
        declaration: null,
        partFInputs: null,
        cellOverrides: null,
      }),
    ).toEqual({
      groupFigures: {},
      partEBaseline: {},
      competitiveEnterprise: {},
      regulation10: {},
      declaration: {},
      partFInputs: {},
      cellOverrides: [],
    });
  });

  it('stores only the members that are set', () => {
    expect(
      normalize({
        groupFigures: { groupRevenueBillions: 12.5, groupEmployees: null, groupSalaries: 0 },
        partEBaseline: { israelEmployees: 40.5, groupSalaries: 3_000_000 },
        competitiveEnterprise: { indirect: true },
        regulation10: { applied: false },
        partFInputs: { productionAttribution: 100_000 },
      }),
    ).toEqual({
      groupFigures: { groupRevenueBillions: 12.5, groupSalaries: 0 },
      partEBaseline: { israelEmployees: 40.5, groupSalaries: 3_000_000 },
      competitiveEnterprise: { indirect: true },
      regulation10: { applied: false },
      partFInputs: { productionAttribution: 100_000 },
    });
  });

  it('trims the declaration and drops empty strings', () => {
    expect(
      normalize({
        declaration: { signerName: '  Dana Example ', signerRole: '   ', signedOn: '2025-03-31' },
      }),
    ).toEqual({ declaration: { signerName: 'Dana Example', signedOn: '2025-03-31' } });
  });

  it('rejects an impossible date and over-long text', () => {
    expect(badUserInput(() => normalize({ declaration: { signedOn: '2025-02-30' } })).message).toMatch(
      /declaration\.signedOn/,
    );
    expect(
      badUserInput(() => normalize({ declaration: { signerName: 'x'.repeat(201) } })).message,
    ).toMatch(/declaration\.signerName must be at most 200 characters/);
  });

  it('rejects negative, non-finite and absurd amounts, naming the path', () => {
    expect(
      badUserInput(() => normalize({ groupFigures: { groupEmployees: -1 } })).message,
    ).toMatch(/groupFigures\.groupEmployees/);
    expect(
      badUserInput(() => normalize({ partEBaseline: { israelSalaries: Number.NaN } })).message,
    ).toMatch(/partEBaseline\.israelSalaries/);
    expect(
      badUserInput(() => normalize({ partFInputs: { marketingAttribution: Infinity } })).message,
    ).toMatch(/partFInputs\.marketingAttribution/);
    expect(
      badUserInput(() => normalize({ groupFigures: { groupSalaries: 1e16 } })).message,
    ).toMatch(/groupFigures\.groupSalaries/);
  });
});

describe('Part F attribution inputs (rows 36 and 37)', () => {
  it('stores both amounts, a zero and fractions of a shekel as given', () => {
    expect(
      normalize({ partFInputs: { productionAttribution: 250_000.5, marketingAttribution: 0 } }),
    ).toEqual({ partFInputs: { productionAttribution: 250_000.5, marketingAttribution: 0 } });
  });

  it('stores one amount without the other', () => {
    expect(normalize({ partFInputs: { marketingAttribution: 80_000 } })).toEqual({
      partFInputs: { marketingAttribution: 80_000 },
    });
  });

  it('clears an amount that is null or omitted, and the block when both are', () => {
    expect(
      normalize({ partFInputs: { productionAttribution: null, marketingAttribution: 5 } }),
    ).toEqual({ partFInputs: { marketingAttribution: 5 } });
    expect(
      normalize({ partFInputs: { productionAttribution: null, marketingAttribution: null } }),
    ).toEqual({ partFInputs: {} });
    expect(normalize({ partFInputs: null })).toEqual({ partFInputs: {} });
  });

  it('rejects a negative amount and one above the sanity bound, naming the field', () => {
    expect(
      badUserInput(() => normalize({ partFInputs: { productionAttribution: -0.01 } })).message,
    ).toMatch(/partFInputs\.productionAttribution must be a number between 0 and/);
    expect(
      badUserInput(() => normalize({ partFInputs: { marketingAttribution: -1 } })).message,
    ).toMatch(/partFInputs\.marketingAttribution/);
    expect(
      badUserInput(() => normalize({ partFInputs: { productionAttribution: 1e15 + 1 } })).message,
    ).toMatch(/partFInputs\.productionAttribution/);
    expect(
      badUserInput(() => normalize({ partFInputs: { productionAttribution: Number.NaN } })).message,
    ).toMatch(/partFInputs\.productionAttribution/);
    expect(normalize({ partFInputs: { productionAttribution: 1e15 } })).toEqual({
      partFInputs: { productionAttribution: 1e15 },
    });
  });

  it('is per year: a profile row reads only its own amounts', () => {
    const row = (year: number, inputs: object) =>
      ({
        owner_id: 'owner',
        year,
        part_f_inputs: inputs,
      }) as unknown as IGetReport973ProfilesByOwnerAndYearsResult;
    expect(
      mapReport973ProfileRow(row(2023, { productionAttribution: 90_000 }), 'owner', 2023)
        .partFInputs,
    ).toEqual({ productionAttribution: 90_000 });
    // the year without a stored profile has none: nothing is inherited from 2023
    expect(mapReport973ProfileRow(null, 'owner', 2024).partFInputs).toEqual({});
    expect(emptyToNull(mapReport973ProfileRow(null, 'owner', 2024).partFInputs)).toBeNull();
  });
});

describe('normalizeCellOverrides', () => {
  it('trims ids, keeps the order and the value kinds', () => {
    expect(
      normalizeCellOverrides([
        { cellId: ' partE.31.change ', numberValue: -4.5 },
        { cellId: 'partA.assessmentOffice', textValue: '  Tel Aviv 5 ' },
        { cellId: 'partF.35.7_5', numberValue: 0 },
      ]),
    ).toEqual([
      { cellId: 'partE.31.change', value: -4.5 },
      { cellId: 'partA.assessmentOffice', value: 'Tel Aviv 5' },
      { cellId: 'partF.35.7_5', value: 0 },
    ]);
  });

  it('requires exactly one value per cell', () => {
    expect(badUserInput(() => normalizeCellOverrides([{ cellId: 'a' }])).message).toMatch(
      /Cell override 1: set exactly one of numberValue and textValue/,
    );
    expect(
      badUserInput(() => normalizeCellOverrides([{ cellId: 'a', numberValue: 1, textValue: 'x' }]))
        .message,
    ).toMatch(/exactly one/);
  });

  it('rejects an empty or repeated id, an empty text and a non-finite number', () => {
    expect(
      badUserInput(() => normalizeCellOverrides([{ cellId: '  ', numberValue: 1 }])).message,
    ).toMatch(/cell id is required/);
    expect(
      badUserInput(() =>
        normalizeCellOverrides([
          { cellId: 'a', numberValue: 1 },
          { cellId: ' a', numberValue: 2 },
        ]),
      ).message,
    ).toMatch(/Cell override 2: cell a appears more than once/);
    expect(
      badUserInput(() => normalizeCellOverrides([{ cellId: 'a', textValue: '  ' }])).message,
    ).toMatch(/cannot be empty/);
    expect(
      badUserInput(() => normalizeCellOverrides([{ cellId: 'a', numberValue: Infinity }])).message,
    ).toMatch(/number between -1000000000000000 and 1000000000000000/);
    expect(
      badUserInput(() => normalizeCellOverrides([{ cellId: 'x'.repeat(101), numberValue: 1 }]))
        .message,
    ).toMatch(/at most 100 characters/);
  });

  it('bounds a number override by magnitude and allows negatives', () => {
    expect(
      normalizeCellOverrides([
        { cellId: 'a', numberValue: -1e15 },
        { cellId: 'b', numberValue: 1e15 },
      ]),
    ).toEqual([
      { cellId: 'a', value: -1e15 },
      { cellId: 'b', value: 1e15 },
    ]);
    for (const numberValue of [1e15 + 1e9, -1e16, Number.NaN]) {
      expect(
        badUserInput(() => normalizeCellOverrides([{ cellId: 'a', numberValue }])).message,
      ).toMatch(/Cell override 1: the value of a must be a number between/);
    }
  });

  it('accepts up to the limit and rejects more', () => {
    const rows = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ cellId: `cell-${index}`, numberValue: index }));
    expect(normalizeCellOverrides(rows(MAX_CELL_OVERRIDES))).toHaveLength(MAX_CELL_OVERRIDES);
    expect(badUserInput(() => normalizeCellOverrides(rows(MAX_CELL_OVERRIDES + 1))).message).toMatch(
      /size limit of 200/,
    );
  });
});

describe('mapReport973ProfileRow', () => {
  const OWNER = '00000000-0000-4000-8000-000000000001';

  it('maps a missing row to empty blocks', () => {
    expect(mapReport973ProfileRow(null, OWNER, 2024)).toEqual({
      ownerId: OWNER,
      year: 2024,
      groupFigures: {},
      partEBaseline: {},
      competitiveEnterprise: {},
      regulation10: {},
      declaration: {},
      partFInputs: {},
      cellOverrides: [],
      partDInputs: {},
      rndClassificationOverrides: [],
      updatedAt: null,
    });
  });

  it('maps a stored row and tolerates malformed blocks', () => {
    const updatedAt = new Date('2025-01-02T03:04:05Z');
    const row = {
      owner_id: OWNER,
      year: 2023,
      group_figures: { groupRevenueBillions: 3 },
      part_e_baseline: [],
      competitive_enterprise: { indirect: true },
      regulation_10: null,
      declaration: { signerName: 'Dana Example' },
      part_f_inputs: {},
      cell_overrides: [{ cellId: 'a', value: 1 }],
      created_at: updatedAt,
      updated_at: updatedAt,
    } as unknown as IGetReport973ProfilesByOwnerAndYearsResult;
    expect(mapReport973ProfileRow(row, OWNER, 2023)).toEqual({
      ownerId: OWNER,
      year: 2023,
      groupFigures: { groupRevenueBillions: 3 },
      partEBaseline: {},
      competitiveEnterprise: { indirect: true },
      regulation10: {},
      declaration: { signerName: 'Dana Example' },
      partFInputs: {},
      cellOverrides: [{ cellId: 'a', value: 1 }],
      partDInputs: {},
      rndClassificationOverrides: [],
      updatedAt,
    });
  });
});

describe('GraphQL mapping', () => {
  it('emptyToNull turns an unset block into null', () => {
    expect(emptyToNull({})).toBeNull();
    expect(emptyToNull({ applied: false })).toEqual({ applied: false });
  });

  it('cellOverridesToGql splits numbers and texts and skips other shapes', () => {
    expect(
      cellOverridesToGql([
        { cellId: 'a', value: 2 },
        { cellId: 'b', value: 'text' },
        { cellId: 'c', value: null as unknown as number },
      ]),
    ).toEqual([
      { cellId: 'a', numberValue: 2, textValue: null },
      { cellId: 'b', numberValue: null, textValue: 'text' },
    ]);
  });
});

describe('translateReport973ProfileWriteError', () => {
  it('maps a CHECK violation and a missing privilege, and passes others through', () => {
    const check = translateReport973ProfileWriteError({ code: '23514' }, 'owner', 2024);
    expect((check as GraphQLError).extensions.code).toBe('BAD_USER_INPUT');
    const privilege = translateReport973ProfileWriteError({ code: '42501' }, 'owner', 2024);
    expect((privilege as GraphQLError).extensions.code).toBe('FORBIDDEN');
    const other = new Error('boom');
    expect(translateReport973ProfileWriteError(other, 'owner', 2024)).toBe(other);
  });
});

describe('assertReport973Year', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts 2017 up to the current tenant year', () => {
    vi.useFakeTimers({ now: new Date('2026-12-07T12:00:00Z') });
    expect(() => assertReport973Year(2017)).not.toThrow();
    expect(() => assertReport973Year(2026)).not.toThrow();
  });

  it('rejects earlier years, future years and non-integers', () => {
    vi.useFakeTimers({ now: new Date('2026-12-07T12:00:00Z') });
    for (const year of [2016, 2027, 2024.5, Number.NaN, 40_000]) {
      expect(badUserInput(() => assertReport973Year(year)).message).toMatch(
        /year must be a year between 2017 and 2026/,
      );
    }
  });
});

describe('REPORT_973_ROLES', () => {
  it('matches the typeDefs directive', () => {
    expect(REPORT_973_ROLES).toEqual(['business_owner', 'accountant']);
  });
});

describe('Part D profile blocks', () => {
  const CHARGE = '00000000-0000-4000-8000-0000000000c1';
  const CATEGORY = '00000000-0000-4000-8000-0000000000d1';

  it('normalizePartDInputs keeps the setting and the acquisitions, trimmed', () => {
    expect(
      normalizePartDInputs({
        unrelatedAbroadQualifying: false,
        knowledgeAcquisitions: [
          {
            description: '  Licence  ',
            amount: 1200,
            year: 2022,
            location: 'ABROAD',
            qualifying: false,
          },
        ],
      }),
    ).toEqual({
      unrelatedAbroadQualifying: false,
      knowledgeAcquisitions: [
        { description: 'Licence', amount: 1200, year: 2022, location: 'ABROAD', qualifying: false },
      ],
    });
    expect(normalizePartDInputs({})).toEqual({});
  });

  it('normalizePartDInputs refuses a negative amount and too many acquisitions', () => {
    badUserInput(() =>
      normalizePartDInputs({
        knowledgeAcquisitions: [{ amount: -1, year: 2022, location: 'ISRAEL', qualifying: true }],
      }),
    );
    badUserInput(() =>
      normalizePartDInputs({
        knowledgeAcquisitions: Array.from({ length: MAX_KNOWLEDGE_ACQUISITIONS + 1 }, () => ({
          amount: 1,
          year: 2022,
          location: 'ISRAEL' as const,
          qualifying: true,
        })),
      }),
    );
  });

  it.each([1958, 2101, 2022.5])('normalizePartDInputs refuses the acquisition year %s', year => {
    badUserInput(() =>
      normalizePartDInputs({
        knowledgeAcquisitions: [{ amount: 1, year, location: 'ISRAEL', qualifying: true }],
      }),
    );
  });

  it.each([1959, 2017, 2100])('normalizePartDInputs accepts the acquisition year %s', year => {
    expect(
      normalizePartDInputs({
        knowledgeAcquisitions: [{ amount: 1, year, location: 'ISRAEL', qualifying: true }],
      }).knowledgeAcquisitions,
    ).toHaveLength(1);
  });

  it('normalizePartDInputs stores an empty list, and leaves a member out when it is not given', () => {
    expect(normalizePartDInputs({ knowledgeAcquisitions: [] })).toEqual({ knowledgeAcquisitions: [] });
    expect(normalizePartDInputs({ unrelatedAbroadQualifying: false })).toEqual({
      unrelatedAbroadQualifying: false,
    });
    expect(normalizePartDInputs({ unrelatedAbroadQualifying: null, knowledgeAcquisitions: null })).toEqual({});
  });

  it('normalizePartDInputs keeps the R&D tools tax categories once each, and refuses a bad id or too many', () => {
    expect(
      normalizePartDInputs({
        toolsInIsraelTaxCategoryIds: [CATEGORY, ` ${CATEGORY.toUpperCase()} `, CHARGE],
      }),
    ).toEqual({ toolsInIsraelTaxCategoryIds: [CATEGORY, CHARGE] });
    expect(normalizePartDInputs({ toolsInIsraelTaxCategoryIds: [] })).toEqual({
      toolsInIsraelTaxCategoryIds: [],
    });
    expect(normalizePartDInputs({ toolsInIsraelTaxCategoryIds: null })).toEqual({});
    expect(() => normalizePartDInputs({ toolsInIsraelTaxCategoryIds: ['not-an-id'] })).toThrow(
      /must be a UUID/,
    );
    expect(() =>
      normalizePartDInputs({
        toolsInIsraelTaxCategoryIds: Array.from({ length: 51 }, () => CATEGORY),
      }),
    ).toThrow(/size limit of 50/);
  });

  describe('mergePartDProfiles', () => {
    const acquisition = (amount: number, year = 2022) => ({
      amount,
      year,
      location: 'ISRAEL' as const,
      qualifying: true,
    });
    const rows = [
      {
        year: 2023,
        partDInputs: { knowledgeAcquisitions: [acquisition(2)] },
        rndClassificationOverrides: [
          { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 22 },
          { chargeId: CATEGORY, taxCategoryId: CATEGORY, location: 'ABROAD' },
        ],
      },
      {
        year: 2021,
        partDInputs: { unrelatedAbroadQualifying: false, knowledgeAcquisitions: [acquisition(1)] },
        rndClassificationOverrides: [{ chargeId: CHARGE, taxCategoryId: CATEGORY, row: 21 }],
      },
      { year: 2025, partDInputs: {}, rndClassificationOverrides: [{ chargeId: 'later', taxCategoryId: 'x', row: 20 }] },
    ];

    it('takes each input member from the latest year up to the report year that stores it', () => {
      const merged = mergePartDProfiles(rows, 2024);
      // the 2023 block has no setting: the 2021 setting is inherited, the 2023 list replaces 2021's
      expect(merged.partDInputs).toEqual({
        unrelatedAbroadQualifying: false,
        knowledgeAcquisitions: [acquisition(2)],
      });
      expect(merged.unrelatedAbroadQualifyingYear).toBe(2021);
      expect(merged.knowledgeAcquisitionsYear).toBe(2023);
      expect(mergePartDProfiles(rows, 2022).knowledgeAcquisitionsYear).toBe(2021);
      expect(mergePartDProfiles(rows, 2020)).toEqual({
        partDInputs: {},
        unrelatedAbroadQualifyingYear: null,
        knowledgeAcquisitionsYear: null,
        toolsInIsraelTaxCategoryIdsYear: null,
        rndClassificationOverrides: [],
      });
    });

    it('inherits the R&D tools tax categories as a whole list, and an empty list stops it', () => {
      const toolRows = [
        { year: 2021, partDInputs: { toolsInIsraelTaxCategoryIds: [CATEGORY] }, rndClassificationOverrides: [] },
        { year: 2022, partDInputs: { unrelatedAbroadQualifying: true }, rndClassificationOverrides: [] },
        { year: 2024, partDInputs: { toolsInIsraelTaxCategoryIds: [] }, rndClassificationOverrides: [] },
      ];
      const inherited = mergePartDProfiles(toolRows, 2023);
      expect(inherited.partDInputs.toolsInIsraelTaxCategoryIds).toEqual([CATEGORY]);
      expect(inherited.toolsInIsraelTaxCategoryIdsYear).toBe(2021);
      const stopped = mergePartDProfiles(toolRows, 2025);
      expect(stopped.partDInputs.toolsInIsraelTaxCategoryIds).toEqual([]);
      expect(stopped.toolsInIsraelTaxCategoryIdsYear).toBe(2024);
    });

    it('keeps the earlier acquisitions when a later year saves only the setting', () => {
      const rows2021To2024 = [
        { year: 2021, partDInputs: { knowledgeAcquisitions: [acquisition(5, 2021)] }, rndClassificationOverrides: [] },
        { year: 2025, partDInputs: { unrelatedAbroadQualifying: false }, rndClassificationOverrides: [] },
      ];
      const merged = mergePartDProfiles(rows2021To2024, 2025);
      expect(merged.partDInputs).toEqual({
        unrelatedAbroadQualifying: false,
        knowledgeAcquisitions: [acquisition(5, 2021)],
      });
      expect(merged.unrelatedAbroadQualifyingYear).toBe(2025);
      expect(merged.knowledgeAcquisitionsYear).toBe(2021);
    });

    it('inherits when the key is missing, whether the block is {} or has other members only', () => {
      const merged = mergePartDProfiles(
        [
          { year: 2022, partDInputs: { knowledgeAcquisitions: [acquisition(3)] }, rndClassificationOverrides: [] },
          { year: 2023, partDInputs: {}, rndClassificationOverrides: [] },
          { year: 2024, partDInputs: { unrelatedAbroadQualifying: true }, rndClassificationOverrides: [] },
        ],
        2024,
      );
      expect(merged.partDInputs.knowledgeAcquisitions).toEqual([acquisition(3)]);
      expect(merged.knowledgeAcquisitionsYear).toBe(2022);
    });

    it('merges overrides per charge and tax category, the latest year winning, years after ignored', () => {
      const merged = mergePartDProfiles(rows, 2024);
      expect(merged.rndClassificationOverrides).toEqual([
        { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 22, year: 2023 },
        { chargeId: CATEGORY, taxCategoryId: CATEGORY, location: 'ABROAD', year: 2023 },
      ]);
      expect(mergePartDProfiles(rows, 2022).rndClassificationOverrides).toEqual([
        { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 21, year: 2021 },
      ]);
    });

    it('replaces an earlier entry of a key as a whole, a reset entry included', () => {
      const merged = mergePartDProfiles(
        [
          {
            year: 2022,
            partDInputs: {},
            rndClassificationOverrides: [
              { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 22, qualifying: false },
              { chargeId: CATEGORY, taxCategoryId: CATEGORY, row: 21 },
            ],
          },
          {
            year: 2024,
            partDInputs: {},
            rndClassificationOverrides: [
              // sets only the location: the 2022 row and qualifying are not kept
              { chargeId: CHARGE, taxCategoryId: CATEGORY, location: 'ABROAD' },
              // sets nothing: back to the computed values from 2024 on
              { chargeId: CATEGORY, taxCategoryId: CATEGORY },
            ],
          },
        ],
        2024,
      );
      expect(merged.rndClassificationOverrides).toEqual([
        { chargeId: CHARGE, taxCategoryId: CATEGORY, location: 'ABROAD', year: 2024 },
        { chargeId: CATEGORY, taxCategoryId: CATEGORY, year: 2024 },
      ]);
    });

    it('lets a stored empty acquisition list stop the inheritance, and tolerates bad blocks', () => {
      const stopped = mergePartDProfiles(
        [...rows, { year: 2024, partDInputs: { knowledgeAcquisitions: [] }, rndClassificationOverrides: 'x' }],
        2024,
      );
      expect(stopped.partDInputs).toEqual({
        unrelatedAbroadQualifying: false,
        knowledgeAcquisitions: [],
      });
      expect(stopped.knowledgeAcquisitionsYear).toBe(2024);
      expect(stopped.rndClassificationOverrides).toHaveLength(2);
    });
  });

  it('normalizeRndClassificationOverrides accepts an entry that sets nothing, as a reset', () => {
    expect(
      normalizeRndClassificationOverrides([{ chargeId: CHARGE, taxCategoryId: CATEGORY }]),
    ).toEqual([{ chargeId: CHARGE, taxCategoryId: CATEGORY }]);
  });

  it('normalizeRndClassificationOverrides keeps valid keys in order', () => {
    expect(
      normalizeRndClassificationOverrides([
        { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 22, qualifying: false },
        { chargeId: CATEGORY, taxCategoryId: CATEGORY, location: 'ABROAD' },
      ]),
    ).toEqual([
      { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 22, qualifying: false },
      { chargeId: CATEGORY, taxCategoryId: CATEGORY, location: 'ABROAD' },
    ]);
  });

  it('normalizeRndClassificationOverrides refuses bad ids, rows and duplicates', () => {
    badUserInput(() =>
      normalizeRndClassificationOverrides([{ chargeId: 'x', taxCategoryId: CATEGORY, row: 21 }]),
    );
    badUserInput(() =>
      normalizeRndClassificationOverrides([{ chargeId: CHARGE, taxCategoryId: CATEGORY, row: 25 }]),
    );
    badUserInput(() =>
      normalizeRndClassificationOverrides([
        { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 21 },
        { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 22 },
      ]),
    );
    badUserInput(() =>
      normalizeRndClassificationOverrides(
        Array.from({ length: MAX_RND_CLASSIFICATION_OVERRIDES + 1 }, (_, index) => ({
          chargeId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
          taxCategoryId: CATEGORY,
          row: 20,
        })),
      ),
    );
  });

  it('maps the stored blocks to GraphQL, with null for what is unset', () => {
    expect(partDInputsToGql({})).toBeNull();
    // not stored: null (inherits); stored empty: [] (none from this year on)
    expect(partDInputsToGql({ unrelatedAbroadQualifying: false })).toEqual({
      unrelatedAbroadQualifying: false,
      knowledgeAcquisitions: null,
      toolsInIsraelTaxCategoryIds: null,
    });
    expect(partDInputsToGql({ knowledgeAcquisitions: [] })).toEqual({
      unrelatedAbroadQualifying: null,
      knowledgeAcquisitions: [],
      toolsInIsraelTaxCategoryIds: null,
    });
    expect(partDInputsToGql({ toolsInIsraelTaxCategoryIds: [] })).toEqual({
      unrelatedAbroadQualifying: null,
      knowledgeAcquisitions: null,
      toolsInIsraelTaxCategoryIds: [],
    });
    expect(
      rndClassificationOverridesToGql([{ chargeId: CHARGE, taxCategoryId: CATEGORY, row: 23 }]),
    ).toEqual([
      { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 23, location: null, qualifying: null },
    ]);
    expect(rndClassificationOverridesToGql([{ chargeId: CHARGE, taxCategoryId: CATEGORY }])).toEqual([
      { chargeId: CHARGE, taxCategoryId: CATEGORY, row: null, location: null, qualifying: null },
    ]);
  });

  it('maps the inputs in force with the years they come from', () => {
    const acquisition = { amount: 4, year: 2021, location: 'ABROAD' as const, qualifying: false };
    expect(
      effectivePartDInputsToGql(
        mergePartDProfiles(
          [
            { year: 2022, partDInputs: { knowledgeAcquisitions: [acquisition] }, rndClassificationOverrides: [] },
            {
              year: 2023,
              partDInputs: { unrelatedAbroadQualifying: false, toolsInIsraelTaxCategoryIds: [CATEGORY] },
              rndClassificationOverrides: [],
            },
          ],
          2024,
        ),
      ),
    ).toEqual({
      unrelatedAbroadQualifying: false,
      unrelatedAbroadQualifyingYear: 2023,
      knowledgeAcquisitions: [{ ...acquisition, description: null }],
      knowledgeAcquisitionsYear: 2022,
      toolsInIsraelTaxCategoryIds: [CATEGORY],
      toolsInIsraelTaxCategoryIdsYear: 2023,
    });
    expect(effectivePartDInputsToGql(mergePartDProfiles([], 2024))).toEqual({
      unrelatedAbroadQualifying: null,
      unrelatedAbroadQualifyingYear: null,
      knowledgeAcquisitions: [],
      knowledgeAcquisitionsYear: null,
      toolsInIsraelTaxCategoryIds: [],
      toolsInIsraelTaxCategoryIdsYear: null,
    });
  });

  it('maps the overrides in force with the year of each, absent members null', () => {
    expect(
      effectiveRndClassificationOverridesToGql(
        mergePartDProfiles(
          [
            {
              year: 2021,
              partDInputs: {},
              rndClassificationOverrides: [
                { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 21, qualifying: false },
                { chargeId: CATEGORY, taxCategoryId: CATEGORY, location: 'ABROAD' },
              ],
            },
            {
              year: 2023,
              partDInputs: {},
              rndClassificationOverrides: [{ chargeId: CHARGE, taxCategoryId: CATEGORY, row: 23 }],
            },
            {
              year: 2026,
              partDInputs: {},
              rndClassificationOverrides: [{ chargeId: CATEGORY, taxCategoryId: CATEGORY, row: 20 }],
            },
          ],
          2024,
        ),
      ),
    ).toEqual([
      // 2023 replaces 2021's entry as a whole: the earlier qualifying member is gone
      { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 23, location: null, qualifying: null, year: 2023 },
      { chargeId: CATEGORY, taxCategoryId: CATEGORY, row: null, location: 'ABROAD', qualifying: null, year: 2021 },
    ]);
    expect(effectiveRndClassificationOverridesToGql(mergePartDProfiles([], 2024))).toEqual([]);
  });
});
