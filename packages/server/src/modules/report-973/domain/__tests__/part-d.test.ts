import { describe, expect, it } from 'vitest';
import {
  buildPartD,
  FORM_LAYOUT_2021_10,
  PART_D_CROSSED_CELLS,
  PART_D_RATIO_CELL,
  partDCellId,
  type PartDInput,
} from '../index.js';
import { benefitedAsset, counterparty, partDInput, PFE, PTE, rndLine, SPTE } from './fixtures.js';

function build(overrides: Partial<PartDInput> = {}) {
  const result = buildPartD(partDInput(overrides));
  const value = (id: string) => result.cells.find(cell => cell.id === id)?.value ?? null;
  const ruleIds = result.issues.map(found => found.ruleId);
  // row 26's total: the qualifying and non-qualifying total columns
  const rd26 =
    result.cells.some(cell => cell.id === 'D.r26.totalQualifying' && cell.value !== null)
      ? Number(value('D.r26.totalQualifying')) + Number(value('D.r26.totalNonQualifying'))
      : null;
  return { ...result, value, ruleIds, rd26 };
}

describe('layout', () => {
  it('has the six-column grid of rows 20 to 24 and 26, the three qualifying cells of row 25 and the ratio', () => {
    const cells = FORM_LAYOUT_2021_10.cells.filter(cell => cell.part === 'D');
    expect(cells).toHaveLength(30 + 3 + 6 + 1);
    expect(cells.filter(cell => cell.footnote === 25).map(cell => cell.id)).toEqual([
      'D.r25.israelQualifying',
      'D.r25.abroadQualifying',
      'D.r25.totalQualifying',
    ]);
    expect(cells.filter(cell => cell.footnote === 26)).toHaveLength(6);
    expect(cells.filter(cell => cell.footnote === 27).map(cell => cell.id)).toEqual([
      PART_D_RATIO_CELL,
    ]);
    expect(PART_D_CROSSED_CELLS.every(id => !cells.some(cell => cell.id === id))).toBe(true);
    expect(partDCellId(22, 'abroadQualifying')).toBe('D.r22.abroadQualifying');
    expect(PART_D_CROSSED_CELLS).toEqual([
      'D.r25.israelNonQualifying',
      'D.r25.abroadNonQualifying',
      'D.r25.totalNonQualifying',
      'D.r27.israel',
      'D.r27.abroad',
    ]);
  });
});

describe('applicability', () => {
  it('crosses out the part for a preferred enterprise: no cells, no issues, overrides ignored', () => {
    const result = build({ regimes: [PFE], overrides: { 'D.r20.israelQualifying': 5 } });
    expect(result.applicable).toBe(false);
    expect(result.cells).toEqual([]);
    expect(result.issues).toEqual([]);
    expect(result.nexusRatio).toBeNull();
    expect(result.classification).toEqual([]);
  });

  it.each([[PTE], [SPTE]])('applies to a technological enterprise', family => {
    expect(build({ regimes: [family] }).applicable).toBe(true);
  });
});

