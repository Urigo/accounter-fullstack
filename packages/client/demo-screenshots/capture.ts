/**
 * Takes the landing page's screenshots: four screens of the app, holding the books of the demo
 * company, in English and Hebrew, light and dark.
 *
 *   yarn workspace @accounter/client screenshots
 *
 * It writes `public/screenshots/<screen>-<language>-<theme>-<width>.webp`; the landing page shows
 * them (`src/components/landing/landing-screens.ts`). Commit the files after running it.
 *
 * What it runs is what the browser tests run: a local Postgres, the built server and a production
 * build of the client, signed in through dev auth. The database is its own
 * (`accounter_screenshots_e2e`, dropped and recreated for each language), and so are the ports,
 * so it can run beside the browser tests or a dev server. For each language it seeds the demo
 * company, starts the server on it, has the server generate the ledger of every charge (and stops
 * if a charge that is meant to be complete is not), then opens the screens.
 *
 * Prerequisites, as for `yarn test:e2e`: a local Postgres (`E2E_POSTGRES_*`), `yarn generate`,
 * `yarn build:tools`, `yarn workspace @accounter/server build`, and Playwright's Chromium
 * (`yarn playwright install chromium`; `SCREENSHOTS_BROWSER=/path/to/a/chromium` uses another).
 *
 *   --skip-build   reuse the client build of the last run
 *   --only=he      one language (`en` or `he`)
 *
 * The pictures do not depend on the day they are taken: the data is generated from fixed dates,
 * the browser's clock is set to the company's last day, and the server runs in UTC.
 */
import './defaults.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import path from 'node:path';
import pg from 'pg';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import {
  DEMO_AS_OF,
  describeLedgerProblems,
  generateDemoLedger,
  restoreAccountantApprovals,
  type DemoCompany,
  type DemoLocale,
} from '../../server/src/demo-fixtures/company/index.js';
import {
  assertE2eDatabase,
  CLIENT_BUILD_DIR,
  CLIENT_PORT,
  CLIENT_URL,
  E2E_USER_ID,
  e2eDatabase,
  GRAPHQL_URL,
  postgresEnv,
  SERVER_PORT,
} from '../e2e/env.js';
import {
  SCREEN_NAMES,
  SCREEN_THEMES,
  SCREEN_VIEWPORT,
  SCREEN_WIDTHS,
  screenFileName,
  type ScreenName,
  type ScreenTheme,
} from '../src/components/landing/landing-screens.js';
import { seedScreenshotDatabase } from './seed-database.js';

const clientDir = path.resolve(import.meta.dirname, '..');
const serverDir = path.resolve(clientDir, '../server');
const outDir = path.join(clientDir, 'public/screenshots');

const LOCALES: DemoLocale[] = ['en', 'he'];
const WEBP_QUALITY = 0.82;
/** The widest file is the screenshot itself, so the browser draws it at that density. */
const DEVICE_SCALE = Math.max(...SCREEN_WIDTHS) / SCREEN_VIEWPORT.width;
/** Mid-morning in Israel on the company's last day: the newest bank import is three hours old. */
const NOW = new Date(`${DEMO_AS_OF}T08:30:00Z`);

/** As in `e2e/playwright.config.ts`: nothing falls back to the repo's `.env`. */
const isolatedEnv = {
  TEST_ENV_FILE: '/dev/null',
  AUTH0_DOMAIN: '',
  AUTH0_AUDIENCE: '',
  AUTH0_CLIENT_ID: '',
  AUTH0_CLIENT_SECRET: '',
  AUTH0_MANAGEMENT_AUDIENCE: '',
  HIVE_TOKEN: '',
  OTEL_ENABLED: '0',
};

const clientEnv = {
  ...isolatedEnv,
  ALLOW_DEV_AUTH: '1',
  DEV_AUTH_USER_ID: E2E_USER_ID,
  GRAPHQL_URL,
  AUTH0_FRONTEND_CLIENT_ID: '',
};

const serverEnv = {
  ...isolatedEnv,
  ...postgresEnv(),
  ALLOW_DEV_AUTH: '1',
  SERVER_PORT: String(SERVER_PORT),
  CREDENTIALS_ENCRYPTION_KEY: '0'.repeat(64),
  PRICE_INDEX_SYNC_ENABLED: '0',
  EXCHANGE_RATES_SYNC_ENABLED: '0',
  POSTGRES_MONITOR_INTERVAL_MS: '0',
  SERVER_LOG_LEVEL: 'warn',
  NODE_ENV: 'production',
  // The database keeps times without a zone and the server reads them in its own.
  TZ: 'UTC',
};

