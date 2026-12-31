/**
 * Golden `main-2025` (SPEC §13.5, §14): a tax year 2025 report with what the 2025 layout added to
 * record 1000: 1032 as a required yes/no, the new yes/no at 1103 and the new codes 073, 166, 167,
 * 169, 170, 171, 173 and 175. A frozen literal: never import builders here.
 */
import type { GenerateOptions, Report1214Input } from '../../../src/index.js';

export const input: Report1214Input = {
  taxYear: 2025,
  company: {
    fileNumber: '514000009',
    registeredName: 'חברה לדוגמה בע"מ',
    mailingAddress: 'רחוב הרצל 1, תל אביב',
    businessAddress: 'רחוב הרצל 1, תל אביב',
    phone: { prefix: '03', number: '1234567' },
  },
  declarations: {
    hasTaxPlanningAction: false,
    hadRelatedPartyTransactions: false,
    controlsBodyOfPersons: false,
    holdsRightsInBodyOfPersons: false,
    appliesAccountingStandards: false,
    directorsReceivedOpinion: false,
    tookReportablePosition: false,
    fewMembersCompany62A: false,
    undistributedProfitsSection6Applies: true,
  },
  amounts: {
    '018': 4,
    '072': 0,
    '073': 0,
    '081': 1000,
    '094': 0,
    '166': 1100,
    '167': 1200,
    '169': 1300,
    '170': 1400,
    '171': 1500,
    '173': 1600,
    '175': 1700,
    '263': 1,
  },
  shareholders: [
    {
      idNumber: '123456782',
      fullName: 'ישראל ישראלי',
      isControllingShareholder: true,
      dividendRightsPercent: 100,
    },
  ],
};

export const options: GenerateOptions = { today: () => '2026-03-31' };
