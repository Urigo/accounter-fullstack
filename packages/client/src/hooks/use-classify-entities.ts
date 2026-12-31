import { useCallback } from 'react';
import type { ResponseError } from '../helpers/response-error.js';
import { t } from '../i18n/index.js';
import { serverText } from '../i18n/server-text.js';
import { useMutation } from '../relay/use-mutation.js';
import { batchUpdateBusinessesMutation } from './use-batch-update-businesses.js';
import { updateSortCodeMutation } from './use-update-sort-code.js';
import { updateTaxCategoryMutation } from './use-update-tax-category.js';

/** Businesses are written this many per `batchUpdateBusinesses` call, one call after another. */
const BUSINESS_CHUNK_SIZE = 25;
/** Tax category writes run this many at a time. */
const TAX_CATEGORY_CONCURRENCY = 4;
/** Sort code writes run this many at a time. */
const SORT_CODE_CONCURRENCY = 4;

export type ClassifyArgs = {
  /** The field to write: the entity's own IRS code, or the key of its sort code. */
  field: 'irsCode' | 'sortCode';
  code: number;
  /** Businesses are written with one `batchUpdateBusinesses` call. */
  businessIds: string[];
  /** Tax categories are written one `updateTaxCategory` call each. */
  taxCategoryIds: string[];
  /**
   * Sort codes, written one `updateSortCode` call each. Only meaningful with `field: 'irsCode'`:
   * the code becomes the sort code's default IRS code. With `'sortCode'` they are failed, since a
   * sort code has no sort code. `id` is what `failedIds` reports; `key` is the sort code's key.
   */
  sortCodes?: Array<{ id: string; key: number }>;
  /**
   * The tax year the change starts from: the earlier years keep the classification they were
   * reported with. Without it the change covers every year.
   */
  fromYear?: number;
};

export type ClassifyResult = {
  /** The ids whose write did not go through. */
  failedIds: string[];
  /**
   * The ids written without an IRS code of their own, because the code is their sort code's
   * default: they follow it (`updateFinancialEntity` on the server). Left out when there are none.
   */
  inheritingIds?: string[];
  /**
   * Why: the first error message, when something failed. When the ledger lock refused entities in
   * more than one call, it also says how many more were refused and the one date to reopen to.
   */
  error?: string;
  /**
   * True when the ledger lock refused some of them (`LEDGER_LOCK_CLASSIFICATION_ERROR`): `error`
   * is then instructions the user has to read and act on, not a passing failure.
   */
  lockRefused?: boolean;
  /**
   * The first tax year the refused ones could be changed from without reopening the ledger: the
   * year after the last one that has a locked record of any of them. Set only when every refusal
   * names one.
   */
  earliestFromYear?: number;
};

type UseClassifyEntities = {
  classify: (args: ClassifyArgs) => Promise<ClassifyResult>;
};

function messageOf(error: ResponseError | undefined, fallback: string): string {
  return error?.graphQLErrors?.[0]?.message || error?.message || fallback;
}

/** The server's code for a classification change that records in the locked period are in the way of. */
const LEDGER_LOCK_CLASSIFICATION_ERROR = 'LEDGER_LOCK_CLASSIFICATION_ERROR';

type LockRefusal = {
  message: string;
  /** The businesses or tax categories in the way, when the server names them. */
  entityIds: string[];
  /** The lock date to reopen the ledger to (`yyyy-MM-dd`), when the server names one. */
  reopenTo?: string;
  /** The first tax year the change could start from instead, when the server names one. */
  earliestFromYear?: number;
};

