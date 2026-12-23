import { useCallback } from 'react';
import { useMutation, type CombinedError } from 'urql';
import {
  BatchUpdateBusinessesDocument,
  UpdateSortCodeDocument,
  UpdateTaxCategoryDocument,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { serverText } from '../i18n/server-text.js';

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
};

export type ClassifyResult = {
  /** The ids whose write did not go through. */
  failedIds: string[];
  /** The first error message, when something failed. */
  error?: string;
};

type UseClassifyEntities = {
  classify: (args: ClassifyArgs) => Promise<ClassifyResult>;
};

function messageOf(error: CombinedError | undefined, fallback: string): string {
  return error?.graphQLErrors?.[0]?.message || error?.message || fallback;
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
 */
export function useClassifyEntities(): UseClassifyEntities {
  const [, batchUpdateBusinesses] = useMutation(BatchUpdateBusinessesDocument);
  const [, updateTaxCategory] = useMutation(UpdateTaxCategoryDocument);
  const [, updateSortCode] = useMutation(UpdateSortCodeDocument);

  const classify = useCallback(
    async ({
      field,
      code,
      businessIds,
      taxCategoryIds,
      sortCodes = [],
    }: ClassifyArgs): Promise<ClassifyResult> => {
      const failedIds: string[] = [];
      let error: string | undefined;
      const fail = (ids: string[], message: string): void => {
        failedIds.push(...ids);
        error ??= message;
      };
      const fields = field === 'irsCode' ? { irsCode: code } : { sortCode: code };

      const businesses = async (): Promise<void> => {
        // The mutation is sequential and not atomic on the server, so a failure is contained to
        // its own chunk: the other chunks still go through and are reported as written.
        for (let start = 0; start < businessIds.length; start += BUSINESS_CHUNK_SIZE) {
          const chunk = businessIds.slice(start, start + BUSINESS_CHUNK_SIZE);
          try {
            const res = await batchUpdateBusinesses({ businessIds: chunk, fields });
            if (res.error || !res.data) {
              fail(chunk, messageOf(res.error, t('No data')));
            }
          } catch (e) {
            fail(chunk, e instanceof Error ? e.message : t('Unknown error'));
          }
        }
      };

      const taxCategories = async (): Promise<void> => {
        const queue = [...taxCategoryIds];
        const worker = async (): Promise<void> => {
          for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
            try {
              const res = await updateTaxCategory({ taxCategoryId: id, fields });
              if (res.error || !res.data) {
                fail([id], messageOf(res.error, t('No data')));
              } else if (res.data.updateTaxCategory.__typename === 'CommonError') {
                fail([id], serverText(res.data.updateTaxCategory.message));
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
                fields: { defaultIrsCode: code },
              });
              if (res.error || !res.data) {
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
      return error === undefined ? { failedIds } : { failedIds, error };
    },
    [batchUpdateBusinesses, updateTaxCategory, updateSortCode],
  );

  return { classify };
}
