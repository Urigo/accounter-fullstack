import { describe, expect, it } from 'vitest';
import {
  form1214UnavailableReason,
  getForm1214YearOptions,
  resolveForm1214Year,
  sortForm1214Years,
  type Form1214YearOption,
} from '../years.js';

const NO_LAYOUT = 'No form 1214 layout for this year yet';
const NOT_OVER = 'Tax year not over yet';

describe('getForm1214YearOptions', () => {
  const bounds = { minYear: 2022, maxYear: 2026 };

  it("lists the business's years, latest first, disabling the unsupported ones with the reason", () => {
    expect(getForm1214YearOptions(bounds, [2025, 2024], 2026)).toEqual([
      { year: 2026, disabled: true, reason: NOT_OVER },
      { year: 2025, disabled: false },
      { year: 2024, disabled: false },
      { year: 2023, disabled: true, reason: NO_LAYOUT },
      { year: 2022, disabled: true, reason: NO_LAYOUT },
    ]);
  });

  it("leaves out supported years outside the business's years", () => {
    const years = getForm1214YearOptions({ minYear: 2025, maxYear: 2026 }, [2024, 2025], 2026).map(
      option => option.year,
    );
    expect(years).toEqual([2026, 2025]);
  });

  it('enables the current year when form 1214 supports it', () => {
    expect(getForm1214YearOptions({ minYear: 2026, maxYear: 2026 }, [2026], 2026)).toEqual([
      { year: 2026, disabled: false },
    ]);
  });

  it('disables every year when none is supported', () => {
    expect(getForm1214YearOptions(bounds, [], 2026).every(option => option.disabled)).toBe(true);
  });
});

describe('resolveForm1214Year', () => {
  const options = getForm1214YearOptions({ minYear: 2022, maxYear: 2026 }, [2024, 2025], 2026);

  it('uses the URL year when it is enabled', () => {
    expect(resolveForm1214Year('2024', options)).toBe(2024);
  });

  it('falls back to the latest enabled year without a URL year', () => {
    expect(resolveForm1214Year(null, options)).toBe(2025);
    expect(resolveForm1214Year('', options)).toBe(2025);
  });

  it('falls back to the latest enabled year for a disabled, unlisted or malformed URL year', () => {
    expect(resolveForm1214Year('2023', options)).toBe(2025);
    expect(resolveForm1214Year('2026', options)).toBe(2025);
    expect(resolveForm1214Year('2019', options)).toBe(2025);
    expect(resolveForm1214Year('20245', options)).toBe(2025);
    expect(resolveForm1214Year('abcd', options)).toBe(2025);
  });

  it("ignores a supported URL year outside the business's years", () => {
    const later = getForm1214YearOptions({ minYear: 2025, maxYear: 2026 }, [2024, 2025], 2026);
    expect(resolveForm1214Year('2024', later)).toBe(2025);
  });

  it('has no year while the options are unknown, or when none is enabled', () => {
    expect(resolveForm1214Year('2024', [])).toBeUndefined();
    const disabled: Form1214YearOption[] = [{ year: 2026, disabled: true, reason: NOT_OVER }];
    expect(resolveForm1214Year('2026', disabled)).toBeUndefined();
  });
});

describe('form1214UnavailableReason', () => {
  const options = getForm1214YearOptions({ minYear: 2022, maxYear: 2026 }, [2024, 2025], 2026);

  it("gives a disabled year's reason", () => {
    expect(form1214UnavailableReason(2023, options)).toBe(NO_LAYOUT);
    expect(form1214UnavailableReason(2026, options)).toBe(NOT_OVER);
  });

  it("says why a year outside the business's years is not listed", () => {
    expect(form1214UnavailableReason(2019, options)).toBe(
      "Before the business's first year in Accounter",
    );
    expect(form1214UnavailableReason(2028, options)).toBe('After the current year');
  });
});

describe('sortForm1214Years', () => {
  it('lists each year once, latest first', () => {
    expect(sortForm1214Years([2024, 2026, 2025, 2026])).toEqual([2026, 2025, 2024]);
  });
});