describe('default classification', () => {
  it('puts direct R&D in row 20, Israel, qualifying', () => {
    const result = build();
    expect(result.value('D.r20.israelQualifying')).toBe(1000);
    expect(result.value('D.r20.totalQualifying')).toBe(1000);
    expect(result.value('D.r25.totalQualifying')).toBe(1000);
    expect(result.rd26).toBe(1000);
    expect(result.nexusRatio).toBe(1);
    expect(result.value(PART_D_RATIO_CELL)).toBe(100);
    expect(result.classification).toEqual([
      expect.objectContaining({ row: 20, location: 'ISRAEL', qualifying: true, source: 'DEFAULT' }),
    ]);
    expect(result.issues).toEqual([]);
  });

  it('treats sort code 924 as an unrelated Israeli subcontractor (row 23) by default', () => {
    const result = build({ lines: [rndLine({ sortCode: 924, amount: 500 })] });
    expect(result.value('D.r23.israelQualifying')).toBe(500);
    expect(result.value('D.r20.israelQualifying')).toBe(0);
    expect(result.classification[0]).toMatchObject({ row: 23, source: 'DEFAULT', qualifying: true });
  });

  it('uses the counterparty role, source BUSINESS', () => {
    const result = build({
      lines: [rndLine({ counterpartyId: 'b1', amount: 700 })],
      counterparties: [counterparty({ id: 'b1', rndRole: 'KNOWLEDGE_ACQUISITION' })],
    });
    expect(result.value('D.r21.israelNonQualifying')).toBe(700);
    expect(result.value('D.r25.totalQualifying')).toBe(0);
    expect(result.rd26).toBe(700);
    expect(result.classification[0]).toMatchObject({
      row: 21,
      qualifying: false,
      source: 'BUSINESS',
      counterpartyId: 'b1',
    });
    // 1.3 × 0 / 700
    expect(result.nexusRatio).toBe(0);
  });

  it('splits subcontractors into related (row 22) and unrelated (row 23) by the relation', () => {
    const result = build({
      lines: [
        rndLine({ chargeId: 'c-rel', counterpartyId: 'rel', amount: 200 }),
        rndLine({ chargeId: 'c-unrel', counterpartyId: 'unrel', amount: 300 }),
      ],
      counterparties: [
        counterparty({ id: 'rel', rndRole: 'SUBCONTRACTOR', relation: 'SISTER_COMPANY' }),
        counterparty({ id: 'unrel', rndRole: 'SUBCONTRACTOR' }),
      ],
    });
    expect(result.value('D.r22.israelQualifying')).toBe(200);
    expect(result.value('D.r23.israelQualifying')).toBe(300);
  });

  it('takes a line from a counterparty outside Israel as an unrelated subcontractor abroad', () => {
    const result = build({
      lines: [rndLine({ counterpartyId: 'b1', amount: 400 })],
      counterparties: [counterparty({ id: 'b1', country: 'USA' })],
    });
    expect(result.value('D.r20.israelQualifying')).toBe(0);
    expect(result.value('D.r23.abroadQualifying')).toBe(400);
    expect(result.classification[0]).toMatchObject({
      row: 23,
      location: 'ABROAD',
      source: 'BUSINESS',
    });
  });

  describe('a line on the foreign development tax category', () => {
    const foreign = (over: Parameters<typeof build>[0] = {}) =>
      build({
        foreignDevelopmentTaxCategoryId: 'tc-development',
        lines: [
          rndLine({ chargeId: 'c1', counterpartyId: 'b1', amount: 400 }),
          rndLine({ chargeId: 'c2', counterpartyId: 'b2', amount: 100, taxCategoryId: 'tc-local' }),
        ],
        counterparties: [
          counterparty({ id: 'b1', country: 'ISR' }),
          counterparty({ id: 'b2', country: 'ISR' }),
        ],
        ...over,
      });

    it('is an unrelated subcontractor abroad even when the country says Israel', () => {
      const result = foreign();
      expect(result.value('D.r23.abroadQualifying')).toBe(400);
      expect(result.value('D.r20.israelQualifying')).toBe(100);
      expect(result.classification.find(entry => entry.row === 23)).toMatchObject({
        location: 'ABROAD',
        source: 'BUSINESS',
      });
    });

    it('is abroad when the counterparty has no country or is unknown', () => {
      const result = foreign({
        counterparties: [counterparty({ id: 'b1', country: null })],
      });
      expect(result.value('D.r23.abroadQualifying')).toBe(400);
    });

    it('is related, and so not qualifying, when the counterparty has a relation', () => {
      const result = foreign({
        counterparties: [counterparty({ id: 'b1', country: 'ISR', relation: 'SISTER_COMPANY' })],
      });
      expect(result.value('D.r22.abroadNonQualifying')).toBe(400);
    });

    it('says in an INFO issue that the category decided the place, and only then', () => {
      const found = foreign().issues.find(issue => issue.ruleId === '973.partD.foreignCategoryAbroad');
      expect(found?.severity).toBe('INFO');
      expect(found?.message).toContain('400');
      // the country already says abroad: the category decided nothing
      expect(
        foreign({ counterparties: [counterparty({ id: 'b1', country: 'USA' })] }).ruleIds,
      ).not.toContain('973.partD.foreignCategoryAbroad');
      expect(build().ruleIds).not.toContain('973.partD.foreignCategoryAbroad');
    });

    it('follows the country when the counterparty has an explicit role', () => {
      const result = foreign({
        counterparties: [counterparty({ id: 'b1', country: 'ISR', rndRole: 'DIRECT' })],
      });
      expect(result.value('D.r20.israelQualifying')).toBe(500);
      expect(result.ruleIds).not.toContain('973.partD.foreignCategoryAbroad');
    });

    it('yields to an override of the place', () => {
      const result = foreign({
        classificationOverrides: [
          { chargeId: 'c1', taxCategoryId: 'tc-development', location: 'ISRAEL' },
        ],
        lines: [
          rndLine({ chargeId: 'c1', taxCategoryId: 'tc-development', counterpartyId: 'b1', amount: 400 }),
        ],
      });
      expect(result.value('D.r23.israelQualifying')).toBe(400);
      expect(result.ruleIds).not.toContain('973.partD.foreignCategoryAbroad');
    });
  });

  describe('a line on a tax category of R&D tools used in Israel', () => {
    const tools = (over: Parameters<typeof build>[0] = {}) =>
      build({
        toolsInIsraelTaxCategoryIds: ['tc-tools'],
        lines: [
          rndLine({ chargeId: 'c1', taxCategoryId: 'tc-tools', counterpartyId: 'b1', amount: 400 }),
          // the same vendor on another category keeps the default: a subcontractor abroad
          rndLine({ chargeId: 'c2', taxCategoryId: 'tc-other', counterpartyId: 'b1', amount: 70 }),
        ],
        counterparties: [counterparty({ id: 'b1', country: 'USA' })],
        ...over,
      });

    it('is the own R&D of the enterprise in Israel (row 20), although the vendor is abroad', () => {
      const result = tools();
      expect(result.value('D.r20.israelQualifying')).toBe(400);
      expect(result.value('D.r23.abroadQualifying')).toBe(70);
      expect(result.classification.find(row => row.taxCategoryId === 'tc-tools')).toMatchObject({
        row: 20,
        location: 'ISRAEL',
        qualifying: true,
        source: 'PROFILE',
      });
      const found = result.issues.find(issue => issue.ruleId === '973.partD.toolsInIsrael');
      expect(found?.message).toContain('R&D of 400 ');
      // nothing about it was decided by the unrelated-abroad setting
      expect(
        result.issues.find(issue => issue.ruleId === '973.partD.unrelatedAbroadAssumed')?.message,
      ).toContain('(70)');
    });

    it('is not a subcontractor under sort code 924 or on the foreign development category', () => {
      const result = tools({
        foreignDevelopmentTaxCategoryId: 'tc-tools',
        lines: [
          rndLine({ taxCategoryId: 'tc-tools', counterpartyId: 'b1', sortCode: 924, amount: 400 }),
        ],
        counterparties: [counterparty({ id: 'b1', country: 'ISR' })],
      });
      expect(result.value('D.r20.israelQualifying')).toBe(400);
      expect(result.ruleIds).toContain('973.partD.toolsInIsrael');
      expect(result.ruleIds).not.toContain('973.partD.foreignCategoryAbroad');
    });

    it('changes nothing, and says nothing, for a local vendor that is direct anyway', () => {
      const result = tools({ counterparties: [counterparty({ id: 'b1', country: 'ISR' })] });
      expect(result.value('D.r20.israelQualifying')).toBe(470);
      expect(result.classification.every(row => row.source === 'DEFAULT')).toBe(true);
      expect(result.ruleIds).not.toContain('973.partD.toolsInIsrael');
    });

    it('leaves a vendor with an explicit R&D role to its role and country', () => {
      const result = tools({
        counterparties: [counterparty({ id: 'b1', country: 'USA', rndRole: 'SUBCONTRACTOR' })],
      });
      expect(result.value('D.r20.israelQualifying')).toBe(0);
      expect(result.value('D.r23.abroadQualifying')).toBe(470);
      expect(result.ruleIds).not.toContain('973.partD.toolsInIsrael');
    });

    it('gives way to a classification override of the charge (tools used abroad)', () => {
      const result = tools({
        classificationOverrides: [{ chargeId: 'c1', taxCategoryId: 'tc-tools', location: 'ABROAD' }],
      });
      expect(result.value('D.r20.israelQualifying')).toBe(0);
      expect(result.value('D.r20.abroadQualifying')).toBe(400);
      expect(result.classification.find(row => row.taxCategoryId === 'tc-tools')).toMatchObject({
        row: 20,
        location: 'ABROAD',
        source: 'OVERRIDE',
      });
      expect(result.ruleIds).not.toContain('973.partD.toolsInIsrael');
    });

    it('leaves a related party to its relation: never the own R&D of the enterprise', () => {
      const abroad = tools({
        counterparties: [counterparty({ id: 'b1', country: 'USA', relation: 'PARENT' })],
      });
      expect(abroad.value('D.r20.israelQualifying')).toBe(0);
      expect(abroad.value('D.r22.abroadNonQualifying')).toBe(470);
      expect(abroad.ruleIds).not.toContain('973.partD.toolsInIsrael');
      const local924 = tools({
        lines: [
          rndLine({ taxCategoryId: 'tc-tools', counterpartyId: 'b1', sortCode: 924, amount: 400 }),
        ],
        counterparties: [counterparty({ id: 'b1', country: 'ISR', relation: 'SISTER_COMPANY' })],
      });
      expect(local924.value('D.r22.israelQualifying')).toBe(400);
      expect(local924.value('D.r20.israelQualifying')).toBe(0);
    });

    it('never takes a salary line: a worker abroad stays row 20 abroad', () => {
      const result = tools({
        lines: [
          rndLine({ taxCategoryId: 'tc-tools', counterpartyId: 'b1', sortCode: 930, amount: 400 }),
        ],
      });
      expect(result.value('D.r20.abroadQualifying')).toBe(400);
      expect(result.value('D.r20.israelQualifying')).toBe(0);
      expect(result.ruleIds).not.toContain('973.partD.toolsInIsrael');
      // a category with salaries only can hold no tools
      expect(result.ruleIds).toContain('973.partD.unmatchedToolsCategory');
    });

    it('keeps the place of the country when an override moves the charge to another row', () => {
      const result = tools({
        classificationOverrides: [{ chargeId: 'c1', taxCategoryId: 'tc-tools', row: 23 }],
      });
      expect(result.value('D.r23.abroadQualifying')).toBe(470);
      expect(result.value('D.r23.israelQualifying')).toBe(0);
      expect(result.ruleIds).not.toContain('973.partD.toolsInIsrael');
      // an override that restates row 20 changes nothing
      const row20 = tools({
        classificationOverrides: [{ chargeId: 'c1', taxCategoryId: 'tc-tools', row: 20 }],
      });
      expect(row20.value('D.r20.israelQualifying')).toBe(400);
    });

    it('warns when the list overrules a subcontractor category, naming it', () => {
      const result = tools({
        lines: [
          rndLine({
            taxCategoryId: 'tc-tools',
            taxCategoryName: 'Dev subcontractors',
            counterpartyId: 'b1',
            sortCode: 924,
            amount: 400,
          }),
        ],
      });
      const found = result.issues.find(
        issue => issue.ruleId === '973.partD.toolsSubcontractorCategory',
      );
      expect(found?.message).toContain('R&D of 400 ');
      expect(found?.message).toContain('(Dev subcontractors)');
      expect(tools().ruleIds).not.toContain('973.partD.toolsSubcontractorCategory');
    });

    it('reports a listed category with no line, and says nothing of a moved amount of 0', () => {
      const result = tools({ toolsInIsraelTaxCategoryIds: ['tc-tools', 'tc-typo'] });
      const found = result.issues.find(issue => issue.ruleId === '973.partD.unmatchedToolsCategory');
      expect(found?.message).toContain('(1 in all, the first: tc-typo)');
      const refunded = tools({
        lines: [
          rndLine({ chargeId: 'c1', taxCategoryId: 'tc-tools', counterpartyId: 'b1', amount: 400 }),
          rndLine({ chargeId: 'c2', taxCategoryId: 'tc-tools', counterpartyId: 'b1', amount: -400 }),
          rndLine({ chargeId: 'c3', amount: 100 }),
        ],
      });
      expect(refunded.ruleIds).not.toContain('973.partD.toolsInIsrael');
    });

    it('applies the list to the lines of every year the report counts', () => {
      const result = tools({
        lines: [
          rndLine({ taxCategoryId: 'tc-tools', counterpartyId: 'b1', date: '2021-05-01', amount: 300 }),
          rndLine({ taxCategoryId: 'tc-tools', counterpartyId: 'b1', date: '2023-05-01', amount: 100 }),
        ],
      });
      expect(result.value('D.r20.israelQualifying')).toBe(400);
    });

    it('raises the nexus ratio that a non-qualifying setting for R&D abroad lowered', () => {
      const lines = [
        rndLine({ chargeId: 'c1', taxCategoryId: 'tc-tools', counterpartyId: 'b1', amount: 600 }),
        rndLine({ chargeId: 'c3', amount: 400 }),
      ];
      expect(
        tools({ lines, unrelatedAbroadQualifying: false, toolsInIsraelTaxCategoryIds: [] })
          .nexusRatio,
      ).toBeCloseTo(0.52);
      expect(tools({ lines, unrelatedAbroadQualifying: false }).nexusRatio).toBe(1);
    });
  });

  it('follows the country of an explicit DIRECT role (the own branch abroad)', () => {
    const result = build({
      lines: [rndLine({ counterpartyId: 'branch', amount: 300 })],
      counterparties: [counterparty({ id: 'branch', rndRole: 'DIRECT', country: 'DEU' })],
    });
    expect(result.value('D.r20.abroadQualifying')).toBe(300);
    expect(result.classification[0]).toMatchObject({ row: 20, location: 'ABROAD', source: 'BUSINESS' });
  });

  it('warns when default-direct R&D is paid to a business with a relation to the owner', () => {
    const result = build({
      lines: [rndLine({ counterpartyId: 'b1', amount: 300 })],
      counterparties: [counterparty({ id: 'b1', name: 'Sister Ltd', relation: 'SISTER_COMPANY' })],
    });
    const found = result.issues.find(issue => issue.ruleId === '973.partD.directRelated');
    expect(found?.severity).toBe('WARNING');
    expect(found?.message).toContain('300');
    expect(found?.message).toContain('Sister Ltd');
    expect(build().ruleIds).not.toContain('973.partD.directRelated');
  });

  it('does not second-guess an explicit R&D role with a relation', () => {
    const result = build({
      lines: [rndLine({ counterpartyId: 'b1', amount: 300 })],
      counterparties: [
        counterparty({ id: 'b1', name: 'Sister Ltd', rndRole: 'DIRECT', relation: 'SISTER_COMPANY' }),
      ],
    });
    expect(result.value('D.r20.israelQualifying')).toBe(300);
    expect(result.ruleIds).not.toContain('973.partD.directRelated');
  });

  it('keeps a salary line direct for a worker abroad (row 20 abroad)', () => {
    const result = build({
      lines: [
        rndLine({ chargeId: 'c1', sortCode: 930, counterpartyId: 'worker', amount: 200 }),
        rndLine({ chargeId: 'c2', sortCode: 931, counterpartyId: 'worker', amount: 50 }),
        rndLine({ chargeId: 'c3', sortCode: 920, counterpartyId: 'worker', amount: 10 }),
      ],
      counterparties: [counterparty({ id: 'worker', country: 'DEU' })],
    });
    expect(result.value('D.r20.abroadQualifying')).toBe(250);
    // a non-salary line of the same foreign counterparty is a subcontractor
    expect(result.value('D.r23.abroadQualifying')).toBe(10);
  });

  it('takes a counterparty with no country, or a missing one, as Israel', () => {
    const result = build({
      lines: [
        rndLine({ sortCode: 924, counterpartyId: 'b1', amount: 100 }),
        rndLine({ chargeId: 'c2', sortCode: 924, counterpartyId: 'unknown', amount: 50 }),
      ],
      counterparties: [counterparty({ id: 'b1' })],
    });
    expect(result.value('D.r23.israelQualifying')).toBe(150);
    expect(result.value('D.r23.abroadQualifying')).toBe(0);
  });
});

