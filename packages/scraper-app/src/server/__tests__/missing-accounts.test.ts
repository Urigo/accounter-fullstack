import { describe, expect, it } from 'vitest';
import type { MissingAccount } from '../../shared/ws-protocol.js';
import { UploadError } from '../graphql/upload-error.js';
import { accountsNotSetUpError, combineMissingAccounts, withLeumiDetails } from '../missing-accounts.js';
import type { LeumiCreditCardData, LeumiForeignData, LeumiIlsData } from '../scrapers/leumi.js';

const bare = (type: MissingAccount['type'], number: string): MissingAccount => ({
  type,
  number,
  bankNumber: null,
  branchNumber: null,
  currencies: [],
  suggestedName: `Account ${number}`,
});

const refused = (...accounts: MissingAccount[]) =>
  new UploadError('not set up', undefined, { missingAccounts: { businessId: 'b-1', accounts } });

describe('combineMissingAccounts', () => {
  it('is null when no upload was refused for a missing account', () => {
    expect(combineMissingAccounts([])).toBeNull();
    expect(combineMissingAccounts([new UploadError('other')])).toBeNull();
  });

  it('lists each account once, across uploads', () => {
    expect(
      combineMissingAccounts([
        refused(bare('BANK_ACCOUNT', '1')),
        refused(bare('BANK_ACCOUNT', '1'), bare('CREDIT_CARD', '1')),
      ]),
    ).toEqual({
      businessId: 'b-1',
      accounts: [bare('BANK_ACCOUNT', '1'), bare('CREDIT_CARD', '1')],
    });
  });
});

describe('accountsNotSetUpError', () => {
  it('words the message by count and carries the accounts', () => {
    const one = accountsNotSetUpError({ businessId: 'b-1', accounts: [bare('BANK_ACCOUNT', '1')] });
    expect(one.message).toBe(
      '1 account is not set up in Accounter for this business. Create it in Accounter, then run this source again.',
    );
    expect(one.missingAccounts?.accounts).toHaveLength(1);
  });
});

describe('withLeumiDetails', () => {
  const data = {
    ilsData: [{ accountNumber: '111', branchNumber: 800, transactions: [] }] as LeumiIlsData[],
    foreignData: [
      { accountNumber: '111', branchNumber: null, activity: { currency: 'EUR' } },
      { accountNumber: '222', branchNumber: null, activity: { currency: 'USD' } },
    ] as unknown as LeumiForeignData[],
    creditCardData: [
      { cardLast4: '9999', transactions: [{ chargeCurrency: 'USD' }, { chargeCurrency: 'ILS' }] },
      { cardLast4: '9999', transactions: [{ chargeCurrency: 'EUR' }] },
    ] as unknown as LeumiCreditCardData[],
  };

  it('adds the bank, branch, currencies and a name', () => {
    const { accounts } = withLeumiDetails(
      {
        businessId: 'b-1',
        accounts: [bare('BANK_ACCOUNT', '111'), bare('BANK_ACCOUNT', '222'), bare('CREDIT_CARD', '9999')],
      },
      data,
    );
    expect(accounts).toEqual([
      {
        type: 'BANK_ACCOUNT',
        number: '111',
        bankNumber: 10,
        branchNumber: 800,
        currencies: ['ILS', 'EUR'],
        suggestedName: 'Leumi 111',
      },
      {
        type: 'BANK_ACCOUNT',
        number: '222',
        bankNumber: 10,
        branchNumber: null,
        currencies: ['USD'],
        suggestedName: 'Leumi 222',
      },
      {
        type: 'CREDIT_CARD',
        number: '9999',
        bankNumber: null,
        branchNumber: null,
        currencies: ['EUR', 'ILS', 'USD'],
        suggestedName: 'Leumi card 9999',
      },
    ]);
  });

  it('matches a number only against data of its own type, and leaves an unknown one as it is', () => {
    const { accounts } = withLeumiDetails(
      { businessId: 'b-1', accounts: [bare('CREDIT_CARD', '111'), bare('BANK_ACCOUNT', '9999')] },
      data,
    );
    expect(accounts).toEqual([bare('CREDIT_CARD', '111'), bare('BANK_ACCOUNT', '9999')]);
  });
});
