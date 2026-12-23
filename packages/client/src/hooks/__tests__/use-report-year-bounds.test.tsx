import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useReportYearBounds, type ReportYearBoundsOptions } from '../use-report-year-bounds.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { businessYears } = vi.hoisted(() => ({
  businessYears: { minYear: 2020, maxYear: 2026, fetching: false },
}));

/** The business started using Accounter in 2020; the current year is 2026 */
vi.mock('../use-business-year-range.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../use-business-year-range.js')>()),
  useBusinessYearRange: () => businessYears,
}));

describe('useReportYearBounds', () => {
  let container: HTMLDivElement;
  let root: Root;
  let result: ReturnType<typeof useReportYearBounds> | undefined;

  function Probe({ options }: { options?: ReportYearBoundsOptions }): null {
    result = useReportYearBounds(options);
    return null;
  }

  const render = (options?: ReportYearBoundsOptions): void =>
    act(() => root.render(<Probe options={options} />));

  beforeEach(() => {
    result = undefined;
    businessYears.fetching = false;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("offers the business's years by default, as years and as picker dates", () => {
    render();
    expect(result).toMatchObject({ minYear: 2020, maxYear: 2026, fetching: false });
    expect(result?.minDate).toEqual(new Date(2020, 0, 1));
    expect(result?.maxDate).toEqual(new Date(2026, 0, 1));
  });

  it('lets a report look into the future', () => {
    render({ maxYear: 2076 });
    expect(result).toMatchObject({ minYear: 2020, maxYear: 2076 });
    expect(result?.maxDate).toEqual(new Date(2076, 0, 1));
  });

  it('lets a report narrow the range', () => {
    render({ minYear: 2023, maxYear: 2025 });
    expect(result).toMatchObject({ minYear: 2023, maxYear: 2025 });
  });

  it('keeps the selected years inside the bounds', () => {
    render({ keepYears: [2015, 2022, undefined] });
    expect(result).toMatchObject({ minYear: 2015, maxYear: 2026 });
    render({ keepYears: [2028] });
    expect(result).toMatchObject({ minYear: 2020, maxYear: 2028 });
  });

  it('keeps the picker dates stable while the bounds do not change', () => {
    render({ keepYears: [2022] });
    const first = result;
    render({ keepYears: [2023] });
    expect(result?.minDate).toBe(first?.minDate);
    expect(result?.maxDate).toBe(first?.maxDate);
  });

  it('reports whether the business years are still loading', () => {
    businessYears.fetching = true;
    render();
    expect(result?.fetching).toBe(true);
  });
});
