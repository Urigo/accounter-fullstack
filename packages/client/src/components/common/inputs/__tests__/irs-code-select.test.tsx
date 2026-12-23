import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BALANCE_SHEET_CODE_NAMES } from '@accounter/shaam6111-generator/code-names';
import { IrsCodeSelect } from '../irs-code-select.js';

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

function trigger(): HTMLButtonElement {
  const found = container.querySelector('button');
  if (!found) {
    throw new Error('no trigger button rendered');
  }
  return found;
}

function triggerText(): string {
  return trigger().querySelector('span')?.textContent ?? '';
}

function type(text: string): void {
  const input = document.querySelector<HTMLInputElement>('[cmdk-input]');
  if (!input) {
    throw new Error('no search input rendered');
  }
  // Go through the native setter so React's controlled-input tracking sees the change.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function items(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[cmdk-item]')];
}

describe('IrsCodeSelect', () => {
  it('shows a known code as `name (code)`', () => {
    act(() => {
      root.render(<IrsCodeSelect value={7110} onChange={() => {}} />);
    });
    expect(triggerText()).toBe(`${BALANCE_SHEET_CODE_NAMES[7110]} (7110)`);
  });

  it('keeps a legacy code outside the lists visible as `Unknown (code)`', () => {
    act(() => {
      root.render(<IrsCodeSelect value={123} onChange={() => {}} />);
    });
    expect(triggerText()).toBe('Unknown (123)');
  });

  it('keeps a summary code already assigned visible under its name', () => {
    act(() => {
      root.render(<IrsCodeSelect value={7100} onChange={() => {}} />);
    });
    expect(triggerText()).toBe(`${BALANCE_SHEET_CODE_NAMES[7100]} (7100)`);
  });

  it('does not offer summary codes', () => {
    act(() => {
      root.render(<IrsCodeSelect value={null} onChange={() => {}} />);
    });
    act(() => trigger().click());
    type('7100');
    expect(items()).toHaveLength(0);
    type('7110');
    expect(items()).toHaveLength(1);
  });

  it('shows the placeholder when empty', () => {
    act(() => {
      root.render(<IrsCodeSelect value={null} onChange={() => {}} />);
    });
    expect(triggerText()).toBe('Select IRS code');
  });

  it('emits the numeric code of the option picked by searching', () => {
    const changes: Array<number | null> = [];
    act(() => {
      root.render(<IrsCodeSelect value={null} onChange={value => changes.push(value)} />);
    });
    act(() => trigger().click());
    type('7110');
    expect(items()).toHaveLength(1);
    act(() => items()[0].click());
    expect(changes).toEqual([7110]);
  });

  it('finds options by Hebrew name', () => {
    act(() => {
      root.render(<IrsCodeSelect value={null} onChange={() => {}} />);
    });
    act(() => trigger().click());
    type(BALANCE_SHEET_CODE_NAMES[7110]);
    const labels = items().map(item => item.querySelector('span')?.textContent);
    expect(labels).toContain(`${BALANCE_SHEET_CODE_NAMES[7110]} (7110)`);
  });

  it('clears the selection to null', () => {
    const changes: Array<number | null> = [];
    act(() => {
      root.render(<IrsCodeSelect value={7110} onChange={value => changes.push(value)} />);
    });
    act(() => trigger().click());
    const clear = document.querySelector<HTMLElement>('[data-combo-box-clear]');
    expect(clear?.textContent).toBe('Clear IRS code');
    act(() => clear?.click());
    expect(changes).toEqual([null]);
  });

  it('offers no clear item when not clearable', () => {
    act(() => {
      root.render(<IrsCodeSelect value={7110} onChange={() => {}} clearable={false} />);
    });
    act(() => trigger().click());
    expect(document.querySelector('[data-combo-box-clear]')).toBeNull();
  });
});
