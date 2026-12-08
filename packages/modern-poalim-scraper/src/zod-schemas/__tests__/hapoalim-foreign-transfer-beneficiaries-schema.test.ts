import { describe, expect, it } from 'vitest';
import { HapoalimForeignTransferBeneficiariesSchema } from '../hapoalim-foreign-transfer-beneficiaries-schema.js';

// Synthetic fixture only — never lifted from a real bank capture.
const beneficiary = {
  beneficiaryEnglishName: 'EXAMPLE SUPPLIER GMBH',
  beneficiaryTypeCode: 2,
  beneficiaryTypeDescription: 'Company',
  englishBankName: 'EXAMPLE BANK AG',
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
  foreignTradeBeneficiaryExtensionId: '001',
  foreignTradeBranchId: 'XXX',
  catenatedSwiftBankCode: null,
  beneficiaryCorporationRelationshipTypeCode: 0,
  beneficiaryCorporationRelationshipTypeDesc: 'None',
  country_DPT: 'GERMANY',
};

const list = {
  outputRecordsCounter: 1,
  beneficiaryManagementBlockSwitch: 0,
  occasionalPartyMaxAmount: 0,
  beneficiariesData: [beneficiary],
  countries: [],
  states: [],
};

describe('HapoalimForeignTransferBeneficiariesSchema', () => {
  it('accepts a saved beneficiaries list', () => {
    expect(HapoalimForeignTransferBeneficiariesSchema.safeParse(list).success).toBe(true);
  });

  it('accepts a beneficiary without bank details', () => {
    const sparse = {
      ...beneficiary,
      englishBankName: null,
      accountNumber: null,
      lastTransferDate: null,
      foreignTradeBeneficiaryExtensionId: null,
    };
    expect(
      HapoalimForeignTransferBeneficiariesSchema.safeParse({ ...list, beneficiariesData: [sparse] })
        .success,
    ).toBe(true);
  });

  it('rejects a beneficiary without an id', () => {
    const { foreignTradeBeneficiaryId: _id, ...withoutId } = beneficiary;
    expect(
      HapoalimForeignTransferBeneficiariesSchema.safeParse({
        ...list,
        beneficiariesData: [withoutId],
      }).success,
    ).toBe(false);
  });

  it('rejects a field it does not know, so a changed response is noticed', () => {
    expect(
      HapoalimForeignTransferBeneficiariesSchema.safeParse({
        ...list,
        beneficiariesData: [{ ...beneficiary, newField: 'x' }],
      }).success,
    ).toBe(false);
  });
});
