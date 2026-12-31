// @vitest-environment happy-dom

import { act, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency, NetSuiteSyncState } from '../../../gql/schema-types.js';
import { clickOn, control } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { NetSuiteTravelReport } from '../netsuite-travel-report/index.js';

const { queryMock, refresh, sendExcess, charge } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  refresh: vi.fn(),
  sendExcess: vi.fn(async () => true),
  charge: vi.fn(async () => true),
}));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(queryMock),
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../hooks/use-workspace-features.js', () => ({
  useWorkspaceFeatures: () => ({ features: { netSuite: true }, loaded: true }),
}));
vi.mock('../../../hooks/use-netsuite-expenses.js', () => ({
  useSendExcessToNetSuite: () => ({ fetching: false, sendExcessToNetSuite: sendExcess }),
  useChargeTripToCompany: () => ({ fetching: false, chargeTripToCompany: charge }),
}));

const trip = {
  id: '7',
  name: 'MayaE061226',
  employeeName: 'Maya Example',
  destination: 'Germany',
  fromDate: '2026-12-06',
  toDate: '2026-12-10',
  comments: 'Robotics fair',
  businessTripId: 'berlin' as string | null,
  travellerId: 'maya' as string | null,
  excess: { raw: 150, currency: Currency.Ils, formatted: '₪ 150.00' } as {
    raw: number;
    currency: Currency;
    formatted: string;
  } | null,
  excessProblem: null as string | null,
  excessDocument: null as Record<string, unknown> | null,
  chargeDocument: null as Record<string, unknown> | null,
  isChargeOutdated: false,
};
const hotel = {
  id: '9001:1',
  tripId: '7' as string | null,
  employeeName: 'Maya Example',
  isMissingTrip: false,
  transactionType: 'Bill',
  transactionNumber: 'INV-1',
  date: '2026-12-10',
  entityName: 'Hotel Spree',
  accountNumber: '6200',
  accountName: 'Travel: Hotels',
  memo: 'Two rooms',
  debit: 1000,
  credit: 0,
  booksCurrency: 'ILS',
  amount: 1000,
  currency: 'ILS',
  exchangeRate: 1,
  netSuiteUrl: 'https://example.app.netsuite.com/bill',
};

/** Another company of the group, with the two accounts that charging it takes */
const us = { id: '4', name: 'Example Labs US', receivableAccountId: '90', payableAccountId: '91' };

function show(
  trips: Array<typeof trip>,
  lines: Array<typeof hotel>,
  address = '/netsuite/travel-report',
  groupCompanies: Array<{ [K in keyof typeof us]: string | null }> = [],
): HTMLElement {
  const events = [{ name: 'Robotics fair', tripIds: trips.map(({ id }) => id) }];
  queryMock.mockReturnValue([
    {
      data: {
        netSuiteTravelReport: { id: 'report', trips, events, lines },
        netSuiteSettings: { id: 'settings', groupCompanies },
      },
      fetching: false,
    },
    refresh,
  ]);
  return renderWithRouter(<NetSuiteTravelReport />, { initialEntries: [address] }).container;
}

const texts = (container: ParentNode, selector: string) =>
  [...container.querySelectorAll(selector)].map(({ textContent }) => textContent);

