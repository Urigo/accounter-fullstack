import { act, type ReactElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { NextDeadline } from '../../components/layout/next-deadline.js';
import { ReceiptsToIssueBadge } from '../../components/layout/receipts-to-issue-badge.js';
import { ChargeFilterType } from '../../gql/graphql.js';
import { createTestEnvironment } from '../../relay/testing-environment.js';
import { renderWithRouter } from '../../test-utils/render-with-router.js';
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
let counts: { receipts: number; outstanding: number } | null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 2) });
  sent = [];
  counts = { receipts: 4, outstanding: 3 };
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
      },
    };
  });
  return () => vi.useRealTimers();
});

/** What in the header shows a count of it. */
const Readers = (): ReactElement => (
  <>
    <NextDeadline />
    <ReceiptsToIssueBadge />
  </>
);
const answered = () => act(() => new Promise(resolve => setTimeout(resolve, 20)));

it('brings every count of the header with one request, once the page has loaded', async () => {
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
      name: 'UseDocumentsToIssueQuery',
      variables: {
        receiptFilters: expect.objectContaining({
          chargesType: ChargeFilterType.Income,
          withPaymentsAwaitingReceipt: true,
        }),
        issueMonth: '2026-12-01',
      },
      // A count that cannot be read is left out, with no error on whatever page is open
      quiet: true,
    },
  ]);
  expect(container.textContent).toContain('Client documents due');
  expect(container.textContent).toContain('4to issue');
});

it('asks once more whenever a document was issued, and not after it is gone', async () => {
  const { container, unmount } = renderWithRouter(<Readers />);
  await answered();
  counts = { receipts: 3, outstanding: 0 };
  act(() => notifyDocumentIssued());
  await answered();
  expect(sent).toHaveLength(2);
  expect(container.textContent).not.toContain('Client documents');
  expect(container.textContent).toContain('3to issue');

  unmount();
  act(() => notifyDocumentIssued());
  await answered();
  expect(sent).toHaveLength(2);
});

it('leaves both out when they cannot be read', async () => {
  counts = null;
  const { container } = renderWithRouter(<Readers />);
  await answered();
  expect(sent).toHaveLength(1);
  expect(container.textContent).not.toContain('Client documents');
  expect(container.textContent).not.toContain('to issue');
});