// -- processes ------------------------------------------------------------------------------

const running = new Set<ChildProcess>();

function stop(child: ChildProcess): void {
  running.delete(child);
  if (child.pid === undefined || child.exitCode !== null) {
    return;
  }
  try {
    // Its own process group: `yarn vite preview` is yarn, and Vite under it.
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    // It has already gone.
  }
}

function start(command: string, args: string[], cwd: string, env: Record<string, string>) {
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'ignore', 'inherit'],
    detached: true,
  });
  running.add(child);
  return child;
}

/** Runs a command to its end; fails with its exit code. */
function run(command: string, args: string[], cwd: string, env: Record<string, string>) {
  return new Promise<void>((resolve, reject) => {
    const child = start(command, args, cwd, env);
    child.on('error', reject);
    child.on('exit', code => {
      running.delete(child);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`\`${command} ${args.join(' ')}\` exited with ${code}`));
      }
    });
  });
}

function isListening(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const socket = createConnection({ port, host: 'localhost' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/**
 * The screenshots start their own server and client, as the browser tests do: one that is
 * already there may be reading another database, or be another build.
 */
async function assertPortFree(port: number, what: string, variable: string): Promise<void> {
  if (await isListening(port)) {
    throw new Error(
      `Port ${port} is taken, and the screenshots start ${what} of their own there. ` +
        `Stop what is listening on it, or set ${variable} to another port.`,
    );
  }
}

async function waitFor(what: string, child: ChildProcess, ready: () => Promise<boolean>) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`${what} stopped before it was ready (exit code ${child.exitCode}).`);
    }
    if (await ready().catch(() => false)) {
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error(`${what} was not ready after two minutes.`);
}

async function startServer(): Promise<ChildProcess> {
  const server = start('node', ['dist/index.js'], serverDir, serverEnv);
  await waitFor('The server', server, async () => {
    const response = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ __typename }' }),
    });
    return response.ok;
  });
  return server;
}

async function startClient(): Promise<ChildProcess> {
  const client = start(
    'yarn',
    [
      'vite',
      'preview',
      '--outDir',
      CLIENT_BUILD_DIR,
      '--port',
      String(CLIENT_PORT),
      '--strictPort',
    ],
    clientDir,
    clientEnv,
  );
  await waitFor('The client', client, async () => (await fetch(CLIENT_URL)).ok);
  return client;
}

// -- the browser ----------------------------------------------------------------------------

/**
 * What a screenshot leaves out or holds still: the badge that names the environment (it says
 * LOCAL here, and production shows none), scrollbars, the text cursor, and anything in motion.
 */
const STILL = `
  [data-slot="environment-badge"] { display: none !important; }
  ::-webkit-scrollbar { display: none !important; }
  *, *::before, *::after {
    animation-duration: 0s !important;
    animation-delay: 0s !important;
    transition-duration: 0s !important;
    transition-delay: 0s !important;
    caret-color: transparent !important;
    scrollbar-width: none !important;
  }
`;

async function openContext(
  browser: Browser,
  locale: DemoLocale,
  theme: ScreenTheme,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    baseURL: CLIENT_URL,
    viewport: SCREEN_VIEWPORT,
    deviceScaleFactor: DEVICE_SCALE,
    locale: locale === 'he' ? 'he-IL' : 'en-US',
    timezoneId: 'Asia/Jerusalem',
    colorScheme: theme,
    reducedMotion: 'reduce',
  });
  // Only the app and its API: the screens show the seeded books and nothing fetched elsewhere.
  await context.route(
    url => url.hostname !== 'localhost',
    route => route.abort(),
  );
  await context.addInitScript(
    ({ language, theme, css }) => {
      // The app reads both once, when it loads (`ThemeProvider`, `src/i18n`).
      localStorage.setItem('accounter-theme', theme);
      if (language === 'he') {
        localStorage.setItem('accounter-lang', 'he');
      } else {
        localStorage.removeItem('accounter-lang');
      }
      const style = document.createElement('style');
      style.textContent = css;
      document.addEventListener('DOMContentLoaded', () => document.head.append(style));
    },
    { language: locale, theme, css: STILL },
  );
  return context;
}

