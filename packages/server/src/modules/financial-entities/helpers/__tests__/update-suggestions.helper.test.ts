import { describe, expect, it } from 'vitest';
import { updateSuggestions } from '../businesses.helper.js';

describe('updateSuggestions', () => {
  it('replaces the transaction rules when new ones are given', () => {
    expect(
      updateSuggestions(
        { transactionRules: [{ amount: -600 }] },
        { transactionRules: [{ phrases: ['OLD'] }] },
      ).transactionRules,
    ).toEqual([{ amount: -600 }]);
  });

  it('keeps the transaction rules when none are given', () => {
    expect(
      updateSuggestions({ phrases: ['NEW'] }, { transactionRules: [{ phrases: ['A', 'B'] }] }),
    ).toMatchObject({ phrases: ['NEW'], transactionRules: [{ phrases: ['A', 'B'] }] });
  });

  it('adds the new rules to the current ones when merging', () => {
    expect(
      updateSuggestions(
        { transactionRules: [{ sourceOrigin: 'ETHERSCAN', direction: 'INCOME' }] },
        { transactionRules: [{ amount: -600 }] },
        true,
      ).transactionRules,
    ).toEqual([{ amount: -600 }, { sourceOrigin: 'ETHERSCAN', direction: 'INCOME' }]);
  });

  it('clears the transaction rules with an empty list', () => {
    expect(
      updateSuggestions({ transactionRules: [] }, { transactionRules: [{ amount: -600 }] })
        .transactionRules,
    ).toBeUndefined();
  });

  it('rejects a rule without phrases, amount or source', () => {
    expect(() => updateSuggestions({ transactionRules: [{ direction: 'INCOME' }] })).toThrow(
      'Invalid business suggestions format',
    );
  });

  it('keeps the email ingestion settings, which are not edited here', () => {
    expect(
      updateSuggestions(
        { phrases: ['NEW'] },
        { emailIngestion: { ownDomains: ['example.com'] } },
      ).emailIngestion,
    ).toEqual({ ownDomains: ['example.com'] });
  });
});
