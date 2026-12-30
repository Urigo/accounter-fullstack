import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  errorToasts,
  graphqlOperation,
  recordErrorToasts,
  trackUrqlOperations,
} from './helpers.js';

/**
 * A month of payroll, from adding the worker to approving the run, through the app's own forms:
 * each save shows at once and is still there after a reload. Nothing goes out through urql, reads
 * included, and no error is raised.
 */

/** Unique, so that a second run against the same database finds its own worker. */
const run = Date.now().toString(36);
const worker = `Payroll ${run}`;
/** A month whose rules the calculation engine has, whenever the test runs. */
const MONTH = '2026-03';

const main = (page: Page) => page.getByRole('main').last();
const dialog = (page: Page) => page.getByRole('dialog');

/** Runs `save` and waits for the mutation it sends to be answered without an error. */
async function saves(page: Page, mutation: string, save: () => Promise<void>): Promise<void> {
  const answer = page.waitForResponse(
    response => response.request().postDataJSON()?.operationName === mutation,
  );
  await save();
  const { errors } = (await (await answer).json()) as { errors?: unknown };
  expect(errors, mutation).toBeUndefined();
}

/** Picks a month (YYYY-MM) in the month picker that `field` opens. */
async function pickMonth(page: Page, field: Locator, month: string): Promise<void> {
  const [year, monthNumber] = month.split('-').map(Number);
  const picker = page.locator('[data-slot="month-picker"]');
  await field.click();
  const shownYear = picker.locator('[aria-live="polite"]');
  let shown = Number(await shownYear.textContent());
  while (shown !== year) {
    const next = shown < year;
    await picker.getByRole('button', { name: next ? 'Next year' : 'Previous year' }).click();
    shown += next ? 1 : -1;
    await expect(shownYear).toHaveText(String(shown));
  }
  const name = new Date(year, monthNumber - 1, 1).toLocaleString('en-US', { month: 'short' });
  await picker.getByRole('button', { name, exact: true }).click();
  await expect(picker).toBeHidden();
}

let sent: ReturnType<typeof trackUrqlOperations>;

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(recordErrorToasts);
  sent = trackUrqlOperations(page);
});

test.afterEach(async ({ page }) => {
  expect(await errorToasts(page)).toEqual([]);
  expect(sent.urql).toEqual([]);
});

async function openWorker(page: Page, tab: string): Promise<void> {
  await page.goto('/workers');
  await main(page).getByRole('link', { name: worker }).click();
  await main(page).getByRole('tab', { name: tab, exact: true }).click();
}

test('a worker is added, with terms, days of a month and a leave balance', async ({ page }) => {
  await page.goto('/workers');
  await main(page).getByRole('button', { name: 'Add worker' }).click();
  await dialog(page).getByRole('textbox', { name: 'First name' }).fill('Payroll');
  await dialog(page).getByRole('textbox', { name: 'Last name' }).fill(run);
  await dialog(page).getByRole('textbox', { name: 'Start date' }).fill('2026-01-01');
  await saves(page, 'UsePayrollWorkerMutationsCreateWorkerMutation', () =>
    dialog(page).getByRole('button', { name: 'Add worker' }).click(),
  );

  await openWorker(page, 'Employment terms');
  await main(page).getByRole('button', { name: 'New version' }).click();
  await pickMonth(page, main(page).getByLabel('Effective from'), '2026-01');
  await main(page).getByLabel('Base salary (₪)').fill('17000');
  await saves(page, 'UsePayrollWorkerMutationsAddEmployeeTermsMutation', () =>
    main(page).getByRole('button', { name: /^Save/ }).click(),
  );
  // In the tab, and in the worker's facts above it.
  await expect(main(page).getByText('₪ 17,000.00')).toHaveCount(2);

  await main(page).getByRole('tab', { name: 'Monthly inputs' }).click();
  await main(page).getByRole('button', { name: 'Enter a month' }).click();
  await pickMonth(page, dialog(page).getByLabel('Month', { exact: true }), MONTH);
  await dialog(page).getByLabel('Vacation days').fill('2');
  await dialog(page).getByLabel('Note', { exact: true }).fill('A long weekend');
  await saves(page, 'UsePayrollRunMutationsSetPayrollMonthInputsMutation', () =>
    dialog(page).getByRole('button', { name: /^Save/ }).click(),
  );
  await expect(main(page).getByText('A long weekend')).toBeVisible();

  await main(page).getByRole('tab', { name: 'Leave balances' }).click();
  await main(page).getByRole('button', { name: 'Add a balance' }).click();
  await pickMonth(page, dialog(page).getByLabel('End of month'), '2026-02');
  await dialog(page).getByLabel('Vacation days').fill('6.5');
  await dialog(page).getByLabel('Sick days').fill('18');
  await saves(page, 'UseEmployeeLeaveBalancesSetEmployeeLeaveBalanceMutation', () =>
    dialog(page).getByRole('button', { name: 'Save' }).click(),
  );
  await expect(main(page).getByTestId('leave-balance-row')).toContainText('6.5');

  await page.reload();
  await expect(main(page).getByTestId('leave-balance-row')).toContainText('6.5');
  await main(page).getByRole('tab', { name: 'Monthly inputs' }).click();
  await expect(main(page).getByText('A long weekend')).toBeVisible();
});