/** Waits until the screen has what it asked for and has drawn it. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(
    () => !document.querySelector('.animate-pulse, [aria-busy="true"], [data-slot="skeleton"]'),
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState('networkidle');
  // A frame or two for the last layout.
  await page.waitForTimeout(400);
}

/** The All Charges address for a filter, as the app writes it (`e2e/helpers.ts`). */
function chargesUrl(filter: Record<string, unknown>): string {
  const params = new URLSearchParams();
  params.set('chargesFilters', encodeURIComponent(JSON.stringify(filter)));
  return `/charges?${params.toString()}`;
}

/** How each screen is opened and brought to what the picture shows. */
const SCREENS: Record<ScreenName, (page: Page, company: DemoCompany) => Promise<void>> = {
  /**
   * All Charges with the example charge open: its bank transaction, its tax invoice and the
   * ledger records written from the two. The list is the rest of the charge's month, oldest
   * first, which puts the charge second: the window holds the row before it and all of its
   * details.
   */
  charges: async (page, company) => {
    const charge = company.charges.find(
      candidate => candidate.id === company.landmarks.exampleChargeId,
    )!;
    const [year, month] = charge.date.split('-').map(Number) as [number, number];
    await page.goto(
      chargesUrl({
        fromAnyDate: charge.date,
        toAnyDate: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10),
        sortBy: { asc: true, field: 'DATE' },
      }),
    );
    const row = page.locator(`tr[data-charge-id="${charge.id}"]`);
    await row.waitFor();
    // The row's own toggle; its menu button is expandable too.
    await row.locator('button[aria-expanded]:not([aria-haspopup])').click();
    const details = row.locator('xpath=following-sibling::tr[1]');
    // Its three sections: transactions, documents, ledger records.
    await details.locator('table').nth(2).waitFor();
    await settle(page);
    // Bring the row before it right under the table's header. The header stays in place once
    // the list is scrolled past it, so go to the end first, where it is, and come back.
    for (const pass of ['end', 'row', 'row'] as const) {
      await row.evaluate((element, pass) => {
        const header = element.closest('table')!.querySelector('thead')!;
        const first = element.previousElementSibling ?? element;
        let scroller = element.parentElement;
        while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
          scroller = scroller.parentElement;
        }
        scroller ??= document.scrollingElement as HTMLElement;
        scroller.scrollTop =
          pass === 'end'
            ? scroller.scrollHeight
            : scroller.scrollTop +
              first.getBoundingClientRect().top -
              header.getBoundingClientRect().bottom;
      }, pass);
      await page.waitForTimeout(150);
    }
    // The pointer is still on the toggle: move it off, so no tooltip or hover is drawn.
    await page.mouse.move(0, 0);
    await settle(page);
  },

  /** The VAT report of the latest complete month. */
  'vat-report': async (page, company) => {
    await page.goto(
      `/reports/vat-monthly/${company.landmarks.reportMonth}?business=${company.ownerId}`,
    );
    await settle(page);
  },

  /** The payroll run of the same month. */
  payroll: async (page, company) => {
    await page.goto(`/payroll/${company.landmarks.reportMonth}`);
    await page
      .locator('table tbody tr')
      .nth(company.payroll.employees.length - 1)
      .waitFor();
    await settle(page);
  },

  /**
   * A customer's page, on its charges. (Its first tab, the contact details, looks the company
   * number up in the companies register, and an invented number is not there.)
   */
  business: async (page, company) => {
    await page.goto(`/businesses/${company.landmarks.customerBusinessId}?tab=charges`);
    await page.locator('tr[data-charge-id]').first().waitFor();
    await settle(page);
  },
};

/** Draws a PNG at a width and encodes it as WebP, in the browser: no image library needed. */
async function toWebp(page: Page, png: Buffer, width: number): Promise<Buffer> {
  const encoded = await page.evaluate(
    async ({ source, width, quality }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = Math.round((image.naturalHeight * width) / image.naturalWidth);
      const context = canvas.getContext('2d')!;
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/webp', quality);
    },
    { source: `data:image/png;base64,${png.toString('base64')}`, width, quality: WEBP_QUALITY },
  );
  if (!encoded.startsWith('data:image/webp;base64,')) {
    throw new Error('This browser cannot encode WebP.');
  }
  return Buffer.from(encoded.slice(encoded.indexOf(',') + 1), 'base64');
}

