import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportLangToggle } from '../report-lang-toggle.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OPTIONS = [
  { value: 'de', label: 'DE', lang: 'de' },
  { value: 'fr', label: 'FR', lang: 'fr' },
] as const;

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

describe('ReportLangToggle (shared)', () => {
  it('renders the supplied options, marks the active one and switches on click', () => {
    const setLang = vi.fn<(lang: 'de' | 'fr') => void>();
    act(() =>
      root.render(
        <ReportLangToggle
          lang="de"
          setLang={setLang}
          options={OPTIONS}
          label="Report language"
        />,
      ),
    );

    const [de, fr] = Array.from(container.querySelectorAll('button'));
    expect(de.textContent).toBe('DE');
    expect(de.getAttribute('aria-pressed')).toBe('true');
    expect(de.getAttribute('lang')).toBe('de');
    expect(fr.textContent).toBe('FR');
    expect(fr.getAttribute('aria-pressed')).toBe('false');

    act(() => fr.click());
    expect(setLang).toHaveBeenCalledWith('fr');
  });

  it('accepts custom layout classes and an accessible group name', () => {
    act(() =>
      root.render(
        <ReportLangToggle
          lang="fr"
          setLang={vi.fn()}
          options={OPTIONS}
          label="שפת הדוח"
          className="flex"
        />,
      ),
    );

    const group = container.querySelector('[role="group"]');
    expect(group?.getAttribute('aria-label')).toBe('שפת הדוח');
    expect(group?.className).toBe('flex');
  });
});
