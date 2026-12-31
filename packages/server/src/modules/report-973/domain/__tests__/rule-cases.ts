import {
  buildForm973,
  buildPartA,
  buildPartB,
  buildPartC,
  buildPartD,
  buildPartE,
  buildPartF,
  FORM_LAYOUT_2021_10,
  reconcilePartFTotal,
  regimeIssues,
  resolveFormLayout,
  checkOverrides,
  validatePartF,
  type Form973DevelopmentArea,
  type Form973Input,
  type Form973Issue,
  type Form973RegimeFamily,
  type PartAInput,
  type PartBInput,
  type PartCInput,
  type PartDInput,
  type PartFAmounts,
  type PartFInput,
  type RuleId,
} from '../index.js';
import {
  benefitedAsset,
  flatPartBInput,
  counterparty,
  partAInput,
  partBInput,
  partBYears,
  partCInput,
  partDInput,
  partEInput,
  partFInput,
  PFE,
  PTE,
  rndLine,
  SPFE,
  SPTE,
} from './fixtures.js';

/**
 * One scenario per outcome of a rule: `pass` returns the issues of input that satisfies the rule
 * (none of them may carry the rule's ID), `fail` the issues of input that breaks it (at least one
 * must). Typed per `RuleId`, so adding a rule to `RULES` fails the type check until it has cases.
 */
export interface RuleCase {
  pass: () => readonly Form973Issue[];
  fail: () => readonly Form973Issue[];
}

const partA = (overrides: Partial<PartAInput>) => buildPartA(partAInput(overrides)).issues;
const partB = (overrides: Partial<PartBInput> = {}) => buildPartB(partBInput(overrides)).issues;
/** The whole form for an invented enterprise, built from the part fixtures. */
const formIssues = (overrides: Partial<Form973Input>) => {
  const { taxYear, regimes, area, ...partAFigures } = partAInput();
  const { taxableIncomeAmount, specialTaxableIncomeAmount, statutoryRates, technologyRates } =
    partFInput();
  void regimes;
  return buildForm973({
    taxYear,
    regimes: [PTE],
    area,
    partA: partAFigures,
    partE: partEInput().rows,
    partF: { taxableIncomeAmount, specialTaxableIncomeAmount, statutoryRates, technologyRates },
    declaration: { signerName: 'דנה דוגמה', signerRole: 'מנהלת כספים', signedOn: '2025-07-01' },
    ...overrides,
  }).issues;
};
const partC = (overrides: Partial<PartCInput>) => buildPartC(partCInput(overrides)).issues;
const partD = (overrides: Partial<PartDInput>) => buildPartD(partDInput(overrides)).issues;
const partE = (rows: Parameters<typeof partEInput>[0]) => buildPartE(partEInput(rows)).issues;
const partF = (overrides: Partial<PartFInput>) => buildPartF(partFInput(overrides)).issues;
const validateF = (
  amounts: PartFAmounts,
  regimes: Form973RegimeFamily[] = [PFE],
  area: Form973DevelopmentArea | null = 'OTHER',
) =>
  validatePartF(amounts, { regimes, area: { area } });

const identity = partAInput().identity;

