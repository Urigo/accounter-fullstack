import { describe, expect, it } from 'vitest';
import type { MissingAccount } from '../../shared/ws-protocol.js';
import { UploadError } from '../graphql/upload-error.js';
import {
  accountsNotSetUpError,
  BANK_DETAILS_WARNING,
  combineMissingAccounts,
  NOT_SET_UP_WARNING,
  refusedUploadWarning,
  withLeumiDetails,
} from '../missing-accounts.js';
import type { LeumiCreditCardData, LeumiForeignData, LeumiIlsData } from '../scrapers/leumi.js';

const bare = (type: MissingAccount['type'], number: string): MissingAccount => ({
  type,
  number,
  bankNumber: null,
  branchNumber: null,
  currencies: [],
  suggestedName: `Account ${number}`,
  reason: 'NOT_SET_UP',
});

const refusedBy = (businessId: string, ...accounts: MissingAccount[]) =>
  new UploadError('not set up', undefined, { missingAccounts: [{ businessId, accounts }] });
const refused = (...accounts: MissingAccount[]) => refusedBy('b-1', ...accounts);

describe('combineMissingAccounts', () => {
  it('is empty when no upload was refused for a missing account', () => {
    expect(combineMissingAccounts([])).toEqual([]);
    expect(combineMissingAccounts([new UploadError('other')])).toEqual([]);
  });

  it('lists each account once, across uploads', () => {
    expect(
      combineMissingAccounts([
        refused(bare('BANK_ACCOUNT', '1')),
        refused(bare('BANK_ACCOUNT', '1'), bare('CREDIT_CARD', '1')),
      ]),
    ).toEqual([
      { businessId: 'b-1', accounts: [bare('BANK_ACCOUNT', '1'), bare('CREDIT_CARD', '1')] },
    ]);
  });

  it('keeps the accounts of two businesses apart, even with the same number', () => {
    const account = bare('BANK_ACCOUNT', '1');
    const errors = [refusedBy('b-1', account), refusedBy('b-2', account), refusedBy('b-1', account)];
    expect(combineMissingAccounts(errors)).toEqual([
      { businessId: 'b-1', accounts: [account] },
      { businessId: 'b-2', accounts: [account] },
    ]);
  });

  it('keeps one number at two branches apart, as each needs its own fix', () => {
    const at = (branchNumber: number | null): MissingAccount => ({
      ...bare('BANK_ACCOUNT', '111'),
      bankNumber: 12,
      branchNumber,
    });
    expect(
      combineMissingAccounts([refused(at(532), at(600)), refused(at(600), at(null))])[0]?.accounts,
    ).toEqual([at(532), at(600)]);
  });
});

describe('accountsNotSetUpError', () => {
  it('words the message by count and carries the accounts', () => {
    const missing = [{ businessId: 'b-1', accounts: [bare('BANK_ACCOUNT', '1')] }];
    const one = accountsNotSetUpError(missing);
    expect(one.message).toBe(
      '1 account is not set up in Accounter for this business. Create it in Accounter, then run this source again.',
    );
    expect(one.missingAccounts).toEqual(missing);
  });

  it('names the business, unless there are several', () => {
    const example = {
      businessId: 'b-1',
      businessName: 'Example Ltd',
      accounts: [bare('BANK_ACCOUNT', '1')],
    };
    const other = { businessId: 'b-2', accounts: [bare('BANK_ACCOUNT', '2')] };
    expect(accountsNotSetUpError([example]).message).toBe(
      '1 account is not set up in Accounter for Example Ltd. Create it in Accounter, then run this source again.',
    );
    expect(accountsNotSetUpError([example, other]).message).toBe(
      '2 accounts are not set up in Accounter. Create them in Accounter, then run this source again.',
    );
  });

  it('asks to correct bank details when nothing is missing outright', () => {
    const wrong = { ...bare('BANK_ACCOUNT', '1'), reason: 'BANK_BRANCH_MISMATCH' as const };
    expect(accountsNotSetUpError([{ businessId: 'b-1', accounts: [wrong] }]).message).toBe(
      '1 account is set up in Accounter without matching bank details. Correct its bank details in Accounter, then run this source again.',
    );
    expect(
      accountsNotSetUpError([
        { businessId: 'b-1', accounts: [wrong, bare('CREDIT_CARD', '2')] },
      ]).message,
    ).toBe(
      '2 accounts need fixing in Accounter for this business: create the ones that are missing and correct the bank details of the others, then run this source again.',
    );
  });
});

describe('refusedUploadWarning', () => {
  const refusedFor = (...reasons: MissingAccount['reason'][]) =>
    refused(...reasons.map((reason, i) => ({ ...bare('BANK_ACCOUNT', String(i)), reason })));

  it('says the account is not set up unless every refused one is there with other details', () => {
    expect(refusedUploadWarning(refusedFor('NOT_SET_UP'))).toBe(NOT_SET_UP_WARNING);
    expect(refusedUploadWarning(refusedFor('NOT_SET_UP', 'NO_BANK_DETAILS'))).toBe(
      NOT_SET_UP_WARNING,
    );
    expect(refusedUploadWarning(refusedFor('NO_BANK_DETAILS', 'BANK_BRANCH_MISMATCH'))).toBe(
      BANK_DETAILS_WARNING,
    );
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
        reason: 'NOT_SET_UP',
      },
      {
        type: 'BANK_ACCOUNT',
        number: '222',
        bankNumber: 10,
        branchNumber: null,
        currencies: ['USD'],
        suggestedName: 'Leumi 222',
        reason: 'NOT_SET_UP',
      },
      {
        type: 'CREDIT_CARD',
        number: '9999',
        bankNumber: null,
        branchNumber: null,
        currencies: ['EUR', 'ILS', 'USD'],
        suggestedName: 'Leumi card 9999',
        reason: 'NOT_SET_UP',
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