async function capture(browser: Browser, locale: DemoLocale, company: DemoCompany): Promise<void> {
  const encoder = await browser.newPage();
  try {
    for (const theme of SCREEN_THEMES) {
      const context = await openContext(browser, locale, theme);
      try {
        const page = await context.newPage();
        await page.clock.setFixedTime(NOW);
        const thrown: string[] = [];
        page.on('pageerror', error => thrown.push(error.message));
        for (const name of SCREEN_NAMES) {
          await SCREENS[name](page, company);
          // A screen that failed is not a picture of the product.
          const failure =
            thrown[0] ??
            (await page
              .locator('[data-slot="alert"][class*="destructive"]')
              .first()
              .textContent({
                timeout: 1,
              })
              .catch(() => null));
          if (failure) {
            throw new Error(`The ${name} screen (${locale}, ${theme}) shows an error: ${failure}`);
          }
          const png = await page.screenshot({ type: 'png' });
          for (const width of SCREEN_WIDTHS) {
            const file = screenFileName(name, locale, theme, width);
            const webp = await toWebp(encoder, png, width);
            await writeFile(path.join(outDir, file), webp);
            console.log(`  ${file}  ${(webp.length / 1024).toFixed(0)} KB`);
          }
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await encoder.close();
  }
}

// -- the run --------------------------------------------------------------------------------

async function prepareBooks(locale: DemoLocale): Promise<DemoCompany> {
  const company = await seedScreenshotDatabase(locale);
  console.log(
    `Seeded the demo company in ${locale}: ${company.charges.length} charges, ` +
      `${company.payroll.months.length} payroll months.`,
  );
  return company;
}

/** Has the server write every charge's ledger, the way opening each charge would. */
async function generateLedger(company: DemoCompany): Promise<void> {
  const { problems, charges } = await generateDemoLedger({
    graphqlUrl: GRAPHQL_URL,
    userId: E2E_USER_ID,
    company,
  });
  if (problems.length) {
    throw new Error(
      `${problems.length} charges that are meant to be complete are not:\n` +
        describeLedgerProblems(problems),
    );
  }
  // Generating a ledger takes back an accountant's approval; the books had them.
  const db = new pg.Client(e2eDatabase);
  await db.connect();
  try {
    await restoreAccountantApprovals(db, company);
  } finally {
    await db.end();
  }
  console.log(`Generated the ledger of ${charges.length} charges.`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const only = args.find(arg => arg.startsWith('--only='))?.slice('--only='.length);
  const locales = only ? LOCALES.filter(locale => locale === only) : LOCALES;
  if (!locales.length) {
    throw new Error(`--only takes ${LOCALES.join(' or ')}, not "${only}".`);
  }

  assertE2eDatabase();
  await assertPortFree(SERVER_PORT, 'a server', 'E2E_SERVER_PORT');
  await assertPortFree(CLIENT_PORT, 'a client', 'E2E_CLIENT_PORT');
  await mkdir(outDir, { recursive: true });

  if (!args.includes('--skip-build')) {
    console.log(`Building the client into ${CLIENT_BUILD_DIR}...`);
    await run('yarn', ['vite', 'build', '--outDir', CLIENT_BUILD_DIR], clientDir, clientEnv);
  }
  const client = await startClient();
  const browser = await chromium.launch({
    executablePath: process.env.SCREENSHOTS_BROWSER || undefined,
  });
  try {
    for (const locale of locales) {
      // The server is started after the seed: it keeps what it read of the database it met.
      const company = await prepareBooks(locale);
      const server = await startServer();
      try {
        await generateLedger(company);
        await capture(browser, locale, company);
      } finally {
        stop(server);
        await waitFor('The server stopping', client, async () => !(await isListening(SERVER_PORT)));
      }
    }
  } finally {
    await browser.close();
    stop(client);
  }
  console.log(`Saved the screenshots under ${path.relative(process.cwd(), outDir) || outDir}.`);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    for (const child of running) {
      stop(child);
    }
    process.exit(1);
  });
}

try {
  await main();
} catch (error) {
  for (const child of running) {
    stop(child);
  }
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
