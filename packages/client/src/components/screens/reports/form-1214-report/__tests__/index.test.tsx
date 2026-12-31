import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Form1214Report } from '../index.js';

const { useQueryMock, navigateMock, location, businessYears } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  navigateMock: vi.fn(),
  location: { search: '?year=2019', hash: '#shareholders' },
  /** The business's years: it started using Accounter in 2023, and the current year is 2026 */
  businessYears: { minYear: 2023, maxYear: 2026, fetching: false },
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
  useLocation: () => location,
  useNavigate: () => navigateMock,
  useSearchParams: () => [new URLSearchParams(location.search)],
  useBlocker: () => ({ state: 'unblocked' }),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) =>
    React.createElement('a', { href: to }, children),
}));

vi.mock('../../../../../hooks/use-business-year-range.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../hooks/use-business-year-range.js')>()),
  useBusinessYearRange: () => businessYears,
}));

vi.mock('../download-button.js', () => ({ Form1214DownloadButton: () => null }));
vi.mock('../validation-panel.js', () => ({ Form1214ValidationPanel: () => null }));
vi.mock('../report-sections.js', () => ({ Form1214ReportSections: () => null }));
vi.mock('../../../../ui/select.js', () => ({
  Select: ({ children }: { children: React.ReactNode }) =>
    React.createElement('div', null, children),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) =>
    React.createElement('div', null, children),
  SelectItem: ({
    children,
    value,
    disabled,
  }: {
    children: React.ReactNode;
    value: string;
    disabled?: boolean;
  }) =>
    React.createElement(
      'div',
      { 'data-testid': 'year-option', 'data-value': value, 'data-disabled': String(!!disabled) },
      children,
    ),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

async function render(): Promise<{ container: HTMLDivElement; unmount: () => Promise<void> }> {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<Form1214Report />));
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('Form1214Report', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 1));
    Object.assign(businessYears, { minYear: 2023, maxYear: 2026, fetching: false });
    navigateMock.mockClear();
    useQueryMock.mockReset();
    useQueryMock.mockImplementation(({ query }: { query: string }) =>
      query === 'Form1214ReportSupportedYearsQuery'
        ? [{ data: { report1214SupportedYears: [2024, 2025] }, fetching: false }]
        : [{ data: undefined, fetching: true }, vi.fn()],
    );
  });

  it('replaces an unsupported URL year with the latest supported one, once, keeping the hash', async () => {
    location.search = '?year=2019';
    location.hash = '#shareholders';

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<Form1214Report />));
    // another render with the same URL must not navigate again
    await act(async () => root.render(<Form1214Report />));

    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith(
      { search: '?year=2025', hash: '#shareholders' },
      { replace: true },
    );
    // the report is queried for the year the page shows, not the URL's unsupported one
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ variables: { year: 2025 }, pause: false }),
    );
    // the requested year is reported, not replaced silently
    expect(container.textContent).toContain('Form 1214 is not available for 2019');
    expect(container.textContent).toContain(
      "Before the business's first year in Accounter. Showing 2025 instead.",
    );

    await act(async () => root.unmount());
    container.remove();
  });

  it('falls back to the latest supported year without a notice when the URL has no year', async () => {
    location.search = '';
    location.hash = '';

    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => root.render(<Form1214Report />));

    expect(navigateMock).toHaveBeenCalledWith(
      { search: '?year=2025', hash: '' },
      { replace: true },
    );
    expect(container.textContent).not.toContain('not available');

    await act(async () => root.unmount());
    container.remove();
  });

  it("lists the business's years, with the unsupported ones disabled and the reason shown", async () => {
    location.search = '?year=2025';
    location.hash = '';

    const { container, unmount } = await render();

    const options = [...container.querySelectorAll('[data-testid="year-option"]')].map(item => ({
      year: item.getAttribute('data-value'),
      disabled: item.getAttribute('data-disabled'),
      text: item.textContent,
    }));
    expect(options).toEqual([
      { year: '2026', disabled: 'true', text: '2026Tax year not over yet' },
      { year: '2025', disabled: 'false', text: '2025' },
      { year: '2024', disabled: 'false', text: '2024' },
      { year: '2023', disabled: 'true', text: '2023No form 1214 layout for this year yet' },
    ]);
    expect(navigateMock).not.toHaveBeenCalled();

    await unmount();
  });

  it("falls back from a supported URL year outside the business's years, saying why", async () => {
    businessYears.minYear = 2025;
    location.search = '?year=2024';
    location.hash = '';

    const { container, unmount } = await render();

    expect(navigateMock).toHaveBeenCalledWith(
      { search: '?year=2025', hash: '' },
      { replace: true },
    );
    expect(container.textContent).toContain('Form 1214 is not available for 2024');
    expect(container.textContent).toContain(
      "Before the business's first year in Accounter. Showing 2025 instead.",
    );
    expect(
      [...container.querySelectorAll('[data-testid="year-option"]')].map(item =>
        item.getAttribute('data-value'),
      ),
    ).toEqual(['2026', '2025']);

    await unmount();
  });

  it('says why when the URL year is disabled', async () => {
    location.search = '?year=2023';
    location.hash = '';

    const { container, unmount } = await render();

    expect(navigateMock).toHaveBeenCalledWith(
      { search: '?year=2025', hash: '' },
      { replace: true },
    );
    expect(container.textContent).toContain(
      'No form 1214 layout for this year yet. Showing 2025 instead.',
    );

    await unmount();
  });

  it("waits for the business's years before resolving the year", async () => {
    businessYears.fetching = true;
    location.search = '?year=2019';
    location.hash = '';

    const { container, unmount } = await render();

    expect(navigateMock).not.toHaveBeenCalled();
    expect(useQueryMock).toHaveBeenCalledWith(expect.objectContaining({ pause: true }));
    expect(container.textContent).not.toContain('not available');
    expect(container.textContent).not.toContain('No supported tax years');

    await unmount();
  });

  it('says so when form 1214 supports none of the business years', async () => {
    businessYears.minYear = 2026;
    location.search = '';
    location.hash = '';

    const { container, unmount } = await render();

    expect(navigateMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      "Form 1214 cannot be generated for any of the business's years yet.",
    );

    await unmount();
  });
});
