import { describe, expect, it } from 'vitest';
import type { UploadPoalimDepositTaxEventsMutationVariables } from '../gql/index.js';
import {
  poalimDepositTaxEventDetailVars,
  poalimDepositTaxEventsVars,
} from '../graphql/mutations.js';
import type {
  PoalimDepositsTaxEventsPayload,
  PoalimDepositTaxEventDetailPayload,
} from '../payload-schemas/poalim-deposits-tax-events.schema.js';
import { validatePayload } from '../validate-payload.js';

const bankAccount = { bankNumber: 12, branchNumber: 615, accountNumber: 100000 };

/** Codegen types a list input as `T | T[]`; normalise so tests can index it. */
function rows(vars: UploadPoalimDepositTaxEventsMutationVariables) {
  return [vars.events].flat();
}

// Synthetic fixtures only — never lifted from a real bank capture.
const capitalized = {
  eventSerialNumber: 1,
  executingDate: 20250102,
  formattedExecutingDate: '2025-01-02T00:00:00.000Z',
  actionTypeDescription: 'תשלום ריבית ל',
  shortProductName: 'פר"י',
  taxActionTypeDescription: 'תשלום',
  taxEventAmount: 3.21,
  debitCurrencyShortedDescription: 'ש"ח',
  debitAmount: 0.5,
  crditAmount: 0,
  additionalInformationExistenceSwitch: 1,
};

// A dollar deposit: 1,250 USD of interest at 3.5 = 4,375 ILS
const action = {
  eventDate: 20250102,
  taxEventAmount: 1250,
  nisTaxEventAmount: 4375,
  eventsTaxPercent: 0,
  collectedTaxAmount: 0,
  nisPaidTaxAmount: 0,
};
const dollarDetail: PoalimDepositTaxEventDetailPayload = {
  referenceNumber: 2002,
  valueDate: 20250102,
  formattedValueDate: '2025-01-02T00:00:00.000Z',
  productId: '00000000002',
  fullProductName: 'פיקדון דו מטבעי',
  exemptionTypeDescription: 'פטור אישי לחשבון',
  payingBankNumber: 912,
  payingBranchNumber: 615,
  payingAccountNumber: 100000,
  taxCalculationMethodDescription: 'ריאלי',
  currencyShortedDescription: 'דולר',
  eventAmount: 50_000,
  exchangeRate: 3.5,
  collectionMethodDescription: 'מט"ח',
  fieldBlockTypeCode: 2,
  eventActions: [action],
};

describe('poalimDepositTaxEventDetailVars', () => {
  it('maps the detail, with the reference as a string and the dates as ISO dates', () => {
    expect(poalimDepositTaxEventDetailVars(dollarDetail)).toEqual({
      referenceNumber: '2002',
      valueDate: '2025-01-02',
      formattedValueDate: '2025-01-02T00:00:00.000Z',
      productId: '00000000002',
      fullProductName: 'פיקדון דו מטבעי',
      exemptionTypeDescription: 'פטור אישי לחשבון',
      payingBankNumber: 912,
      payingBranchNumber: 615,
      payingAccountNumber: 100000,
      taxCalculationMethodDescription: 'ריאלי',
      currencyShortedDescription: 'דולר',
      eventAmount: 50_000,
      exchangeRate: 3.5,
      collectionMethodDescription: 'מט"ח',
      fieldBlockTypeCode: 2,
      eventActionDate: '2025-01-02',
      eventActionTaxEventAmount: 1250,
      eventActionNisTaxEventAmount: 4375,
      eventActionEventsTaxPercent: 0,
      eventActionCollectedTaxAmount: 0,
      eventActionNisPaidTaxAmount: 0,
    });
  });

  it('sums several actions, keeping the highest rate and the latest date', () => {
    const vars = poalimDepositTaxEventDetailVars({
      ...dollarDetail,
      eventActions: [
        { ...action, taxEventAmount: 0.1, nisTaxEventAmount: 0.35, eventsTaxPercent: 15 },
        {
          ...action,
          eventDate: 20250103,
          taxEventAmount: 0.2,
          nisTaxEventAmount: 0.7,
          eventsTaxPercent: 25,
        },
      ],
    });
    expect(vars).toMatchObject({
      eventActionDate: '2025-01-03',
      eventActionTaxEventAmount: 0.3,
      eventActionNisTaxEventAmount: 1.05,
      eventActionEventsTaxPercent: 25,
    });
  });

  it('leaves the action fields null when the bank lists no action', () => {
    expect(poalimDepositTaxEventDetailVars({ ...dollarDetail, eventActions: [] })).toMatchObject({
      eventActionDate: null,
      eventActionTaxEventAmount: null,
      eventActionEventsTaxPercent: null,
    });
  });
});

