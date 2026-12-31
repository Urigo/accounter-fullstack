import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UsePayrollRunMutationsApproveMonthInputsMutation } from '../relay/__generated__/UsePayrollRunMutationsApproveMonthInputsMutation.graphql.js';
import type { UsePayrollRunMutationsApprovePayrollRunMutation } from '../relay/__generated__/UsePayrollRunMutationsApprovePayrollRunMutation.graphql.js';
import type { UsePayrollRunMutationsCommentOnPayrollRunMutation } from '../relay/__generated__/UsePayrollRunMutationsCommentOnPayrollRunMutation.graphql.js';
import type { UsePayrollRunMutationsCreatePayrollRunMutation } from '../relay/__generated__/UsePayrollRunMutationsCreatePayrollRunMutation.graphql.js';
import type { UsePayrollRunMutationsFinalizePayrollRunMutation } from '../relay/__generated__/UsePayrollRunMutationsFinalizePayrollRunMutation.graphql.js';
import type { UsePayrollRunMutationsGeneratePayrollRunFilesMutation } from '../relay/__generated__/UsePayrollRunMutationsGeneratePayrollRunFilesMutation.graphql.js';
import type { UsePayrollRunMutationsSetPayrollMonthInputsMutation } from '../relay/__generated__/UsePayrollRunMutationsSetPayrollMonthInputsMutation.graphql.js';
import type { UsePayrollRunMutationsSubmitPayrollRunForReviewMutation } from '../relay/__generated__/UsePayrollRunMutationsSubmitPayrollRunForReviewMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const createPayrollRunMutation: MutationNode<UsePayrollRunMutationsCreatePayrollRunMutation> = graphql`
  mutation UsePayrollRunMutationsCreatePayrollRunMutation($month: String!) {
    createPayrollRun(month: $month) {
      id
      month
      status
    }
  }
`;

const submitPayrollRunForReviewMutation: MutationNode<UsePayrollRunMutationsSubmitPayrollRunForReviewMutation> = graphql`
  mutation UsePayrollRunMutationsSubmitPayrollRunForReviewMutation($month: String!) {
    submitPayrollRunForReview(month: $month) {
      id
      month
      status
    }
  }
`;

const commentOnPayrollRunMutation: MutationNode<UsePayrollRunMutationsCommentOnPayrollRunMutation> = graphql`
  mutation UsePayrollRunMutationsCommentOnPayrollRunMutation(
    $month: String!
    $text: String!
    $workerId: UUID
  ) {
    commentOnPayrollRun(month: $month, text: $text, workerId: $workerId) {
      id
      month
      comments {
        id
      }
    }
  }
`;

const approvePayrollRunMutation: MutationNode<UsePayrollRunMutationsApprovePayrollRunMutation> = graphql`
  mutation UsePayrollRunMutationsApprovePayrollRunMutation($month: String!) {
    approvePayrollRun(month: $month) {
      id
      month
      status
    }
  }
`;

const finalizePayrollRunMutation: MutationNode<UsePayrollRunMutationsFinalizePayrollRunMutation> = graphql`
  mutation UsePayrollRunMutationsFinalizePayrollRunMutation($month: String!, $chargeId: UUID!) {
    finalizePayrollRun(month: $month, chargeId: $chargeId) {
      id
      month
      status
      charge {
        id
      }
    }
  }
`;

const generatePayrollRunFilesMutation: MutationNode<UsePayrollRunMutationsGeneratePayrollRunFilesMutation> = graphql`
  mutation UsePayrollRunMutationsGeneratePayrollRunFilesMutation(
    $month: String!
    $paymentDate: TimelessDate
    $fundsPaymentDate: TimelessDate
    $fundsPaymentReference: String
  ) {
    generatePayrollRunFiles(
      month: $month
      paymentDate: $paymentDate
      fundsPaymentDate: $fundsPaymentDate
      fundsPaymentReference: $fundsPaymentReference
    ) {
      files {
        id
        kind
        fileName
        mimeType
        fundId
        createdAt
      }
      skipped {
        kind
        fundId
        reason
      }
    }
  }
`;

const setPayrollMonthInputsMutation: MutationNode<UsePayrollRunMutationsSetPayrollMonthInputsMutation> = graphql`
  mutation UsePayrollRunMutationsSetPayrollMonthInputsMutation(
    $workerId: UUID!
    $month: String!
    $input: PayrollMonthInputsInput!
  ) {
    setPayrollMonthInputs(workerId: $workerId, month: $month, input: $input) {
      id
      status
    }
  }
