import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { STATEMENTS } from './data.js';
import { errorToasts, recordErrorToasts, trackUrqlOperations } from './helpers.js';

/**
 * The financial statements of a year, from the database to the page.
 *
 * - The settings, from the annual audit to a saved draft: the year starts from the standard
 *   layout, the rows whose name a template heading carries are linked by the server, and what the
 *   person links and types is still there after a reload.
 * - The document: once a year has settings, its statements are computed from the seeded ledger
 *   and shown as they print, with the prior year beside the current one, and their checks. The
 *   Captions of the person's own and a typed table with grouped columns and a total row, set in
 *   the settings forms, print in it. The year is then finalized, with a reason because checks
 *   fail, and its final copy is what a reload shows.
 * - The print: a note with a text of several pages, bold sub-headings and a long table prints
 *   over pages that carry the company's name on top and their number at the bottom.
 *
 * `FS_SHOTS_DIR=<folder>` also saves pictures of the three tabs and a PDF of the document there,
 * and the PDF of the long notes (`long-notes.pdf`), for a person to look at; nothing is written
 * without it.
 *
 * Each test starts the settings of a year of its own (`STATEMENTS.year` and then
 * `STATEMENTS.earlierYear`, `STATEMENTS.documentYear`, `STATEMENTS.printYear`), which can be done
 * once: they are not retried.
 */
test.describe.configure({ retries: 0 });

const { year, documentYear, earlierYear, printYear, figures, balanceSheet, profitAndLoss } =
  STATEMENTS;
const NOTE_TEXT = '{{company}} עוסקת בפיתוח תוכנה מאז 2019.';
/** What a second page of the same year saves first */
const OTHER_PAGE_TEXT = 'טקסט שנשמר מדף אחר.';
const FINALIZE_REASON = 'The notes are reviewed on paper this year';
/** Invented wording that the settings give the document of `documentYear` */
const WORDING = {
  balanceSheet: 'דוח על המצב הכספי',
  note: 'באור',
  group: 'ליום 31 בדצמבר',
  total: 'סך הכל',
};
/** The standard line under each statement, as the server words it */
const INTEGRAL_NOTES_LINE = 'הביאורים המצורפים מהווים חלק בלתי נפרד מהדוחות הכספיים.';
const SHOTS_DIR = process.env.FS_SHOTS_DIR;

/**
 * Invented sentences that mix Hebrew with what bidirectional text gets wrong most easily: Latin
 * names, numbers, percentages, dates, amounts, and round and square brackets.
 */
const MIXED_SENTENCES = [
  'החברה מפתחת מערכת בשם Orbit Ledger (גרסה 4.2) ומוכרת אותה ללקוחות בישראל ובחו"ל.',
  'שיעור הפחת השנתי הוא 15% על ציוד ו-33% על מחשבים, לפי הערכת ההנהלה מיום 31.12.2024.',
  'ההכנסות מוכרות לפי תקן IFRS 15 (הכנסות מחוזים עם לקוחות), עם אספקת השירות ללקוח.',
  'ביום 1 במרץ 2025 נחתם הסכם עם Bluefern Demo Ltd. בסך 120,000 ש"ח (כ-32,000 USD).',
  'יתרות במטבע חוץ מתורגמות לפי שער של 3.75 ש"ח לדולר [שער יציג], וההפרש נזקף לרווח והפסד.',
  'ריבית בשיעור פריים + 1.5% (כלומר 7.5%) חושבה לתקופה 01/01/2025-31/12/2025.',
  'ההפרשה קטנה ב-2,500 ש"ח בין השנים 2024-2025, ראו גם סעיף 3(א) להלן.',
];
const SUB_HEADINGS = ['כללי', 'בסיס הדיווח', 'רכוש קבוע (Fixed assets)', 'הכרה בהכנסה', 'מטבע חוץ'];

/**
 * A note text of several printed pages: numbered bold sub-headings, each over numbered paragraphs
 * of the mixed sentences, so the order can be followed across a page break.
 */
function longNoteText(): string {
  const paragraphs: string[] = [];
  let number = 0;
  for (const [at, heading] of SUB_HEADINGS.entries()) {
    paragraphs.push(`**${at + 1}. ${heading}**`);
    for (let index = 0; index < 7; index += 1) {
      number += 1;
      const sentences = MIXED_SENTENCES.map(
        (_sentence, offset) => MIXED_SENTENCES[(index + offset) % MIXED_SENTENCES.length],
      );
      paragraphs.push(`פסקה ${number}: ${sentences.join(' ')}`);
    }
  }
  return paragraphs.join('\n\n');
}

