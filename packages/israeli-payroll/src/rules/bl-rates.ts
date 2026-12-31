import type { BlCategory, BlRateSet } from './types.js';

/**
 * Bituach Leumi + health rates per category, in percent. The circulars print totals per category
 * (employee / employer); the employee NI vs health split uses the health rates the same circulars
 * state (3.10 / 5.00 until 2024, 3.23 / 5.16 in January 2025, 3.23 / 5.17 from February 2025), so
 * NI = employee total − health. Under-18 workers and old-age pensioners pay no employee NI or
 * health on wages: only the employer pays.
 */
function set(
  employeeReduced: number,
  employeeFull: number,
  employerReduced: number,
  employerFull: number,
  health: { reduced: number; full: number },
): BlRateSet {
  const r = (x: number) => Math.round(x * 100) / 100;
  if (employeeReduced === 0 && employeeFull === 0) {
    return {
      employee: { reducedNi: 0, reducedHealth: 0, fullNi: 0, fullHealth: 0 },
      employer: { reduced: employerReduced, full: employerFull },
    };
  }
  return {
    employee: {
      reducedNi: r(employeeReduced - health.reduced),
      reducedHealth: health.reduced,
      fullNi: r(employeeFull - health.full),
      fullHealth: health.full,
    },
    employer: { reduced: employerReduced, full: employerFull },
  };
}

const H_2019 = { reduced: 3.1, full: 5 };
const H_JAN_2025 = { reduced: 3.23, full: 5.16 };
const H_FEB_2025 = { reduced: 3.23, full: 5.17 };

/** Unchanged from January 2019 to December 2024 (circulars 1491, 1499, 1502, 1511). */
export const BL_RATES_2019_2024: Record<BlCategory, BlRateSet> = {
  regular: set(3.5, 12, 3.55, 7.6, H_2019),
  controllingShareholder: set(3.49, 11.79, 3.51, 7.38, H_2019),
  womanRetirementTo67: set(3.38, 10.07, 3.28, 7.12, H_2019),
  retirementTo70: set(3.37, 9.86, 3.25, 6.96, H_2019),
  controllingShareholderRetirementTo70: set(3.37, 9.86, 3.24, 6.9, H_2019),
  oldAgePensioner: set(0, 0, 0.48, 2.12, H_2019),
  oldAgePensionerControllingShareholder: set(0, 0, 0.47, 2.06, H_2019),
  under18: set(0, 0, 0.48, 2.12, H_2019),
  under18ControllingShareholder: set(0, 0, 0.47, 2.06, H_2019),
};

/** January 2025 only (circular 1514): the temporary order raised NI; full health 5.16%. */
export const BL_RATES_JAN_2025: Record<BlCategory, BlRateSet> = {
  regular: set(4.27, 12.16, 4.51, 7.6, H_JAN_2025),
  controllingShareholder: set(4.25, 11.95, 4.46, 7.38, H_JAN_2025),
  womanRetirementTo67: set(3.95, 10.23, 4.17, 7.12, H_JAN_2025),
  retirementTo70: set(3.93, 10.02, 4.13, 6.96, H_JAN_2025),
  controllingShareholderRetirementTo70: set(3.93, 10.02, 4.12, 6.9, H_JAN_2025),
  oldAgePensioner: set(0, 0, 0.61, 2.12, H_JAN_2025),
  oldAgePensionerControllingShareholder: set(0, 0, 0.6, 2.06, H_JAN_2025),
  under18: set(0, 0, 0.61, 2.12, H_JAN_2025),
  under18ControllingShareholder: set(0, 0, 0.6, 2.06, H_JAN_2025),
};

/** From February 2025 (circular 1515), unchanged in 2026 (circular 1522): full health 5.17%. */
export const BL_RATES_FROM_FEB_2025: Record<BlCategory, BlRateSet> = {
  regular: set(4.27, 12.17, 4.51, 7.6, H_FEB_2025),
  controllingShareholder: set(4.25, 11.96, 4.46, 7.38, H_FEB_2025),
  womanRetirementTo67: set(3.95, 10.24, 4.17, 7.12, H_FEB_2025),
  retirementTo70: set(3.93, 10.03, 4.13, 6.96, H_FEB_2025),
  controllingShareholderRetirementTo70: set(3.93, 10.03, 4.12, 6.9, H_FEB_2025),
  oldAgePensioner: set(0, 0, 0.61, 2.12, H_FEB_2025),
  oldAgePensionerControllingShareholder: set(0, 0, 0.6, 2.06, H_FEB_2025),
  under18: set(0, 0, 0.61, 2.12, H_FEB_2025),
  under18ControllingShareholder: set(0, 0, 0.6, 2.06, H_FEB_2025),
};