/** The ledger lock's refusal in a response, or nothing when it failed for another reason. */
function lockRefusalOf(error: ResponseError | undefined): LockRefusal | undefined {
  const graphqlError = error?.graphQLErrors?.[0];
  const extensions = graphqlError?.extensions;
  if (!graphqlError || extensions?.code !== LEDGER_LOCK_CLASSIFICATION_ERROR) {
    return undefined;
  }
  const { financialEntityIds, reopenTo, earliestFromYear } = extensions;
  return {
    message: graphqlError.message,
    entityIds: Array.isArray(financialEntityIds)
      ? financialEntityIds.filter((id): id is string => typeof id === 'string')
      : [],
    ...(typeof reopenTo === 'string' ? { reopenTo } : {}),
    ...(typeof earliestFromYear === 'number' ? { earliestFromYear } : {}),
  };
}

/**
 * Writes one IRS code or sort code to many businesses and tax categories at once (and, for an IRS
 * code, to sort codes as their default IRS code), for the Classification screen. Unlike the single-entity hooks it raises no toast at all: a drop can move
 * dozens of entities, so the caller reports the outcome once.
 *
 * Resolves with the ids that failed; it never rejects. Businesses are sent in chunks of 25, one
 * chunk after another. `batchUpdateBusinesses` is not atomic, and a failed call is reported for
 * every business in its chunk, since the response does not say which ones were written; callers
 * refetch to see the truth.
 *
 * The one failure that does say is the ledger lock's refusal: it writes nothing and names the
 * businesses in the way. Those fail, and the rest of the chunk is sent again without them, so a
 * business with records in a locked year does not hold back the 24 next to it.
 */
