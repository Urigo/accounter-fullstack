import { z } from 'zod';
import { payoneer, toPayoneerDay } from '@accounter/modern-poalim-scraper';
import type { PayoneerItemDetails, PayoneerResult } from '@accounter/modern-poalim-scraper';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import { checkProfileDir } from '../profile-dir.js';
import type { SourceGate } from '../source-gate.js';
import type { PayoneerAccountSchema } from '../vault.js';

export type PayoneerCreds = z.infer<typeof PayoneerAccountSchema>;

/** One completed activity item: its description as the Transactions screen shows it, and its details. */
export type PayoneerActivityItem = {
  description: string;
  details: PayoneerItemDetails;
};

export type PayoneerData = {
  /** The Payoneer account holder ID: what the financial account in Accounter is set up with. */
  accountId: string;
  items: PayoneerActivityItem[];
};

/** The month key the task row shows the upload under. */
export const PAYONEER_PROGRESS_KEY = 'activity';

/**
 * The scraper returns what Payoneer sent even when it does not match the schema. This app
 * stores what it reads, so a mismatch stops the run instead. Only where the mismatch is and
 * what kind it is are reported, never the values.
 */
function unwrap<T>(what: string, result: PayoneerResult<T>): T {
  if (result.isValid === false) {
    const issues = [
      ...new Set(
        (result.errors ?? []).map(
          issue =>
            `${issue.path.map(part => (typeof part === 'number' ? '[]' : String(part))).join('.')}: ${issue.message}`,
        ),
      ),
    ];
    throw new Error(
      `Payoneer ${what} did not match the expected shape; nothing was uploaded. ${issues.slice(0, 10).join('; ')}`,
    );
  }
  return result.data;
}

/**
 * Reads the Payoneer account's activity between `dateFrom` and `dateTo` (the Israel calendar
 * days they fall on), keeping completed items only: an item is booked once and never updated,
 * so one still in progress is left for a later run.
 *
 * Always opens a visible browser, whatever the "show browser" setting: Payoneer asks the
 * person signing in for a verification code, entered in that window.
 */
export async function scrapePayoneer(
  creds: PayoneerCreds,
  dateFrom: Date,
  dateTo: Date,
  emit: (msg: ServerMessage) => void,
  /**
   * Called once signed in, with the account, before any activity is read: it may hold the scrape
   * while the user approves the account. An ignored account is not read.
   */
  gate?: SourceGate,
): Promise<PayoneerData> {
  // Checked again here, not only when the source is saved: a vault saved before the check existed
  // can hold a relative folder, which would put the Payoneer session inside this checkout.
  let userDataDir: string | undefined;
  if (creds.profileDir?.trim()) {
    const checked = checkProfileDir(creds.profileDir);
    if (!checked.ok) {
      throw new Error(`${checked.message} Edit the Payoneer source in Config to fix it.`);
    }
    userDataDir = checked.path;
  }

  const scraper = await payoneer(
    { username: creds.username, password: creds.password },
    { headless: false, ...(userDataDir ? { userDataDir } : {}) },
  );

  try {
    if (gate) {
      const ignored = await gate([
        { sourceType: 'payoneer', payload: [{ accountId: scraper.accountId }] },
      ]);
      if (ignored.has(scraper.accountId)) {
        emit({
          type: 'task-account-vault-checked',
          sourceId: creds.id,
          accountId: scraper.accountId,
          status: 'ignored',
        });
        return { accountId: scraper.accountId, items: [] };
      }
    }

    emit({ type: 'task-month-fetching', sourceId: creds.id, month: PAYONEER_PROGRESS_KEY });

    const listed = unwrap(
      'activity list',
      await scraper.getActivity({
        fromDate: toPayoneerDay(dateFrom),
        toDate: toPayoneerDay(dateTo),
      }),
    );
    const texts = unwrap('texts', await scraper.getTexts());

    const items: PayoneerActivityItem[] = [];
    for (const listItem of listed) {
      const details = unwrap(
        `details of a ${listItem.Date.slice(0, 10)} item`,
        await scraper.getItemDetails(listItem),
      );
      if (details.activityMainData.IsFinal !== true) continue;
      items.push({ description: scraper.describeActivity(listItem, texts), details });
    }

    const accountIds = new Set(items.map(item => item.details.activityMainData.EntityId));
    if ([...accountIds].some(id => id !== scraper.accountId)) {
      throw new Error('Payoneer returned activity of an account other than the signed-in one');
    }

    emit({
      type: 'task-month-fetched',
      sourceId: creds.id,
      month: PAYONEER_PROGRESS_KEY,
      transactionCount: items.length,
    });

    return { accountId: scraper.accountId, items };
  } finally {
    await scraper.close();
  }
}
