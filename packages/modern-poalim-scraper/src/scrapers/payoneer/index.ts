import { chromium } from 'playwright';
import {
  describeActivity,
  listActivity,
  PAYONEER_LIST_PAGE_SIZE,
  type PayoneerDateRange,
} from './activity.js';
import { getJson, PAYONEER_ACTIVITY_API, validate, type PayoneerResult } from './api.js';
import { signIn, type PayoneerCredentials } from './login.js';
import {
  payoneerActivityListSchema,
  payoneerAssetsSchema,
  payoneerItemDetailsSchema,
  type PayoneerActivityListItem,
  type PayoneerItemDetails,
} from './schemas.js';

export { describeActivity, listActivity, toPayoneerDay } from './activity.js';
export type { PayoneerDateRange } from './activity.js';
export { PayoneerRequestError, type PayoneerResult, type PayoneerSession } from './api.js';
export { PayoneerLoginError, type PayoneerCredentials } from './login.js';
export type * from './schemas.js';

export type PayoneerOptions = {
  /** Check every response against its schema. On by default. */
  validateSchema?: boolean;
  /**
   * Run the browser without a window. Off by default: Payoneer usually asks the person signing
   * in for a verification code, which they enter in that window.
   */
  headless?: boolean;
  /** How long to wait for the sign-in, verification included. 15 minutes by default. */
  signInTimeoutMs?: number;
  /**
   * A folder to keep the browser profile in between runs. Payoneer asks a browser it does not
   * know for several checks (a code, a picture check, an email confirmation); with a kept
   * profile it can recognise the device next time. The folder holds the Payoneer session's
   * cookies, so keep it private. Without it every run starts from a blank profile.
   */
  userDataDir?: string;
};

/** Closes a browser left open this long, in case a caller never calls `close`. */
const MAX_SESSION_MS = 45 * 60_000;

/**
 * Payoneer, read through the web app's own activity API (Payoneer has no API for account
 * holders: its public APIs are for approved partners).
 *
 * A browser is needed for the sign-in, which is the person's to complete when Payoneer asks
 * for a code; the credentials, when given, are only filled in. After that every call here is
 * a direct GET to the app's JSON API from the signed-in page — no screens are clicked through.
 *
 * Everything is read-only.
 */
export async function payoneer(
  credentials: PayoneerCredentials | undefined,
  options: PayoneerOptions = {},
) {
  const validateSchema = options.validateSchema ?? true;

  const headless = options.headless ?? false;
  const context = options.userDataDir
    ? await chromium.launchPersistentContext(options.userDataDir, { headless })
    : await (await chromium.launch({ headless })).newContext();
  const closeBrowser = async () => {
    const browser = context.browser();
    await context.close();
    await browser?.close();
  };
  const timeoutId = setTimeout(() => {
    console.warn('Payoneer scraper still open after 45 minutes. Closing the browser.');
    void closeBrowser();
  }, MAX_SESSION_MS);
  const close = async () => {
    clearTimeout(timeoutId);
    await closeBrowser();
  };

  try {
    const { session, page } = await signIn(
      context,
      context.pages()[0] ?? (await context.newPage()),
      credentials,
      options.signInTimeoutMs === undefined ? {} : { timeoutMs: options.signInTimeoutMs },
    );

    const fetchListPage = async (range: PayoneerDateRange, pageSize: number) =>
      validate(
        payoneerActivityListSchema,
        await getJson(page, session, `${PAYONEER_ACTIVITY_API}/activity/getMainTransactions`, {
          fromDate: range.fromDate,
          toDate: range.toDate,
          numberOfResults: String(pageSize),
          returnFilters: 'false',
          checkEmpty: 'false',
          locale: 'en',
        }),
        validateSchema,
      );

    return {
      /** The Payoneer account holder ID the session belongs to. */
      accountId: session.accountId,

      /** Every activity item in the range (inclusive `YYYY-MM-DD` days), however many. */
      getActivity: (range: PayoneerDateRange, pageSize = PAYONEER_LIST_PAGE_SIZE) =>
        listActivity(fetchListPage, range, pageSize),

      /** The details the Transactions screen shows for one item: amounts, fee, counterparty. */
      getItemDetails: async (
        item: Pick<PayoneerActivityListItem, 'ActivityId' | 'TypeId'>,
      ): Promise<PayoneerResult<PayoneerItemDetails>> =>
        validate(
          payoneerItemDetailsSchema,
          await getJson(page, session, `${PAYONEER_ACTIVITY_API}/activity/getItemDetailsRawData`, {
            activityItemId: item.ActivityId,
            activityType: String(item.TypeId),
          }),
          validateSchema,
        ),

      /** The web app's English texts, for `describeActivity`. */
      getTexts: async (): Promise<PayoneerResult<Record<string, unknown>>> => {
        const assets = validate(
          payoneerAssetsSchema,
          await getJson(page, session, `${PAYONEER_ACTIVITY_API}/v1/assets`, { locale: 'en' }),
          validateSchema,
        );
        return { ...assets, data: assets.data?.resources ?? {} };
      },

      describeActivity,

      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
