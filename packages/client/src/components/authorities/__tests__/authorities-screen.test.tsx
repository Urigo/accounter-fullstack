import { act, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockedQueryOptions } from '../../../relay/testing.js';
import { clickOn, control } from '../../../test-utils/forms.js';
import { renderWithRouter } from '../../../test-utils/render-with-router.js';
import { Authorities } from '../index.js';

/*
 * The Authorities screen as a person uses it, on made-up figures: the cards, the exports that are
 * due, the file the address opens, and a decision about a difference.
 */

const { queryMock, refresh, resolve, reopen, load, refreshRegistry, role } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  refresh: vi.fn(async () => undefined),
  resolve: vi.fn(async () => true),
  reopen: vi.fn(async () => true),
  load: vi.fn(async () => ({ id: 'snapshot-new', status: 'DRAFT', passed: true })),
  refreshRegistry: vi.fn(async () => true),
  role: { canReview: true },
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));
vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(queryMock),
}));
vi.mock('../../../relay/relay-provider.js', () => ({
  RelayProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../../../hooks/use-payroll-role.js', () => ({ usePayrollRole: () => role }));
vi.mock('../../../hooks/use-download-authority-file.js', () => ({
  useDownloadAuthorityFile: () => ({ downloadingId: null, downloadAuthorityFile: vi.fn() }),
}));
vi.mock('../../../hooks/use-authority-records.js', () => ({
  useSaveAuthorityAccount: () => ({ fetching: false, saveAuthorityAccount: vi.fn() }),
  useLoadAuthoritySnapshot: () => ({ fetching: false, loadAuthoritySnapshot: load }),
  useReplaceAuthoritySnapshotRows: () => ({
    fetching: false,
    replaceAuthoritySnapshotRows: vi.fn(),
  }),
  useReadAuthorityDocument: () => ({ fetching: false, readAuthorityDocument: vi.fn() }),
  useConfirmAuthoritySnapshot: () => ({ fetching: false, confirmAuthoritySnapshot: vi.fn() }),
  useDiscardAuthoritySnapshot: () => ({ fetching: false, discardAuthoritySnapshot: vi.fn() }),
  useResolveAuthorityDifference: () => ({ fetching: false, resolveAuthorityDifference: resolve }),
  useReopenAuthorityDifference: () => ({ fetching: false, reopenAuthorityDifference: reopen }),
  useRefreshCompanyRegistryRecord: () => ({
    fetching: false,
    refreshCompanyRegistryRecord: refreshRegistry,
  }),
}));

const difference = (status: string, amount: number | null = null, changes: object = {}) => ({
  subjectKey: 'balance:total',
  status,
  difference: amount,
  reopened: false,
  resolution: null,
  ...changes,
});

const summary = (changes: object = {}) => ({
  lastSnapshotDate: null,
  balanceDate: null,
  authorityBalance: null,
  booksBalance: null,
  balanceStatus: 'NOT_COMPARED',
  openDifferences: 0,
  draftSnapshots: 0,
  dueExports: 0,
  ...changes,
});

const VAT_VIEW = {
  key: 'VAT_BALANCE_BY_TOPIC',
  accountKind: 'VAT',
  title: 'VAT balance summary, by topic',
  location: 'VAT system, account status',
  mode: 'STATE',
  targets: ['BALANCE_LINES'],
  forms: [],
  automatic: false,
};

const SCREEN = {
  authorityAccounts: [
    {
      id: 'account-vat',
      kind: 'VAT',
      fileNumber: '514000009',
      reportingFrequency: 'MONTHLY',
      note: null,
      summary: summary({
        lastSnapshotDate: '2026-03-31',
        balanceDate: '2026-03-31',
        authorityBalance: 350,
        booksBalance: 200,
        balanceStatus: 'OPEN',
        openDifferences: 2,
        draftSnapshots: 1,
        dueExports: 1,
      }),
    },
  ],
  authorityExportRequests: [
    {
      id: 'owner:VAT_DETAILED_MOVEMENTS',
      reason: 'NEVER_LOADED',
      lastAsOfDate: null,
      daysOverdue: null,
      wholeHistory: true,
      view: {
        key: 'VAT_DETAILED_MOVEMENTS',
        accountKind: 'VAT',
        title: 'VAT detailed movements',
        location: 'VAT system, debit and credit movements',
      },
    },
  ],
  authorityViews: [
    VAT_VIEW,
    { ...VAT_VIEW, key: 'COMPANY_REGISTRY_RECORD', accountKind: 'COMPANY_RECORD', automatic: true },
  ],
};

const VAT_FILE = {
  id: 'account-vat',
  kind: 'VAT',
  balance: {
    id: 'account-vat',
    asOfDate: '2026-03-31',
    authorityBalance: 350,
    booksBalance: 200,
    booksNote: null,
    difference: difference('OPEN', 150),
    summaries: [
      {
        id: 'snapshot-1',
        asOfDate: '2026-03-31',
        total: 350,
        view: { key: VAT_VIEW.key, title: VAT_VIEW.title },
        lines: [
          {
            id: 'line-1',
            taxYear: 2026,
            topicCode: '1',
            topicLabel: 'Periodic reports',
            charge: 1200,
            interestAndLinkage: 0,
            fines: 150,
            reliefs: 0,
            payments: -1000,
            balance: 350,
          },
        ],
      },
    ],
  },
  events: {
    id: 'account-vat',
    coveredFrom: '2026-01-01',
    coveredTo: '2026-03-31',
    bankNote: null,
    rows: [
      {
        id: 'event-1',
        valueDate: '2026-03-15',
        period: '2026-02',
        taxYear: 2026,
        topicLabel: null,
        eventCode: '21',
        eventLabel: 'Payment of a report',
        meaning: 'PAYMENT',
        amount: -1000,
        reference: 'REF-1',
        matchKind: 'BANK',
        offsetAccountKind: null,
        bankMovement: {
          id: 'transaction-1',
          chargeId: '0195d2c4-7b1e-7a3c-9f00-5e1d2c3b4a59',
          date: '2026-03-15',
          amount: -1000,
          description: 'Transfer',
        },
        difference: difference('MATCH', null, { subjectKey: 'event:one' }),
      },
      {
        id: 'event-2',
        valueDate: '2026-03-20',
        period: '2026-02',
        taxYear: 2026,
        topicLabel: null,
        eventCode: '40',
        eventLabel: 'Fine for late filing',
        meaning: 'FINE',
        amount: 150,
        reference: null,
        matchKind: 'NONE',
        offsetAccountKind: null,
        bankMovement: null,
        difference: difference('OPEN', 150, { subjectKey: 'event:two' }),
      },
    ],
    bankOnly: [],
  },
  facts: [],
  notices: [],
  annualFilings: [],
  snapshots: [
    {
      id: 'snapshot-1',
      asOfDate: '2026-03-31',
      status: 'CONFIRMED',
      captureMethod: 'TYPED',
      rowCount: 1,
      createdAt: '2026-04-01T08:00:00.000Z',
      view: { key: VAT_VIEW.key, title: VAT_VIEW.title },
      check: { passed: true },
    },
  ],
};

function show(address = '/reports/authorities', file: object = VAT_FILE): HTMLElement {
  queryMock.mockImplementation(({ query }: MockedQueryOptions) => {
    const data =
      query === 'AuthoritiesQuery'
        ? SCREEN
        : query === 'AuthorityFileQuery'
          ? { authorityAccount: file }
          : null;
    return [{ data, fetching: false }, refresh];
  });
  return renderWithRouter(<Authorities />, { initialEntries: [address] }).container;
}

const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]')!;

async function type(field: HTMLTextAreaElement | HTMLInputElement, value: string): Promise<void> {
  const prototype =
    field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('the Authorities screen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    role.canReview = true;
  });

  it('shows a card for every file, also one nothing was loaded for', () => {
    const container = show();
    for (const file of ['Income tax', 'Withholding tax', 'National Insurance', 'Company record']) {
      expect(container.textContent).toContain(file);
    }
    // One card per file, whether or not the business has an account for it yet
    expect(
      [...container.querySelectorAll('button')].filter(
        button => button.textContent === 'Open the file',
      ),
    ).toHaveLength(5);
    expect(container.textContent).toContain('2 open differences');
    expect(container.textContent).toContain('1 draft to confirm');
    expect(container.textContent).toContain('No balance of this file was loaded yet.');
    // Nothing is opened until a file is chosen
    expect(queryMock.mock.calls.map(([{ query }]) => query)).toEqual(['AuthoritiesQuery']);
  });

  it('lists the exports that are due, with the way to load each', async () => {
    const container = show();
    expect(container.textContent).toContain('Exports that are due');
    expect(container.textContent).toContain('VAT detailed movements');
    expect(container.textContent).toContain('every year since the file was opened');
    await clickOn(container, 'Load');
    expect(dialog().textContent).toContain('Load what an authority shows');
  });

  it('only shows, to somebody who may not change anything', () => {
    role.canReview = false;
    const container = show('/reports/authorities?file=VAT');
    expect(control(container, 'Load an export')).toBeNull();
    expect(control(container, 'Load')).toBeNull();
    expect(control(container, 'Decide')).toBeNull();
    expect(container.textContent).toContain('At the authority');
  });

  it('opens the file of the address on its balance', () => {
    const container = show('/reports/authorities?file=VAT');
    const tabs = [...container.querySelectorAll('[role="tab"]')].map(tab => tab.textContent);
    expect(tabs).toEqual(['Balance', 'Periodic reports', 'Movements', 'Details on record', 'Snapshots']);
    expect(queryMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'AuthorityFileQuery', variables: { id: 'account-vat' } }),
    );
    expect(container.textContent).toContain('Periodic reports');
    expect(container.textContent).toContain('150.00');
    expect(control(container, 'Decide')).not.toBeNull();
  });

  it('shows each movement with what the bank has for it', () => {
    const container = show('/reports/authorities?file=VAT&tab=movements');
    expect(container.textContent).toContain('Payment of a report');
    expect(container.textContent).toContain('Found in the bank');
    expect(container.textContent).toContain('Fine for late filing');
    expect(container.textContent).toContain('Not found in the bank');
    // Only the fine is left to decide about
    expect(
      [...container.querySelectorAll('button')].filter(button => button.textContent === 'Decide'),
    ).toHaveLength(1);
    const charge = container.querySelector<HTMLAnchorElement>('a[href^="/charges/"]');
    expect(charge?.getAttribute('href')).toBe('/charges/0195d2c4-7b1e-7a3c-9f00-5e1d2c3b4a59');
  });

  it('saves a decision with its reason, and reads the file again', async () => {
    const container = show('/reports/authorities?file=VAT');
    await clickOn(container, 'Decide');
    expect(dialog().textContent).toContain('Decide about a difference');
    // No reason, no decision
    expect(control(dialog(), 'Save the decision')?.hasAttribute('disabled')).toBe(true);

    await type(dialog().querySelector('textarea')!, ' The report of March was filed after the export ');
    await clickOn(dialog(), 'Save the decision');

    expect(resolve).toHaveBeenCalledWith({
      accountId: 'account-vat',
      subjectKey: 'balance:total',
      kind: 'EXPLAINED',
      note: 'The report of March was filed after the export',
      chargeId: null,
    });
    expect(refresh).toHaveBeenCalled();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  });

  it('shows an earlier decision that no longer holds, and takes it back', async () => {
    const reopened = difference('OPEN', 180, {
      reopened: true,
      resolution: {
        kind: 'EXPLAINED',
        note: 'Timing of the March report',
        difference: 150,
        authorityValue: '350',
        booksValue: '200',
        chargeId: null,
        resolvedAt: '2026-04-02T09:00:00.000Z',
      },
    });
    const container = show('/reports/authorities?file=VAT', {
      ...VAT_FILE,
      balance: { ...VAT_FILE.balance, difference: reopened },
    });
    expect(container.textContent).toContain(
      'The amount changed after the decision, so it is open again.',
    );
    expect(container.textContent).toContain('Timing of the March report');

    await clickOn(container, 'Change');
    await clickOn(dialog(), 'Take the decision back');
    expect(reopen).toHaveBeenCalledWith('account-vat', 'balance:total');
  });

  it('refreshes the record of the Companies Registrar from its card', async () => {
    const container = show();
    await clickOn(container, 'Refresh from the registrar');
    expect(refreshRegistry).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalled();
  });
});