describe('qualifying rules', () => {
  const abroad = (relation: 'PARENT' | null) =>
    build({
      lines: [rndLine({ sortCode: 924, counterpartyId: 'b1', amount: 800 })],
      counterparties: [counterparty({ id: 'b1', country: 'USA', relation })],
    });

  it('related abroad is non-qualifying (row 22)', () => {
    const result = abroad('PARENT');
    expect(result.value('D.r22.abroadNonQualifying')).toBe(800);
    expect(result.value('D.r22.abroadQualifying')).toBe(0);
    expect(result.value('D.r26.abroadNonQualifying')).toBe(800);
    expect(result.value('D.r25.abroadQualifying')).toBe(0);
    expect(result.ruleIds).not.toContain('973.partD.unrelatedAbroadAssumed');
  });

  it('unrelated abroad is qualifying by default, with an INFO naming the amount', () => {
    const result = abroad(null);
    expect(result.value('D.r23.abroadQualifying')).toBe(800);
    const info = result.issues.find(found => found.ruleId === '973.partD.unrelatedAbroadAssumed');
    expect(info?.severity).toBe('INFO');
    expect(info?.message).toContain('800');
    expect(info?.message).toContain('qualifying');
  });

  it('unrelated abroad follows the profile setting when it is false', () => {
    const result = build({
      unrelatedAbroadQualifying: false,
      lines: [rndLine({ sortCode: 924, counterpartyId: 'b1', amount: 800 })],
      counterparties: [counterparty({ id: 'b1', country: 'USA' })],
    });
    expect(result.value('D.r23.abroadNonQualifying')).toBe(800);
    expect(result.value('D.r25.totalQualifying')).toBe(0);
    expect(result.issues.find(found => found.ruleId === '973.partD.unrelatedAbroadAssumed')?.message).toContain(
      'non-qualifying',
    );
  });

  it('does not raise the INFO when the setting decided nothing', () => {
    expect(build().ruleIds).not.toContain('973.partD.unrelatedAbroadAssumed');
  });
});

