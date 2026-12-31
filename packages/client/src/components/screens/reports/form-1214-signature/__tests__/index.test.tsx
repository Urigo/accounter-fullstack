import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Form1214Signature } from '../index.js';

const { useQueryMock, navigateMock, downloadMock, location } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  navigateMock: vi.fn(),
  downloadMock: vi.fn<(file: File) => void>(),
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
vi.mock('../../../../../helpers/files.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  downloadFile: downloadMock,
}));
vi.mock('../../tax-form-print-kit/official-form-pages.js', () => ({
  OfficialFormPages: ({ encodedContent }: { encodedContent: string }) => (
    <div data-testid="official-form">{encodedContent}</div>
  ),
}));

const FILE = {
  id: 'file',
  fileName: '1214_514000009_2025.txt',
  encodedContent: btoa('the file'),
  contentHash: 'ab12cd34ef567890'.repeat(4),
  formForSignature: {
    fileName: '1214_514000009_2025.pdf',
    encodedContent: btoa('the form'),
    onContinuationSheet: [] as string[],
  },
};

function answer(validation: object | undefined, file?: object | null, error?: Error): void {
  useQueryMock.mockImplementation(({ query, pause }: { query: string; pause?: boolean }) => {
    if (query === 'Form1214SignatureQuery') {
      return [{ data: validation && { report1214: { validation } }, fetching: !validation }];
    }
    return [
      {
        data: pause || file === undefined ? undefined : { report1214: { file } },
        error: pause ? undefined : error,
        fetching: false,
      },
    ];
  });
}

const VALID = { isValid: true, errors: [] };

const button = (el: HTMLElement, text: string): HTMLButtonElement =>
  [...el.querySelectorAll('button')].find(candidate => candidate.textContent.includes(text))!;

beforeEach(() => {
  location.search = '?year=2025';
  navigateMock.mockClear();
  downloadMock.mockClear();
  useQueryMock.mockReset();
});
afterEach(cleanup);

describe('Form1214Signature', () => {
  it('shows the official form, and downloads it and the file it was filled in from', async () => {
    answer(VALID, FILE);
    const el = await render(<Form1214Signature />);
    expect(el.querySelector('[data-testid="official-form"]')!.textContent).toBe(btoa('the form'));
    // the identifier printed on the form
    expect(el.textContent).toContain('ab12cd34ef56,');

    button(el, 'Download the form (PDF)').click();
    button(el, 'Download the file of this form').click();
    const files = downloadMock.mock.calls.map(([file]) => file);
    expect(files.map(({ name, type }) => [name, type])).toEqual([
      ['1214_514000009_2025.pdf', 'application/pdf'],
      ['1214_514000009_2025.txt', 'application/octet-stream'],
    ]);
    expect(await Promise.all(files.map(file => file.text()))).toEqual(['the form', 'the file']);
  });

  it('names what is on the continuation sheet, before the form is signed', async () => {
    answer(VALID, FILE);
    const el = await render(<Form1214Signature />);
    expect(el.querySelector('[data-testid="continuation-sheet"]')).toBeNull();
    cleanup();

    const onContinuationSheet = ['בעל מניות 6', 'קוד 999'];
    answer(VALID, { ...FILE, formForSignature: { ...FILE.formForSignature, onContinuationSheet } });
    const other = await render(<Form1214Signature />);
    const items = other.querySelectorAll('[data-testid="continuation-sheet"] li');
    expect([...items].map(item => item.textContent)).toEqual(onContinuationSheet);
  });

  it('has no form while the report has errors that block the file', async () => {
    answer(
      {
        isValid: false,
        errors: [{ ruleId: 'x', severity: 'ERROR', message: 'Missing phone', path: 'company.phone' }],
      },
      FILE,
    );
    const el = await render(<Form1214Signature />);
    expect(el.querySelector('[data-testid="official-form"]')).toBeNull();
    expect(el.querySelector('[data-testid="form-blocked"]')).not.toBeNull();
    expect(el.textContent).toContain('Missing phone');
    expect(button(el, 'Download the form (PDF)').disabled).toBe(true);
    // the file is not even asked for
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'Form1214SignatureFileQuery', pause: true }),
    );
  });

  it('says why there is no form when the server cannot fill it in', async () => {
    answer(VALID, { ...FILE, formForSignature: null }, new Error('Not installed on the server'));
    const el = await render(<Form1214Signature />);
    expect(el.querySelector('[data-testid="form-error"]')!.textContent).toContain(
      'Not installed on the server',
    );
    expect(el.querySelector('[data-testid="official-form"]')).toBeNull();
    expect(button(el, 'Download the form (PDF)').disabled).toBe(true);
  });

  it('goes to the report when the URL names no year', async () => {
    location.search = '';
    answer(undefined);
    await render(<Form1214Signature />);
    expect(navigateMock).toHaveBeenCalledWith('/reports/1214', { replace: true });
  });
});
