import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportLang } from '../i18n.js';
import { ReportLangToggle } from '../report-lang-toggle.js';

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

describe('ReportLangToggle', () => {
  it('marks the active language and switches on click', () => {
    const setLang = vi.fn<(lang: ReportLang) => void>();
    act(() => root.render(<ReportLangToggle lang="en" setLang={setLang} label="Report language" />));

    const [en, he] = Array.from(container.querySelectorAll('button'));
    expect(en.textContent).toBe('EN');
    expect(en.getAttribute('aria-pressed')).toBe('true');
    expect(he.textContent).toBe('עב');
    expect(he.getAttribute('aria-pressed')).toBe('false');

    act(() => he.click());
    expect(setLang).toHaveBeenCalledWith('he');
  });

  it('marks Hebrew as pressed when it is active', () => {
    act(() => root.render(<ReportLangToggle lang="he" setLang={vi.fn()} label="שפת הדוח" />));

    const [en, he] = Array.from(container.querySelectorAll('button'));
    expect(en.getAttribute('aria-pressed')).toBe('false');
    expect(he.getAttribute('aria-pressed')).toBe('true');
  });
});
