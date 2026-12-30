import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Shaam6111Signature } from '../index.js';

const { useQueryMock, navigateMock, location } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  navigateMock: vi.fn(),
  location: { search: '?year=2025&businessId=3c71f68c-16af-4531-976d-3cd4b379f0db' },
}));

vi.mock('../../../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../../../relay/testing.js')).mockedSectionQuery(
    useQueryMock,
  ),
}));
vi.mock('react-router', () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
  useNavigate: () => navigateMock,
  useSearchParams: () => [new URLSearchParams(location.search)],
}));
vi.mock('../shaam-6111-sheets.js', () => ({
  Shaam6111Sheets: () => <div data-testid="shaam-6111-sheets" />,
}));

const FILE = {
  id: 'file',
  fileName: 'DKASPI.DAT',
  encodedContent: 'NjExMQ==',
  contentHash: 'ab12cd34ef567890'.repeat(4),
  generatedAt: '2026-03-31T09:30:00.000Z',
};

function answer(validation: object | undefined, file: object | null | undefined): void {
  useQueryMock.mockImplementation(({ query, pause }: { query: string; pause?: boolean }) => {
    if (query === 'Shaam6111SignatureQuery') {
      return [{ data: validation && { shaam6111: { validation } }, fetching: !validation }];
    }
    return [
      {
        data: pause || file === undefined ? undefined : { shaam6111: { file } },
        fetching: false,
      },
    ];
  });
}

const printButton = (el: HTMLElement): HTMLButtonElement =>
  [...el.querySelectorAll('button')].find(button => button.textContent.includes('Print'))!;

beforeEach(() => {
  location.search = '?year=2025&businessId=3c71f68c-16af-4531-976d-3cd4b379f0db';
  navigateMock.mockClear();
  useQueryMock.mockReset();
});
afterEach(cleanup);

describe('Shaam6111Signature', () => {
  it('shows the sheets and allows printing when the report has a file', async () => {
    answer({ isValid: true, issues: [] }, FILE);
    const el = await render(<Shaam6111Signature />);
    expect(el.querySelector('[data-testid="shaam-6111-sheets"]')).not.toBeNull();
    expect(printButton(el).disabled).toBe(false);
    expect(el.textContent).toContain('Download the file of this form');
  });

  it('has no form and refuses to print while the report has errors that block the file', async () => {
    answer(
      {
        isValid: false,
        issues: [{ severity: 'ERROR', message: 'Missing phone', path: 'header' }, { severity: 'WARNING', message: 'Only a warning' }],
      },
      FILE,
    );
    const el = await render(<Shaam6111Signature />);
    expect(el.querySelector('[data-testid="shaam-6111-sheets"]')).toBeNull();
    const blocked = el.querySelector('[data-testid="form-blocked"]')!;
    // it prints with the page, so the browser's own print menu gives no form either
    expect(blocked.className).not.toContain('print:hidden');
    expect(el.textContent).toContain('Missing phone');
    expect(el.textContent).not.toContain('Only a warning');
    expect(printButton(el).disabled).toBe(true);
    // the file is not even asked for
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'Shaam6111SignatureFileQuery', pause: true }),
    );
  });

  it('has no form when the server gives no file', async () => {
    answer({ isValid: true, issues: [] }, null);
    const el = await render(<Shaam6111Signature />);
    expect(el.querySelector('[data-testid="shaam-6111-sheets"]')).toBeNull();
    expect(printButton(el).disabled).toBe(true);
  });

  it('goes to the report when the URL names no year or business', async () => {
    location.search = '?year=2025';
    answer(undefined, undefined);
    await render(<Shaam6111Signature />);
    expect(navigateMock).toHaveBeenCalledWith('/reports/shaam-6111', { replace: true });
  });
});
