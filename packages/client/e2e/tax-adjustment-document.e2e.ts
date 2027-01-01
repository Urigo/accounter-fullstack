import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { TAX_DOCUMENT } from './data.js';
import { errorToasts, recordErrorToasts } from './helpers.js';

/**
 * The tax adjustment report as the document that is signed, from the seeded ledger to the printed
 * pages: the year starts from the standard letter, the table shows the tax report's own figures
 * with a group of amounts added and a group of amounts deducted, every printed total is the sum of
 * the printed rows above it, and the document prints on two pages.
 *
 * `TAX_DOCUMENT_SHOTS_DIR=<folder>` also saves a picture of the document and its PDF there, for a
 * person to look at; nothing is written without it.
 *
 * The test starts the settings of `TAX_DOCUMENT.year`, which can be done once: it is not retried.
 */
test.describe.configure({ retries: 0 });

const { year, figures } = TAX_DOCUMENT;
const SHOTS_DIR = process.env.TAX_DOCUMENT_SHOTS_DIR;

function pdfPageCount(pdf: Buffer): number {
  return pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)?.length ?? 0;
}

/** A printed figure as a number: "1,234" is 1234, "(1,234)" is -1234, a dash is 0. */
function amountOf(text: string): number {
  const digits = text.replace(/[^\d]/g, '');
  const value = digits ? Number(digits) : 0;
  return text.includes('(') ? -value : value;
}

test('tax adjustment document: started, computed from the ledger, and printed on two pages', async ({
  page,
}) => {
  await page.addInitScript(recordErrorToasts);

  // The tax report leads to its document.
  await page.goto(`/reports/tax?year=${year}`);
  await page.getByTestId('tax-document-link').click();
  await expect(page).toHaveURL(new RegExp(`/reports/tax/document\\?year=${year}$`));
  await expect(page.getByRole('heading', { name: `Tax adjustment report ${year}` })).toBeVisible();

  // No year has settings yet, so this one starts from the standard letter.
  await expect(page.getByTestId('start-from-year')).toHaveCount(0);
  await page.getByTestId('start-from-standard').click();
  const document = page.getByTestId('tax-adjustment-document');
  await expect(document).toBeVisible();

  // Page one is the letter, with the company's name in place of the variable.
  const letter = document.getByTestId('page-letter');
  await expect(letter.getByTestId('letter-body').locator('p')).toHaveCount(3);
  await expect(letter).not.toContainText('{{');
  await expect(letter.getByTestId('draft-mark')).toBeVisible();

  // Page two is the table alone: the rows of the tax report, in order.
  const table = document.getByTestId('page-table').getByTestId('table');
  const rows = table.locator('tbody tr');
  await expect(rows.first()).toHaveAttribute('data-line-key', 'profit');
  const printed = await rows.evaluateAll(found =>
    found.map(row => ({
      key: (row as HTMLElement).dataset['lineKey'] ?? '',
      kind: (row as HTMLElement).dataset['kind'] ?? '',
      figure: row.querySelector('[data-column="amount"]')?.textContent ?? null,
    })),
  );
  expect(printed.map(row => row.key)).toEqual([
    'profit',
    'addHeading',
    'fines',
    'addTotal',
    'deductHeading',
    'untaxableGifts',
    'deductTotal',
    'taxableIncome',
    'splitHeading',
    'incomeAtTaxRate',
  ]);
  const figure = (key: string) => amountOf(printed.find(row => row.key === key)?.figure ?? '');
  // The profit and the taxable income are the books' own, rounded: 38,900.00 and 40,000.40
  expect(figure('profit')).toBe(figures.profit);
  expect(figure('taxableIncome')).toBe(figures.taxableIncome);
  // 1,500.60 of fines prints as 1,500, not 1,501: with 400 of gifts it adds up to 40,000
  expect(figure('fines')).toBe(figures.fines);
  expect(figure('untaxableGifts')).toBe(figures.untaxableGifts);
  // Every printed total is the sum of the printed figures that make it up.
  expect(figure('addTotal')).toBe(figure('fines'));
  expect(figure('deductTotal')).toBe(figure('untaxableGifts'));
  expect(figure('profit') + figure('addTotal') - figure('deductTotal')).toBe(
    figure('taxableIncome'),
  );
  expect(figure('incomeAtTaxRate')).toBe(figure('taxableIncome'));
  // Nothing of the screen is inside the printed pages.
  await expect(document.locator('article button, article a, article input')).toHaveCount(0);

  // The checks say what a person still has to do, and that the figures add up.
  await page.getByRole('tab', { name: /^Checks/ }).click();
  const checks = page.getByTestId('document-checks');
  await expect(checks).toContainText('A person has not reviewed the texts of the document');
  await expect(checks).toContainText('The printed figures add up to their printed totals.');
  await expect(checks).toContainText(
    'The profit and the taxable income printed here are the ones form 6111 reports.',
  );
  await expect(checks).toContainText(
    'The profit with the adjustments comes to the tax report’s taxable income.',
  );

  // It prints as two pages: the letter, then the table.
  await page.getByRole('tab', { name: 'Document' }).click();
  await page.emulateMedia({ media: 'print' });
  const pdf = await page.pdf({ format: 'A4' });
  expect(pdfPageCount(pdf)).toBe(2);
  if (SHOTS_DIR) {
    mkdirSync(SHOTS_DIR, { recursive: true });
    await page.pdf({ path: join(SHOTS_DIR, 'tax-adjustment-document.pdf'), format: 'A4' });
  }
  await page.emulateMedia({ media: 'screen' });

  expect(await errorToasts(page)).toEqual([]);
});
