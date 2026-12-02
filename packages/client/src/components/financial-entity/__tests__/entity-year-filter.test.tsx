import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EntityYearFilter } from '../entity-year-filter.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('EntityYearFilter', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15));
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.querySelectorAll('[data-slot="popover-content"]').forEach(node => node.remove());
    vi.useRealTimers();
  });

  const render = (year: number | 'all', onChange: (year: number | 'all') => void = vi.fn()): void =>
    act(() => root.render(<EntityYearFilter year={year} onChange={onChange} />));

  const yearInput = (): HTMLInputElement => container.querySelector('input')!;
  const allYearsToggle = (): HTMLButtonElement =>
    [...container.querySelectorAll('button')].find(button => button.textContent === 'All years')!;

  it('shows the selected year', () => {
    render(2024);

    expect(yearInput().value).toBe('2024');
  });

  it('shows no year when all years are selected', () => {
    render('all');

    expect(yearInput().value).toBe('');
  });

  it('reflects the pressed state of All years', () => {
    render('all');
    expect(allYearsToggle().getAttribute('aria-pressed')).toBe('true');

    render(2024);
    expect(allYearsToggle().getAttribute('aria-pressed')).toBe('false');
  });

  it('calls onChange with the year picked in the grid', () => {
    const onChange = vi.fn();
    render(2024, onChange);

    act(() => yearInput().click());
    const pick = [...document.body.querySelectorAll('[data-slot="year-picker"] button')].find(
      button => button.textContent === '2025',
    ) as HTMLButtonElement;
    act(() => pick.click());

    expect(onChange).toHaveBeenCalledExactlyOnceWith(2025);
  });

  it('calls onChange with all when All years is pressed on a year', () => {
    const onChange = vi.fn();
    render(2024, onChange);

    act(() => allYearsToggle().click());

    expect(onChange).toHaveBeenCalledExactlyOnceWith('all');
  });

  it('goes back to the current year when All years is released', () => {
    const onChange = vi.fn();
    render('all', onChange);

    act(() => allYearsToggle().click());

    expect(onChange).toHaveBeenCalledExactlyOnceWith(2026);
  });
});
