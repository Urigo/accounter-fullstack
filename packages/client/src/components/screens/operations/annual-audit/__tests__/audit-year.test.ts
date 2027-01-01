import { describe, expect, it } from 'vitest';
import { auditedYear } from '../audit-year.js';

const TODAY = new Date(2026, 5, 15);

describe('auditedYear', () => {
  it('is the last year when the address names none', () => {
    expect(auditedYear(undefined, TODAY)).toEqual({ year: 2025, isValid: true });
  });

  it("is the address's year, up to the current one", () => {
    expect(auditedYear('2022', TODAY)).toEqual({ year: 2022, isValid: true });
    expect(auditedYear('2026', TODAY)).toEqual({ year: 2026, isValid: true });
  });

  it.each(['2027', '1999', 'last', '2024.5'])('falls back to the last year from %s', year => {
    expect(auditedYear(year, TODAY)).toEqual({ year: 2025, isValid: false });
  });
});
