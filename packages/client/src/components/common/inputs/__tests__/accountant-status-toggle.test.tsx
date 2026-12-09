import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountantStatus } from '../../../../gql/graphql.js';
import { AccountantStatusToggle } from '../accountant-status-toggle.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function render(ui: Parameters<Root['render']>[0]): void {
  act(() => root.render(ui));
}

function segments(): HTMLButtonElement[] {
  return [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
}

function segment(label: string): HTMLButtonElement {
  const found = segments().find(button => button.getAttribute('aria-label') === label);
  if (!found) {
    throw new Error(`segment "${label}" not rendered`);
  }
  return found;
}

describe('AccountantStatusToggle', () => {
  it('shows all three statuses and marks the current one', () => {
    render(<AccountantStatusToggle value={AccountantStatus.Pending} onChange={vi.fn()} />);
    expect(segments().map(button => button.getAttribute('aria-label'))).toEqual([
      'Approved',
      'Pending',
      'Unapproved',
    ]);
    expect(segments().map(button => button.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);
  });

  it('sets another status with one click', () => {
    const onChange = vi.fn<(status: AccountantStatus) => void>();
    render(<AccountantStatusToggle value={AccountantStatus.Unapproved} onChange={onChange} />);
    act(() => segment('Approved').click());
    expect(onChange).toHaveBeenCalledExactlyOnceWith(AccountantStatus.Approved);
  });

  it('does nothing on a click on the current status', () => {
    const onChange = vi.fn<(status: AccountantStatus) => void>();
    render(<AccountantStatusToggle value={AccountantStatus.Approved} onChange={onChange} />);
    act(() => segment('Approved').click());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('lets Tab reach the current status only, and the first one when there is none', () => {
    render(<AccountantStatusToggle value={AccountantStatus.Unapproved} onChange={vi.fn()} />);
    expect(segments().map(button => button.tabIndex)).toEqual([-1, -1, 0]);
    render(<AccountantStatusToggle value={null} onChange={vi.fn()} />);
    expect(segments().map(button => button.tabIndex)).toEqual([0, -1, -1]);
  });

  it('moves focus with the arrow keys without changing the status', () => {
    const onChange = vi.fn<(status: AccountantStatus) => void>();
    render(<AccountantStatusToggle value={AccountantStatus.Approved} onChange={onChange} />);
    segment('Approved').focus();
    act(() => {
      segment('Approved').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
      );
    });
    expect(document.activeElement).toBe(segment('Pending'));
    act(() => {
      segment('Pending').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      );
      segment('Approved').dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }),
      );
    });
    expect(document.activeElement).toBe(segment('Unapproved'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('takes no clicks while disabled', () => {
    const onChange = vi.fn<(status: AccountantStatus) => void>();
    render(
      <AccountantStatusToggle value={AccountantStatus.Pending} onChange={onChange} disabled />,
    );
    act(() => segment('Approved').click());
    expect(onChange).not.toHaveBeenCalled();
  });
});
