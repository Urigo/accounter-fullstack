import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Form1214Signature } from '../index.js';

const { useQueryMock, navigateMock, location } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  navigateMock: vi.fn(),
  location: { search: '?year=2025' },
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
vi.mock('../form-1214-sheets.js', () => ({
  Form1214Sheets: () => <div data-testid="form-1214-sheets" />,
}));

const FILE = {
  id: 'file',
  fileName: '1214_514000009_2025.txt',
  encodedContent: 'MTIxNA==',
  contentHash: 'ab12cd34ef567890'.repeat(4),
  generatedAt: '2026-03-31T09:30:00.000Z',
};

function answer(validation: object | undefined, file: object | null | undefined): void {
  useQueryMock.mockImplementation(({ query, pause }: { query: string; pause?: boolean }) => {
    if (query === 'Form1214SignatureQuery') {
      return [{ data: validation && { report1214: { validation } }, fetching: !validation }];
    }
    return [
      {
        data: pause || file === undefined ? undefined : { report1214: { file } },
        fetching: false,
      },
    ];
  });
}

const printButton = (el: HTMLElement): HTMLButtonElement =>
  [...el.querySelectorAll('button')].find(button => button.textContent.includes('Print'))!;

beforeEach(() => {
  location.search = '?year=2025';
  navigateMock.mockClear();
  useQueryMock.mockReset();
});
afterEach(cleanup);

describe('Form1214Signature', () => {
  it('shows the sheets and allows printing when the report has a file', async () => {
    answer({ isValid: true, errors: [] }, FILE);
    const el = await render(<Form1214Signature />);
    expect(el.querySelector('[data-testid="form-1214-sheets"]')).not.toBeNull();
    expect(printButton(el).disabled).toBe(false);
    expect(el.textContent).toContain('Download the file of this form');
  });

  it('has no form and refuses to print while the report has errors that block the file', async () => {
    answer(
      {
        isValid: false,
        errors: [{ ruleId: 'x', severity: 'ERROR', message: 'Missing phone', path: 'company.phone' }],
      },
      FILE,
    );
    const el = await render(<Form1214Signature />);
    expect(el.querySelector('[data-testid="form-1214-sheets"]')).toBeNull();
    const blocked = el.querySelector('[data-testid="form-blocked"]')!;
    // it prints with the page, so the browser's own print menu gives no form either
    expect(blocked.className).not.toContain('print:hidden');
    expect(el.textContent).toContain('Missing phone');
    expect(printButton(el).disabled).toBe(true);
    // the file is not even asked for
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'Form1214SignatureFileQuery', pause: true }),
    );
  });

  it('has no form when the server gives no file', async () => {
    answer({ isValid: true, errors: [] }, null);
    const el = await render(<Form1214Signature />);
    expect(el.querySelector('[data-testid="form-1214-sheets"]')).toBeNull();
    expect(printButton(el).disabled).toBe(true);
  });

  it('goes to the report when the URL names no year', async () => {
    location.search = '';
    answer(undefined, undefined);
    await render(<Form1214Signature />);
    expect(navigateMock).toHaveBeenCalledWith('/reports/1214', { replace: true });
  });
});
