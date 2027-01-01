import { act, type ReactElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ContractReminders } from '../../components/layout/contract-reminders.js';
import { NextDeadline } from '../../components/layout/next-deadline.js';
import { ReceiptsToIssueBadge } from '../../components/layout/receipts-to-issue-badge.js';
import { ChargeFilterType } from '../../gql/graphql.js';
import { UserContext, type UserInfo } from '../../providers/user-context.js';
import { createTestEnvironment } from '../../relay/testing-environment.js';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
import { notifyContractsChanged } from '../use-on-contracts-changed.js';
import { notifyDocumentIssued } from '../use-on-document-issued.js';

const { current } = vi.hoisted(() => ({
  current: { environment: null as unknown, pageLoaded: true },
}));
vi.mock('../../relay/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  getRelayEnvironment: () => current.environment,
  useCurrentRelayEnvironment: () => current.environment,
}));
vi.mock('../use-after-page-load.js', () => ({ useAfterPageLoad: () => current.pageLoaded }));

let sent: { name: string; variables: object; quiet: unknown }[];
let counts: { receipts: number; outstanding: number; ended: number } | null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 2) });
  sent = [];
  counts = { receipts: 4, outstanding: 3, ended: 2 };
  current.pageLoaded = true;
  current.environment = createTestEnvironment((name, variables, { metadata }) => {
    sent.push({ name, variables, quiet: metadata?.quiet });
    if (!counts) {
      throw new Error('offline');
    }
    return {
      data: {
        charges: { __typename: 'ChargeConnection', totalCount: counts.receipts },
        contractsBilling: {
          __typename: 'ContractsBilling',
          id: 'billing-2026-12',
          outstandingCount: counts.outstanding,
          dueCount: 5,
        },
        contractsByFilters: Array.from({ length: counts.ended }, (_, index) => ({
          __typename: 'Contract',
          id: `contract-${index}`,
          isActive: true,
          client: {
            __typename: 'Client',
            id: `client-${index}`,
            originalBusiness: {
              __typename: 'LtdFinancialEntity',
              id: `client-${index}`,
              name: `Client ${index}`,
            },
          },
          product: 'HIVE',
          startDate: '2026-01-01',
          endDate: '2026-12-31',
          amount: { __typename: 'FinancialAmount', raw: 100 },
          issueBlocker: null,
        })),
      },
    };
  });
  return () => vi.useRealTimers();
});

/** What in the header shows something of it, for a person who works in `businessId`. */
const Readers = ({ businessId = 'business-1' }: { businessId?: string | null }): ReactElement => (
  <UserContext.Provider
    value={{
      userContext: businessId
        ? ({ context: { adminBusinessId: businessId } } as unknown as UserInfo)
        : null,
      setUserContext: () => undefined,
    }}
  >
    <NextDeadline />
    <ReceiptsToIssueBadge />
    <ContractReminders />
  </UserContext.Provider>
);
const answered = () => act(() => new Promise(resolve => setTimeout(resolve, 20)));
const contracts = (container: HTMLElement) =>
  container.querySelector('[data-slot="contract-reminders"]')?.textContent;

it('brings everything that waits with one request, once the page has loaded', async () => {
  current.pageLoaded = false;
  const { container, rerender } = renderWithRouter(<Readers />);
  await answered();
  expect(sent).toEqual([]);
  expect(container.textContent).not.toContain('to issue');

  current.pageLoaded = true;
  rerender(<Readers />);
  await answered();
  expect(sent).toEqual([
    {
      name: 'UseHeaderTasksQuery',
      variables: {
        receiptFilters: expect.objectContaining({
          chargesType: ChargeFilterType.Income,
          withPaymentsAwaitingReceipt: true,
        }),
        issueMonth: '2026-12-01',
        // The contracts the Contracts page lists, less those that were retired
        contractFilters: { ownerIds: ['business-1'], isActive: true },
      },
      // What cannot be read is left out, with no error on whatever page is open
      quiet: true,
    },
  ]);
  expect(container.textContent).toContain('Client documents due');
  expect(container.textContent).toContain('4to issue');
  expect(contracts(container)).toBe('2contracts');
});

it('waits until it is known which business the person works in', async () => {
  const { rerender } = renderWithRouter(<Readers businessId={null} />);
  await answered();
  expect(sent).toEqual([]);
  rerender(<Readers />);
  await answered();
  expect(sent).toHaveLength(1);
});

it('asks once more when a document was issued or a contract changed, and not after it is gone', async () => {
  const { container, unmount } = renderWithRouter(<Readers />);
  await answered();
  counts = { receipts: 3, outstanding: 0, ended: 2 };
  act(() => notifyDocumentIssued());
  await answered();
  expect(sent).toHaveLength(2);
  expect(container.textContent).not.toContain('Client documents');
  expect(container.textContent).toContain('3to issue');

  counts = { receipts: 3, outstanding: 0, ended: 1 };
  act(() => notifyContractsChanged());
  await answered();
  expect(sent).toHaveLength(3);
  expect(contracts(container)).toBe('1contract');

  unmount();
  act(() => notifyDocumentIssued());
  act(() => notifyContractsChanged());
  await answered();
  expect(sent).toHaveLength(3);
});

it('leaves all of it out when it cannot be read', async () => {
  counts = null;
  const { container } = renderWithRouter(<Readers />);
  await answered();
  expect(sent).toHaveLength(1);
  expect(container.textContent).not.toContain('Client documents');
  expect(container.textContent).not.toContain('to issue');
  expect(contracts(container)).toBeUndefined();
});