export function useClassifyEntities(): UseClassifyEntities {
  const [, batchUpdateBusinesses] = useMutation(batchUpdateBusinessesMutation);
  const [, updateTaxCategory] = useMutation(updateTaxCategoryMutation);
  const [, updateSortCode] = useMutation(updateSortCodeMutation);

  const classify = useCallback(
    async ({
      field,
      code,
      businessIds,
      taxCategoryIds,
      sortCodes = [],
      fromYear,
    }: ClassifyArgs): Promise<ClassifyResult> => {
      const failedIds: string[] = [];
      const inheritingIds: string[] = [];
      const noteStored = (id: string, irsCode: number | null | undefined): void => {
        if (field === 'irsCode' && irsCode === null) inheritingIds.push(id);
      };
      let error: string | undefined;
      const fail = (ids: string[], message: string): void => {
        failedIds.push(...ids);
        error ??= message;
      };
      /** The ledger lock's refusals: how many entities each refused, and the date each names. */
      const lockRefusals: Array<{
        count: number;
        reopenTo?: string;
        earliestFromYear?: number;
        message: string;
      }> = [];
      const failLocked = (ids: string[], refusal: LockRefusal): void => {
        fail(ids, refusal.message);
        lockRefusals.push({
          count: ids.length,
          message: refusal.message,
          ...(refusal.reopenTo ? { reopenTo: refusal.reopenTo } : {}),
          ...(refusal.earliestFromYear ? { earliestFromYear: refusal.earliestFromYear } : {}),
        });
      };
      const dated = fromYear === undefined ? {} : { classificationFromYear: fromYear };
      const fields = {
        ...(field === 'irsCode' ? { irsCode: code } : { sortCode: code }),
        ...dated,
      };

      const businesses = async (): Promise<void> => {
        // The mutation is sequential and not atomic on the server, so a failure is contained to
        // its own chunk: the other chunks still go through and are reported as written.
        for (let start = 0; start < businessIds.length; start += BUSINESS_CHUNK_SIZE) {
          let chunk = businessIds.slice(start, start + BUSINESS_CHUNK_SIZE);
          // Each round drops the businesses the ledger lock refused, so it ends.
          while (chunk.length > 0) {
            try {
              const res = await batchUpdateBusinesses({ businessIds: chunk, fields });
              if (!res.error && res.data) {
                for (const business of res.data.batchUpdateBusinesses) {
                  noteStored(business.id, business.irsCode);
                }
                break;
              }
              const refusal = lockRefusalOf(res.error);
              const refused = new Set(refusal?.entityIds);
              const allowed = chunk.filter(id => !refused.has(id));
              if (!refusal || allowed.length === chunk.length) {
                if (refusal) failLocked(chunk, refusal);
                else fail(chunk, messageOf(res.error, t('No data')));
                break;
              }
              failLocked(
                chunk.filter(id => refused.has(id)),
                refusal,
              );
              chunk = allowed;
            } catch (e) {
              fail(chunk, e instanceof Error ? e.message : t('Unknown error'));
              break;
            }
          }
        }
      };

      const taxCategories = async (): Promise<void> => {
        const queue = [...taxCategoryIds];
        const worker = async (): Promise<void> => {
          for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
            try {
              const res = await updateTaxCategory({ taxCategoryId: id, fields });
              const refusal = lockRefusalOf(res.error);
              if (refusal) {
                failLocked([id], refusal);
              } else if (res.error || !res.data) {
                fail([id], messageOf(res.error, t('No data')));
              } else if (res.data.updateTaxCategory.__typename === 'CommonError') {
                fail([id], serverText(res.data.updateTaxCategory.message));
              } else if (res.data.updateTaxCategory.__typename === 'TaxCategory') {
                noteStored(id, res.data.updateTaxCategory.irsCode);
              }
            } catch (e) {
              fail([id], e instanceof Error ? e.message : t('Unknown error'));
            }
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(TAX_CATEGORY_CONCURRENCY, queue.length) }, worker),
        );
      };

      const sortCodeWrites = async (): Promise<void> => {
        if (sortCodes.length === 0) return;
        if (field !== 'irsCode') {
          fail(
            sortCodes.map(sortCode => sortCode.id),
            t('A sort code cannot be given a sort code'),
          );
          return;
        }
        const queue = [...sortCodes];
        const worker = async (): Promise<void> => {
          for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
            try {
              const res = await updateSortCode({
                key: item.key,
                fields: { defaultIrsCode: code, ...dated },
              });
              const refusal = lockRefusalOf(res.error);
              if (refusal) {
                failLocked([item.id], refusal);
              } else if (res.error || !res.data) {
                fail([item.id], messageOf(res.error, t('No data')));
              } else if (res.data.updateSortCode !== true) {
                fail([item.id], t('Sort code {key} was not updated', { key: item.key }));
              }
            } catch (e) {
              fail([item.id], e instanceof Error ? e.message : t('Unknown error'));
            }
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(SORT_CODE_CONCURRENCY, queue.length) }, worker),
        );
      };

      await Promise.all([businesses(), taxCategories(), sortCodeWrites()]);
      const written = { failedIds, ...(inheritingIds.length > 0 ? { inheritingIds } : {}) };
      if (error === undefined) return written;
      if (lockRefusals.length === 0) return { ...written, error };

      // Each refusal names its own entities and its own date. One message is shown, so when there
      // are several it must still give the one date that lets all of them through: the earliest.
      const [first, ...others] = lockRefusals;
      const more = others.reduce((sum, refusal) => sum + refusal.count, 0);
      const dates = lockRefusals.flatMap(refusal => refusal.reopenTo ?? []).toSorted();
      const earliest = dates[0];
      // The refusal comes before any other failure: it is the one the user can act on.
      error = first?.message ?? error;
      if (first && more > 0 && earliest && dates.length === lockRefusals.length) {
        error = t(
          '{message} {more} more could not be moved for the same reason. To move them all, reopen the ledger with {date} as the new lock date.',
          { message: first.message, more, date: earliest },
        );
      }
      // One year lets them all through: the latest of the years the refusals name.
      const years = lockRefusals.flatMap(refusal => refusal.earliestFromYear ?? []);
      return {
        ...written,
        error,
        lockRefused: true,
        ...(years.length === lockRefusals.length ? { earliestFromYear: Math.max(...years) } : {}),
      };
    },
    [batchUpdateBusinesses, updateTaxCategory, updateSortCode],
  );

  return { classify };
}
