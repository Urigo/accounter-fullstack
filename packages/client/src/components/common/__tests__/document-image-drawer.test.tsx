import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentImageDrawer } from '../document-image-drawer.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('DocumentImageDrawer: Escape', () => {
  let container: HTMLDivElement;
  let outside: HTMLButtonElement;
  let root: Root;
  let onClose: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    container = document.createElement('div');
    outside = document.createElement('button');
    document.body.append(container, outside);
    root = createRoot(container);
    onClose = vi.fn<() => void>();
    act(() => {
      root.render(
        <DocumentImageDrawer src="https://example.com/scan.png" opened onClose={onClose} />,
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    outside.remove();
  });

  const panel = (): HTMLElement => {
    const element = document.querySelector<HTMLElement>('[aria-label="Document preview"]');
    if (!element) {
      throw new Error('preview panel not rendered');
    }
    return element;
  };

  const pressEscape = (target: EventTarget = document.activeElement ?? document.body): void => {
    act(() => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
  };

  const pointerDown = (target: Element): void => {
    act(() => {
      target.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
  };

  it('closes when nothing else was clicked since it opened', () => {
    pressEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close once something outside it was clicked', () => {
    pointerDown(outside);
    outside.focus();
    pressEscape();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes again after clicking back inside it', () => {
    pointerDown(outside);
    pointerDown(panel());
    pressEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes while focus is inside it, even after an outside click', () => {
    pointerDown(outside);
    const closeButton = panel().querySelector('button');
    closeButton?.focus();
    pressEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores other keys', () => {
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps Escape from reaching listeners below it, such as a dialog it was opened from', () => {
    const documentListener = vi.fn();
    document.addEventListener('keydown', documentListener, true);
    try {
      pressEscape();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(documentListener).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', documentListener, true);
    }
  });
});
