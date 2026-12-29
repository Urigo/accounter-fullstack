import { GraphQLError } from 'graphql';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLogWriter } from '../../../../observability/log.js';
import {
  ExchangeRateNotAvailableError,
  UnsupportedCurrencyError,
} from '../../../exchange-rates/helpers/exchange.helper.js';
import { ledgerErrorTextForUser } from '../ledger-error-text.helper.js';

describe('ledgerErrorTextForUser', () => {
  let logged: string[];
  beforeEach(() => {
    logged = [];
    setLogWriter(line => {
      logged.push(line);
    });
  });
  afterEach(() => setLogWriter());

  it.each([
    new GraphQLError('Deposit has no opening transaction'),
    new ExchangeRateNotAvailableError('No exchange rates are stored on or before 2024-12-31'),
    new UnsupportedCurrencyError('New account currency XAU'),
  ])('passes on an error written for the user: %s', error => {
    expect(ledgerErrorTextForUser(error, { depositId: 'deposit-1' })).toBe(error.message);
    expect(logged).toEqual([]);
  });

  it.each([
    Object.assign(new Error('relation "deposit_events" does not exist'), { name: 'error' }),
    new TypeError("Cannot read properties of undefined (reading 'deposit_events')"),
    'deposit_events lookup failed',
  ])('hides anything else and logs it: %s', error => {
    expect(ledgerErrorTextForUser(error, { depositId: 'deposit-1' })).toBe('an unexpected error');
    const line = logged.find(entry => entry.includes('ledger-generation-unexpected-error'));
    expect(line).toContain('deposit_events');
    expect(line).toContain('deposit-1');
  });
});
