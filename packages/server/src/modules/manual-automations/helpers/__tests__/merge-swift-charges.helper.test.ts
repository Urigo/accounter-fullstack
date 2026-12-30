import { describe, expect, it } from 'vitest';
import type { IGetSwiftMergeCandidatesResult } from '../../types.js';
import { buildSwiftMergePlans } from '../merge-swift-charges.helper.js';

function candidate(
  swiftChargeId: string,
  transferChargeId: string,
  match: { amount: boolean; name: boolean; hasFee?: boolean },
  overrides: Partial<IGetSwiftMergeCandidatesResult> = {},
): IGetSwiftMergeCandidatesResult {
  return {
    id: `fee-of-${swiftChargeId}`,
    charge_id: swiftChargeId,
    amount: '-7.50',
    currency: 'USD',
    event_date: '2026-11-16',
    source_description: 'Swift Fee: ACME CORP',
    swift_reference: `REF-${swiftChargeId}`,
    transfer_charge_id: transferChargeId,
    amount_match: match.amount,
    name_match: match.name,
    transfer_has_swift_fee: match.hasFee ?? false,
    ...overrides,
  };
}

describe('buildSwiftMergePlans', () => {
  it('merges a SWIFT charge into the one charge with a transfer of its amount', () => {
    expect(
      buildSwiftMergePlans([
        candidate('swift-1', 'transfer-1', { amount: true, name: false }),
        candidate('swift-1', 'other', { amount: false, name: true }),
      ]),
    ).toEqual([
      { reference: 'REF-swift-1', baseChargeId: 'transfer-1', chargeIdsToMerge: ['swift-1'] },
    ]);
  });

  it('settles several charges of the same amount by the payee name', () => {
    expect(
      buildSwiftMergePlans([
        candidate('swift-1', 'transfer-1', { amount: true, name: true }),
        candidate('swift-1', 'other', { amount: true, name: false }),
      ]),
    ).toEqual([
      { reference: 'REF-swift-1', baseChargeId: 'transfer-1', chargeIdsToMerge: ['swift-1'] },
    ]);
  });

  it('gives the fee to the one of two equal transfers that has none yet', () => {
    expect(
      buildSwiftMergePlans([
        candidate('swift-1', 'a', { amount: true, name: true, hasFee: true }),
        candidate('swift-1', 'b', { amount: true, name: true }),
      ]),
    ).toEqual([{ reference: 'REF-swift-1', baseChargeId: 'b', chargeIdsToMerge: ['swift-1'] }]);
  });

  it('leaves two fees alone when the same transfer is the only one without a fee', () => {
    expect(
      buildSwiftMergePlans(
        ['swift-1', 'swift-2'].flatMap(swift => [
          candidate(swift, 'a', { amount: true, name: true, hasFee: true }),
          candidate(swift, 'b', { amount: true, name: true }),
        ]),
      ),
    ).toEqual([]);
  });

  it('leaves a SWIFT charge alone when no single transfer charge is left', () => {
    expect(
      buildSwiftMergePlans([
        // same amount and name in two charges
        candidate('swift-1', 'a', { amount: true, name: true }),
        candidate('swift-1', 'b', { amount: true, name: true }),
        // a name alone is not enough
        candidate('swift-2', 'c', { amount: false, name: true }),
      ]),
    ).toEqual([]);
  });

  it('counts a charge once however many of its transactions match', () => {
    expect(
      buildSwiftMergePlans([
        candidate('swift-1', 'transfer-1', { amount: true, name: false }),
        candidate('swift-1', 'transfer-1', { amount: true, name: true }),
      ]),
    ).toHaveLength(1);
  });
});
