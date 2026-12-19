import { describe, expect, it } from 'vitest';
import { filterSimilarCharges } from '../similar-charges.helper.js';

describe('filterSimilarCharges', () => {
  const SECURITY_A = 'security-a';
  const SECURITY_B = 'security-b';
  const SECURITY_C = 'security-c';

  it('keeps offsetting-pair charges that resolve to the same security', () => {
    const source = { mainBusinessId: SECURITY_A, allBusinessIds: [SECURITY_A, SECURITY_B] };
    const resolved = [
      // Different offsetting partner, same exposed security.
      {
        charge: { id: 'same-main' },
        businesses: { mainBusinessId: SECURITY_A, allBusinessIds: [SECURITY_A, SECURITY_C] },
      },
      // Contains security-a only as the offsetting leg; its counterparty is security-c.
      {
        charge: { id: 'a-is-offsetting' },
        businesses: { mainBusinessId: SECURITY_C, allBusinessIds: [SECURITY_A, SECURITY_C] },
      },
      // Unrelated counterparty.
      {
        charge: { id: 'unrelated' },
        businesses: { mainBusinessId: SECURITY_C, allBusinessIds: [SECURITY_C] },
      },
      // Same set of counterparties as the source.
      {
        charge: { id: 'same-set' },
        businesses: { mainBusinessId: SECURITY_B, allBusinessIds: [SECURITY_A, SECURITY_B] },
      },
    ];

    expect(filterSimilarCharges(resolved, source).map(charge => charge.id)).toEqual([
      'same-main',
      'same-set',
    ]);
  });

  it('keeps a distribution charge that books an execution for the same security', () => {
    const source = { mainBusinessId: SECURITY_A, allBusinessIds: [SECURITY_A] };
    const resolved = [
      {
        charge: { id: 'distribution' },
        businesses: { mainBusinessId: SECURITY_A, allBusinessIds: [SECURITY_A] },
      },
      {
        charge: { id: 'regular-charge' },
        businesses: { mainBusinessId: SECURITY_A, allBusinessIds: [SECURITY_A] },
      },
      {
        charge: { id: 'other-security' },
        businesses: { mainBusinessId: SECURITY_B, allBusinessIds: [SECURITY_B] },
      },
    ];

    expect(filterSimilarCharges(resolved, source).map(charge => charge.id)).toEqual([
      'distribution',
      'regular-charge',
    ]);
  });

  it('matches only the main business when the lookup has no source business set', () => {
    const resolved = [
      {
        charge: { id: 'same-main' },
        businesses: { mainBusinessId: SECURITY_A, allBusinessIds: [SECURITY_A, SECURITY_B] },
      },
      {
        charge: { id: 'no-counterparty' },
        businesses: { mainBusinessId: null, allBusinessIds: [] },
      },
      {
        charge: { id: 'other' },
        businesses: { mainBusinessId: SECURITY_B, allBusinessIds: [SECURITY_B] },
      },
    ];

    expect(
      filterSimilarCharges(resolved, {
        mainBusinessId: SECURITY_A,
        allBusinessIds: null,
      }).map(charge => charge.id),
    ).toEqual(['same-main']);
  });

  it('keeps a charge with the same counterparty set when the source has no main business', () => {
    const source = { mainBusinessId: null, allBusinessIds: [SECURITY_A, SECURITY_B] };
    const resolved = [
      {
        charge: { id: 'same-set' },
        businesses: { mainBusinessId: null, allBusinessIds: [SECURITY_B, SECURITY_A] },
      },
      {
        charge: { id: 'subset' },
        businesses: { mainBusinessId: SECURITY_A, allBusinessIds: [SECURITY_A] },
      },
    ];

    expect(filterSimilarCharges(resolved, source).map(charge => charge.id)).toEqual(['same-set']);
  });
});