/**
 * What the statements' page rule puts in the top corner: the draft mark on every page, read from
 * the property the document sets, and nothing on the first page, the cover. Runs in the page.
 */
function draftMarginBox(): { every: boolean; first: string | null } {
  const found = { every: false, first: null as string | null };
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSPageRule) || !rule.selectorText.startsWith('statements')) {
        continue;
      }
      const corner = /@top-left\s*\{([^}]*)\}/.exec(rule.cssText)?.[1] ?? '';
      if (rule.selectorText.includes(':first')) {
        found.first = /content:\s*([^;]+);/.exec(corner)?.[1] ?? null;
      } else {
        found.every = corner.includes('var(--statements-draft');
      }
    }
  }
  return found;
}

/** The pages of a PDF Chromium wrote: its page objects, which it does not compress. */
function pdfPageCount(pdf: Buffer): number {
  return pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)?.length ?? 0;
}

/**
 * Saves pictures of the three tabs and a PDF of the document into `SHOTS_DIR`, on a window tall
 * enough to hold the whole page. Leaves the Document tab open.
 */
async function saveShots(page: Page, dir: string): Promise<void> {
  mkdirSync(dir, { recursive: true });
  const size = page.viewportSize();
  await page.setViewportSize({ width: 1400, height: 6000 });
  for (const [tab, file] of [
    [/^Checks/, 'checks-tab.png'],
    ['Settings', 'settings-tab.png'],
    ['Document', 'document-tab.png'],
  ] as const) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('tabpanel').filter({ visible: true }).first()).toBeVisible();
    await page.screenshot({ path: join(dir, file), fullPage: true });
  }
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: join(dir, 'document.pdf'), format: 'A4' });
  await page.emulateMedia({ media: 'screen' });
  if (size) {
    await page.setViewportSize(size);
  }
}

/** Runs `save` and waits for the mutation it sends to be answered without an error. */
async function saves(page: Page, mutation: string, save: () => Promise<void>): Promise<void> {
  const answer = page.waitForResponse(
    response => response.request().postDataJSON()?.operationName === mutation,
  );
  await save();
  const { errors } = (await (await answer).json()) as { errors?: unknown };
  expect(errors, mutation).toBeUndefined();
}

