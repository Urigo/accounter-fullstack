import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentImageDrawer, documentPageUrl, MAX_PAGES } from '../document-image-drawer.js';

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

  it('closes after a click elsewhere on the page, such as a report row', () => {
    pointerDown(outside);
    outside.focus();
    pressEscape();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape to a text field outside it that has focus', () => {
    const field = document.createElement('input');
    document.body.append(field);
    try {
      pointerDown(field);
      field.focus();
      pressEscape();
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      field.remove();
    }
  });

  it('leaves Escape to a dialog outside it that has focus', () => {
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const button = document.createElement('button');
    dialog.append(button);
    document.body.append(dialog);
    try {
      pointerDown(button);
      button.focus();
      pressEscape();
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      dialog.remove();
    }
  });

  it('closes again after clicking back inside it', () => {
    const field = document.createElement('input');
    document.body.append(field);
    try {
      pointerDown(field);
      field.focus();
      pointerDown(panel());
      pressEscape();
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      field.remove();
    }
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

const CLOUDINARY = 'https://res.cloudinary.com/demo/image/upload/v1700000000/abc123.jpg';

describe('documentPageUrl', () => {
  it('asks Cloudinary for a page of the upload', () => {
    expect(documentPageUrl(CLOUDINARY, 1)).toBe(CLOUDINARY);
    expect(documentPageUrl(CLOUDINARY, 3)).toBe(
      'https://res.cloudinary.com/demo/image/upload/pg_3/v1700000000/abc123.jpg',
    );
    expect(documentPageUrl(CLOUDINARY.replace('https:', 'http:'), 2)).toBe(
      'http://res.cloudinary.com/demo/image/upload/pg_2/v1700000000/abc123.jpg',
    );
  });

  it('asks the server for a page of a file that Accounter keeps', () => {
    const pages = 'https://api.example.com/files/0197f0a0-1111-7000-8000-000000000001/pages';
    expect(documentPageUrl(`${pages}/1`, 1)).toBe(`${pages}/1`);
    expect(documentPageUrl(`${pages}/1`, 12)).toBe(`${pages}/12`);
    expect(documentPageUrl(`${pages}/1?link=a.b`, 2)).toBe(`${pages}/2?link=a.b`);
    expect(documentPageUrl('https://example.com/files/1/pages/1', 2)).toBeNull();
  });

  it('has no other pages for an image from anywhere else', () => {
    expect(documentPageUrl('https://example.com/scan.png', 1)).toBe('https://example.com/scan.png');
    expect(documentPageUrl('https://example.com/scan.png', 2)).toBeNull();
    expect(documentPageUrl('https://res.cloudinary.com/demo/raw/upload/v1/doc.pdf', 2)).toBeNull();
  });
});

describe('DocumentImageDrawer: pages', () => {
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

  const open = (src: string): void => {
    act(() => {
      root.render(<DocumentImageDrawer src={src} opened onClose={vi.fn()} />);
    });
  };

  const shownPages = (): string[] =>
    [...document.querySelectorAll<HTMLImageElement>('img:not([aria-hidden])')].map(img =>
      img.getAttribute('src')!,
    );

  const probe = (): HTMLImageElement | null =>
    document.querySelector<HTMLImageElement>('img[aria-hidden]');

  const probeLoads = (ok: boolean): void => {
    act(() => {
      probe()!.dispatchEvent(new Event(ok ? 'load' : 'error'));
    });
  };

  it('shows each page once it has loaded, until one past the end fails', () => {
    open(CLOUDINARY);
    expect(shownPages()).toEqual([CLOUDINARY]);
    expect(probe()?.getAttribute('src')).toBe(documentPageUrl(CLOUDINARY, 2));

    probeLoads(true);
    probeLoads(true);
    expect(shownPages()).toEqual([1, 2, 3].map(page => documentPageUrl(CLOUDINARY, page)));
    expect(document.body.textContent).toContain('3+ pages');

    probeLoads(false);
    expect(probe()).toBeNull();
    expect(shownPages()).toHaveLength(3);
    expect(document.body.textContent).toContain('3 pages');
  });

  it('stops looking after the last page it allows', () => {
    open(CLOUDINARY);
    for (let page = 2; page <= MAX_PAGES; page += 1) {
      probeLoads(true);
    }
    expect(shownPages()).toHaveLength(MAX_PAGES);
    expect(probe()).toBeNull();
  });

  it('shows a single image from anywhere else, and looks for no other page', () => {
    open('https://example.com/scan.png');
    expect(shownPages()).toEqual(['https://example.com/scan.png']);
    expect(probe()).toBeNull();
  });

  it('leads to the file, also when it has no preview', () => {
    const file = 'https://api.example.com/files/0197f0a0-1111-7000-8000-000000000001';
    const links = () =>
      [...document.querySelectorAll('a')].map(link => link.getAttribute('href'));
    open('https://example.com/scan.png');
    expect(links()).toEqual(['https://example.com/scan.png']);
    open(`${file}/pages/1?link=a.b`);
    expect(links()).toEqual([`${file}?link=a.b`]);
    open(`${file}/pages/1`);
    expect(links()).toEqual([file]);

    act(() => {
      document.querySelector('img:not([aria-hidden])')!.dispatchEvent(new Event('error'));
    });
    expect(shownPages()).toEqual([]);
    expect(document.body.textContent).toContain('This file has no preview');
    expect(links()).toEqual([file, file]);
  });
});