test('a saved profile is no longer unsaved, whatever the server made of it', async ({ page }) => {
  const questions: string[] = [];
  page.on('dialog', async question => {
    questions.push(question.message());
    await question.accept();
  });
  await openWorker(page, 'Profile');
  const notes = main(page).getByLabel('Notes');
  // The server trims it, so what it stored is not what was typed; the second save changes nothing.
  for (const typed of ['Prefers email  ', 'Prefers email    ']) {
    await notes.fill(typed);
    await saves(page, 'UsePayrollWorkerMutationsUpdateWorkerMutation', () =>
      main(page).getByRole('button', { name: 'Save profile' }).click(),
    );
    await expect(notes).toHaveValue('Prefers email');
  }
  await main(page).getByRole('tab', { name: 'Funds' }).click();
  await expect(main(page).getByRole('button', { name: 'New pension version' })).toBeVisible();
  await main(page).getByRole('tab', { name: 'Profile', exact: true }).click();
  await expect(notes).toHaveValue('Prefers email');
  expect(questions).toEqual([]);
});

test('the month is run, commented on, sent for review and approved', async ({ page }) => {
  const actions = main(page).getByTestId('run-actions');
  await page.goto(`/payroll/${MONTH}`);
  const row = main(page).getByTestId('payroll-row').filter({ hasText: worker });
  // January and February have no payslip or salary record. The page says so, and holds nothing back.
  const earlierMonths = main(page).getByTestId('earlier-months');
  // The preview, before there is a run.
  await expect(row).toContainText('₪ 17,000.00');
  await expect(earlierMonths).toContainText('February 2026');
  await saves(page, 'UsePayrollRunMutationsCreatePayrollRunMutation', () =>
    actions.getByRole('button', { name: /^(Create run|Recalculate)$/ }).click(),
  );
  await expect(actions.getByRole('button', { name: 'Send for review' })).toBeVisible();
  await expect(row).toContainText('₪ 17,000.00');

  await main(page).getByRole('textbox').last().fill(`Checked ${run}`);
  await saves(page, 'UsePayrollRunMutationsCommentOnPayrollRunMutation', () =>
    main(page).getByRole('button', { name: 'Add comment' }).click(),
  );
  await expect(main(page).getByText(`Checked ${run}`)).toBeVisible();

  await saves(page, 'UsePayrollRunMutationsSubmitPayrollRunForReviewMutation', () =>
    actions.getByRole('button', { name: 'Send for review' }).click(),
  );
  await expect(actions.getByRole('button', { name: 'Send for review' })).toHaveCount(0);
  await saves(page, 'UsePayrollRunMutationsApprovePayrollRunMutation', () =>
    actions.getByRole('button', { name: 'Approve' }).click(),
  );
  await expect(actions.getByRole('button', { name: 'Finalize to salary charge' })).toBeVisible();

  await page.reload();
  await expect(actions.getByRole('button', { name: 'Finalize to salary charge' })).toBeVisible();
  await expect(main(page).getByText(`Checked ${run}`)).toBeVisible();
  await expect(earlierMonths).toContainText('February 2026');
});

test('a read the server refuses is said in the page, not shown as an empty screen', async ({
  page,
}) => {
  const refuse = async (operationName: string, data: object | null): Promise<void> => {
    await page.route('**/graphql', async (route, request) => {
      if (graphqlOperation(request)?.operationName !== operationName) {
        return route.fallback();
      }
      const errors = [{ message: 'Refused by the test', extensions: { code: 'FORBIDDEN' } }];
      return route.fulfill({
        json: { data, errors },
        headers: {
          'access-control-allow-origin': new URL(page.url()).origin,
          'access-control-allow-credentials': 'true',
        },
      });
    });
  };
  await page.goto('/workers');
  // A field that may be null: the answer has data, and says why it is null beside it.
  await refuse('PayrollRunQuery', { payrollRun: null });
  await refuse('EmployerSettingsQuery', { payrollEmployerSettings: null });
  await refuse('SalariesQuery', null);

  await page.goto(`/payroll/${MONTH}`);
  await expect(main(page).getByText('Could not load the payroll run')).toBeVisible();
  await page.goto('/salaries');
  await expect(main(page).getByText('Could not load the salary records')).toBeVisible();
  await expect(main(page).getByText('No salary records in this period.')).toHaveCount(0);
});
