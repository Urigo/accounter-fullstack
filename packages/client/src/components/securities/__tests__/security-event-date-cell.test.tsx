import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SecurityEventDateCell } from '../security-event-date-cell.js';

const setEventDate = vi.fn();
const clearEventDate = vi.fn();

vi.mock('../../../hooks/use-security-execution-event-date.js', () => ({
  useSecurityExecutionEventDate: () => ({ fetching: false, setEventDate, clearEventDate }),
}));

const EXECUTION_ID = '00000000-0000-0000-0000-0000000000e1';

describe('SecurityEventDateCell', () => {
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
    document.body.innerHTML = '';
    vi.clearAllMocks();
  });

  const editButton = () =>
    container.querySelector<HTMLButtonElement>('button[aria-label="Correct the event date"]');

  it('shows a trade date with no badge', () => {
    act(() =>
      root.render(
        <SecurityEventDateCell
          executionId={EXECUTION_ID}
          eventDate={{ date: '2025-01-02', source: 'TRADE_DATE', note: null, isLocked: false }}
        />,
      ),
    );

    expect(container.textContent).toBe('02/01/2025');
    expect(editButton()).not.toBeNull();
  });

  it('names the date it was read from when it is not the trade date', () => {
    act(() =>
      root.render(
        <SecurityEventDateCell
          executionId={EXECUTION_ID}
          eventDate={{ date: '2025-01-03', source: 'PAYMENT_DATE', note: null, isLocked: false }}
        />,
      ),
    );

    expect(container.textContent).toContain('03/01/2025');
    expect(container.textContent).toContain('Payment date');
  });

  it('marks a date corrected by hand', () => {
    act(() =>
      root.render(
        <SecurityEventDateCell
          executionId={EXECUTION_ID}
          eventDate={{ date: '2025-01-04', source: 'OVERRIDE', note: 'checked with the broker', isLocked: false }}
        />,
      ),
    );

    expect(container.textContent).toContain('04/01/2025');
    expect(container.textContent).toContain('Corrected');
  });

  it('opens a dialog prefilled with the current date, offering to drop a correction', () => {
    act(() =>
      root.render(
        <SecurityEventDateCell
          executionId={EXECUTION_ID}
          eventDate={{ date: '2025-01-04', source: 'OVERRIDE', note: 'checked with the broker', isLocked: false }}
        />,
      ),
    );
    act(() => editButton()!.click());

    const dateInput = document.body.querySelector<HTMLInputElement>('input[type="date"]');
    expect(dateInput?.value).toBe('2025-01-04');
    expect(document.body.querySelector('textarea')?.value).toBe('checked with the broker');
    expect(document.body.textContent).toContain("Use the bank's date");
  });

  it('offers no edit for an execution in the locked period', () => {
    act(() =>
      root.render(
        <SecurityEventDateCell
          executionId={EXECUTION_ID}
          eventDate={{ date: '2025-01-02', source: 'TRADE_DATE', note: null, isLocked: true }}
        />,
      ),
    );

    expect(editButton()).toBeNull();
    expect(container.querySelector('[aria-label="In the locked period"]')).not.toBeNull();
  });

  it('does not offer to drop a correction there is none of', () => {
    act(() =>
      root.render(
        <SecurityEventDateCell
          executionId={EXECUTION_ID}
          eventDate={{ date: '2025-01-02', source: 'TRADE_DATE', note: null, isLocked: false }}
        />,
      ),
    );
    act(() => editButton()!.click());

    expect(document.body.textContent).toContain('Correct the event date');
    expect(document.body.textContent).not.toContain("Use the bank's date");
  });
});