describe('knowledge acquisition (row 21)', () => {
  it('adds the profile acquisitions by location and qualifying answer', () => {
    const result = build({
      lines: [],
      knowledgeAcquisitions: [
        { amount: 600, year: 2023, location: 'ISRAEL', qualifying: true },
        { amount: 250, year: 2024, location: 'ABROAD', qualifying: false },
      ],
    });
    expect(result.value('D.r21.israelQualifying')).toBe(600);
    expect(result.value('D.r21.abroadNonQualifying')).toBe(250);
    expect(result.value('D.r21.totalQualifying')).toBe(600);
    expect(result.value('D.r25.totalQualifying')).toBe(600);
    expect(result.rd26).toBe(850);
  });

  it('adds it to the records of a KNOWLEDGE_ACQUISITION counterparty', () => {
    const result = build({
      lines: [rndLine({ counterpartyId: 'seller', amount: 100 })],
      counterparties: [counterparty({ id: 'seller', rndRole: 'KNOWLEDGE_ACQUISITION', country: 'DEU' })],
      knowledgeAcquisitions: [{ amount: 50, year: 2023, location: 'ABROAD', qualifying: false }],
    });
    expect(result.value('D.r21.abroadNonQualifying')).toBe(150);
  });

  it('counts an acquisition only inside the period: after the opening year, up to the tax year', () => {
    const asset = benefitedAsset({
      developmentStartDate: '2018-01-01',
      openingQualifyingRd: 10,
      openingTotalRd: 20,
      openingAsOfYear: 2021,
    });
    const result = build({
      assets: [asset],
      lines: [],
      knowledgeAcquisitions: [
        { amount: 1, year: 2020, location: 'ISRAEL', qualifying: true },
        { amount: 2, year: 2021, location: 'ISRAEL', qualifying: true },
        { amount: 4, year: 2022, location: 'ISRAEL', qualifying: true },
        { amount: 8, year: 2024, location: 'ISRAEL', qualifying: true },
        { amount: 16, year: 2025, location: 'ISRAEL', qualifying: true },
      ],
    });
    expect(result.value('D.r21.israelQualifying')).toBe(12);
  });
});

