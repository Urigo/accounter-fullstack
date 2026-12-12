import { roundMoney, type MoneyRounding } from '../money.js';

/** How an exempt ceiling on employer deposits is tested. */
export type ExcessMethod = 'cumulative' | 'monthly' | 'off';

export interface ExcessState {
  /** Employer deposits so far this tax year. */
  deposits: number;
  /** Σ exempt share × wage so far. */
  exemptBase: number;
  /** Taxable excess already booked on earlier payslips. */
  booked: number;
}

export const emptyExcess = (): ExcessState => ({ deposits: 0, exemptBase: 0, booked: 0 });

/**
 * The taxable part (שווי) of employer deposits above an exempt ceiling: the training fund (7.5% of a
 * wage up to 15,712 a month), employer pension and disability (7.5% of a wage up to 2.5 × the average
 * wage, section 3(ה3)) and severance (the annual ceiling).
 *
 * Cumulative (as payroll software does it for the training fund): excess to date =
 * round(Σ deposits − min(Σ exempt share × wage, months × exempt share × cap)), and this month's
 * benefit is that less what was booked before. Monthly: each month on its own.
 */
export function employerDepositExcess(input: {
  method: ExcessMethod;
  state: ExcessState;
  deposit: number;
  wage: number;
  exemptRate: number;
  monthlyWageCap: number;
  months: number;
  rounding?: MoneyRounding;
}): { benefit: number; state: ExcessState } {
  const monthExempt = input.exemptRate * input.wage;
  const state: ExcessState = {
    deposits: input.state.deposits + input.deposit,
    exemptBase: input.state.exemptBase + monthExempt,
    booked: input.state.booked,
  };
  if (input.method === 'off') return { benefit: 0, state };
  if (input.method === 'monthly') {
    const cap = input.exemptRate * input.monthlyWageCap;
    const benefit = Math.max(
      0,
      roundMoney(input.deposit - Math.min(monthExempt, cap), input.rounding),
    );
    state.booked += benefit;
    return { benefit, state };
  }
  const cap = input.months * input.exemptRate * input.monthlyWageCap;
  const ytd = Math.max(
    0,
    roundMoney(state.deposits - Math.min(state.exemptBase, cap), input.rounding),
  );
  const benefit = roundMoney(ytd - input.state.booked, input.rounding);
  state.booked = ytd;
  return { benefit, state };
}
