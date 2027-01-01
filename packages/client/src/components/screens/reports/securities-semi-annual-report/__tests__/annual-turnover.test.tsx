import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnnualTurnover } from '../annual-turnover.js';

const { query } = vi.hoisted(() => ({
  query: vi.fn<(document: unknown, variables: unknown) => unknown>(),
}));

vi.mock('../../../../../relay/section-query.js', () => ({
  useSectionQuery: (document: unknown, variables: unknown) => [
    query(document, variables),
    () => undefined,
  ],
}));

const TURNOVER = {
  id: 'turnover',
  year: 2025,
  firstHalf: { raw: 7000 },
  secondHalf: { raw: 6500 },
  total: { raw: 13_500 },
  saleCommissions: { raw: 53 },
  issues: [{ id: 'issue', message: 'A mock issue' }],
};

describe('AnnualTurnover', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (result: Record<string, unknown>) => {
    query.mockReturnValue({ data: undefined, fetching: false, error: undefined, ...result });
    act(() => root.render(<AnnualTurnover year={2025} businessId="business" />));
  };

  it('shows each half, the year, the commissions and what is missing', () => {
    render({ data: { securitiesAnnualTurnover: TURNOVER } });

    expect(query).toHaveBeenLastCalledWith(expect.anything(), {
      year: 2025,
      businessId: 'business',
    });
    expect([...container.querySelectorAll('dd')].map(figure => figure.textContent)).toEqual([
      '₪ 7,000',
      '₪ 6,500',
      '₪ 13,500',
      '₪ 53',
    ]);
    expect(container.textContent).toContain('A mock issue');
  });

  it('shows a dash for commissions that could not be worked out', () => {
    render({ data: { securitiesAnnualTurnover: { ...TURNOVER, saleCommissions: null } } });

    expect([...container.querySelectorAll('dd')].at(-1)?.textContent).toBe('—');
  });

  it('shows no figure when the turnover cannot be loaded', () => {
    render({ error: new Error('mock failure') });

    expect(container.querySelectorAll('dd')).toHaveLength(0);
    expect(container.querySelector('.text-red-700')?.textContent).toBeTruthy();
  });
});
