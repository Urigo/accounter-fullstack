import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CarriedLossesRows } from '../carried-losses-rows.js';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type Year = ComponentProps<typeof CarriedLossesRows>['years'][number];

const amount = (raw: number) => ({ raw, formatted: `₪ ${raw}` });
const year = (
  taxYear: number,
  tax: number,
  losses: Array<[Year['carriedLosses'][number]['kind'], number, number, number]> = [],
): Year => ({
  year: taxYear,
  taxAfterCarriedLosses: amount(tax),
  carriedLosses: losses.map(([kind, opening, used, closing]) => ({
    id: `${taxYear}-${kind}`,
    kind,
    openingTyped: false,
    opening: amount(opening),
    used: amount(used),
    closing: amount(closing),
  })),
});

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

/** The text of every row, cell by cell, without the empty ones */
async function rowsOf(years: Year[]) {
  await act(async () =>
    root.render(
      <table>
        <tfoot>
          <CarriedLossesRows years={years} />
        </tfoot>
      </table>,
    ),
  );
  return [...container.querySelectorAll('tr')].map(row =>
    [...row.children].map(cell => cell.textContent).filter(Boolean),
  );
}

describe('CarriedLossesRows', () => {
  it('marks an opening typed on form 1344, and shows it when it is zero', async () => {
    const typedYear = year(2024, 100, [['ALL', 0, 0, 0]]);
    const typed = {
      ...typedYear,
      carriedLosses: typedYear.carriedLosses.map(loss => ({ ...loss, openingTyped: true })),
    };
    expect(await rowsOf([typed, year(2023, 0, [['ALL', 5, 0, 5]])])).toEqual([
      ['Business Losses of Earlier Years', '₪ 0Typed on form 1344', '₪ 5'],
      ['Business Losses Carried to the Next Year', '₪ 0', '₪ 5'],
    ]);
  });

  it('keeps every amount left to right on a Hebrew screen', async () => {
    await rowsOf([year(2024, 0, [['ALL', 900, 750, 150]]), year(2023, 40)]);
    const amounts = [...container.querySelectorAll('td, th')].filter(cell =>
      /₪/.test(cell.textContent ?? ''),
    );
    expect(amounts).toHaveLength(5);
    for (const cell of amounts) {
      expect(cell.querySelector('bdi[dir="ltr"]')?.textContent).toBe(cell.textContent);
    }
  });

  it('shows nothing when no year has a loss', async () => {
    expect(await rowsOf([year(2024, 100), year(2023, 50)])).toEqual([]);
  });

  it('shows what a profit year uses beside the loss year, and the tax after it', async () => {
    expect(
      await rowsOf([
        year(2024, 0, [['ALL', 900, 750, 150]]),
        year(2023, 0, [['ALL', 0, 0, 900]]),
        year(2022, 40),
      ]),
    ).toEqual([
      ['Business Losses of Earlier Years', '₪ 900', '₪ 0', '-'],
      ['Business Losses Offset This Year', '₪ 750', '₪ 0', '-'],
      ['Business Losses Carried to the Next Year', '₪ 150', '₪ 900', '-'],
      ['Tax After Losses of Earlier Years', '₪ 0', '₪ 0', '₪ 40'],
    ]);
  });

  it('keeps the kinds apart, and leaves out the rows that are zero', async () => {
    expect(
      await rowsOf([
        year(2024, 100, [
          ['PREFERRED_RATE', 500, 0, 500],
          ['CAPITAL', 0, 0, 70],
        ]),
      ]),
    ).toEqual([
      ['Losses at the Tax Rate of Earlier Years', '₪ 500'],
      ['Losses at the Tax Rate Carried to the Next Year', '₪ 500'],
      ['Capital Losses Carried to the Next Year', '₪ 70'],
    ]);
  });
});
