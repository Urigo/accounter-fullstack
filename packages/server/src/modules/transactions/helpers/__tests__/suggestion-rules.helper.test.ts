import { describe, expect, it, vi } from 'vitest';
import { suggestionDataSchema } from '../../../financial-entities/helpers/business-suggestion-data-schema.helper.js';
import {
  matchBusinessBySuggestions,
  type SuggestionMatchTransaction,
} from '../suggestion-rules.helper.js';

function transaction(overrides: Partial<SuggestionMatchTransaction> = {}): SuggestionMatchTransaction {
  return { description: 'Payment to Example Ltd', amount: -100, sourceOrigin: 'POALIM', ...overrides };
}

describe('matchBusinessBySuggestions', () => {
  it('matches a phrase in the description', () => {
    expect(
      matchBusinessBySuggestions(transaction(), [
        { id: 'other', suggestion_data: { phrases: ['Something else'] } },
        { id: 'example', suggestion_data: { phrases: ['Example'] } },
      ]),
    ).toBe('example');
  });

  it('needs every phrase of a rule', () => {
    const businesses = [
      { id: 'example', suggestion_data: { transactionRules: [{ phrases: ['Payment', 'INV'] }] } },
    ];
    expect(matchBusinessBySuggestions(transaction(), businesses)).toBeNull();
    expect(
      matchBusinessBySuggestions(transaction({ description: 'Payment INV-1' }), businesses),
    ).toBe('example');
  });

  it('matches a rule by exact amount', () => {
    const businesses = [{ id: 'rent', suggestion_data: { transactionRules: [{ amount: -600 }] } }];
    expect(matchBusinessBySuggestions(transaction({ amount: -600 }), businesses)).toBe('rent');
    expect(matchBusinessBySuggestions(transaction({ amount: 600 }), businesses)).toBeNull();
  });

  it('matches a rule by source and direction', () => {
    const businesses = [
      {
        id: 'foundation',
        suggestion_data: { transactionRules: [{ sourceOrigin: 'ETHERSCAN', direction: 'INCOME' }] },
      },
    ];
    expect(
      matchBusinessBySuggestions(
        transaction({ sourceOrigin: 'ETHERSCAN', amount: 25, description: '' }),
        businesses,
      ),
    ).toBe('foundation');
    expect(
      matchBusinessBySuggestions(transaction({ sourceOrigin: 'ETHERSCAN', amount: -25 }), businesses),
    ).toBeNull();
    expect(
      matchBusinessBySuggestions(transaction({ sourceOrigin: 'POALIM', amount: 25 }), businesses),
    ).toBeNull();
  });

  it('prefers the higher priority', () => {
    expect(
      matchBusinessBySuggestions(transaction({ description: 'Income tax ni' }), [
        { id: 'tax', suggestion_data: { phrases: ['Income tax'] } },
        { id: 'deductions', suggestion_data: { phrases: ['Income tax ni'], priority: 1 } },
      ]),
    ).toBe('deductions');
  });

  it('prefers the more specific candidate at equal priority', () => {
    expect(
      matchBusinessBySuggestions(transaction({ description: 'Parking Central lot' }), [
        { id: 'parking', suggestion_data: { phrases: ['Parking'] } },
        {
          id: 'central',
          suggestion_data: { transactionRules: [{ phrases: ['Parking', 'Central'] }] },
        },
      ]),
    ).toBe('central');
  });

  it('keeps the order of the businesses between equal candidates', () => {
    expect(
      matchBusinessBySuggestions(transaction(), [
        { id: 'first', suggestion_data: { phrases: ['Example'] } },
        { id: 'second', suggestion_data: { phrases: ['Example'] } },
      ]),
    ).toBe('first');
  });

  it('skips suggestion data that does not parse', () => {
    expect(
      matchBusinessBySuggestions(transaction(), [
        { id: 'broken', suggestion_data: { phrases: ['Example'], unknownField: true } },
      ]),
    ).toBeNull();
  });

  it('parses the suggestion data once for all the transactions of a list', () => {
    const safeParse = vi.spyOn(suggestionDataSchema, 'safeParse');
    const businesses = [
      { id: 'rent', suggestion_data: { transactionRules: [{ amount: -600 }] } },
      { id: 'example', suggestion_data: { phrases: ['Example'] } },
    ];

    expect(matchBusinessBySuggestions(transaction(), businesses)).toBe('example');
    expect(
      matchBusinessBySuggestions(transaction({ description: 'Rent', amount: -600 }), businesses),
    ).toBe('rent');

    expect(safeParse).toHaveBeenCalledTimes(businesses.length);
    safeParse.mockRestore();
  });

  it('reads a new list afresh, as after a business changed', () => {
    const before = [{ id: 'example', suggestion_data: { phrases: ['Example'] } }];
    expect(matchBusinessBySuggestions(transaction(), before)).toBe('example');

    const after = [{ id: 'example', suggestion_data: { phrases: ['Something else'] } }];
    expect(matchBusinessBySuggestions(transaction(), after)).toBeNull();
  });
});
