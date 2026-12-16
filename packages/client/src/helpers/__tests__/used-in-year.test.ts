import { describe, expect, it } from 'vitest';
import { parseUsedInYear, USED_IN_YEAR_PARAM, withUsedInYear } from '../used-in-year.js';

describe('withUsedInYear', () => {
  it('sets the year and keeps the other params', () => {
    const next = withUsedInYear(new URLSearchParams('tab=sort'), 2025);
    expect(next.toString()).toBe(`tab=sort&${USED_IN_YEAR_PARAM}=2025`);
    expect(parseUsedInYear(next)).toBe(2025);
  });

  it('removes the year for undefined', () => {
    const next = withUsedInYear(new URLSearchParams(`tab=sort&${USED_IN_YEAR_PARAM}=2025`), undefined);
    expect(next.toString()).toBe('tab=sort');
  });

  it('does not change the params it is given', () => {
    const params = new URLSearchParams('tab=irs');
    withUsedInYear(params, 2024);
    expect(params.toString()).toBe('tab=irs');
  });
});
