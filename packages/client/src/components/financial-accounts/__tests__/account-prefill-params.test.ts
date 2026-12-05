import { describe, expect, it } from 'vitest';
import { Currency, FinancialAccountType } from '@/gql/graphql.js';
import { parseAccountPrefill, withoutAccountPrefill } from '../account-prefill-params.js';

const params = (query: string) => new URLSearchParams(query);

describe('parseAccountPrefill', () => {
  it('is null unless the link asks for a new account', () => {
    expect(parseAccountPrefill(params('tab=accounts&number=123'))).toBeNull();
    expect(parseAccountPrefill(params('newAccount=true&number=123'))).toBeNull();
  });

  it('reads every field of a bank account link', () => {
    expect(
      parseAccountPrefill(
        params(
          'newAccount=1&type=BANK_ACCOUNT&number=12345&name=Leumi%2012345&bankNumber=10&branchNumber=800&currencies=ILS,usd',
        ),
      ),
    ).toEqual({
      type: FinancialAccountType.BankAccount,
      number: '12345',
      name: 'Leumi 12345',
      bankNumber: 10,
      branchNumber: 800,
      currencies: [Currency.Ils, Currency.Usd],
    });
  });

  it('reads a card, including a masked card number', () => {
    expect(
      parseAccountPrefill(params('newAccount=1&type=CREDIT_CARD&number=123456xxxxxx1234')),
    ).toEqual({ type: FinancialAccountType.CreditCard, number: '123456xxxxxx1234' });
  });

  it('leaves out values that do not fit, and keeps the rest', () => {
    expect(
      parseAccountPrefill(
        params(
          'newAccount=1&type=CRYPTO_WALLET&number=12%3Cb%3E&bankNumber=-1&branchNumber=8.5&currencies=XXX,EUR,EUR&name=Card',
        ),
      ),
    ).toEqual({ name: 'Card', currencies: [Currency.Eur] });
  });

  it('caps the name', () => {
    const prefill = parseAccountPrefill(params(`newAccount=1&name=${'a'.repeat(500)}`));
    expect(prefill?.name).toHaveLength(100);
  });
});

describe('withoutAccountPrefill', () => {
  it('drops the prefill params and keeps the others', () => {
    expect(
      withoutAccountPrefill(
        params('tab=accounts&newAccount=1&type=CREDIT_CARD&number=1234&currencies=ILS&year=2026'),
      ).toString(),
    ).toBe('tab=accounts&year=2026');
  });
});