describe('poalimDepositTaxEventsVars', () => {
  it('stamps the requested account and converts the yyyymmdd date', () => {
    const payload: PoalimDepositsTaxEventsPayload = {
      savingsAndCurrentProductsTaxEvents: [capitalized],
    };
    const [row] = rows(poalimDepositTaxEventsVars(payload, bankAccount));
    expect(row).toMatchObject({
      ...bankAccount,
      eventSerialNumber: 1,
      executingDate: '2025-01-02',
      actionTypeDescription: 'תשלום ריבית ל',
      taxEventAmount: 3.21,
      debitAmount: 0.5,
      crditAmount: 0,
    });
  });

  it('sends no detail for an event the scraper could not detail', () => {
    const [row] = rows(
      poalimDepositTaxEventsVars({ savingsAndCurrentProductsTaxEvents: [capitalized] }, bankAccount),
    );
    expect(row.detail).toBeNull();
  });

  it('sends the detail an event carries', () => {
    const [row] = rows(
      poalimDepositTaxEventsVars(
        { savingsAndCurrentProductsTaxEvents: [{ ...capitalized, detail: dollarDetail }] },
        bankAccount,
      ),
    );
    expect(row.detail).toMatchObject({ productId: '00000000002', eventAmount: 50_000 });
  });

  it('maps an empty report to no rows', () => {
    expect(
      rows(poalimDepositTaxEventsVars({ savingsAndCurrentProductsTaxEvents: [] }, bankAccount)),
    ).toEqual([]);
  });
});

describe("validatePayload('poalim-deposits-tax-event-detail')", () => {
  it('accepts a detail with the info messages', () => {
    const detail = validatePayload('poalim-deposits-tax-event-detail', {
      ...dollarDetail,
      messages: [{ messageCode: 5, messageDescription: 'לידיעה בלבד', messageTypeCode: 'I' }],
    });
    expect(detail.productId).toBe('00000000002');
  });

  it('rejects a detail missing a field the upload reads', () => {
    const { productId: _omit, ...broken } = dollarDetail;
    expect(() => validatePayload('poalim-deposits-tax-event-detail', broken)).toThrow(/productId/);
  });
});

describe("validatePayload('poalim-deposits-tax-events')", () => {
  it('accepts the report and keeps the info messages out of the way', () => {
    const payload = validatePayload('poalim-deposits-tax-events', {
      savingsAndCurrentProductsTaxEvents: [capitalized],
      messages: [{ messageCode: 5, messageDescription: 'לידיעה בלבד', messageTypeCode: 'I' }],
    });
    expect(payload.savingsAndCurrentProductsTaxEvents).toHaveLength(1);
  });

  it('rejects a row missing a field the upload reads', () => {
    const { taxEventAmount: _omit, ...broken } = capitalized;
    expect(() =>
      validatePayload('poalim-deposits-tax-events', {
        savingsAndCurrentProductsTaxEvents: [broken],
      }),
    ).toThrow(/taxEventAmount/);
  });
});
