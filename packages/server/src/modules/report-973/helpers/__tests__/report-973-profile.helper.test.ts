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

  it.each([2016, 2101, 2022.5])('normalizePartDInputs refuses the acquisition year %s', year => {
    badUserInput(() =>
      normalizePartDInputs({
        knowledgeAcquisitions: [{ amount: 1, year, location: 'ISRAEL', qualifying: true }],
      }),
    );
  });

  describe('mergePartDProfiles', () => {
    const acquisition = (amount: number) => ({
      amount,
      year: 2022,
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

    it('takes the inputs block of the latest year up to the report year, as a whole', () => {
      const merged = mergePartDProfiles(rows, 2024);
      expect(merged.partDInputsYear).toBe(2023);
      // the 2021 setting is not carried into 2023's block: the block is replaced as a whole
      expect(merged.partDInputs).toEqual({ knowledgeAcquisitions: [acquisition(2)] });
      expect(mergePartDProfiles(rows, 2022).partDInputsYear).toBe(2021);
      expect(mergePartDProfiles(rows, 2020)).toEqual({
        partDInputs: {},
        partDInputsYear: null,
        rndClassificationOverrides: [],
      });
    });

    it('merges overrides per charge and tax category, the latest year winning, years after ignored', () => {
      const merged = mergePartDProfiles(rows, 2024);
      expect(merged.rndClassificationOverrides).toEqual([
        { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 22 },
        { chargeId: CATEGORY, taxCategoryId: CATEGORY, location: 'ABROAD' },
      ]);
      expect(mergePartDProfiles(rows, 2022).rndClassificationOverrides).toEqual([
        { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 21 },
      ]);
    });

    it('lets a block with an empty acquisition list stop the inheritance, and tolerates bad blocks', () => {
      const stopped = mergePartDProfiles(
        [...rows, { year: 2024, partDInputs: { knowledgeAcquisitions: [] }, rndClassificationOverrides: 'x' }],
        2024,
      );
      expect(stopped.partDInputs).toEqual({ knowledgeAcquisitions: [] });
      expect(stopped.partDInputsYear).toBe(2024);
      expect(stopped.rndClassificationOverrides).toHaveLength(2);
    });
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

  it('normalizeRndClassificationOverrides refuses bad ids, rows, duplicates and empty overrides', () => {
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
      normalizeRndClassificationOverrides([{ chargeId: CHARGE, taxCategoryId: CATEGORY }]),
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
    expect(partDInputsToGql({ unrelatedAbroadQualifying: false })).toEqual({
      unrelatedAbroadQualifying: false,
      knowledgeAcquisitions: [],
    });
    expect(
      rndClassificationOverridesToGql([{ chargeId: CHARGE, taxCategoryId: CATEGORY, row: 23 }]),
    ).toEqual([
      { chargeId: CHARGE, taxCategoryId: CATEGORY, row: 23, location: null, qualifying: null },
    ]);
  });
});
