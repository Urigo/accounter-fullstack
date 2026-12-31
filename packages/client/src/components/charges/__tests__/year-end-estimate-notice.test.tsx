import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { YearEndEstimateNotice } from '../year-end-estimate-notice.js';

const { useQueryMock } = vi.hoisted(() => ({ useQueryMock: vi.fn() }));

vi.mock('../../../relay/section-query.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSectionQuery: (await import('../../../relay/testing.js')).mockedSectionQuery(useQueryMock),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
  vi.clearAllMocks();
});

function render(slot: { period: string; estimate: boolean } | null, inputs?: unknown[]) {
  useQueryMock.mockImplementation(({ query }: { query: unknown }) => {
    const answer = (yearEndSlot: unknown) => [
      { data: { charge: { id: 'charge-1', yearEndSlot } }, fetching: false, error: undefined },
      vi.fn(),
    ];
    if (query === 'YearEndEstimateNoticeQuery') {
      return answer(slot && { id: 'slot', ...slot });
    }
    return inputs
      ? answer({ id: 'slot', inputs })
      : [{ data: undefined, fetching: false, error: new Error('not allowed') }, vi.fn()];
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<YearEndEstimateNotice chargeId="charge-1" />));
  return container.textContent;
}

const ESTIMATE = { period: '2024-12-31', estimate: true };

describe('YearEndEstimateNotice', () => {
  it('says that the charge is an estimate, and the date of each value used', () => {
    const text = render(ESTIMATE, [
      {
        id: 'rate-USD',
        subject: 'USD',
        state: 'ESTIMATED',
        issue: 'There is no USD exchange rate for 2024-12-31 yet: the one of 2024-08-15 is used',
      },
      { id: 'rate-EUR', subject: 'EUR', state: 'PRESENT', issue: null },
    ]);
    expect(text).toContain('An estimate, not the final entry');
    expect(text).toContain('ends on 2024-12-31');
    expect(text).toContain('USD: There is no USD exchange rate');
    expect(text).toContain('the one of 2024-08-15 is used');
    expect(text).not.toContain('EUR');
  });

  it('still says so to someone who may not read the inputs', () => {
    expect(render(ESTIMATE)).toContain('An estimate, not the final entry');
  });

  it('shows nothing for a final charge, or one that is no year-end charge', () => {
    expect(render({ period: '2024-12-31', estimate: false })).toBe('');
    act(() => root!.unmount());
    container!.remove();
    expect(render(null)).toBe('');
  });
});
