import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DevelopmentArea,
  Report901aForm908Status,
  Report901aIssueSeverity,
  Report901aRowKind,
} from '../../../../../gql/schema-types.js';
import { Form901aReport } from '../index.js';

const { useQueryMock, navigateMock, location } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  navigateMock: vi.fn(),
  location: { search: '?year=2024' },
}));

vi.mock('../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../relay/testing.js')).mockedSectionQuery(
    useQueryMock,
  ),
}));

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

vi.mock('react-router', () => ({
  useNavigate: () => navigateMock,
  useSearchParams: () => [new URLSearchParams(location.search)],
  Link: ({ children }: { children: React.ReactNode }) => React.createElement('a', null, children),
}));

vi.mock('../../../../ui/select.js', () => ({
  Select: ({ children }: { children: React.ReactNode }) =>
    React.createElement('div', null, children),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const issue = (id: string, severity: Report901aIssueSeverity, message: string, code = id) => ({
  id,
  code,
  severity,
  message,
});

/** The error the server emits along with revenue that has no customer or country */
const unattributedIssue = issue(
  'unattributed',
  Report901aIssueSeverity.Error,
  'UNATTRIBUTED-ISSUE-MESSAGE',
  'UNATTRIBUTED_REVENUE',
);

function report(overrides: Record<string, unknown> = {}) {
  return {
    id: 'r',
    year: 2024,
    required: true,
    populationSourceYear: 2023,
    unattributedRevenue: { raw: 0 },
    unattributedSharePercent: 0,
    issues: [],
    header: {
      id: 'h',
      companyName: 'חברת בדיקה',
      taxFileNumber: '514000000',
      address: null,
      activityDomain: null,
      assessingOffice: null,
      form908Status: Report901aForm908Status.NotRequired,
      form908FiledOn: null,
      developmentArea: DevelopmentArea.Other,
    },
    rows: [
      {
        id: 'il',
        kind: Report901aRowKind.Israel,
        marketCode: 'ISR',
        marketName: 'ישראל',
        revenue: { raw: 100 },
        sharePercent: 100,
        markOnForm: null,
      },
      {
        id: 'other',
        kind: Report901aRowKind.OtherMarkets,
        marketCode: null,
        marketName: null,
        revenue: { raw: 0 },
        sharePercent: 0,
        markOnForm: false,
      },
    ],
    total: { raw: 100 },
    competitiveness: {
      id: 'c',
      met: null,
      sectorConditionComputed: false,
      singleMarketCap: {
        met: false,
        marketCode: 'ISR',
        marketName: 'ישראל',
        sharePercent: 100,
        maxSharePercent: 75,
      },
      largeMarket: {
        met: false,
        marketCode: null,
        marketName: null,
        sharePercent: null,
        requiredSharePercent: 25,
      },
    },
    ...overrides,
  };
}

let root: Root | undefined;
let container: HTMLDivElement | undefined;

async function render(data: unknown): Promise<HTMLElement> {
  useQueryMock.mockReturnValue([{ data: { report901a: data }, fetching: false }]);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(<Form901aReport />));
  return container;
}

const printButton = (el: HTMLElement) =>
  [...el.querySelectorAll('button')].find(button => button.textContent?.includes('Print'))!;

describe('Form901aReport', () => {
  let printSpy: ReturnType<typeof vi.fn>;
  let confirmSpy: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    printSpy = vi.fn();
    confirmSpy = vi.fn();
    window.print = printSpy as unknown as typeof window.print;
    window.confirm = confirmSpy as unknown as typeof window.confirm;
    navigateMock.mockClear();
    useQueryMock.mockReset();
    location.search = '?year=2024';
  });
  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = undefined;
    vi.restoreAllMocks();
  });

  it('queries the year from the URL, without an owner', async () => {
    await render(report());
    expect(useQueryMock.mock.calls[0][0].variables).toEqual({ year: 2024 });
  });

  it('shows the form without a banner when it is required', async () => {
    const el = await render(report());
    expect(el.querySelector('[data-testid="form-901a-sheet"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="not-required-banner"]')).toBeNull();
  });

  it('shows a banner, and still the document, when the form is not required', async () => {
    const el = await render(report({ required: false }));
    expect(el.querySelector('[data-testid="not-required-banner"]')?.textContent).toContain(
      'not required for 2024',
    );
    expect(el.querySelector('[data-testid="form-901a-sheet"]')).not.toBeNull();
  });

  it('hides everything but the form in print', async () => {
    const el = await render(
      report({
        required: false,
        unattributedRevenue: { raw: 5000 },
        unattributedSharePercent: 4.5,
        issues: [unattributedIssue, issue('w', Report901aIssueSeverity.Warning, 'Check this')],
      }),
    );
    const screenOnly = [
      ['controls', el.querySelector('[data-testid="report-controls"]')],
      ['not-required banner', el.querySelector('[data-testid="not-required-banner"]')],
      ['issues panel', el.querySelector('[data-testid="form-901a-issues"]')],
      ['unattributed callout', el.querySelector('[data-testid="unattributed-revenue"]')],
      ['competitiveness', el.querySelector('[data-testid="competitiveness-note"]')],
      ['population footnote', el.querySelector('[data-testid="population-footnote"]')],
      ['print button', printButton(el)],
    ] as const;
    for (const [name, element] of screenOnly) {
      expect(element, name).not.toBeNull();
      // the unattributed callout is inside the issues panel, which is hidden as a whole
      const hidden = element!.closest('.print\\:hidden');
      expect(hidden, name).not.toBeNull();
    }
    // the form itself is not
    expect(
      el.querySelector('[data-testid="form-901a-sheet"]')!.closest('.print\\:hidden'),
    ).toBeNull();
  });

  it('hides the loading spinner in print', async () => {
    useQueryMock.mockReturnValue([{ data: undefined, fetching: true }]);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root!.render(<Form901aReport />));
    const spinner = container.querySelector('svg.print\\:hidden');
    expect(spinner).not.toBeNull();
  });

  it('replaces an invalid or missing ?year= with the resolved year, once it is valid it leaves the URL alone', async () => {
    const fallback = new Date().getFullYear() - 1;

    location.search = '?year=2001';
    await render(report());
    expect(navigateMock).toHaveBeenCalledWith(`/reports/901a?year=${fallback}`, { replace: true });

    navigateMock.mockClear();
    act(() => root?.unmount());
    container?.remove();
    location.search = '';
    await render(report());
    expect(navigateMock).toHaveBeenCalledWith(`/reports/901a?year=${fallback}`, { replace: true });

    navigateMock.mockClear();
    act(() => root?.unmount());
    container?.remove();
    location.search = '?year=2024';
    await render(report());
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('groups the issues by severity and shows the unattributed revenue callout', async () => {
    const el = await render(
      report({
        unattributedRevenue: { raw: 5000 },
        unattributedSharePercent: 4.5,
        issues: [
          unattributedIssue,
          issue('w', Report901aIssueSeverity.Warning, 'A warning'),
          issue('e', Report901aIssueSeverity.Error, 'An error'),
        ],
      }),
    );
    expect(el.querySelector('[data-testid="issues-error"]')?.textContent).toContain('An error');
    expect(el.querySelector('[data-testid="issues-warning"]')?.textContent).toContain('A warning');
    expect(el.querySelector('[data-testid="issues-info"]')).toBeNull();
    expect(el.querySelector('[data-testid="issues-error"]')?.textContent).not.toContain(
      'UNATTRIBUTED-ISSUE-MESSAGE',
    );
    expect(el.querySelector('[data-testid="unattributed-revenue"]')?.textContent).toContain(
      '5,000',
    );
  });

  it('shows the unattributed revenue once: the callout, not also as an error in the list', async () => {
    const el = await render(
      report({
        unattributedRevenue: { raw: 5000 },
        unattributedSharePercent: 4.5,
        issues: [unattributedIssue],
      }),
    );
    expect(el.querySelector('[data-testid="unattributed-revenue"]')).not.toBeNull();
    // it was the only issue, so there is no error group left
    expect(el.querySelector('[data-testid="issues-error"]')).toBeNull();
    expect(el.textContent).not.toContain('UNATTRIBUTED-ISSUE-MESSAGE');
  });

  it('still asks before printing when the unattributed revenue is the only error', async () => {
    confirmSpy.mockReturnValueOnce(false);
    const el = await render(
      report({
        unattributedRevenue: { raw: 5000 },
        unattributedSharePercent: 4.5,
        issues: [unattributedIssue],
      }),
    );
    await act(async () => printButton(el).click());
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy.mock.calls[0][0]).toContain('1 unresolved error');
    expect(printSpy).not.toHaveBeenCalled();
  });

  it('prints straight away when there are no errors', async () => {
    const el = await render(
      report({ issues: [issue('w', Report901aIssueSeverity.Warning, 'A warning')] }),
    );
    await act(async () => printButton(el).click());
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('asks before printing with errors, and prints only when confirmed', async () => {
    confirmSpy.mockReturnValueOnce(false).mockReturnValueOnce(true);
    const el = await render(
      report({ issues: [issue('e', Report901aIssueSeverity.Error, 'An error')] }),
    );
    await act(async () => printButton(el).click());
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(printSpy).not.toHaveBeenCalled();

    await act(async () => printButton(el).click());
    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('summarises the competitiveness tests, including the undetermined verdict', async () => {
    const el = await render(report());
    const note = el.querySelector('[data-testid="competitiveness-note"]')!.textContent!;
    expect(note).toContain('Undetermined');
    expect(note).toContain('75%');
    expect(note).toContain('25%');
    expect(note).toContain('(a), the sector condition, is not computed');
  });

  it('notes the year of the population figures', async () => {
    const el = await render(report());
    expect(el.querySelector('[data-testid="population-footnote"]')?.textContent).toContain('2023');
  });
});
