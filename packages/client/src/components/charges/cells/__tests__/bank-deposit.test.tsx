import { describe, expect, it } from 'vitest';
import { renderWithRouter } from '@/test-utils/render-with-router.js';
import { BankDeposit } from '../bank-deposit.js';

describe('charges table bank deposit cell', () => {
  it('names the deposit a charge is assigned to, with no warning', () => {
    const { container } = renderWithRouter(
      <BankDeposit deposit={{ id: 'd-1', name: 'Savings 2026' }} />,
    );
    const link = container.querySelector('a')!;
    expect(link.textContent).toBe('Savings 2026');
    expect(link.getAttribute('href')).toBe('/bank-deposits');
    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector('.bg-red-500')).toBeNull();
  });

  it('warns, with the red indicator, while the charge is not assigned to a deposit', () => {
    const { container } = renderWithRouter(<BankDeposit />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('[role="status"]')!.textContent).toBe('No deposit assigned');
    expect(container.querySelector('.bg-red-500')).not.toBeNull();
  });
});