`;

const approveMonthInputsMutation: MutationNode<UsePayrollRunMutationsApproveMonthInputsMutation> = graphql`
  mutation UsePayrollRunMutationsApproveMonthInputsMutation($month: String!, $workerIds: [UUID!]) {
    approveMonthInputs(month: $month, workerIds: $workerIds) {
      id
      status
    }
  }
`;

type Mutation<TVariables> = {
  fetching: boolean;
  /** Resolves to true when the server accepted the change. */
  execute: (variables: TVariables) => Promise<boolean>;
};

const ok = (): true => true;

export function useCreatePayrollRun(): Mutation<
  UsePayrollRunMutationsCreatePayrollRunMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: createPayrollRunMutation,
    notificationId: variables => `createPayrollRun-${variables.month}`,
    loadingMessage: t('Calculating payroll run'),
    errorMessage: variables =>
      t('Error calculating the payroll run of {month}', { month: variables.month }),
    select: ok,
    successToast: (_, variables) => ({
      description: t('Draft run of {month} saved', { month: variables.month }),
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useSubmitPayrollRunForReview(): Mutation<
  UsePayrollRunMutationsSubmitPayrollRunForReviewMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: submitPayrollRunForReviewMutation,
    notificationId: variables => `submitPayrollRun-${variables.month}`,
    loadingMessage: t('Sending run for review'),
    errorMessage: variables =>
      t('Error sending the run of {month} for review', { month: variables.month }),
    select: ok,
    successToast: { description: t('Sent to the accountant for review') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useCommentOnPayrollRun(): Mutation<
  UsePayrollRunMutationsCommentOnPayrollRunMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: commentOnPayrollRunMutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `commentOnPayrollRun-${variables.month}`,
    loadingMessage: t('Adding comment'),
    errorMessage: t('Error adding comment'),
    select: ok,
    successToast: { description: t('Comment added') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useApprovePayrollRun(): Mutation<
  UsePayrollRunMutationsApprovePayrollRunMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: approvePayrollRunMutation,
    notificationId: variables => `approvePayrollRun-${variables.month}`,
    loadingMessage: t('Approving run'),
    errorMessage: variables => t('Error approving the run of {month}', { month: variables.month }),
    select: ok,
    successToast: { description: t('Run approved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useFinalizePayrollRun(): Mutation<
  UsePayrollRunMutationsFinalizePayrollRunMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: finalizePayrollRunMutation,
    // Writes the month's salary records: never twice by accident.
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `finalizePayrollRun-${variables.month}`,
    loadingMessage: t('Finalizing run'),
    errorMessage: variables => t('Error finalizing the run of {month}', { month: variables.month }),
    select: ok,
    successToast: { description: t('Run finalized: the salary charge was filled') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export type GeneratedRunFiles =
  UsePayrollRunMutationsGeneratePayrollRunFilesMutation['response']['generatePayrollRunFiles'];

/** Produces the files of a run; resolves to what was produced and what was skipped. */
export function useGeneratePayrollRunFiles(): {
  fetching: boolean;
  execute: (
    variables: UsePayrollRunMutationsGeneratePayrollRunFilesMutation['variables'],
  ) => Promise<GeneratedRunFiles | null>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: generatePayrollRunFilesMutation,
    // Creates the run's file records: a double click should not generate them twice.
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `generatePayrollRunFiles-${variables.month}`,
    loadingMessage: t('Generating payroll files'),
    errorMessage: variables =>
      t('Error generating the files of {month}', { month: variables.month }),
    select: data => data.generatePayrollRunFiles,
    successToast: result =>
      result.skipped.length > 0
        ? {
            variant: 'warning',
            title: t('Some files were skipped'),
            description: t('{filesCount} generated, {skippedCount} skipped', {
              filesCount: result.files.length,
              skippedCount: result.skipped.length,
            }),
          }
        : { description: t('{filesCount} files generated', { filesCount: result.files.length }) },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? null };
}

export function useSetPayrollMonthInputs(): Mutation<
  UsePayrollRunMutationsSetPayrollMonthInputsMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: setPayrollMonthInputsMutation,
    notificationId: variables => `setPayrollMonthInputs-${variables.workerId}-${variables.month}`,
    loadingMessage: t('Saving month inputs'),
    errorMessage: variables => t('Error saving the inputs of {month}', { month: variables.month }),
    select: ok,
    successToast: { description: t('Month inputs saved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useApproveMonthInputs(): Mutation<
  UsePayrollRunMutationsApproveMonthInputsMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: approveMonthInputsMutation,
    notificationId: variables => `approveMonthInputs-${variables.month}`,
    loadingMessage: t('Approving month inputs'),
    errorMessage: variables =>
      t('Error approving the inputs of {month}', { month: variables.month }),
    select: ok,
    successToast: { description: t('Month inputs approved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}
