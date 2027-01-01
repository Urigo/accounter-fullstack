// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SalariesMonthTable, type SalaryRecord } from '../salaries-month-table.js';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const ils = (raw: number) => ({ raw, formatted: `₪ ${raw}` });

function recordFixture(id: string, name: string, base: number): SalaryRecord {
  return {
    employee: { id, name },
    baseAmount: ils(base),
    bonus: ils(500.5),
    directAmount: ils(base - 1000),
    incomeTaxAmount: ils(1000),
  } as unknown as SalaryRecord;
}

describe('SalariesMonthTable', () => {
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

  const cells = (row: Element | null | undefined): string[] =>
    [...(row?.children ?? [])].map(cell => cell.textContent ?? '');

  it('shows exact amounts, with the currency once, and opens a record to edit', async () => {
    const onEdit = vi.fn();
    await act(async () =>
      root.render(
        <MemoryRouter>
          <SalariesMonthTable
            month="2026-11-01"
            records={[
              recordFixture('w1', 'Noa Example', 10_000),
              recordFixture('w2', 'Avi Sample', 8000),
            ]}
            onEdit={onEdit}
            onInsert={vi.fn()}
          />
        </MemoryRouter>,
      ),
    );

    // Avi comes first: the rows are sorted by name.
    const [avi, noa] = container.querySelectorAll('[data-testid="salary-row"]');
    expect(cells(avi).slice(0, 6)).toEqual([
      'Avi Sample',
      '8,000.00',
      '0.00',
      '500.50',
      '8,500.50',
      '1,000.00',
    ]);
    expect(
      cells(container.querySelector('[data-testid="salaries-month-total"]')).slice(0, 5),
    ).toEqual(['Total', '18,000.00', '0.00', '1,001.00', '19,001.00']);
    expect(container.querySelector('table')?.textContent?.match(/₪/g)).toHaveLength(1);
    expect(container.querySelector('th')?.textContent).toBe('₪');

    act(() => noa.querySelector('button')?.click());
    expect(onEdit).toHaveBeenCalledWith('w1');
  });
});
