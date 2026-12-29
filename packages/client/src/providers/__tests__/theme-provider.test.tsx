import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeProvider } from '../theme-provider.js';

const root = document.documentElement;
let mounted: Root;

async function mountWithTheme(theme: string): Promise<void> {
  localStorage.setItem('accounter-theme', theme);
  mounted = createRoot(document.createElement('div'));
  await act(async () => mounted.render(<ThemeProvider>app</ThemeProvider>));
}

describe('ThemeProvider while printing', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterEach(async () => {
    await act(async () => mounted.unmount());
    localStorage.clear();
    root.className = '';
    root.style.colorScheme = '';
  });

  it('is light for the length of the print, and dark again after it', async () => {
    await mountWithTheme('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.colorScheme).toBe('dark');

    window.dispatchEvent(new Event('beforeprint'));
    expect(root.classList.contains('dark')).toBe(false);
    // a dark one would paint the page's margins black
    expect(root.style.colorScheme).toBe('light');

    window.dispatchEvent(new Event('afterprint'));
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.style.colorScheme).toBe('dark');
  });

  it('leaves a light page as it is', async () => {
    await mountWithTheme('light');
    window.dispatchEvent(new Event('beforeprint'));
    window.dispatchEvent(new Event('afterprint'));
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.style.colorScheme).toBe('light');
  });
});
