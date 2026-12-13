import { describe, expect, it } from 'vitest';
import {
  currentBeneficiaryAddress,
  planPoalimSwiftRefresh,
  type StoredPoalimSwift,
} from '../poalim-swift-refresh.helper.js';

// Synthetic values only
const stored: StoredPoalimSwift = {
  id: 'swift-1',
  swift_status_code: '0W',
  swift_status_desc: 'Pending',
  document_type_code: null,
  data_origin_code: '1',
  beneficiary_english_street_name: '1 OLD STREET',
  beneficiary_english_city_name: 'OLDTOWN 12345',
  beneficiary_english_country_name: 'EXAMPLELAND',
  latest_beneficiary_english_street_name: null,
  latest_beneficiary_english_city_name: null,
  latest_beneficiary_english_country_name: null,
  latest_beneficiary_address_seen_at: null,
};

const same = {
  swiftStatusCode: '0W',
  swiftStatusDesc: 'Pending',
  documentTypeCode: null,
  dataOriginCode: '1',
  beneficiaryEnglishStreetName: '1 OLD STREET',
  beneficiaryEnglishCityName: 'OLDTOWN 12345',
  beneficiaryEnglishCountryName: 'EXAMPLELAND',
};

describe('planPoalimSwiftRefresh', () => {
  it('has nothing to do when the bank says what is stored', () => {
    expect(planPoalimSwiftRefresh(stored, same)).toBeNull();
  });

  it('follows the bank status and codes', () => {
    expect(
      planPoalimSwiftRefresh(stored, {
        ...same,
        swiftStatusCode: '0Y',
        swiftStatusDesc: 'Executed',
        documentTypeCode: 2,
        dataOriginCode: '2',
      }),
    ).toEqual({
      id: 'swift-1',
      swiftStatusCode: '0Y',
      swiftStatusDesc: 'Executed',
      documentTypeCode: 2,
      dataOriginCode: '2',
      latestAddress: null,
    });
  });

  it('never erases a stored value with a blank one', () => {
    expect(
      planPoalimSwiftRefresh(stored, { ...same, swiftStatusCode: ' ', dataOriginCode: null }),
    ).toBeNull();
  });

  it('saves a new beneficiary address as the latest, keeping the country it lacks', () => {
    expect(
      planPoalimSwiftRefresh(stored, {
        ...same,
        beneficiaryEnglishStreetName: '2 NEW AVENUE',
        beneficiaryEnglishCountryName: ' ',
      })?.latestAddress,
    ).toEqual({ street: '2 NEW AVENUE', city: 'OLDTOWN 12345', country: 'EXAMPLELAND' });
  });

  it('compares with the latest address once there is one', () => {
    const withLatest: StoredPoalimSwift = {
      ...stored,
      latest_beneficiary_english_street_name: '2 NEW AVENUE',
      latest_beneficiary_english_city_name: 'NEWTOWN 67890',
      latest_beneficiary_english_country_name: 'EXAMPLELAND',
      latest_beneficiary_address_seen_at: new Date('2026-12-08T00:00:00Z'),
    };
    expect(
      planPoalimSwiftRefresh(withLatest, {
        ...same,
        beneficiaryEnglishStreetName: '2 NEW AVENUE',
        beneficiaryEnglishCityName: 'NEWTOWN 67890',
      }),
    ).toBeNull();
    expect(currentBeneficiaryAddress(withLatest).street).toBe('2 NEW AVENUE');
  });

  it('does not treat a missing address as a new one', () => {
    expect(
      planPoalimSwiftRefresh(stored, {
        ...same,
        beneficiaryEnglishStreetName: ' ',
        beneficiaryEnglishCityName: null,
      }),
    ).toBeNull();
  });
});