describe('loaned employer (row 24)', () => {
  it('goes to row 24 with an INFO', () => {
    const result = build({
      lines: [rndLine({ counterpartyId: 'lender', amount: 900 })],
      counterparties: [counterparty({ id: 'lender', rndRole: 'LOANED_EMPLOYER' })],
    });
    expect(result.value('D.r24.israelQualifying')).toBe(900);
    const info = result.issues.find(found => found.ruleId === '973.partD.loanedEmployer');
    expect(info?.severity).toBe('INFO');
    expect(info?.message).toContain('900');
  });
});

describe('classification overrides', () => {
  const lines = [
    rndLine({ chargeId: 'c1', counterpartyId: 'b1', amount: 100 }),
    rndLine({ chargeId: 'c2', counterpartyId: 'b1', amount: 40 }),
  ];
  const counterparties = [
    counterparty({ id: 'b1', rndRole: 'SUBCONTRACTOR', relation: 'PARENT', country: 'USA' }),
  ];

  it('takes OVERRIDE over BUSINESS over DEFAULT', () => {
    const result = build({
      lines,
      counterparties,
      classificationOverrides: [
        { chargeId: 'c2', taxCategoryId: 'tc-development', row: 23, qualifying: true },
      ],
    });
    // c1 stays a related subcontractor abroad (BUSINESS), c2 is overridden to row 23
    const byCharge = (charge: string) =>
      result.classification.find(row => row.chargeIds.includes(charge));
    expect(byCharge('c1')).toMatchObject({ row: 22, location: 'ABROAD', qualifying: false, source: 'BUSINESS' });
    expect(byCharge('c2')).toMatchObject({ row: 23, location: 'ABROAD', qualifying: true, source: 'OVERRIDE' });
    expect(result.classification).toHaveLength(2);
    expect(result.value('D.r22.abroadNonQualifying')).toBe(100);
    expect(result.value('D.r23.abroadQualifying')).toBe(40);
  });

  it('keeps a default for the members the override leaves out', () => {
    const result = build({
      lines,
      counterparties,
      classificationOverrides: [{ chargeId: 'c1', taxCategoryId: 'tc-development', location: 'ISRAEL' }],
    });
    // related, now in Israel: qualifying by the Israel rule
    expect(result.classification.find(row => row.chargeIds.includes('c1'))).toMatchObject({
      row: 22,
      location: 'ISRAEL',
      qualifying: true,
      source: 'OVERRIDE',
    });
  });

  it('keeps the location of the country when the row is overridden', () => {
    const result = build({
      lines,
      counterparties,
      classificationOverrides: [{ chargeId: 'c1', taxCategoryId: 'tc-development', row: 20 }],
    });
    expect(result.classification.find(row => row.chargeIds.includes('c1'))).toMatchObject({
      row: 20,
      location: 'ABROAD',
      qualifying: false,
    });
  });

  it('is keyed by charge and tax category together', () => {
    const result = build({
      lines,
      counterparties,
      classificationOverrides: [{ chargeId: 'c1', taxCategoryId: 'another-category', row: 20 }],
    });
    expect(result.classification.every(row => row.source === 'BUSINESS')).toBe(true);
  });

  it('ignores an override that sets nothing', () => {
    const result = build({
      lines,
      counterparties,
      classificationOverrides: [{ chargeId: 'c1', taxCategoryId: 'tc-development', row: null }],
    });
    expect(result.classification.every(row => row.source === 'BUSINESS')).toBe(true);
  });

  it('does not count a qualifying override as decided by the setting', () => {
    const result = build({
      lines: [rndLine({ sortCode: 924, counterpartyId: 'b1', amount: 10 })],
      counterparties: [counterparty({ id: 'b1', country: 'USA' })],
      classificationOverrides: [{ chargeId: 'charge-1', taxCategoryId: 'tc-development', qualifying: false }],
    });
    expect(result.value('D.r23.abroadNonQualifying')).toBe(10);
    expect(result.ruleIds).not.toContain('973.partD.unrelatedAbroadAssumed');
  });
});

describe('override years and resets', () => {
  const lines = [
    rndLine({ chargeId: 'c1', counterpartyId: 'b1', amount: 100 }),
    rndLine({ chargeId: 'c2', counterpartyId: 'b1', amount: 40 }),
    rndLine({ chargeId: 'c3', counterpartyId: 'b1', amount: 7 }),
  ];
  const counterparties = [counterparty({ id: 'b1' })];

  it('reports the profile year of the override in force, and null for other sources', () => {
    const result = build({
      lines,
      counterparties,
      classificationOverrides: [
        { chargeId: 'c1', taxCategoryId: 'tc-development', row: 21, year: 2022 },
        { chargeId: 'c2', taxCategoryId: 'tc-development', row: 21, year: 2023 },
      ],
    });
    const years = result.classification.map(entry => [entry.chargeIds, entry.source, entry.overrideYear]);
    expect(years).toEqual(
      expect.arrayContaining([
        [['c1'], 'OVERRIDE', 2022],
        [['c2'], 'OVERRIDE', 2023],
        [['c3'], 'DEFAULT', null],
      ]),
    );
  });

  it('treats an entry that sets nothing as the computed values, and does not report it unmatched', () => {
    const result = build({
      lines,
      counterparties,
      classificationOverrides: [
        { chargeId: 'c1', taxCategoryId: 'tc-development', year: 2024 },
        { chargeId: 'gone', taxCategoryId: 'tc-development', year: 2024 },
      ],
    });
    expect(result.value('D.r20.israelQualifying')).toBe(147);
    expect(result.classification.every(entry => entry.source !== 'OVERRIDE')).toBe(true);
    expect(result.classification.every(entry => entry.overrideYear === null)).toBe(true);
    expect(result.ruleIds).not.toContain('973.partD.unmatchedOverride');
  });
});

