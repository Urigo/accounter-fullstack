import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductTabs } from '../tabs.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const TABS = [
  { id: 'one', label: 'One', panel: <p>Panel one</p> },
  { id: 'two', label: 'Two', panel: <p>Panel two</p> },
  { id: 'three', label: 'Three', panel: <p>Panel three</p> },
];

describe('ProductTabs', () => {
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
    vi.useRealTimers();
  });

  async function render(dir: 'ltr' | 'rtl' = 'ltr'): Promise<void> {
    await act(async () => {
      root.render(
        <div dir={dir}>
          <ProductTabs tabs={TABS} ariaLabel="Stages" idPrefix="test" />
        </div>,
      );
    });
  }

  function tabs(): HTMLButtonElement[] {
    return [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  }

  function panel(): HTMLElement | null {
    return container.querySelector<HTMLElement>('[role="tabpanel"]');
  }

  async function press(tab: HTMLElement, key: string): Promise<void> {
    await act(async () => {
      tab.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
  }

  it('wires the tablist, tabs and panel together and shows one panel at a time', async () => {
    await render();

    const list = container.querySelector('[role="tablist"]');
    expect(list?.getAttribute('aria-label')).toBe('Stages');
    expect(tabs().map(tab => tab.textContent)).toEqual(['One', 'Two', 'Three']);
    expect(tabs().map(tab => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(tabs().map(tab => tab.tabIndex)).toEqual([0, -1, -1]);
    expect(panel()?.textContent).toBe('Panel one');
    expect(panel()?.getAttribute('aria-labelledby')).toBe(tabs()[0]?.id);
    expect(tabs()[0]?.getAttribute('aria-controls')).toBe(panel()?.id);

    await act(async () => tabs()[1]?.click());
    expect(tabs()[1]?.getAttribute('aria-selected')).toBe('true');
    expect(panel()?.textContent).toBe('Panel two');
  });

  it('moves with the arrow keys, wraps, and honours Home and End', async () => {
    await render('ltr');
    tabs()[0]?.focus();

    await press(tabs()[0]!, 'ArrowRight');
    expect(panel()?.textContent).toBe('Panel two');
    expect(document.activeElement).toBe(tabs()[1]);

    await press(tabs()[1]!, 'End');
    expect(panel()?.textContent).toBe('Panel three');
    expect(document.activeElement).toBe(tabs()[2]);

    await press(tabs()[2]!, 'ArrowRight');
    expect(panel()?.textContent).toBe('Panel one');
    expect(document.activeElement).toBe(tabs()[0]);

    await press(tabs()[0]!, 'ArrowLeft');
    expect(panel()?.textContent).toBe('Panel three');
    expect(document.activeElement).toBe(tabs()[2]);

    await press(tabs()[2]!, 'Home');
    expect(panel()?.textContent).toBe('Panel one');
    expect(document.activeElement).toBe(tabs()[0]);
  });

  it('follows the reading direction: in RTL ArrowRight goes back and ArrowLeft goes forward', async () => {
    await render('rtl');
    tabs()[0]?.focus();

    await press(tabs()[0]!, 'ArrowRight');
    expect(panel()?.textContent).toBe('Panel three');
    expect(document.activeElement).toBe(tabs()[2]);

    await press(tabs()[2]!, 'ArrowLeft');
    expect(panel()?.textContent).toBe('Panel one');
    expect(document.activeElement).toBe(tabs()[0]);
  });

  it('never changes panel on its own', async () => {
    vi.useFakeTimers();
    await render();
    await act(async () => {
      vi.advanceTimersByTime(120_000);
    });
    expect(panel()?.textContent).toBe('Panel one');
    expect(tabs()[0]?.getAttribute('aria-selected')).toBe('true');
  });
});
