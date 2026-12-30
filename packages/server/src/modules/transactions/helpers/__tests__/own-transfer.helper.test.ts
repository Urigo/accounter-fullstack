import { describe, expect, it } from 'vitest';
import {
  AMBIGUOUS_TRANSFER_MATCH_SCORE,
  ownTransferCounterparty,
  ownTransferMatches,
  resolveOwnTransfers,
  SINGLE_TRANSFER_MATCH_SCORE,
  type OwnTransferCandidate,
} from '../own-transfer.helper.js';

const WALLET = 'wallet-business';
const BANK = 'bank-business';
const BUSINESS_BY_ORIGIN = { PAYONEER: WALLET, POALIM: BANK };

function candidate(overrides: Partial<OwnTransferCandidate> = {}): OwnTransferCandidate {
  return {
    withdrawal_id: 'w1',
    withdrawal_charge_id: 'charge-w1',
    withdrawal_business_id: null,
    withdrawal_origin: 'PAYONEER',
    withdrawal_reference: '111',
    withdrawal_description: 'Withdrawal to bank',
    withdrawal_date: '2024-03-04',
    withdrawal_amount: '-980.00',
    currency: 'USD',
    withdrawal_charge_main_transactions: 1,
    deposit_id: 'd1',
    deposit_charge_id: 'charge-d1',
    deposit_business_id: null,
    deposit_origin: 'POALIM',
    deposit_description: 'Transfer EXAMPLE SOF',
    deposit_date: '2024-03-06',
    deposit_amount: '972.50',
    deposit_charge_fees: '7.50',
    deposit_charge_main_transactions: 1,
    has_documents: false,
    ...overrides,
  };
}
const resolve = (...candidates: OwnTransferCandidate[]) =>
  resolveOwnTransfers(candidates, BUSINESS_BY_ORIGIN);

describe('own transfers', () => {
  it("gives each side the other account's business", () => {
    const transfers = resolve(candidate());

    expect(ownTransferCounterparty('w1', transfers)).toBe(BANK);
    expect(ownTransferCounterparty('d1', transfers)).toBe(WALLET);
    expect(ownTransferCounterparty('other', transfers)).toBeNull();
  });

  it('matches the two charges with each other', () => {
    const transfers = resolve(candidate());

    expect(ownTransferMatches('charge-w1', transfers)).toEqual([
      { chargeId: 'charge-d1', confidenceScore: SINGLE_TRANSFER_MATCH_SCORE },
    ]);
    expect(ownTransferMatches('charge-d1', transfers)).toEqual([
      { chargeId: 'charge-w1', confidenceScore: SINGLE_TRANSFER_MATCH_SCORE },
    ]);
  });

  it('offers every charge that fits when two transfers are of one amount', () => {
    const second = { deposit_id: 'd2', deposit_charge_id: 'charge-d2' };
    const transfers = resolve(candidate(), candidate(second));

    expect(ownTransferMatches('charge-w1', transfers)).toEqual([
      { chargeId: 'charge-d1', confidenceScore: AMBIGUOUS_TRANSFER_MATCH_SCORE },
      { chargeId: 'charge-d2', confidenceScore: AMBIGUOUS_TRANSFER_MATCH_SCORE },
    ]);
    // Whichever it is, the counterparty is the same
    expect(ownTransferCounterparty('w1', transfers)).toBe(BANK);
  });

  it('keeps the counterparties and drops the match once the sides are merged', () => {
    const transfers = resolve(
      candidate({
        deposit_charge_id: 'charge-w1',
        withdrawal_charge_main_transactions: 2,
        deposit_charge_main_transactions: 2,
      }),
    );

    expect(ownTransferCounterparty('w1', transfers)).toBe(BANK);
    expect(ownTransferCounterparty('d1', transfers)).toBe(WALLET);
    expect(ownTransferMatches('charge-w1', transfers)).toEqual([]);
  });

  it('leaves out a side whose charge already holds another main transaction', () => {
    expect(resolve(candidate({ deposit_charge_main_transactions: 2 }))).toEqual([]);
    expect(resolve(candidate({ withdrawal_charge_main_transactions: 2 }))).toEqual([]);
  });

  it('leaves out a side whose counterparty is set to someone else', () => {
    expect(resolve(candidate({ deposit_business_id: 'customer' }))).toEqual([]);
    expect(resolve(candidate({ withdrawal_business_id: 'supplier' }))).toEqual([]);
    expect(resolve(candidate({ deposit_business_id: WALLET }))).toHaveLength(1);
  });

  it('leaves out a transfer when an account has no business in the books', () => {
    expect(resolve(candidate({ deposit_origin: 'LEUMI' }))).toEqual([]);
    expect(resolveOwnTransfers([candidate()], { POALIM: BANK, PAYONEER: null })).toEqual([]);
  });
});