describe('classification table', () => {
  it('groups lines by counterparty, category and classification, summing the amounts', () => {
    const result = build({
      lines: [
        rndLine({ chargeId: 'c2', counterpartyId: 'b1', amount: 10.005 }),
        rndLine({ chargeId: 'c1', counterpartyId: 'b1', amount: 20 }),
        rndLine({ chargeId: 'c3', counterpartyId: 'b2', amount: 5 }),
        rndLine({ chargeId: 'c4', counterpartyId: 'b1', taxCategoryId: 'tc-other', amount: 1 }),
      ],
      counterparties: [counterparty({ id: 'b1', name: 'Alpha' }), counterparty({ id: 'b2', name: 'Beta' })],
    });
    expect(result.classification).toHaveLength(3);
    expect(result.classification[0]).toMatchObject({
      counterpartyName: 'Alpha',
      taxCategoryId: 'tc-development',
      amount: 30.01,
      chargeIds: ['c1', 'c2'],
    });
  });
});

describe('window and opening balance', () => {
  it('counts the lines from the development start through the tax year', () => {
    const result = build({
      lines: [
        rndLine({ chargeId: 'before', date: '2019-05-31', amount: 7 }),
        rndLine({ chargeId: 'start', date: '2019-06-01', amount: 100 }),
        rndLine({ chargeId: 'end', date: '2024-12-31', amount: 200 }),
        rndLine({ chargeId: 'after', date: '2025-01-01', amount: 9 }),
      ],
    });
    expect(result.rd26).toBe(300);
    expect(result.startDate).toBe('2019-06-01');
  });

  it('adds the opening balance to rows 25 and 26 and starts the lines after its year', () => {
    const asset = benefitedAsset({
      openingQualifyingRd: 5000,
      openingTotalRd: 6000,
      openingAsOfYear: 2021,
    });
    const result = build({
      assets: [asset],
      lines: [
        rndLine({ chargeId: 'inside-opening', date: '2021-12-31', amount: 111 }),
        rndLine({ chargeId: 'later', date: '2022-01-01', amount: 400 }),
      ],
    });
    expect(result.startDate).toBe('2022-01-01');
    expect(result.value('D.r20.israelQualifying')).toBe(400);
    expect(result.value('D.r25.israelQualifying')).toBe(5400);
    expect(result.value('D.r25.totalQualifying')).toBe(5400);
    expect(result.value('D.r26.israelQualifying')).toBe(5400);
    expect(result.value('D.r26.israelNonQualifying')).toBe(1000);
    expect(result.value(PART_D_RATIO_CELL)).toBe(100);
    expect(result.nexusRatio).toBe(1);
    expect(result.ruleIds).toContain('973.partD.openingAssumedIsrael');
    expect(result.ruleIds).not.toContain('973.partD.ratioBelowOne');
  });

  it('starts from the development start when it is later than the year after the opening', () => {
    const asset = benefitedAsset({
      developmentStartDate: '2023-04-01',
      openingQualifyingRd: 1,
      openingTotalRd: 1,
      openingAsOfYear: 2020,
    });
    expect(build({ assets: [asset], lines: [] }).startDate).toBe('2023-04-01');
  });

  it('pools several assets: the earliest start, the summed opening balances', () => {
    const result = build({
      assets: [
        benefitedAsset({
          id: 'a1',
          developmentStartDate: '2020-01-01',
          productGroup: 'G',
          openingQualifyingRd: 100,
          openingTotalRd: 150,
          openingAsOfYear: 2021,
        }),
        benefitedAsset({
          id: 'a2',
          developmentStartDate: '2018-07-01',
          productGroup: 'G',
          openingQualifyingRd: 10,
          openingTotalRd: 20,
          openingAsOfYear: 2021,
        }),
      ],
      lines: [
        rndLine({ chargeId: 'x', date: '2021-06-01', amount: 999 }),
        rndLine({ chargeId: 'y', date: '2022-02-01', amount: 50 }),
      ],
    });
    expect(result.startDate).toBe('2022-01-01');
    expect(result.value('D.r25.totalQualifying')).toBe(110 + 50);
    expect(result.rd26).toBe(170 + 50);
    expect(result.ruleIds).not.toContain('973.partD.openingYearsDiffer');
  });

  it('pools assets with no product group the same way', () => {
    const result = build({
      assets: [
        benefitedAsset({ id: 'a1', developmentStartDate: '2020-01-01' }),
        benefitedAsset({ id: 'a2', developmentStartDate: '2021-01-01' }),
      ],
      lines: [rndLine({ date: '2020-03-01', amount: 10 })],
    });
    expect(result.startDate).toBe('2020-01-01');
    expect(result.rd26).toBe(10);
  });

  it('warns when the pooled assets have openings as of different years', () => {
    const result = build({
      assets: [
        benefitedAsset({ id: 'a1', openingQualifyingRd: 5, openingTotalRd: 5, openingAsOfYear: 2020 }),
        benefitedAsset({ id: 'a2', openingQualifyingRd: 5, openingTotalRd: 5, openingAsOfYear: 2021 }),
      ],
      lines: [rndLine({ date: '2022-02-01' })],
    });
    expect(result.startDate).toBe('2022-01-01');
    const found = result.issues.find(found => found.ruleId === '973.partD.openingYearsDiffer');
    expect(found?.severity).toBe('WARNING');
    expect(found?.message).toContain('2020');
  });

  it('ignores assets without an opening balance when comparing the opening years', () => {
    const result = build({
      assets: [
        benefitedAsset({ id: 'a1', openingQualifyingRd: 5, openingTotalRd: 5, openingAsOfYear: 2020 }),
        benefitedAsset({ id: 'a2' }),
        benefitedAsset({ id: 'a3', openingAsOfYear: 2021 }),
      ],
      lines: [],
    });
    expect(result.ruleIds).not.toContain('973.partD.openingYearsDiffer');
  });
});

