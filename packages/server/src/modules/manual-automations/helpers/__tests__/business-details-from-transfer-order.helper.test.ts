import { describe, expect, it } from 'vitest';
import {
  addressFingerprint,
  normalizeAddressPart,
  planBusinessDetailsFromTransferOrder,
  transferOrderAddressLine,
  type BusinessAddressDetails,
  type TransferOrderAddress,
} from '../business-details-from-transfer-order.helper.js';

const ORDER: TransferOrderAddress = {
  street: 'EXAMPLE AVE',
  buildingNumber: '00042',
  city: 'SPRINGFIELD',
  zipCode: '12345',
  countryCode: 'USA',
};

const EMPTY: BusinessAddressDetails = { address: null, city: null, zipCode: null, country: 'GAB' };

describe('transferOrderAddressLine', () => {
  it('drops the zeros the bank pads building numbers with', () => {
    expect(transferOrderAddressLine(ORDER)).toBe('EXAMPLE AVE 42');
  });

  it('leaves out a building number of only zeros', () => {
    expect(transferOrderAddressLine({ ...ORDER, buildingNumber: '00000' })).toBe('EXAMPLE AVE');
  });

  it('is null without a street or building number', () => {
    expect(transferOrderAddressLine({ ...ORDER, street: ' ', buildingNumber: null })).toBeNull();
  });
});

describe('normalizeAddressPart', () => {
  it('ignores case, punctuation, spacing and leading zeros', () => {
    expect(normalizeAddressPart('  Example   Ave., 0042 ')).toBe('example ave 42');
  });

  it('drops a building number of only zeros', () => {
    expect(normalizeAddressPart('EXAMPLE BANK 00000')).toBe(normalizeAddressPart('Example Bank'));
  });

  it('keeps letters of any script', () => {
    expect(normalizeAddressPart('הרקמים 26')).toBe('הרקמים 26');
  });
});

describe('planBusinessDetailsFromTransferOrder', () => {
  it('fills an empty address and the placeholder country, with nothing left to ask', () => {
    expect(planBusinessDetailsFromTransferOrder(EMPTY, ORDER)).toEqual({
      paddedAddress: null,
      fill: { address: 'EXAMPLE AVE 42', city: 'SPRINGFIELD', zipCode: '12345', country: 'USA' },
      override: null,
    });
  });

  it('keeps a typed address and proposes the bank one instead', () => {
    const plan = planBusinessDetailsFromTransferOrder(
      { address: '7 Other St', city: 'Shelbyville', zipCode: null, country: 'USA' },
      ORDER,
    );
    expect(plan.fill).toBeNull();
    expect(plan.override).toEqual({
      current: { address: '7 Other St', city: 'Shelbyville', zipCode: null, country: 'USA' },
      proposed: {
        address: 'EXAMPLE AVE 42',
        city: 'SPRINGFIELD',
        zipCode: '12345',
        country: 'USA',
      },
    });
  });

  it('replaces the placeholder country even when the address is typed', () => {
    const plan = planBusinessDetailsFromTransferOrder(
      { address: '42 Example Ave', city: 'Springfield', zipCode: '12345', country: 'GAB' },
      ORDER,
    );
    expect(plan).toEqual({ paddedAddress: null, fill: { country: 'USA' }, override: null });
  });

  it('proposes, rather than replaces, a real country that differs', () => {
    const plan = planBusinessDetailsFromTransferOrder(
      { address: '42 Example Ave', city: 'Springfield', zipCode: '12345', country: 'ISR' },
      ORDER,
    );
    expect(plan.fill).toBeNull();
    expect(plan.override?.proposed.country).toBe('USA');
    expect(plan.override?.current.country).toBe('ISR');
  });

  it('does not ask about a part the bank left out', () => {
    const plan = planBusinessDetailsFromTransferOrder(
      { address: 'Example Ave 42', city: 'Springfield', zipCode: '99999', country: 'USA' },
      { ...ORDER, zipCode: null },
    );
    expect(plan).toEqual({ paddedAddress: null, fill: null, override: null });
  });

  it('leaves the country alone when the bank country did not resolve', () => {
    const plan = planBusinessDetailsFromTransferOrder(EMPTY, { ...ORDER, countryCode: null });
    expect(plan.fill).toEqual({
      address: 'EXAMPLE AVE 42',
      city: 'SPRINGFIELD',
      zipCode: '12345',
    });
    expect(plan.override).toBeNull();
  });

  it('cleans the zero-padded line an earlier run wrote, without asking', () => {
    const plan = planBusinessDetailsFromTransferOrder(
      { address: 'EXAMPLE AVE 00042', city: 'SPRINGFIELD', zipCode: '12345', country: 'USA' },
      ORDER,
    );
    expect(plan).toEqual({
      paddedAddress: 'EXAMPLE AVE 00042',
      fill: { address: 'EXAMPLE AVE 42' },
      override: null,
    });
  });

  it('does not ask about the zero padding alone', () => {
    const plan = planBusinessDetailsFromTransferOrder(
      { address: 'Example Bank 0', city: 'SPRINGFIELD', zipCode: '12345', country: 'USA' },
      { ...ORDER, street: 'EXAMPLE BANK', buildingNumber: '00000' },
    );
    expect(plan.override).toBeNull();
  });
});

describe('addressFingerprint', () => {
  it('is the same for the same address written differently', () => {
    expect(
      addressFingerprint({
        address: 'EXAMPLE AVE 00042',
        city: 'SPRINGFIELD',
        zipCode: '12345',
        country: 'usa',
      }),
    ).toBe(
      addressFingerprint({
        address: '42 Example Ave.',
        city: 'Springfield',
        zipCode: '12345',
        country: 'USA',
      }),
    );
  });

  it('differs for a different address', () => {
    const base = { address: '42 Example Ave', city: 'Springfield', zipCode: '12345', country: 'USA' };
    expect(addressFingerprint(base)).not.toBe(addressFingerprint({ ...base, address: '7 Other St' }));
  });
});
