import { useState } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { NetSuitePaymentBatchStatus, type NetSuitePaymentBatchInput } from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { serverText } from '../i18n/server-text.js';
import type { UseNetsuitePaymentsCancelMutation } from '../relay/__generated__/UseNetsuitePaymentsCancelMutation.graphql.js';
import type { UseNetsuitePaymentsCreateMutation } from '../relay/__generated__/UseNetsuitePaymentsCreateMutation.graphql.js';
import type { UseNetsuitePaymentsFileMutation } from '../relay/__generated__/UseNetsuitePaymentsFileMutation.graphql.js';
import type { UseNetsuitePaymentsPostMutation } from '../relay/__generated__/UseNetsuitePaymentsPostMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { showSuccessToast, useApiMutation, type SuccessToast } from './use-api-mutation.js';

/** Paying the open bills and expenses of NetSuite: a batch, its bank file, and telling NetSuite. */

const DEDUPE = { windowMs: MUTATION_DEDUPE_WINDOW_MS };

const createMutation: MutationNode<UseNetsuitePaymentsCreateMutation> = graphql`
  mutation UseNetsuitePaymentsCreateMutation($input: NetSuitePaymentBatchInput!) {
    createNetSuitePaymentBatch(input: $input) {
      id
      name
    }
  }
`;

export function useCreateNetSuitePaymentBatch(): {
  fetching: boolean;
  createNetSuitePaymentBatch: (input: NetSuitePaymentBatchInput) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: createMutation,
    notificationId: 'createNetSuitePaymentBatch',
    loadingMessage: t('Making the batch'),
    errorMessage: t('Could not make the batch'),
    select: data => data.createNetSuitePaymentBatch,
    successToast: ({ name }) => ({
      description: t('The batch {name} is ready. Nothing was paid yet.', { name }),
    }),
    dedupe: DEDUPE,
  });
  return { fetching, createNetSuitePaymentBatch: async input => !!(await execute({ input })) };
}

const fileMutation: MutationNode<UseNetsuitePaymentsFileMutation> = graphql`
  mutation UseNetsuitePaymentsFileMutation($id: UUID!) {
    createNetSuitePaymentFile(id: $id) {
      id
      fileName
      mimeType
      encodedContent
      paymentCount
      total
      warnings
      batch {
        id
        status
        fileCreatedAt
      }
    }
  }
`;

export type NetSuitePaymentFile =
  UseNetsuitePaymentsFileMutation['response']['createNetSuitePaymentFile'];

export function useCreateNetSuitePaymentFile(): {
  fetching: boolean;
  createNetSuitePaymentFile: (id: string) => Promise<NetSuitePaymentFile | null>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: fileMutation,
    notificationId: variables => `createNetSuitePaymentFile-${variables.id}`,
    loadingMessage: t('Making the bank file'),
    errorMessage: t('Could not make the bank file'),
    select: data => data.createNetSuitePaymentFile,
    successToast: { description: t('The bank file was downloaded. Upload it at the bank.') },
  });
  return { fetching, createNetSuitePaymentFile: async id => (await execute({ id })) ?? null };
}

const postMutation: MutationNode<UseNetsuitePaymentsPostMutation> = graphql`
  mutation UseNetsuitePaymentsPostMutation($id: UUID!) {
    postNetSuitePaymentBatch(id: $id) {
      id
      name
      status
      postedAt
      items {
        id
        paymentUrl
        error
      }
    }
  }
`;

type PostedBatch = UseNetsuitePaymentsPostMutation['response']['postNetSuitePaymentBatch'];

/** What came of posting: NetSuite can take one payment and refuse the next. */
function postedToast({ name, items }: PostedBatch): SuccessToast {
  const failed = items.filter(({ error }) => !!error);
  return failed.length > 0
    ? {
        variant: failed.length === items.length ? 'error' : 'warning',
        title:
          failed.length === items.length
            ? t('NetSuite did not take the payments')
            : t('NetSuite took only some of the payments'),
        description: failed[0].error ? serverText(failed[0].error) : undefined,
        closeButton: true,
        duration: 100_000,
      }
    : { description: t('NetSuite has all the payments of {name}', { name }) };
}

/**
 * Tells NetSuite that the batch was paid, so that its bills are no longer open there. The server
 * takes a long batch in parts, so this asks again as long as something waits. That is also why it
 * has no `dedupe`; the server never pays an item twice.
 */
export function usePostNetSuitePaymentBatch(): {
  fetching: boolean;
  postNetSuitePaymentBatch: (id: string) => Promise<boolean>;
} {
  const [posting, setPosting] = useState(false);
  const { execute } = useApiMutation({
    mutation: postMutation,
    notificationId: ({ id }) => `postNetSuitePaymentBatch-${id}`,
    loadingMessage: t('Telling NetSuite'),
    errorMessage: t('Could not tell NetSuite'),
    select: data => data.postNetSuitePaymentBatch,
    successToast: false,
  });

  async function postNetSuitePaymentBatch(id: string): Promise<boolean> {
    const notificationId = `postNetSuitePaymentBatch-${id}`;
    setPosting(true);
    try {
      let done = 0;
      for (;;) {
        const batch = await execute({ id });
        if (!batch) {
          return false;
        }
        const before = done;
        done = batch.items.filter(({ paymentUrl, error }) => paymentUrl || error).length;
        if (done === batch.items.length || done === before) {
          showSuccessToast(notificationId, postedToast(batch));
          return true;
        }
        const progress = { done, total: batch.items.length };
        toast.loading(t('Telling NetSuite'), {
          id: notificationId,
          description: t('{done} of {total} are there', progress),
        });
      }
    } finally {
      setPosting(false);
    }
  }

  return { fetching: posting, postNetSuitePaymentBatch };
}

const cancelMutation: MutationNode<UseNetsuitePaymentsCancelMutation> = graphql`
  mutation UseNetsuitePaymentsCancelMutation($id: UUID!) {
    cancelNetSuitePaymentBatch(id: $id) {
      id
      name
      status
      items {
        id
        paymentUrl
        error
      }
    }
  }
`;

type CancelledBatch = UseNetsuitePaymentsCancelMutation['response']['cancelNetSuitePaymentBatch'];

/** A payment can be in NetSuite although nobody here knew of it, and then it stays. */
function cancelledToast({ name, status, items }: CancelledBatch): SuccessToast {
  if (status !== NetSuitePaymentBatchStatus.Posted) {
    return {
      description: t('The batch {name} was cancelled, and what was in it is open again', { name }),
    };
  }
  return items.every(({ paymentUrl }) => !!paymentUrl)
    ? {
        variant: 'warning',
        title: t('The batch was not cancelled'),
        description: t('NetSuite has all the payments of {name}', { name }),
      }
    : {
        description: t('NetSuite keeps the payments it has of {name}, and the rest is open again', {
          name,
        }),
      };
}

export function useCancelNetSuitePaymentBatch(): {
  fetching: boolean;
  cancelNetSuitePaymentBatch: (id: string) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: cancelMutation,
    notificationId: variables => `cancelNetSuitePaymentBatch-${variables.id}`,
    loadingMessage: t('Cancelling the batch'),
    errorMessage: t('Could not cancel the batch'),
    select: data => data.cancelNetSuitePaymentBatch,
    successToast: cancelledToast,
  });
  return { fetching, cancelNetSuitePaymentBatch: async id => !!(await execute({ id })) };
}