describe('the travel report of the NetSuite books', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists the costs of a trip with a running balance and a total', () => {
    const container = show(
      [trip],
      [hotel, { ...hotel, id: '9002:1', transactionType: 'Bill Credit', debit: 0, credit: 100 }],
    );
    expect(container.textContent).toContain('MayaE061226');
    expect(container.textContent).toContain('Robotics fair');
    expect(texts(container, 'tbody tr td:last-child')).toEqual(['₪ 1,000.00', '₪ 900.00']);
    expect(texts(container, 'tfoot td')).toEqual(['Total', '₪ 1,000.00', '₪ 100.00', '₪ 900.00']);
  });

  it('shows what was charged only for costs in another currency', () => {
    expect(texts(show([trip], [hotel]), 'th')).not.toContain('Charged');
    const container = show([trip], [
      hotel,
      { ...hotel, id: '9003:1', amount: 250, currency: 'EUR', exchangeRate: 4 },
    ]);
    expect(texts(container, 'th')).toContain('Charged');
    // before debit, credit and the balance
    expect(texts(container, 'tbody tr td:nth-last-child(4)')).toEqual(['', '€ 250.004']);
  });

  it('puts everybody who went to an event together, with their excess expenses', () => {
    const noam = { ...trip, id: '8', name: 'NoamE071226', employeeName: 'Noam Example' };
    const byEvent = '/netsuite/travel-report?by=event';
    const container = show(
      [trip, { ...noam, toDate: '2026-12-12' }, { ...noam, id: '9', excess: null }],
      [hotel, { ...hotel, id: '9005:1', tripId: '8', debit: 500 }],
      byEvent,
    );
    expect(container.textContent).toContain('Maya Example, Noam Example');
    expect(texts(container, 'tbody tr td:nth-child(2)')).toEqual(['MayaE061226', 'NoamE071226']);
    expect(texts(container, 'tbody tr td:last-child')).toEqual(['₪ 1,000.00', '₪ 1,500.00']);
    expect(container.textContent).toContain('Excess expenses of 3 trips₪ 300.00');
    expect(container.textContent).toContain('Without 1 trip that is not worked out yet');
    // each trip books its own, which the event of one trip offers right here
    expect(control(container, 'Book it in NetSuite')).toBeNull();
    expect(control(show([trip], [hotel], byEvent), 'Book it in NetSuite')).not.toBeNull();
  });

  it('warns about costs of trips that name no trip', () => {
    const container = show([trip], [hotel, { ...hotel, id: '9004:1', tripId: null, isMissingTrip: true }]);
    expect(container.textContent).toContain(
      '1 cost is on an account of trips, but no trip was chosen for it in NetSuite.',
    );
    expect(container.textContent).toContain('No trip was chosen');
  });

  describe('the excess expenses', () => {
    const excessIn = (syncState: NetSuiteSyncState, total: number) => ({
      id: 'document',
      number: 'JE1',
      syncState,
      error: null,
      netSuiteUrl: 'https://example.app.netsuite.com/journal',
      total: { raw: total },
    });

    it('are booked in NetSuite on a click', async () => {
      const container = show([trip], [hotel]);
      expect(container.textContent).toContain('₪ 150.00');
      await clickOn(container, 'Book it in NetSuite');
      expect(sendExcess).toHaveBeenCalledWith('berlin');
      expect(refresh).toHaveBeenCalled();
    });

    it('are not offered again once NetSuite has them, unless they changed', () => {
      const sent = { ...trip, excessDocument: excessIn(NetSuiteSyncState.Synced, 150) };
      expect(control(show([sent], [hotel]), 'Send again')).toBeNull();
      const changed = { ...trip, excessDocument: excessIn(NetSuiteSyncState.Synced, 120) };
      const container = show([changed], [hotel]);
      expect(container.textContent).toContain('It changed since it was sent.');
      expect(control(container, 'Send again')).not.toBeNull();
    });

    it('say what is missing to work them out', () => {
      const unknown = { ...trip, excess: null, excessProblem: 'The hotel has no nights' };
      expect(show([unknown], [hotel]).textContent).toContain('The hotel has no nights');
      const notHere = { ...trip, businessTripId: null, excess: null };
      expect(show([notHere], [hotel]).textContent).toContain('Not in Accounter yet');
    });
  });

  describe('charging another company of the group', () => {
    const page = '/netsuite/travel-report';
    const chargedIn = (syncState: NetSuiteSyncState, error: string | null = null) => ({
      id: 'charge',
      number: 'JE2',
      syncState,
      error,
      netSuiteUrl: 'https://example.app.netsuite.com/journal',
      chargedCompanyId: '4',
      chargedCompanyName: 'Example Labs US',
    });
    const dialog = () => document.body.querySelector('[role="dialog"]')!;
    const noam = {
      ...trip,
      id: '8',
      name: 'NoamE061226',
      employeeName: 'Noam Example',
      travellerId: 'noam',
    };
    const booked = { excessDocument: { id: 'excess', syncState: NetSuiteSyncState.Synced } };

    it('is offered once a company has both accounts', () => {
      expect(control(show([trip], [hotel]), 'Charge another company')).toBeNull();
      const half = { ...us, payableAccountId: null };
      expect(control(show([trip], [hotel], page, [half]), 'Charge another company')).toBeNull();
      expect(control(show([trip], [hotel], page, [us]), 'Charge another company')).not.toBeNull();
      const notHere = { ...trip, businessTripId: null, excess: null };
      expect(
        control(show([notHere], [hotel], page, [us]), 'Charge another company'),
      ).toBeNull();
    });

    it('takes everyone whom it names, unless only one is wanted', async () => {
      const elsewhere = { ...noam, id: '9', businessTripId: 'paris', travellerId: 'omer' };
      const container = show([trip, noam, elsewhere], [hotel], page, [us]);
      await clickOn(container, 'Charge another company');
      expect(dialog().textContent).toContain('Also what it cost for Noam Example');
      await clickOn(dialog(), 'Book it in NetSuite');
      expect(charge).toHaveBeenCalledWith({
        businessTripId: 'berlin',
        subsidiaryId: '4',
        employeeIds: ['maya', 'noam'],
      });
      expect(refresh).toHaveBeenCalled();

      await clickOn(container, 'Charge another company');
      await act(async () => dialog().querySelector<HTMLElement>('[role="checkbox"]')!.click());
      await clickOn(dialog(), 'Book it in NetSuite');
      expect(charge).toHaveBeenLastCalledWith({
        businessTripId: 'berlin',
        subsidiaryId: '4',
        employeeIds: ['maya'],
      });
    });

    it('says so while the excess of anybody it charges is not booked yet', async () => {
      const textFor = async (changes: Partial<typeof trip>) => {
        const container = show([{ ...trip, ...changes }], [hotel], page, [us]);
        await clickOn(container, 'Charge another company');
        const { textContent } = dialog();
        await clickOn(dialog(), 'Cancel');
        return textContent;
      };
      expect(await textFor({})).toContain('Book them first');
      expect(await textFor(booked)).not.toContain('Book them first');
      expect(await textFor({ excess: null })).not.toContain('Book them first');

      const container = show([{ ...trip, ...booked }, noam], [hotel], page, [us]);
      await clickOn(container, 'Charge another company');
      expect(dialog().textContent).toContain('Book them first');
      await act(async () => dialog().querySelector<HTMLElement>('[role="checkbox"]')!.click());
      expect(dialog().textContent).not.toContain('Book them first');
    });

    it('waits for a company when there are several', async () => {
      const uk = { ...us, id: '5', name: 'Example Labs UK' };
      await clickOn(show([trip], [hotel], page, [us, uk]), 'Charge another company');
      expect(dialog().textContent).not.toContain('Also what it cost for');
      expect(control(dialog(), 'Book it in NetSuite')).toHaveProperty('disabled', true);
    });

    it('says who bears the trip, and when that is no longer all of it', () => {
      const sent = { ...trip, chargeDocument: chargedIn(NetSuiteSyncState.Synced) };
      const container = show([sent], [hotel], page, [us]);
      expect(container.textContent).toContain('Charged to Example Labs US');
      expect(control(container, 'Change the company')).not.toBeNull();
      // the accounts were cleared in the settings since
      expect(control(show([sent], [hotel]), 'Change the company')).toBeNull();

      const changed = show([{ ...sent, isChargeOutdated: true }], [hotel], page, [us]);
      expect(changed.textContent).toContain('What it cost changed since it was charged.');
      expect(control(changed, 'Charge it again')).not.toBeNull();

      const refused = show(
        [{ ...trip, chargeDocument: chargedIn(NetSuiteSyncState.Failed, 'The period is closed') }],
        [hotel],
        page,
        [us],
      );
      expect(refused.textContent).not.toContain('Charged to');
      expect(refused.textContent).toContain('The period is closed');
      expect(control(refused, 'Charge it again')).not.toBeNull();
    });
  });
});