test('financial statements settings: started from annual audit step 12, linked, saved and kept', async ({
  page,
  context,
}) => {
  await page.addInitScript(recordErrorToasts);

  // Step 12 of the annual audit leads to the year's statements.
  await page.goto(`/workflows/annual-audit/${year}`);
  await page.getByRole('link', { name: 'Generate Reports' }).click();
  await expect(page).toHaveURL(new RegExp(`/reports/financial-statements\\?year=${year}$`));
  // From here on everything is the statements screen's, which reads and saves through Relay.
  const sent = trackUrqlOperations(page);
  await expect(page.getByRole('heading', { name: `Financial statements ${year}` })).toBeVisible();
  const templates = page.getByTestId('statement-templates');
  await expect(templates).toContainText(balanceSheet.name);
  await expect(templates).toContainText(profitAndLoss.name);

  // No year has settings yet, so this one starts from the standard layout.
  await expect(page.getByTestId('no-settings')).toContainText('standard layout');
  await saves(page, 'UseInitializeFinancialStatementsSettingsMutation', () =>
    page.getByTestId('start-settings').click(),
  );
  // A year with settings opens on its document; the editor is a tab away.
  await expect(page.getByTestId('statements-document')).toBeVisible();
  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings-editor')).toBeVisible();
  await expect(page.getByTestId('all-saved')).toBeVisible();

  // The server linked the rows a template heading is named after, and left the others to us.
  const customers = page.locator('[data-row-key="customers"]');
  await expect(customers.getByTestId('links-customers')).toContainText('נכסים שוטפים > לקוחות');
  await expect(customers.locator('[data-flag]')).toHaveCount(0);
  const cash = page.locator('[data-row-key="cash"]');
  await expect(cash.locator('[data-flag="unlinked"]')).toBeVisible();

  // The tab names the template its amounts come from, and its link alone opens the dynamic
  // report on that template: nothing is remembered from an earlier visit in this new page.
  const templateLink = page.getByTestId('template-report-balanceSheet').getByRole('link');
  await expect(templateLink).toHaveText(balanceSheet.name);
  const report = await context.newPage();
  await report.goto((await templateLink.getAttribute('href'))!);
  await expect(report).toHaveURL(/template=E2E\+balance\+sheet/);
  await expect(report.getByText(balanceSheet.name).first()).toBeVisible();
  await expect(report.getByText('בנקים', { exact: true })).toBeVisible();
  await report.close();

  // Link the cash row to the banks heading, found by searching the template.
  await cash.getByRole('button', { name: /^Link template rows to/ }).click();
  await page.getByPlaceholder('Search headings and accounts').fill('בנקים');
  // The option says what a link to it would add up: the one account under the heading.
  const banks = page.locator('[data-node-id="bs-banks"]');
  await expect(banks).toContainText('נכסים שוטפים > בנקים');
  await expect(banks.locator('[data-account-count]')).toHaveText('1 account');
  await banks.click();
  await page.keyboard.press('Escape');
  await expect(cash.getByTestId('links-cash')).toContainText('נכסים שוטפים > בנקים');
  await expect(cash.locator('[data-flag]')).toHaveCount(0);
  await expect(page.getByTestId('unsaved')).toBeVisible();

  // Type the text of the first note.
  await page.getByRole('tab', { name: 'Notes' }).click();
  await page.getByTestId('note-text-general-0').fill(NOTE_TEXT);

  await saves(page, 'UseSaveFinancialStatementsSettingsMutation', () =>
    page.getByTestId('save-settings').click(),
  );
  await expect(page.getByTestId('all-saved')).toBeVisible();

  // Both are read back from the server.
  await page.reload();
  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page.getByTestId('settings-editor')).toBeVisible();
  await expect(page.getByTestId('links-cash')).toContainText('נכסים שוטפים > בנקים');
  await expect(page.locator('[data-row-key="cash"] [data-flag]')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Notes' }).click();
  await expect(page.getByTestId('note-text-general-0')).toHaveValue(NOTE_TEXT);
  await expect(page.getByTestId('all-saved')).toBeVisible();

  // The year before has no settings and this later one now has: it is offered a copy of them,
  // before the standard layout, and the server copies from the year that is named.
  await page.goto(`/reports/financial-statements?year=${earlierYear}`);
  const source = page.getByTestId('start-source');
  await expect(source.getByTestId(`start-from-later:${year}`)).toBeChecked();
  await expect(source.getByTestId('start-from-standard')).not.toBeChecked();
  await expect(page.getByTestId('no-settings')).toContainText(`copied from ${year}`);
  const start = page.waitForRequest(
    request =>
      request.postDataJSON()?.operationName === 'UseInitializeFinancialStatementsSettingsMutation',
  );
  await saves(page, 'UseInitializeFinancialStatementsSettingsMutation', () =>
    page.getByTestId('start-settings').click(),
  );
  expect((await start).postDataJSON().variables).toEqual({ year: earlierYear, fromYear: year });
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Notes' }).click();
  await expect(page.getByTestId('note-text-general-0')).toHaveValue(NOTE_TEXT);

  // Two pages on the same year: the second saves first, so the first page's save would write
  // over it. The server refuses it, and the first page adds what the second saved to its own:
  // both notes are kept, and of the one that both typed in, the other text is shown.
  const other = await context.newPage();
  await other.goto(`/reports/financial-statements?year=${earlierYear}`);
  await other.getByRole('tab', { name: 'Settings' }).click();
  await other.getByRole('tab', { name: 'Notes' }).click();
  const secondTitle = (on: Page) => on.locator('[data-testid^="note-title-"]').nth(1);
  await other.getByTestId('note-text-general-0').fill(OTHER_PAGE_TEXT);
  await secondTitle(other).fill('כותרת מדף אחר');
  await saves(other, 'UseSaveFinancialStatementsSettingsMutation', () =>
    other.getByTestId('save-settings').click(),
  );
  await expect(other.getByTestId('all-saved')).toBeVisible();

  await page.getByTestId('note-text-general-0').fill('טקסט שנכתב על עותק ישן.');
  const refused = page.waitForResponse(
    response =>
      response.request().postDataJSON()?.operationName ===
      'UseSaveFinancialStatementsSettingsMutation',
  );
  await page.getByTestId('save-settings').click();
  const { errors } = (await (await refused).json()) as { errors?: { message: string }[] };
  expect(errors?.[0]?.message).toContain('were changed since they were read');
  const conflict = page.getByTestId('save-conflict');
  await expect(conflict).toContainText('were changed since they were read');
  // the draft is still there, unsaved
  await expect(page.getByTestId('note-text-general-0')).toHaveValue('טקסט שנכתב על עותק ישן.');
  await expect(page.getByTestId('unsaved')).toBeVisible();
  await conflict.getByTestId('merge-stored').click();
  await expect(conflict).toHaveCount(0);
  await expect(page.getByTestId('note-text-general-0')).toHaveValue('טקסט שנכתב על עותק ישן.');
  await expect(secondTitle(page)).toHaveValue('כותרת מדף אחר');
  await expect(page.getByTestId('merge-conflicts')).toContainText(OTHER_PAGE_TEXT);
  await expect(page.getByTestId('unsaved')).toBeVisible();
  // and the save goes through with both
  await saves(page, 'UseSaveFinancialStatementsSettingsMutation', () =>
    page.getByTestId('save-settings').click(),
  );
  await expect(page.getByTestId('all-saved')).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Notes' }).click();
  await expect(page.getByTestId('note-text-general-0')).toHaveValue('טקסט שנכתב על עותק ישן.');
  await expect(secondTitle(page)).toHaveValue('כותרת מדף אחר');
  await other.close();

  expect(await errorToasts(page)).toEqual([]);
  expect(sent.urql).toEqual([]);
});

