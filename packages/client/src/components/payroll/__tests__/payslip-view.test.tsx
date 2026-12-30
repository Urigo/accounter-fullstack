// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PayslipView } from '../payslip-view.js';
import { payslipFixture } from './fixtures.js';

vi.mock('react-relay', async importOriginal => ({
  ...(await importOriginal<typeof import('react-relay')>()),
  useFragment: (_fragment: unknown, key: unknown) => key,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type Line = {
  code: string;
  label: string;
  amount: number;
  quantity: number | null;
  rate: number | null;
};

const BASE: Line = {
  code: 'BASE_SALARY',
  label: 'Base salary',
  amount: 12_000,
  quantity: null,
  rate: null,
};
const HOURLY: Line = {
  code: 'HOURLY_WAGE',
  label: 'Hourly wage',
  amount: 6000,
  quantity: 80,
  rate: 75,
};

describe('PayslipView', () => {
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

  /** The texts of a section's table, by row; the header first and the total last. */
  function section(title: string): string[][] {
    const table = [...container.querySelectorAll('table')].find(
      candidate => candidate.querySelector('th')?.textContent === title,
    );
    return [...(table?.querySelectorAll('tr') ?? [])].map(row =>
      [...row.children].map(cell => cell.textContent ?? ''),
    );
  }

  async function render(earnings: Line[]): Promise<void> {
    const payslip = {
      ...payslipFixture({ id: 'p1', workerId: 'w1', name: 'Noa Example', gross: 12_000 }),
      earnings,
    };
    await act(async () => root.render(<PayslipView payslip={payslip as never} />));
  }

  it('leaves out quantity and rate where no line has them', async () => {
    await render([BASE]);
    expect(section('Earnings')).toEqual([
      ['Earnings', 'Amount'],
      ['Base salary', '₪ 12,000.00'],
      ['Total', '₪ 12,000.00'],
    ]);
    expect(section('Deductions')).toEqual([
      ['Deductions', 'Amount'],
      ['None'],
      ['Total', '₪ 0.00'],
    ]);
  });

  it('shows quantity and rate where a line has them', async () => {
    await render([HOURLY, BASE]);
    expect(section('Earnings')).toEqual([
      ['Earnings', 'Qty', 'Rate', 'Amount'],
      ['Hourly wage', '80', '75', '₪ 6,000.00'],
      ['Base salary', '', '', '₪ 12,000.00'],
      ['Total', '₪ 18,000.00'],
    ]);
  });

  it('tells a line’s code on hover', async () => {
    await render([BASE]);
    expect(container.querySelector('[title="BASE_SALARY"]')?.textContent).toBe('Base salary');
  });
});