describe('totals and the nexus ratio', () => {
  it('caps the ratio at 1 and is 1.3 × qualifying / total otherwise', () => {
    const result = build({
      lines: [
        rndLine({ chargeId: 'q', amount: 700 }),
        rndLine({ chargeId: 'n', counterpartyId: 'seller', amount: 300 }),
      ],
      counterparties: [counterparty({ id: 'seller', rndRole: 'KNOWLEDGE_ACQUISITION' })],
    });
    expect(result.value('D.r25.totalQualifying')).toBe(700);
    expect(result.rd26).toBe(1000);
    expect(result.nexusRatio).toBeCloseTo(0.91, 10);
    expect(result.value(PART_D_RATIO_CELL)).toBe(91);
    const info = result.issues.find(found => found.ruleId === '973.partD.ratioBelowOne');
    expect(info?.severity).toBe('INFO');
    expect(info?.message).toContain('91%');
  });

  it('caps at 100% when 1.3 × qualifying exceeds the total', () => {
    const result = build({
      lines: [
        rndLine({ chargeId: 'q', amount: 800 }),
        rndLine({ chargeId: 'n', counterpartyId: 'seller', amount: 200 }),
      ],
      counterparties: [counterparty({ id: 'seller', rndRole: 'KNOWLEDGE_ACQUISITION' })],
    });
    // 1.3 × 800 / 1000 = 1.04
    expect(result.nexusRatio).toBe(1);
    expect(result.value(PART_D_RATIO_CELL)).toBe(100);
    expect(result.ruleIds).not.toContain('973.partD.ratioBelowOne');
  });

  it('rounds every cell to whole shekels and the total columns add the rounded cells', () => {
    const result = build({
      lines: [
        rndLine({ chargeId: 'a', amount: 10.4 }),
        rndLine({ chargeId: 'b', counterpartyId: 'x', sortCode: 924, amount: 20.6 }),
      ],
      counterparties: [counterparty({ id: 'x', country: 'USA' })],
    });
    expect(result.value('D.r20.israelQualifying')).toBe(10);
    expect(result.value('D.r23.abroadQualifying')).toBe(21);
    expect(result.value('D.r25.totalQualifying')).toBe(31);
  });
});

describe('qualifyingRowsDiffer', () => {
  it('warns when an override makes row 25 differ from the qualifying total of row 26', () => {
    const result = build({
      lines: [rndLine({ amount: 100 })],
      overrides: { 'D.r25.israelQualifying': 90 },
    });
    const found = result.issues.find(issue => issue.ruleId === '973.partD.qualifyingRowsDiffer');
    expect(found?.severity).toBe('WARNING');
    expect(found?.message).toContain('90');
    expect(found?.message).toContain('100');
  });

  it('is quiet when the rows agree, also after an override of a leaf', () => {
    expect(build({ lines: [rndLine({ amount: 100 })] }).ruleIds).not.toContain(
      '973.partD.qualifyingRowsDiffer',
    );
    expect(
      build({ lines: [rndLine({ amount: 100 })], overrides: { 'D.r20.israelQualifying': 80 } }).ruleIds,
    ).not.toContain('973.partD.qualifyingRowsDiffer');
  });
});

describe('cell overrides', () => {
  it('flows a leaf override into the totals and the ratio', () => {
    const result = build({
      lines: [rndLine({ amount: 1000 })],
      overrides: { 'D.r21.israelNonQualifying': 1000 },
    });
    const cell = result.cells.find(found => found.id === 'D.r21.israelNonQualifying');
    expect(cell).toMatchObject({ source: 'OVERRIDE', value: 1000, computedValue: 0 });
    expect(result.value('D.r21.totalNonQualifying')).toBe(1000);
    expect(result.rd26).toBe(2000);
    expect(result.nexusRatio).toBeCloseTo(0.65, 10);
  });

  it('does not let a total column be overridden: it is the sum of the Israel and abroad cells', () => {
    const result = build({ overrides: { 'D.r25.totalQualifying': 400 } });
    expect(result.value('D.r25.totalQualifying')).toBe(1000);
    const moved = build({ overrides: { 'D.r20.israelQualifying': 400 } });
    expect(moved.value('D.r25.totalQualifying')).toBe(400);
    expect(moved.value('D.r26.totalQualifying')).toBe(400);
    expect(moved.nexusRatio).toBe(1);
  });

  it('takes an override of the ratio cell as percent', () => {
    const result = build({ overrides: { [PART_D_RATIO_CELL]: 80 } });
    expect(result.nexusRatio).toBe(0.8);
    expect(result.cells.find(cell => cell.id === PART_D_RATIO_CELL)?.computedValue).toBe(100);
  });

  it('can fill a blank part with overrides', () => {
    const result = build({
      assets: [],
      overrides: { 'D.r20.israelQualifying': 600, 'D.r20.israelNonQualifying': 400 },
    });
    expect(result.nexusRatio).toBeCloseTo(0.78, 10);
    expect(result.ruleIds).toContain('973.partD.notComputed');
  });
});

describe('pool gaps and late openings', () => {
  const withOpening = benefitedAsset({
    id: 'a-open',
    description: 'Asset with an opening',
    developmentStartDate: '2019-01-01',
    openingQualifyingRd: 100,
    openingTotalRd: 150,
    openingAsOfYear: 2021,
  });
  const without = benefitedAsset({
    id: 'a-none',
    description: 'Asset without an opening',
    developmentStartDate: '2018-03-01',
  });

  it('warns when an asset without an opening is pooled with one that has one', () => {
    const result = build({ assets: [withOpening, without] });
    const found = result.issues.find(issue => issue.ruleId === '973.partD.poolGap');
    expect(found?.severity).toBe('WARNING');
    expect(found?.message).toContain('Asset without an opening');
    expect(found?.message).toContain('2022-01-01');
    expect(found?.message).not.toContain('Asset with an opening');
  });

  it('is silent when every asset starts at or after the books, or has an opening', () => {
    expect(build({ assets: [withOpening] }).ruleIds).not.toContain('973.partD.poolGap');
    expect(build({ assets: [without] }).ruleIds).not.toContain('973.partD.poolGap');
    expect(
      build({ assets: [withOpening, benefitedAsset({ id: 'late', developmentStartDate: '2023-01-01' })] })
        .ruleIds,
    ).not.toContain('973.partD.poolGap');
  });

  it('warns when an opening balance is as of the tax year or later', () => {
    const late = benefitedAsset({
      openingQualifyingRd: 5,
      openingTotalRd: 10,
      openingAsOfYear: 2024,
    });
    const result = build({ assets: [late] });
    expect(result.ruleIds).toContain('973.partD.openingYearTooLate');
    expect(result.issues.find(issue => issue.ruleId === '973.partD.openingYearTooLate')?.severity).toBe(
      'WARNING',
    );
    // the balance covers the tax year: no line is counted
    expect(result.rd26).toBe(10);
    expect(build({ assets: [withOpening] }).ruleIds).not.toContain('973.partD.openingYearTooLate');
  });
});

