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

  const render = (
    year: number | 'all',
    onChange: (year: number | 'all') => void = vi.fn(),
    bounds: { minYear?: number; maxYear?: number } = {},
  ): void =>
    act(() => root.render(<EntityYearFilter year={year} onChange={onChange} {...bounds} />));

  /** The year buttons of the open picker's grid, by label */
  const gridYears = (): Map<string, HTMLButtonElement> =>
    new Map(
      [...document.body.querySelectorAll<HTMLButtonElement>('[data-slot="year-picker"] button')]
        .filter(button => /^\d{4}$/.test(button.textContent ?? ''))
        .map(button => [button.textContent!, button]),
    );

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

  it('offers only the years between minYear and maxYear', () => {
    render(2024, vi.fn(), { minYear: 2022, maxYear: 2026 });

    act(() => yearInput().click());
    const years = gridYears();

    expect(years.get('2021')?.disabled).toBe(true);
    expect(years.get('2022')?.disabled).toBe(false);
    expect(years.get('2026')?.disabled).toBe(false);
    expect(years.get('2027')?.disabled).toBe(true);
  });

  it('offers future years when maxYear is widened', () => {
    render(2026, vi.fn(), { minYear: 2022, maxYear: 2027 });

    act(() => yearInput().click());

    expect(gridYears().get('2027')?.disabled).toBe(false);
  });

  it('goes back to the current year clamped to maxYear when All years is released', () => {
    const onChange = vi.fn();
    render('all', onChange, { minYear: 2018, maxYear: 2024 });

    act(() => allYearsToggle().click());

    expect(onChange).toHaveBeenCalledExactlyOnceWith(2024);
  });

  it('goes back to the current year clamped to minYear when All years is released', () => {
    const onChange = vi.fn();
    render('all', onChange, { minYear: 2028, maxYear: 2031 });

    act(() => allYearsToggle().click());

    expect(onChange).toHaveBeenCalledExactlyOnceWith(2028);
  });
});