test('financial statements document: computed from the ledger, checked, printed alone and finalized', async ({
  page,
}) => {
  await page.addInitScript(recordErrorToasts);
  const sent = trackUrqlOperations(page);

  await page.goto(`/reports/financial-statements?year=${documentYear}`);
  await expect(
    page.getByRole('heading', { name: `Financial statements ${documentYear}` }),
  ).toBeVisible();
  // A year with no settings has no document and no tabs yet.
  await expect(page.getByTestId('no-settings')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await saves(page, 'UseInitializeFinancialStatementsSettingsMutation', () =>
    page.getByTestId('start-settings').click(),
  );

  // The document is the first tab, in Hebrew and right to left, a draft until it is finalized.
  const document = page.getByTestId('statements-document');
  await expect(document).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Document' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const cover = document.getByTestId('section-cover');
  await expect(cover).toHaveAttribute('dir', 'rtl');
  await expect(cover).toContainText('דוחות כספיים');
  await expect(cover.getByTestId('draft-mark')).toHaveText('טיוטה');

  // The customers row was linked to the template heading of its name when the settings started:
  // its figures are the seeded ledger's, the prior year beside the current one.
  const balance = document.getByTestId('balance-sheet');
  await expect(balance.locator('[data-heading="year"]')).toHaveText([
    `31 בדצמבר ${documentYear}`,
    `31 בדצמבר ${year}`,
  ]);
  const customers = balance.locator('[data-line-key="customers"]');
  await expect(customers).toContainText('לקוחות');
  await expect(customers.locator('[data-column="current"]')).toHaveText(figures.customers.current);
  await expect(customers.locator('[data-column="prior"]')).toHaveText(figures.customers.prior);
  const revenues = document.getByTestId('profit-and-loss').locator('[data-line-key="revenues"]');
  await expect(revenues.locator('[data-column="current"]')).toHaveText(figures.revenues.current);
  await expect(revenues.locator('[data-column="prior"]')).toHaveText(figures.revenues.prior);

  // The checks of the same read, in their tab.
  await page.getByRole('tab', { name: /^Checks/ }).click();
  await expect(page.getByTestId('checks-summary')).toBeVisible();
  await expect(page.getByTestId('check-links')).toBeVisible();
  await expect(page.getByTestId('check-balance-sheet-equal')).toBeVisible();
  await expect(document).toHaveCount(0);

  // The wording and a typed table, set in the forms: a caption of the person's own, another word
  // for "note", and a table whose columns are grouped and whose last row is its total.
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Wording' }).click();
  await expect(page.getByTestId('title-balanceSheet')).toHaveAttribute('placeholder', 'מאזן');
  await page.getByTestId('title-balanceSheet').fill(WORDING.balanceSheet);
  await page.getByTestId('title-note').fill(WORDING.note);
  await page.getByRole('tab', { name: 'Notes', exact: true }).click();
  const noteForm = page.locator('[data-note-key]').first();
  const noteKey = (await noteForm.getAttribute('data-note-key'))!;
  await page.getByTestId(`add-table-${noteKey}`).click();
  await noteForm.getByRole('button', { name: 'Add a column' }).click();
  await noteForm.getByRole('button', { name: 'Add a row' }).click();
  await noteForm.getByRole('button', { name: 'Add a row' }).click();
  for (const [label, text] of [
    ['Name of column 1', 'סוג'],
    ['Name of column 2', 'עלות'],
    ['Row 1, column 1', 'מחשבים (Demo)'],
    ['Row 1, column 2', '9,000'],
    ['Row 2, column 1', WORDING.total],
    ['Row 2, column 2', '9,000'],
  ] as const) {
    await noteForm.getByLabel(label, { exact: true }).fill(text);
  }
  await noteForm.getByTestId('table-total-row').click();
  await noteForm.getByTestId('add-header-group').click();
  await noteForm.getByLabel('Caption of group 1').fill(WORDING.group);
  await expect(noteForm.getByTestId('header-groups-mismatch')).toHaveCount(0);
  // The first note trades places with the second.
  const noteOrder = () =>
    page
      .locator('[data-note-key]')
      .evaluateAll(cards => cards.map(card => card.getAttribute('data-note-key')!));
  const [firstNote, secondNote, ...otherNotes] = await noteOrder();
  await noteForm
    .getByRole('button', { name: /^Move .* down$/ })
    .first()
    .click();
  const reordered = [secondNote!, firstNote!, ...otherNotes];
  await expect.poll(noteOrder).toEqual(reordered);
  await saves(page, 'UseSaveFinancialStatementsSettingsMutation', () =>
    page.getByTestId('save-settings').click(),
  );
  await expect(page.getByTestId('all-saved')).toBeVisible();

  await page.getByRole('tab', { name: 'Document' }).click();
  await expect(document.getByTestId('section-balanceSheet').locator('header h3')).toHaveText(
    WORDING.balanceSheet,
  );
  await expect(document.getByTestId('section-contents')).toContainText(WORDING.balanceSheet);
  await expect(balance.getByTestId('note-heading')).toHaveText(WORDING.note);
  // The notes print in the order they were moved to, and are numbered by it.
  const printedOrder = await document
    .locator('[data-testid^="note-"]:has(> h3)')
    .evaluateAll(notes => notes.map(note => note.getAttribute('data-testid')!.slice(5)));
  expect(printedOrder.slice(0, 2)).toEqual(reordered.slice(0, 2));
  const typedNote = document.getByTestId(`note-${noteKey}`);
  await expect(typedNote.locator('h3')).toContainText(new RegExp(`^${WORDING.note} \\d+ - `));
  await expect(typedNote.locator('[data-header-level="groups"] th')).toHaveText([WORDING.group]);
  await expect(typedNote.locator('[data-header-level="groups"] th')).toHaveAttribute(
    'colspan',
    '2',
  );
  const totalRow = typedNote.locator('tr[data-total-row]');
  await expect(totalRow).toHaveText(`${WORDING.total}9,000`);
  await expect(totalRow).toHaveCSS('font-weight', '700');
  // The line about the notes, under the balance sheet and under the profit and loss.
  await expect(document.getByTestId('integral-notes-line')).toHaveText([
    INTEGRAL_NOTES_LINE,
    INTEGRAL_NOTES_LINE,
  ]);

  // On paper the document is alone: no header, sidebar, controls or tabs around it.
  await expect(document).toBeVisible();
  const chrome = [
    page.getByRole('heading', { name: `Financial statements ${documentYear}` }),
    page.getByTestId('report-controls'),
    page.getByRole('tablist'),
    page.getByTestId('print'),
    page.getByRole('navigation').first(),
  ];
  for (const part of chrome) {
    await expect(part).toBeVisible();
  }
  await page.emulateMedia({ media: 'print' });
  await expect(cover).toBeVisible();
  await expect(balance).toBeVisible();
  await expect(customers.locator('[data-column="current"]')).toHaveText(figures.customers.current);
  for (const part of chrome) {
    await expect(part).toBeHidden();
  }
  await page.emulateMedia({ media: 'screen' });
  if (SHOTS_DIR) {
    await saveShots(page, SHOTS_DIR);
  }

  // Finalizing: checks fail (the notes are not reviewed, nobody signs), so it takes a reason.
  await expect(page.getByTestId('version-switch')).toHaveCount(0);
  await page.getByTestId('open-finalize').click();
  const dialog = page.getByTestId('finalize-dialog');
  await expect(dialog).toContainText(`Finalize the statements of ${documentYear}?`);
  await expect(dialog.getByTestId('finalize-failed-checks')).toContainText(/checks? fails?/);
  const confirm = dialog.getByTestId('confirm-finalize');
  await expect(confirm).toBeDisabled();
  await dialog.getByTestId('finalize-reason').fill(FINALIZE_REASON);
  await saves(page, 'UseFinalizeFinancialStatementsMutation', () => confirm.click());
  await expect(dialog).toHaveCount(0);

  // The view is now the final copy: no draft mark, when and why it was finalized, same figures.
  const finalView = async () => {
    await expect(page.getByTestId('finalized-line')).toContainText('Finalized on');
    await expect(page.getByTestId('finalize-reason-line')).toContainText(FINALIZE_REASON);
    await expect(
      page.getByTestId('version-switch').getByRole('button', { name: 'Final' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(cover).toBeVisible();
    await expect(document.getByTestId('draft-mark')).toHaveCount(0);
    await expect(customers.locator('[data-column="current"]')).toHaveText(
      figures.customers.current,
    );
    await expect(page.getByTestId('open-finalize')).toHaveText('Finalize again');
  };
  await finalView();
  if (SHOTS_DIR) {
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 1400, height: 6000 });
    await page.screenshot({ path: join(SHOTS_DIR, 'document-tab-final.png'), fullPage: true });
    await page.setViewportSize(size);
  }

  // It was stored: a reload opens on it. The draft is a click away, and equals it.
  await page.reload();
  await finalView();
  await page.getByTestId('version-switch').getByRole('button', { name: 'Draft' }).click();
  await expect(cover.getByTestId('draft-mark')).toHaveText('טיוטה');
  await expect(page.getByTestId('finalized-line')).toHaveCount(0);
  await expect(page.getByTestId('differs-from-final')).toHaveCount(0);
  // The checks are the draft's in either view.
  await page.getByRole('tab', { name: /^Checks/ }).click();
  await expect(page.getByTestId('check-prior-year')).toBeVisible();

  expect(await errorToasts(page)).toEqual([]);
  expect(sent.urql).toEqual([]);

  // Finalizing completed step 12 of the year's annual audit.
  await page.goto(`/workflows/annual-audit/${documentYear}`);
  // The step's card: the nearest box around its title that also holds its status.
  const step12 = page
    .getByText('12. Generate Financial Reports')
    .locator('xpath=ancestor::div[contains(@class, "mb-4")][1]');
  await expect(step12).toContainText('With comparison numbers from last year');
  await expect(step12.getByText('Completed', { exact: true })).toBeVisible();
});

test('financial statements print: long notes over pages, with a running header and page numbers', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.addInitScript(recordErrorToasts);

  await page.goto(`/reports/financial-statements?year=${printYear}`);
  await expect(page.getByTestId('no-settings')).toBeVisible();
  await saves(page, 'UseInitializeFinancialStatementsSettingsMutation', () =>
    page.getByTestId('start-settings').click(),
  );

  // The notes are typed through the structure dialog: the first note gets a text of several
  // pages, a table too long for one page and a closing line, and a second note a short table.
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByTestId('open-structure').click();
  const json = page.getByTestId('structure-json');
  const settings = JSON.parse(await json.inputValue()) as {
    notes: { key: string; title: string; reviewed: boolean; blocks: unknown[] }[];
  };
  const first = settings.notes[0]!;
  first.blocks = [
    { type: 'text', body: longNoteText() },
    {
      type: 'table',
      columns: ['פריט', 'שיעור', 'הערה'],
      rows: Array.from({ length: 60 }, (_unused, at) => [
        `פריט ${at + 1} (Item ${at + 1})`,
        `${(at % 9) + 1}%`,
        at % 2 === 0 ? 'לפי IFRS 15' : '01/01/2025-31/12/2025',
      ]),
    },
    { type: 'text', body: '**סיכום**\n\nסוף הביאור (End of note).' },
  ];
  settings.notes.push({
    key: 'e2eShortTable',
    title: 'טבלה קצרה',
    reviewed: true,
    blocks: [
      {
        type: 'table',
        columns: ['סוג', 'שיעור'],
        rows: [
          ['ציוד', '15%'],
          ['מחשבים', '33%'],
          ['ריהוט (Furniture)', '6%-7%'],
          ['הפרשה (Provision)', '-500'],
        ],
      },
    ],
  });
  await json.fill(JSON.stringify(settings));
  await page.getByTestId('apply-structure').click();
  await saves(page, 'UseSaveFinancialStatementsSettingsMutation', () =>
    page.getByTestId('save-settings').click(),
  );
  await expect(page.getByTestId('all-saved')).toBeVisible();

  // The document: the sub-headings are bold, and nothing else of the text is markup.
  await page.getByRole('tab', { name: 'Document' }).click();
  const note = page.getByTestId(`note-${first.key}`);
  await expect(note.locator('strong').first()).toHaveText('1. כללי');
  await expect(note.locator('strong')).toHaveCount(SUB_HEADINGS.length + 1);
  await expect(note).toContainText('פסקה 35: ');
  await expect(note).not.toContainText('**');
  await expect(note.locator('[data-block="table"] tbody tr')).toHaveCount(60);
  // A figure in a typed table reads left to right inside its right-to-left cell: the minus sign
  // stays in front of the number, and a range keeps its order.
  const figures = page.getByTestId('note-e2eShortTable').locator('bdi[data-figure]');
  await expect(figures).toHaveText(['15%', '33%', '6%-7%', '-500']);
  for (const figure of await figures.all()) {
    await expect(figure).toHaveAttribute('dir', 'ltr');
  }
  const minus = figures.last();
  // the sign is drawn left of the digits: the cell's text starts at the sign
  expect(
    await minus.evaluate(element => {
      const range = document.createRange();
      const text = element.firstChild!;
      range.setStart(text, 0);
      range.setEnd(text, 1);
      const sign = range.getBoundingClientRect();
      range.setStart(text, 1);
      range.setEnd(text, 4);
      return sign.left < range.getBoundingClientRect().left;
    }),
  ).toBe(true);

  // On paper: the statements' own page, with room for the header and the page number, and
  // the long note over several pages.
  await page.emulateMedia({ media: 'print' });
  expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('page'))).toBe(
    'statements',
  );
  expect(
    await page.evaluate(() =>
      document.documentElement.style.getPropertyValue('--statements-company'),
    ),
  ).not.toBe('');
  // The draft mark is handed to the page rule too, so the pages the note continues on carry it.
  expect(
    await page.evaluate(() =>
      document.documentElement.style.getPropertyValue('--statements-draft'),
    ),
  ).toBe('"טיוטה"');
  expect(await page.evaluate(draftMarginBox)).toEqual({ every: true, first: 'none' });
  // Times New Roman, or the face of its measures where it is not installed, in the page as in its margins.
  expect(
    await page.getByTestId('section-notes').evaluate(sheet => getComputedStyle(sheet).fontFamily),
  ).toMatch(/^["']?Times New Roman["']?, David,/);
  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true });
  // the cover, the contents, the two statements, and at least four pages of notes
  expect(pdfPageCount(pdf)).toBeGreaterThanOrEqual(8);
  if (SHOTS_DIR) {
    mkdirSync(SHOTS_DIR, { recursive: true });
    writeFileSync(join(SHOTS_DIR, 'long-notes.pdf'), pdf);
  }
  await page.emulateMedia({ media: 'screen' });

  // In the dark theme the paper is still light, its margins included: a dark `color-scheme` left
  // on the document paints them black.
  await page.evaluate(() => localStorage.setItem('accounter-theme', 'dark'));
  await page.reload();
  await expect(page.getByTestId('section-notes')).toBeVisible();
  const look = () =>
    page.evaluate(() => {
      const root = document.documentElement;
      const sheet = document.querySelector('[data-testid="section-notes"]')!;
      return {
        dark: root.classList.contains('dark'),
        scheme: getComputedStyle(root).colorScheme,
        paper: getComputedStyle(sheet).backgroundColor,
      };
    });
  const onScreen = await look();
  expect(onScreen).toMatchObject({ dark: true, scheme: 'dark' });
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  const printed = await look();
  expect(printed).toMatchObject({ dark: false, scheme: 'light' });
  expect(printed.paper).not.toBe(onScreen.paper);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({ media: 'screen' });
  expect(await look()).toEqual(onScreen);

  expect(await errorToasts(page)).toEqual([]);
});