describe('negative cells and unmatched overrides', () => {
  it('warns about a negative cell of rows 20 to 24', () => {
    const result = build({
      lines: [rndLine({ amount: 1000 }), rndLine({ chargeId: 'refund', sortCode: 924, amount: -50 })],
    });
    const found = result.issues.find(issue => issue.ruleId === '973.partD.negativeCell');
    expect(found?.severity).toBe('WARNING');
    expect(found?.message).toContain('D.r23.israelQualifying');
    expect(build().ruleIds).not.toContain('973.partD.negativeCell');
  });

  it('says in an INFO when an override matches no counted line', () => {
    const result = build({
      classificationOverrides: [
        { chargeId: 'charge-1', taxCategoryId: 'tc-development', qualifying: false },
        { chargeId: 'gone', taxCategoryId: 'tc-development', row: 21 },
      ],
    });
    const found = result.issues.find(issue => issue.ruleId === '973.partD.unmatchedOverride');
    expect(found?.severity).toBe('INFO');
    expect(found?.message).toContain('gone');
    expect(found?.message).not.toContain('charge-1');
    expect(build({ classificationOverrides: [{ chargeId: 'charge-1', taxCategoryId: 'tc-development', row: 21 }] }).ruleIds).not.toContain('973.partD.unmatchedOverride');
  });
});

describe('issues', () => {
  it('warns that Part D was not computed without an asset, and leaves blanks', () => {
    const result = build({ assets: [] });
    expect(result.ruleIds).toEqual(['973.partD.notComputed']);
    expect(result.issues[0]?.severity).toBe('WARNING');
    expect(result.cells.every(cell => cell.value === null)).toBe(true);
    expect(result.nexusRatio).toBeNull();
  });

  it('warns without a valid development start date', () => {
    const result = build({ assets: [benefitedAsset({ developmentStartDate: 'soon' })] });
    expect(result.ruleIds).toEqual(['973.partD.notComputed']);
    expect(result.cells.every(cell => cell.value === null)).toBe(true);
  });

  it('warns when the books could not be read', () => {
    const result = build({ lines: null });
    expect(result.ruleIds).toEqual(['973.partD.notComputed']);
    expect(result.issues[0]?.message).toContain('books');
    expect(result.cells.every(cell => cell.value === null)).toBe(true);
  });

  it('warns when there is no R&D at all, with a blank ratio', () => {
    const result = build({ lines: [] });
    expect(result.ruleIds).toEqual(['973.partD.notComputed']);
    expect(result.rd26).toBe(0);
    expect(result.nexusRatio).toBeNull();
    expect(result.value(PART_D_RATIO_CELL)).toBeNull();
  });

  it('raises an ERROR when qualifying R&D is above the total', () => {
    const result = build({ overrides: { 'D.r20.israelNonQualifying': -500 } });
    const found = result.issues.find(candidate => candidate.ruleId === '973.partD.qualifyingAboveTotal');
    expect(found?.severity).toBe('ERROR');
    expect(found?.path).toBe('D.r25.totalQualifying');
  });

  describe('books mismatch', () => {
    const lines = [
      rndLine({ chargeId: 'a', date: '2023-03-01', amount: 600 }),
      rndLine({ chargeId: 'b', date: '2024-03-01', amount: 400 }),
    ];
    const assets = [benefitedAsset({ developmentStartDate: '2023-01-01' })];

    it('is silent when the lines equal the GAAP R&D of the same years', () => {
      expect(
        build({ assets, lines, gaapRndByYear: { 2023: 600, 2024: 400 } }).ruleIds,
      ).not.toContain('973.partD.booksMismatch');
    });

    it('tolerates a shekel', () => {
      expect(
        build({ assets, lines, gaapRndByYear: { 2023: 600.4, 2024: 400 } }).ruleIds,
      ).not.toContain('973.partD.booksMismatch');
    });

    it('warns when they differ', () => {
      const result = build({ assets, lines, gaapRndByYear: { 2023: 600, 2024: 450 } });
      const found = result.issues.find(candidate => candidate.ruleId === '973.partD.booksMismatch');
      expect(found?.severity).toBe('WARNING');
      expect(found?.message).toContain('-50');
    });

    it('ignores the opening balance and the profile acquisitions', () => {
      const asset = benefitedAsset({
        developmentStartDate: '2021-01-01',
        openingQualifyingRd: 9000,
        openingTotalRd: 9000,
        openingAsOfYear: 2022,
      });
      const result = build({
        assets: [asset],
        lines,
        knowledgeAcquisitions: [{ amount: 77, year: 2023, location: 'ISRAEL', qualifying: false }],
        gaapRndByYear: { 2023: 600, 2024: 400 },
      });
      expect(result.ruleIds).not.toContain('973.partD.booksMismatch');
    });

    it('is skipped when a year of the GAAP R&D is unknown', () => {
      expect(
        build({ assets, lines, gaapRndByYear: { 2023: 600, 2024: null } }).ruleIds,
      ).not.toContain('973.partD.booksMismatch');
      expect(build({ assets, lines, gaapRndByYear: { 2024: 400 } }).ruleIds).not.toContain(
        '973.partD.booksMismatch',
      );
    });

    it('says a mid-year start leaves the early part of the first year out', () => {
      const result = build({
        assets: [benefitedAsset({ developmentStartDate: '2023-06-01' })],
        lines,
        gaapRndByYear: { 2023: 900, 2024: 400 },
      });
      expect(
        result.issues.find(candidate => candidate.ruleId === '973.partD.booksMismatch')?.message,
      ).toContain('before 2023-06-01');
    });
  });
});
