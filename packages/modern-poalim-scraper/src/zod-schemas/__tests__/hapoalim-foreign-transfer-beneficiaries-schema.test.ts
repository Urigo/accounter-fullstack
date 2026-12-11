import { describe, expect, it } from 'vitest';
import {
  HapoalimForeignTransferBeneficiariesCoreSchema,
  HapoalimForeignTransferBeneficiariesStrictSchema,
} from '../hapoalim-foreign-transfer-beneficiaries-schema.js';
import { validateTwoTier } from '../two-tier.js';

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

describe('HapoalimForeignTransferBeneficiariesStrictSchema', () => {
  it('accepts a saved beneficiaries list', () => {
    expect(HapoalimForeignTransferBeneficiariesStrictSchema.safeParse(list).success).toBe(true);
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
      HapoalimForeignTransferBeneficiariesStrictSchema.safeParse({
        ...list,
        beneficiariesData: [sparse],
      }).success,
    ).toBe(true);
  });

  it('rejects a beneficiary without an id', () => {
    const { foreignTradeBeneficiaryId: _id, ...withoutId } = beneficiary;
    expect(
      HapoalimForeignTransferBeneficiariesStrictSchema.safeParse({
        ...list,
        beneficiariesData: [withoutId],
      }).success,
    ).toBe(false);
  });

  it('rejects a field it does not know, so a changed response is noticed', () => {
    expect(
      HapoalimForeignTransferBeneficiariesStrictSchema.safeParse({
        ...list,
        beneficiariesData: [{ ...beneficiary, newField: 'x' }],
      }).success,
    ).toBe(false);
  });
});

const validate = (raw: unknown) =>
  validateTwoTier(
    raw,
    HapoalimForeignTransferBeneficiariesStrictSchema,
    HapoalimForeignTransferBeneficiariesCoreSchema,
  );

describe('saved beneficiaries: two tiers', () => {
  it('is valid when the list matches the strict schema', () => {
    expect(validate(list)).toEqual({ data: list, isValid: true, errors: null });
  });

  it('keeps the list and names the change when a beneficiary gains a field', () => {
    const raw = { ...list, beneficiariesData: [{ ...beneficiary, newField: 'x' }] };
    const result = validate(raw);
    expect(result.data).toEqual(raw);
    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual(['beneficiariesData[0].newField: unrecognized key']);
  });

  it('keeps the list when a field it does not upload changes type', () => {
    const raw = { ...list, beneficiariesData: [{ ...beneficiary, bankCountryCode: '49' }] };
    const result = validate(raw);
    expect(result.data).toEqual(raw);
    expect(result.isValid).toBe(false);
  });

  it('keeps the list when a field the upload overwrites is null', () => {
    const result = validate({ ...list, beneficiariesData: [{ ...beneficiary, accountNumber: null }] });
    expect(result.data?.beneficiariesData[0]?.foreignTradeBeneficiaryId).toBe('000123');
  });

  it('gives no data when a field the upload overwrites is renamed', () => {
    // The server overwrites a stored beneficiary: a missing key would null the stored value.
    const { accountNumber, ...rest } = beneficiary;
    const result = validate({ ...list, beneficiariesData: [{ ...rest, iban: accountNumber }] });
    expect(result).toMatchObject({ data: null, isValid: false });
    expect(result.errors).toContain(
      'beneficiariesData[0].accountNumber: Invalid input: expected string, received undefined',
    );
  });

  it('returns no data when a beneficiary id is empty', () => {
    const result = validate({
      ...list,
      beneficiariesData: [{ ...beneficiary, foreignTradeBeneficiaryId: '' }],
    });
    expect(result).toMatchObject({ data: null, isValid: false });
  });

  it('returns no data when a beneficiary has no id', () => {
    const { foreignTradeBeneficiaryId: _id, ...withoutId } = beneficiary;
    const result = validate({ ...list, beneficiariesData: [withoutId] });
    expect(result).toMatchObject({ data: null, isValid: false });
  });
});
