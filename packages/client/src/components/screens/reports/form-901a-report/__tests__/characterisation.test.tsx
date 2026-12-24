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

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));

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
  useNavigate: () => vi.fn(),
  useSearchParams: () => [new URLSearchParams('?year=2024')],
  Link: ({ children }: { children: React.ReactNode }) => React.createElement('a', null, children),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * Characterisation of the whole 901א page (controls, banners, issues, the A4 sheet): the markup
 * and the print classes are pinned, so that moving the sheet, issues and page shell into the
 * shared tax-form print kit changes nothing a user (or a printer) sees.
 */

const market = (code: string, name: string, revenue: number, share: number, mark: boolean) => ({
  id: code,
  kind: Report901aRowKind.Market,
  marketCode: code,
  marketName: name,
  revenue: { raw: revenue },
  sharePercent: share,
  markOnForm: mark,
});

function report(markets: ReturnType<typeof market>[], overrides: Record<string, unknown> = {}) {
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
      companyName: 'חברת בדיקה בע״מ',
      taxFileNumber: '514000000',
      address: 'הרצל 1, תל אביב',
      activityDomain: 'ייצור תוכנה',
      assessingOffice: 'תל אביב 3',
      form908Status: Report901aForm908Status.Filed,
      form908FiledOn: '2024-06-30',
      developmentArea: DevelopmentArea.AreaA,
    },
    rows: [
      {
        id: 'il',
        kind: Report901aRowKind.Israel,
        marketCode: 'ISR',
        marketName: 'ישראל',
        revenue: { raw: 1_000_000 },
        sharePercent: 25,
        markOnForm: null,
      },
      ...markets,
      {
        id: 'other',
        kind: Report901aRowKind.OtherMarkets,
        marketCode: null,
        marketName: null,
        revenue: { raw: 200_000 },
        sharePercent: 5,
        markOnForm: false,
      },
    ],
    total: { raw: 4_000_000 },
    competitiveness: {
      id: 'c',
      met: null,
      sectorConditionComputed: false,
      singleMarketCap: {
        met: true,
        marketCode: 'ISR',
        marketName: 'ישראל',
        sharePercent: 25,
        maxSharePercent: 75,
      },
      largeMarket: {
        met: null,
        marketCode: null,
        marketName: null,
        sharePercent: null,
        requiredSharePercent: 25,
      },
    },
    ...overrides,
  };
}

const TWO_MARKETS = [
  market('USA', 'ארצות הברית', 2_000_000, 50, true),
  market('DEU', 'גרמניה', 800_000, 20, false),
];

const SEVEN_MARKETS = Array.from({ length: 7 }, (_, index) =>
  market(`M${index}`, `שוק ${index}`, 100_000 * (index + 1), index + 1, index % 2 === 0),
);

let root: Root | undefined;
let container: HTMLDivElement | undefined;

async function renderPage(result: Record<string, unknown>): Promise<HTMLElement> {
  useQueryMock.mockReturnValue([result]);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root!.render(<Form901aReport />));
  return container;
}

/**
 * One element per line, so a snapshot diff points at the element that changed. The tokens of a
 * `class` attribute are sorted: their order does not change what is rendered (the stylesheet
 * decides precedence), so regrouping the classes of a primitive is not a visual change.
 */
function markup(el: HTMLElement): string {
  return el.innerHTML
    .replaceAll(/ class="([^"]*)"/g, (_, classes: string) => {
      const sorted = classes.split(/\s+/).filter(Boolean).sort().join(' ');
      return ` class="${sorted}"`;
    })
    .replaceAll('><', '>\n<');
}

describe('Form901aReport markup', () => {
  beforeEach(() => {
    useQueryMock.mockReset();
    document.title = 'Accounter';
  });
  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = undefined;
    container = undefined;
  });

  it('a required form with markets, warnings and info', async () => {
    const el = await renderPage({
      data: {
        report901a: report(TWO_MARKETS, {
          issues: [
            { id: 'w', code: 'W', severity: Report901aIssueSeverity.Warning, message: 'A warning' },
            { id: 'i', code: 'I', severity: Report901aIssueSeverity.Info, message: 'A note' },
          ],
        }),
      },
      fetching: false,
    });
    expect(markup(el)).toMatchSnapshot();
  });

  it('a form that is not required, with errors and unattributed revenue', async () => {
    const el = await renderPage({
      data: {
        report901a: report(TWO_MARKETS, {
          required: false,
          unattributedRevenue: { raw: 5000 },
          unattributedSharePercent: 4.5,
          issues: [
            {
              id: 'u',
              code: 'UNATTRIBUTED_REVENUE',
              severity: Report901aIssueSeverity.Error,
              message: 'UNATTRIBUTED-ISSUE-MESSAGE',
            },
            { id: 'e', code: 'E', severity: Report901aIssueSeverity.Error, message: 'An error' },
          ],
        }),
      },
      fetching: false,
    });
    expect(markup(el)).toMatchSnapshot();
  });

  it('a compact form, with more markets than the form has lines, while reloading', async () => {
    const el = await renderPage({
      data: { report901a: report(SEVEN_MARKETS) },
      fetching: true,
    });
    expect(markup(el)).toMatchSnapshot();
  });

  it('an undecided market box and form 908 filed without a date', async () => {
    const base = report([market('USA', 'ארצות הברית', 2_000_000, 50, true)]);
    const el = await renderPage({
      data: {
        report901a: {
          ...base,
          // the server could not tell whether the market is ticked: the box shows its "?" marker
          rows: base.rows.map(row => (row.id === 'USA' ? { ...row, markOnForm: null } : row)),
          header: { ...base.header, form908FiledOn: null },
        },
      },
      fetching: false,
    });
    expect(markup(el)).toMatchSnapshot();
  });

  it('a load error while the previous report is still shown', async () => {
    const el = await renderPage({
      data: { report901a: report(TWO_MARKETS) },
      fetching: false,
      error: new Error('offline'),
    });
    expect(markup(el)).toMatchSnapshot();
  });

  it('loading the first time', async () => {
    const el = await renderPage({ data: undefined, fetching: true });
    expect(markup(el)).toMatchSnapshot();
  });

  it('a failed load', async () => {
    const el = await renderPage({
      data: undefined,
      fetching: false,
      error: Object.assign(new Error('boom'), { source: { errors: [{ message: 'Not allowed' }] } }),
    });
    expect(markup(el)).toMatchSnapshot();
  });
});
