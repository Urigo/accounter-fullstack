import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '../../tax-form-print-kit/__tests__/render-helper.js';
import { Shaam6111Signature } from '../index.js';

const BUSINESS_ID = '11111111-1111-4111-8111-111111111111';

const { useQueryMock, navigateMock, location } = vi.hoisted(() => ({
  useQueryMock: vi.fn(),
  navigateMock: vi.fn(),
  location: { search: '' },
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
vi.mock('../../tax-form-print-kit/official-form-pages.js', () => ({
  OfficialFormPages: ({ encodedContent }: { encodedContent: string }) => (
    <div data-testid="official-form">{encodedContent}</div>
  ),
}));

const FILE = {
  id: 'file',
  fileName: 'DKASPI.DAT',
  encodedContent: btoa('the file'),
  contentHash: 'ab12cd34ef567890'.repeat(4),
  formForSignature: {
    fileName: '6111_2025.pdf',
    encodedContent: btoa('the form'),
    onContinuationSheet: ['מאזן, שדה 1'],
  },
};

function answer(validation: object): void {
  useQueryMock.mockImplementation(({ query, pause }: { query: string; pause?: boolean }) => [
    {
      data: pause
        ? undefined
        : { shaam6111: query === 'Shaam6111SignatureQuery' ? { validation } : { file: FILE } },
      fetching: false,
    },
  ]);
}

beforeEach(() => {
  location.search = `?year=2025&businessId=${BUSINESS_ID}`;
  navigateMock.mockClear();
  useQueryMock.mockReset();
});
afterEach(cleanup);

const byTestId = (el: HTMLElement, id: string) => el.querySelector(`[data-testid="${id}"]`);

describe('Shaam6111Signature', () => {
  it('shows the form of the business in the URL, what is not on it, and what is signed', async () => {
    answer({ isValid: true, issues: [] });
    const el = await render(<Shaam6111Signature />);
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'Shaam6111SignatureFileQuery',
        variables: { year: 2025, businessId: BUSINESS_ID },
        pause: false,
      }),
    );
    expect(byTestId(el, 'official-form')!.textContent).toBe(btoa('the form'));
    expect(byTestId(el, 'continuation-sheet')!.textContent).toContain('מאזן, שדה 1');
    expect(byTestId(el, 'signing-note')!.textContent).toContain('barcode');
    expect(el.querySelector('a')!.getAttribute('href')).toBe(
      `/reports/shaam-6111?year=2025&businessId=${BUSINESS_ID}`,
    );
  });

  it('has no form while an error blocks the file, and shows the errors only', async () => {
    answer({
      isValid: false,
      issues: [
        { severity: 'ERROR', message: 'Audit opinion is not set', path: null },
        { severity: 'WARNING', message: 'Check line 110', path: null },
      ],
    });
    const el = await render(<Shaam6111Signature />);
    expect(byTestId(el, 'official-form')).toBeNull();
    expect(byTestId(el, 'form-blocked')).not.toBeNull();
    expect(el.textContent).toContain('Audit opinion is not set');
    expect(el.textContent).not.toContain('Check line 110');
    expect(useQueryMock).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'Shaam6111SignatureFileQuery', pause: true }),
    );
  });

  it.each(['', '?year=2025', `?businessId=${BUSINESS_ID}`])(
    'goes to the report when the URL (%s) does not name both the year and the business',
    async search => {
      location.search = search;
      answer({ isValid: true, issues: [] });
      await render(<Shaam6111Signature />);
      expect(navigateMock).toHaveBeenCalledWith('/reports/shaam-6111', { replace: true });
    },
  );
});