export const RULE_CASES: Readonly<Record<RuleId, RuleCase>> = {
  '973.version.unknownYear': {
    pass: () => resolveFormLayout(2024).issues,
    fail: () => resolveFormLayout(2010).issues,
  },
  '973.regime.noneActive': {
    pass: () => regimeIssues([PFE]),
    fail: () => regimeIssues([]),
  },
  '973.override.unknownCell': {
    pass: () => checkOverrides(FORM_LAYOUT_2021_10.cells, { 'A.companyName': 'שם אחר' }).issues,
    fail: () => checkOverrides(FORM_LAYOUT_2021_10.cells, { 'A.noSuchCell': 1 }).issues,
  },
  '973.override.invalidValue': {
    pass: () => checkOverrides(FORM_LAYOUT_2021_10.cells, { 'E.r31.baseline': 5 }).issues,
    fail: () => checkOverrides(FORM_LAYOUT_2021_10.cells, { 'E.r31.baseline': 'מעל 75' }).issues,
    // Also: A.taxYear overrides and non-ISO dates (see overrides-and-declaration.test.ts).
  },
  '973.partA.identityMissing': {
    pass: () => partA({}),
    fail: () => partA({ identity: { ...identity, companyName: '  ' } }),
  },
  '973.partA.fileNumberFormat': {
    pass: () => partA({}),
    fail: () => partA({ identity: { ...identity, fileNumber: '12345' } }),
  },
  '973.partA.areaUnanswered': {
    pass: () => partA({}),
    fail: () => partA({ area: { area: null } }),
  },
  '973.partA.distributedShareInvalid': {
    pass: () => partA({ area: { area: 'DISTRIBUTED', areaAShare: 40 } }),
    fail: () => partA({ area: { area: 'DISTRIBUTED', areaAShare: 150 } }),
  },
  '973.partA.distributedShareDegenerate': {
    pass: () => partA({ area: { area: 'DISTRIBUTED', areaAShare: 40 } }),
    fail: () => partA({ area: { area: 'DISTRIBUTED', areaAShare: 100 } }),
  },
  '973.partA.competitiveUnanswered': {
    pass: () => partA({ competitive: { direct901a: true, directOverride: null, indirect: null } }),
    fail: () =>
      partA({ competitive: { direct901a: null, directOverride: null, indirect: null } }),
  },
  '973.partA.competitiveBothTicked': {
    pass: () => partA({ competitive: { direct901a: true, directOverride: null, indirect: false } }),
    fail: () => partA({ competitive: { direct901a: true, directOverride: null, indirect: true } }),
  },
  '973.partA.competitiveNotMet': {
    pass: () => partA({ competitive: { direct901a: false, directOverride: null, indirect: true } }),
    fail: () =>
      partA({ competitive: { direct901a: false, directOverride: null, indirect: null } }),
  },
  '973.partA.approvalUnanswered': {
    pass: () => partA({ approval: { status: 'NONE', authority: null } }),
    fail: () => partA({ approval: { status: null, authority: null } }),
  },
  '973.partA.approvalAuthorityMissing': {
    pass: () => partA({ approval: { status: 'RECEIVED', authority: 'TAX_AUTHORITY' } }),
    fail: () => partA({ approval: { status: 'RECEIVED', authority: null } }),
  },
  '973.partA.spteGroupRevenueMissing': {
    pass: () => partA({ regimes: [SPTE], groupRevenueBillions: 12 }),
    fail: () => partA({ regimes: [SPTE], groupRevenueBillions: null }),
  },
  '973.partA.spteGroupRevenueThreshold': {
    pass: () => partA({ regimes: [SPTE], groupRevenueBillions: 10 }),
    fail: () => partA({ regimes: [SPTE], groupRevenueBillions: 9.9 }),
  },
  '973.partA.regulation10AfterTransition': {
    pass: () => partA({ taxYear: 2021, regulation10Applied: true }),
    fail: () => partA({ taxYear: 2022, regulation10Applied: true }),
  },
  '973.partA.regulation10Unanswered': {
    pass: () => partA({ taxYear: 2021, regulation10Applied: false }),
    fail: () => partA({ taxYear: 2021, regulation10Applied: null }),
  },
  '973.partB.missingYear': {
    pass: () => partB(),
    fail: () =>
      partB({
        years: partBYears({
          revenue: [8_000_000, 10_000_000, null, 14_000_000, 16_000_000],
          rdExpenses: [1_000_000, 1_200_000, null, 1_800_000],
          headcount: [40, 50, null, 70, 80],
        }),
      }),
  },
  '973.partB.zeroBase': {
    pass: () => partB(),
    fail: () =>
      partB({
        years: partBYears({
          revenue: [0, 10_000_000, 12_000_000, 14_000_000, 16_000_000],
          rdExpenses: [1_000_000, 1_200_000, 1_500_000, 1_800_000],
          headcount: [40, 50, 60, 70, 80],
        }),
      }),
  },
  '973.partB.impossibleValue': {
    pass: () => partB(),
    fail: () => partB({ rdEmployees: 81 }),
  },
  '973.partB.notEligible': {
    pass: () => partB(),
    fail: () => buildPartB(flatPartBInput()).issues,
  },
  '973.partB.eligibleBy': {
    pass: () => buildPartB(flatPartBInput()).issues,
    fail: () => partB(),
  },
  '973.partB.shortAveragePeriod': {
    pass: () => partB(),
    fail: () => partB({ firstActivityYear: 2022 }),
  },
  '973.partB.eligibilityUndetermined': {
    pass: () => partB(),
    fail: () => buildPartB(flatPartBInput({ rdEmployees: null })).issues,
  },
  '973.partB.overrideNotApplied': {
    pass: () => formIssues({ regimes: [PTE], overrides: {} }),
    fail: () => formIssues({ regimes: [PTE], overrides: { 'B.r10.avg': 5_000_000 } }),
  },
  // Part B data (stage 2, PR 12)
  '973.partB.rdEmployeesDerived': {
    pass: () => partB(),
    fail: () =>
      partB({ rdEmployees: 80, rdEmployeesBasis: 'ALL_SALARY_IN_RD', salaryInRd: true }),
  },
  '973.partB.rdEmployeesPartlyStated': {
    pass: () => partB({ rdEmployeesBasis: 'FLAGGED' }),
    fail: () =>
      partB({
        rdEmployeesBasis: 'FLAGGED',
        rdEmployeesUnflagged: { workers: 2, names: ['Worker A', 'Worker B'] },
      }),
  },
  '973.partB.partialYear': {
    pass: () => partB(),
    fail: () => {
      const years = partBInput().years;
      return partB({ years: { ...years, 2023: { ...years[2023]!, partial: { salaryMonths: 6 } } } });
    },
  },
  '973.partB.rdEmployeesUnstated': {
    pass: () => partB(),
    fail: () => partB({ rdEmployees: null, rdEmployeesBasis: 'UNSTATED', salaryInRd: false }),
  },
  '973.partB.rdSalaryMismatch': {
    pass: () => partB({ rdEmployees: 80, salaryInRd: true }),
    fail: () => partB({ rdEmployees: 20, salaryInRd: false }),
  },
  '973.partE.valueMissing': {
    pass: () => partE({}),
    fail: () => partE({ 31: { baselineYear1: 10, baselineYear2: null, taxYear: 20 } }),
  },
  '973.partE.partialYear': {
    pass: () =>
      buildPartE({
        ...partEInput(),
        coverage: { taxYear: { year: 2021, monthsCovered: 12 } },
      }).issues,
    fail: () =>
      buildPartE({
        ...partEInput(),
        coverage: { taxYear: { year: 2021, monthsCovered: 6 } },
      }).issues,
  },
  '973.partE.workersExcluded': {
    pass: () =>
      buildPartE({
        ...partEInput(),
        coverage: { taxYear: { year: 2021, monthsCovered: 12 } },
      }).issues,
    fail: () =>
      buildPartE({
        ...partEInput(),
        coverage: {
          taxYear: { year: 2021, monthsCovered: 12, excluded: { rows: 12, workers: 1 } },
        },
      }).issues,
  },
  '973.partE.controllingShareholdersIncluded': {
    pass: () =>
      buildPartE({
        ...partEInput(),
        coverage: { taxYear: { year: 2021, monthsCovered: 12 } },
      }).issues,
    fail: () =>
      buildPartE({
        ...partEInput(),
        coverage: { taxYear: { year: 2021, monthsCovered: 12, controllingShareholders: 1 } },
      }).issues,
  },
  '973.partE.negativeValue': {
    pass: () => partE({}),
    fail: () => partE({ 31: { baselineYear1: 10, baselineYear2: 12, taxYear: -1 } }),
  },
  '973.partE.zeroBaseline': {
    pass: () => partE({}),
    fail: () => partE({ 33: { baselineYear1: 0, baselineYear2: 0, taxYear: 2_000_000 } }),
  },
  '973.partE.groupBelowIsrael': {
    pass: () => partE({}),
    fail: () => partE({ 32: { baselineYear1: 15, baselineYear2: 17, taxYear: 10 } }),
  },
  '973.partF.disallowedCell': {
    pass: () => validateF({ 38: { corp: 100 } }),
    fail: () => validateF({ 37: { c5: 100 } }, [PTE]),
  },
  '973.partF.rowNotApplicable': {
    pass: () => validateF({ 35: { c12: 100 } }, [PTE]),
    fail: () => validateF({ 35: { c12: 100 } }, [PFE]),
  },
  '973.partF.specialRateWithoutSpte': {
    pass: () => validateF({ 35: { c6: 100 } }, [SPTE]),
    fail: () => validateF({ 35: { c6: 100 } }, [PTE]),
  },
  '973.partF.areaMismatch': {
    pass: () => validateF({ 36: { c16: 100 } }, [PFE], 'OTHER'),
    fail: () => validateF({ 36: { c16: 100 } }, [PFE], 'AREA_A'),
  },
  '973.partF.areaUnknown': {
    pass: () => validateF({ 36: { c16: 100 } }, [PFE], 'OTHER'),
    fail: () => validateF({ 36: { c16: 100 } }, [PFE], null),
  },
  '973.partF.rateRegimeMismatch': {
    pass: () => validateF({ 36: { c5: 100 } }, [SPFE], 'AREA_A'),
    fail: () => validateF({ 36: { c5: 100 } }, [PFE], 'AREA_A'),
  },
  '973.partF.distributedShareMissing': {
    pass: () => partF({ area: { area: 'DISTRIBUTED', areaAShare: 40 } }),
    fail: () => partF({ area: { area: 'DISTRIBUTED', areaAShare: null } }),
  },
  '973.partF.lossYear': {
    pass: () => partF({}),
    fail: () => partF({ taxableIncomeAmount: -5000 }),
  },
  '973.partF.defaultAssumesAllPreferred': {
    pass: () => partF({ taxableIncomeAmount: 0 }),
    fail: () => partF({}),
  },
  '973.partF.noRateColumn': {
    pass: () => partF({}),
    fail: () => partF({ statutoryRates: { areaA: 7.5, other: null } }),
  },
  '973.partF.noNexusRatio': {
    pass: () => partF({ regimes: [PTE], nexusRatio: 0.8 }),
    fail: () => partF({ regimes: [PTE], nexusRatio: null }),
  },
  '973.partF.technologyDefaultPlaced': {
    pass: () => partF({ regimes: [PTE], nexusRatio: null }),
    fail: () => partF({ regimes: [PTE], nexusRatio: 0.8 }),
  },
  '973.partF.attributionExceedsIncome': {
    pass: () => partF({ regimes: [PTE], nexusRatio: 0.8, productionAttribution: 100_000 }),
    fail: () =>
      partF({
        regimes: [PTE],
        nexusRatio: 0.8,
        productionAttribution: 900_000,
        marketingAttribution: 200_000,
      }),
  },
  '973.partF.attributionIgnored': {
    pass: () => partF({ regimes: [PTE], nexusRatio: 0.8, productionAttribution: 100_000 }),
    fail: () => partF({ regimes: [PFE], productionAttribution: 100_000 }),
  },
  '973.partF.mixedPreferredAndTechnology': {
    pass: () => partF({ regimes: [PTE], nexusRatio: 0.8 }),
    fail: () => partF({ regimes: [PFE, PTE], nexusRatio: 0.8 }),
  },
  '973.partF.attributionOverridden': {
    pass: () => formIssues({}),
    fail: () => formIssues({ overrides: { 'F.r37.corp': 5_000 } }),
  },
  '973.partF.reconciliationSkipped': {
    pass: () =>
      reconcilePartFTotal({
        partFTotal: 1_100_000,
        taxableIncomeAmount: 1_000_000,
        specialTaxableIncomeAmount: 100_000,
      }).issues,
    fail: () =>
      reconcilePartFTotal({
        partFTotal: 100_000,
        taxableIncomeAmount: -5000,
        specialTaxableIncomeAmount: 100_000,
        skipReason: 'LOSS_YEAR',
      }).issues,
  },
  '973.partF.totalMismatch': {
    pass: () =>
      reconcilePartFTotal({
        partFTotal: 1_100_000,
        taxableIncomeAmount: 1_000_000,
        specialTaxableIncomeAmount: 100_000,
      }).issues,
    fail: () =>
      reconcilePartFTotal({
        partFTotal: 1_000_000,
        taxableIncomeAmount: 1_000_000,
        specialTaxableIncomeAmount: 100_000,
      }).issues,
  },
  '973.partC.noAsset': {
    pass: () => partC({ assets: [benefitedAsset()] }),
    fail: () => partC({ assets: [] }),
  },
  '973.partC.multipleAssets': {
    pass: () =>
      partC({
        assets: [
          benefitedAsset({ id: 'asset-1', productGroup: 'Group A' }),
          benefitedAsset({ id: 'asset-2', productGroup: 'Group A' }),
        ],
      }),
    fail: () =>
      partC({ assets: [benefitedAsset({ id: 'asset-1' }), benefitedAsset({ id: 'asset-2' })] }),
  },
  '973.partC.developmentNotStarted': {
    pass: () => partC({ assets: [benefitedAsset({ developmentStartDate: '2024-12-31' })] }),
    fail: () => partC({ assets: [benefitedAsset({ developmentStartDate: '2025-01-01' })] }),
  },
  '973.partD.notComputed': {
    pass: () => partD({}),
    fail: () => partD({ assets: [] }),
  },
  '973.partD.booksMismatch': {
    pass: () =>
      partD({
        assets: [benefitedAsset({ developmentStartDate: '2023-01-01' })],
        gaapRndByYear: { 2023: 1000, 2024: 0 },
      }),
    fail: () =>
      partD({
        assets: [benefitedAsset({ developmentStartDate: '2023-01-01' })],
        gaapRndByYear: { 2023: 900, 2024: 0 },
      }),
  },
  '973.partD.qualifyingAboveTotal': {
    pass: () => partD({}),
    fail: () => partD({ overrides: { 'D.r20.israelNonQualifying': -500 } }),
  },
  '973.partD.ratioBelowOne': {
    pass: () => partD({}),
    fail: () =>
      partD({
        lines: [rndLine({ counterpartyId: 'seller' })],
        counterparties: [counterparty({ id: 'seller', rndRole: 'KNOWLEDGE_ACQUISITION' })],
      }),
  },
  '973.partD.unrelatedAbroadAssumed': {
    pass: () => partD({}),
    fail: () =>
      partD({
        lines: [rndLine({ sortCode: 924, counterpartyId: 'sub' })],
        counterparties: [counterparty({ id: 'sub', country: 'USA' })],
      }),
  },
  '973.partD.foreignCategoryAbroad': {
    pass: () => partD({}),
    fail: () =>
      partD({
        foreignDevelopmentTaxCategoryId: 'tc-foreign',
        lines: [rndLine({ taxCategoryId: 'tc-foreign', counterpartyId: 'sub' })],
        counterparties: [counterparty({ id: 'sub', country: 'ISR' })],
      }),
  },
  '973.partD.toolsInIsrael': {
    pass: () =>
      partD({
        lines: [rndLine({ taxCategoryId: 'tc-tools', counterpartyId: 'vendor' })],
        counterparties: [counterparty({ id: 'vendor', country: 'USA' })],
      }),
    fail: () =>
      partD({
        toolsInIsraelTaxCategoryIds: ['tc-tools'],
        lines: [rndLine({ taxCategoryId: 'tc-tools', counterpartyId: 'vendor' })],
        counterparties: [counterparty({ id: 'vendor', country: 'USA' })],
      }),
  },
  '973.partD.toolsSubcontractorCategory': {
    pass: () =>
      partD({
        toolsInIsraelTaxCategoryIds: ['tc-tools'],
        lines: [rndLine({ taxCategoryId: 'tc-tools', counterpartyId: 'vendor' })],
        counterparties: [counterparty({ id: 'vendor', country: 'USA' })],
      }),
    fail: () =>
      partD({
        toolsInIsraelTaxCategoryIds: ['tc-subs'],
        lines: [rndLine({ taxCategoryId: 'tc-subs', sortCode: 924, counterpartyId: 'vendor' })],
        counterparties: [counterparty({ id: 'vendor', country: 'ISR' })],
      }),
  },
  '973.partD.unmatchedToolsCategory': {
    pass: () =>
      partD({
        toolsInIsraelTaxCategoryIds: ['tc-tools'],
        lines: [rndLine({ taxCategoryId: 'tc-tools' })],
      }),
    fail: () =>
      partD({
        toolsInIsraelTaxCategoryIds: ['tc-typo'],
        lines: [rndLine({ taxCategoryId: 'tc-tools' })],
      }),
  },
  '973.partD.loanedEmployer': {
    pass: () => partD({}),
    fail: () =>
      partD({
        lines: [rndLine({ counterpartyId: 'lender' })],
        counterparties: [counterparty({ id: 'lender', rndRole: 'LOANED_EMPLOYER' })],
      }),
  },
  '973.partD.openingYearsDiffer': {
    pass: () =>
      partD({
        assets: [
          benefitedAsset({ id: 'a1', openingQualifyingRd: 1, openingTotalRd: 1, openingAsOfYear: 2021 }),
          benefitedAsset({ id: 'a2', openingQualifyingRd: 1, openingTotalRd: 1, openingAsOfYear: 2021 }),
        ],
      }),
    fail: () =>
      partD({
        assets: [
          benefitedAsset({ id: 'a1', openingQualifyingRd: 1, openingTotalRd: 1, openingAsOfYear: 2020 }),
          benefitedAsset({ id: 'a2', openingQualifyingRd: 1, openingTotalRd: 1, openingAsOfYear: 2021 }),
        ],
      }),
  },
  '973.partD.openingAssumedIsrael': {
    pass: () => partD({}),
    fail: () =>
      partD({
        assets: [benefitedAsset({ openingQualifyingRd: 1, openingTotalRd: 2, openingAsOfYear: 2021 })],
      }),
  },
  '973.partD.directRelated': {
    pass: () => partD({}),
    fail: () =>
      partD({
        lines: [rndLine({ counterpartyId: 'sister' })],
        counterparties: [counterparty({ id: 'sister', relation: 'SISTER_COMPANY' })],
      }),
  },
  '973.partD.qualifyingRowsDiffer': {
    pass: () => partD({}),
    fail: () => partD({ overrides: { 'D.r25.israelQualifying': 1 } }),
  },
  '973.partD.poolGap': {
    pass: () => partD({}),
    fail: () =>
      partD({
        assets: [
          benefitedAsset({ id: 'a1', openingQualifyingRd: 1, openingTotalRd: 2, openingAsOfYear: 2021 }),
          benefitedAsset({ id: 'a2', developmentStartDate: '2018-01-01' }),
        ],
      }),
  },
  '973.partD.openingYearTooLate': {
    pass: () =>
      partD({
        assets: [benefitedAsset({ openingQualifyingRd: 1, openingTotalRd: 2, openingAsOfYear: 2021 })],
      }),
    fail: () =>
      partD({
        assets: [benefitedAsset({ openingQualifyingRd: 1, openingTotalRd: 2, openingAsOfYear: 2024 })],
      }),
  },
  '973.partD.negativeCell': {
    pass: () => partD({}),
    fail: () => partD({ overrides: { 'D.r21.israelQualifying': -5 } }),
  },
  '973.partD.unmatchedOverride': {
    pass: () =>
      partD({
        classificationOverrides: [
          { chargeId: 'charge-1', taxCategoryId: 'tc-development', qualifying: false },
        ],
      }),
    fail: () =>
      partD({
        classificationOverrides: [{ chargeId: 'missing', taxCategoryId: 'tc-development', row: 21 }],
      }),
  },
};
