import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Accordion } from '../../../ui/accordion.js';
import { ChargeMatches, MATCHES_FRESH_MS } from '../charge-matches.js';

type QueryArgs = { variables: { chargeId: string }; pause: boolean };
type QueryState = { data?: { findChargeMatches: { matches: unknown[] } }; fetching: boolean };

const { useQueryMock, refetchMock } = vi.hoisted(() => ({
  useQueryMock: vi.fn<(args: QueryArgs) => [QueryState, (options?: unknown) => void]>(),
  refetchMock: vi.fn<(options?: unknown) => void>(),
}));

vi.mock('urql', () => ({ useQuery: useQueryMock }));

// The table reads its rows through `getFragmentData`; these cases are about when the matches are
// asked for, not how they are shown.
vi.mock('@/components/charge-matches/index.js', () => ({
  ChargeMatchesTable: ({ chargesProps }: { chargesProps?: unknown[] }) => (
    <span data-testid="matches">{chargesProps ? chargesProps.length : 'none'}</span>
  ),
}));

const CHARGE_ID = '00000000-0000-0000-0000-000000000001';
/** Where the "Charge Matches" row sits on the page. */
const RECT = { top: 400, bottom: 450 };

let container: HTMLDivElement;
let root: Root;
let query: QueryState;

beforeEach(() => {
  vi.useFakeTimers();
  query = { fetching: false };
  useQueryMock.mockReset();
  useQueryMock.mockImplementation(() => [query, refetchMock]);
  refetchMock.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

function Details({ opened }: { opened: boolean }): ReactElement {
  return (
    <Accordion type="multiple" value={opened ? ['charges-matches'] : []}>
      <ChargeMatches chargeId={CHARGE_ID} isOpened={opened} onChange={() => {}} />
    </Accordion>
  );
}

function render(opened = false): void {
  act(() => root.render(<Details opened={opened} />));
  item().getBoundingClientRect = () => ({ ...RECT }) as DOMRect;
}

function item(): HTMLElement {
  return container.querySelector<HTMLElement>('[data-slot="accordion-item"]')!;
}

/** Whether the matches query is held back, as of the last render. */
function paused(): boolean {
  return useQueryMock.mock.lastCall![0].pause;
}

/** The pointer comes to height `y` inside the details, and stays for `ms`. */
function rest(y: number, ms: number): void {
  act(() => {
    item().parentElement!.dispatchEvent(
      new PointerEvent('pointermove', { bubbles: true, clientY: y, pointerType: 'mouse' }),
    );
    vi.advanceTimersByTime(ms);
  });
}

describe('ChargeMatches', () => {
  it('asks for nothing while the section is closed and the pointer is elsewhere', () => {
    render();
    rest(100, 1000);

    expect(paused()).toBe(true);
    expect(useQueryMock.mock.lastCall![0].variables).toEqual({ chargeId: CHARGE_ID });
  });

  it('asks for the matches when the pointer rests near the section', () => {
    render();
    rest(360, 100);

    expect(paused()).toBe(false);
  });

  it('asks for nothing when the pointer only passes by', () => {
    render();
    rest(360, 50);
    rest(100, 1000);

    expect(paused()).toBe(true);
  });

  it('asks for the matches when the keyboard reaches the section', () => {
    render();
    act(() => container.querySelector('button')!.focus());

    expect(paused()).toBe(false);
  });

  it('asks for the matches when the section is opened, as before', () => {
    render(true);

    expect(paused()).toBe(false);
  });

  it('keeps asking once it has started, wherever the pointer goes next', () => {
    render();
    rest(360, 100);
    rest(100, 1000);

    expect(paused()).toBe(false);
  });

  it('shows the matches fetched ahead when the section is opened soon after', () => {
    render();
    rest(360, 100);
    query = { data: { findChargeMatches: { matches: [{}, {}] } }, fetching: false };
    render();

    act(() => vi.advanceTimersByTime(MATCHES_FRESH_MS));
    render(true);

    expect(refetchMock).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="matches"]')!.textContent).toBe('2');
  });

  it('fetches them again when the section is opened a while after', () => {
    render();
    rest(360, 100);
    query = { data: { findChargeMatches: { matches: [{}, {}] } }, fetching: false };
    render();

    act(() => vi.advanceTimersByTime(MATCHES_FRESH_MS + 1));
    render(true);

    expect(refetchMock).toHaveBeenCalledTimes(1);
    expect(refetchMock).toHaveBeenCalledWith({ requestPolicy: 'network-only' });
    // What was fetched ahead stays on screen while the new matches are on their way.
    expect(container.querySelector('[data-testid="matches"]')!.textContent).toBe('2');
  });

  it('does not fetch twice when the section is opened with nothing fetched ahead', () => {
    render();
    render(true);
    query = { data: { findChargeMatches: { matches: [] } }, fetching: false };
    render(true);

    expect(refetchMock).not.toHaveBeenCalled();
  });
});
