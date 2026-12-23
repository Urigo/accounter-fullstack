import type { HapoalimForeignTransferBeneficiaries } from '@accounter/modern-poalim-scraper';
import { describe, expect, it } from 'vitest';
import type { UploadPoalimForeignTransferBeneficiariesMutationVariables } from '../gql/index.js';
import { poalimTransferBeneficiariesVars } from '../graphql/mutations.js';

const bankAccount = { bankNumber: 12, branchNumber: 600, accountNumber: 100000 };

/** Codegen types a list input as `T | T[]`; normalise so tests can index it. */
function rows(vars: UploadPoalimForeignTransferBeneficiariesMutationVariables) {
  return [vars.beneficiaries].flat();
}

// Synthetic fixture only — never lifted from a real bank capture.
const beneficiary = {
  beneficiaryEnglishName: 'EXAMPLE SUPPLIER GMBH',
  beneficiaryTypeCode: 2,
  beneficiaryTypeDescription: 'Company',
  englishBankName: 'EXAMPLE BANK AG ',
  accountNumber: 'DE00123456780000000000',
  bankEnglishCountryDescription: 'GERMANY',
  beneficiaryEnglishStateDescription: null,
  beneficiaryEnglishCountryDescription: 'GERMANY',
  isoBeneficiaryCountryCode: null,
  lastTransferDate: 20260105,
  formattedLastTransferDate: '2026-01-05',
  foreignTradeBankId: 'EXMPDEFF',
  bankCountryCode: 49,
  foreignTradeBeneficiaryId: '000123',
  foreignTradeBeneficiaryExtensionId: '',
  foreignTradeBranchId: 'XXX',
  catenatedSwiftBankCode: null,
  beneficiaryCorporationRelationshipTypeCode: 0,
  beneficiaryCorporationRelationshipTypeDesc: 'None',
  country_DPT: 'GERMANY',
};

const payload = {
  outputRecordsCounter: 1,
  beneficiaryManagementBlockSwitch: 0,
  occasionalPartyMaxAmount: 0,
  beneficiariesData: [beneficiary],
  countries: [],
  states: [],
} satisfies HapoalimForeignTransferBeneficiaries;

describe('poalimTransferBeneficiariesVars', () => {
  it('maps a saved beneficiary', () => {
    const [row] = rows(poalimTransferBeneficiariesVars(payload, bankAccount));
    expect(row).toEqual({
      bankNumber: 12,
      branchNumber: 600,
      accountNumber: 100000,
      beneficiaryId: '000123',
      beneficiaryExtensionId: null,
      name: 'EXAMPLE SUPPLIER GMBH',
      typeCode: 2,
      typeDescription: 'Company',
      relationshipCode: 0,
      relationshipDescription: 'None',
      country: 'GERMANY',
      beneficiaryAccount: 'DE00123456780000000000',
      bankName: 'EXAMPLE BANK AG',
      bankId: 'EXMPDEFF',
      bankCountry: 'GERMANY',
      lastTransferDate: '2026-01-05',
      raw: JSON.stringify(beneficiary),
    });
  });

  it('prefers the full SWIFT code when the bank gives it', () => {
    const [row] = rows(
      poalimTransferBeneficiariesVars(
        {
          ...payload,
          beneficiariesData: [{ ...beneficiary, catenatedSwiftBankCode: 'EXMPDEFFXXX' }],
        },
        bankAccount,
      ),
    );
    expect(row.bankId).toBe('EXMPDEFFXXX');
  });

  it('maps a beneficiary with only its id and name set', () => {
    const [row] = rows(
      poalimTransferBeneficiariesVars(
        {
          beneficiariesData: [
            {
              foreignTradeBeneficiaryId: '000123',
              beneficiaryEnglishName: 'EXAMPLE SUPPLIER GMBH',
              foreignTradeBeneficiaryExtensionId: null,
              beneficiaryTypeCode: null,
              beneficiaryTypeDescription: null,
              beneficiaryCorporationRelationshipTypeCode: null,
              beneficiaryCorporationRelationshipTypeDesc: null,
              beneficiaryEnglishCountryDescription: null,
              accountNumber: null,
              englishBankName: null,
              catenatedSwiftBankCode: null,
              foreignTradeBankId: null,
              bankEnglishCountryDescription: null,
              lastTransferDate: null,
            },
          ],
        },
        bankAccount,
      ),
    );
    expect(row).toMatchObject({
      beneficiaryId: '000123',
      name: 'EXAMPLE SUPPLIER GMBH',
      beneficiaryExtensionId: null,
      typeCode: null,
      relationshipCode: null,
      bankId: null,
      lastTransferDate: null,
    });
  });
});
