import {
  ApproveMonthInputsDocument,
  ApprovePayrollRunDocument,
  CommentOnPayrollRunDocument,
  CreatePayrollRunDocument,
  FinalizePayrollRunDocument,
  GeneratePayrollRunFilesDocument,
  SetPayrollMonthInputsDocument,
  SubmitPayrollRunForReviewDocument,
  type ApproveMonthInputsMutationVariables,
  type ApprovePayrollRunMutationVariables,
  type CommentOnPayrollRunMutationVariables,
  type CreatePayrollRunMutationVariables,
  type FinalizePayrollRunMutationVariables,
  type GeneratePayrollRunFilesMutation,
  type GeneratePayrollRunFilesMutationVariables,
  type SetPayrollMonthInputsMutationVariables,
  type SubmitPayrollRunForReviewMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation CreatePayrollRun($month: String!) {
    createPayrollRun(month: $month) {
      id
      month
      status
    }
  }
`;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SubmitPayrollRunForReview($month: String!) {
    submitPayrollRunForReview(month: $month) {
      id
      month
      status
    }
  }
`;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation CommentOnPayrollRun($month: String!, $text: String!, $workerId: UUID) {
    commentOnPayrollRun(month: $month, text: $text, workerId: $workerId) {
      id
      month
      comments {
        id
      }
    }
  }
`;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation ApprovePayrollRun($month: String!) {
    approvePayrollRun(month: $month) {
      id
      month
      status
    }
  }
`;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation FinalizePayrollRun($month: String!, $chargeId: UUID!) {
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

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation GeneratePayrollRunFiles($month: String!, $paymentDate: TimelessDate) {
    generatePayrollRunFiles(month: $month, paymentDate: $paymentDate) {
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

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetPayrollMonthInputs(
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

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation ApproveMonthInputs($month: String!, $workerIds: [UUID!]) {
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

export function useCreatePayrollRun(): Mutation<CreatePayrollRunMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: CreatePayrollRunDocument,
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

export function useSubmitPayrollRunForReview(): Mutation<SubmitPayrollRunForReviewMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: SubmitPayrollRunForReviewDocument,
    notificationId: variables => `submitPayrollRun-${variables.month}`,
    loadingMessage: t('Sending run for review'),
    errorMessage: variables =>
      t('Error sending the run of {month} for review', { month: variables.month }),
    select: ok,
    successToast: { description: t('Sent to the accountant for review') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useCommentOnPayrollRun(): Mutation<CommentOnPayrollRunMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: CommentOnPayrollRunDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `commentOnPayrollRun-${variables.month}`,
    loadingMessage: t('Adding comment'),
    errorMessage: t('Error adding comment'),
    select: ok,
    successToast: { description: t('Comment added') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useApprovePayrollRun(): Mutation<ApprovePayrollRunMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: ApprovePayrollRunDocument,
    notificationId: variables => `approvePayrollRun-${variables.month}`,
    loadingMessage: t('Approving run'),
    errorMessage: variables => t('Error approving the run of {month}', { month: variables.month }),
    select: ok,
    successToast: { description: t('Run approved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useFinalizePayrollRun(): Mutation<FinalizePayrollRunMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: FinalizePayrollRunDocument,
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

export type GeneratedRunFiles = GeneratePayrollRunFilesMutation['generatePayrollRunFiles'];

/** Produces a finalized run's files again; resolves to what was produced and what was skipped. */
export function useGeneratePayrollRunFiles(): {
  fetching: boolean;
  execute: (
    variables: GeneratePayrollRunFilesMutationVariables,
  ) => Promise<GeneratedRunFiles | null>;
} {
  const { fetching, execute } = useApiMutation({
    document: GeneratePayrollRunFilesDocument,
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

export function useSetPayrollMonthInputs(): Mutation<SetPayrollMonthInputsMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: SetPayrollMonthInputsDocument,
    notificationId: variables => `setPayrollMonthInputs-${variables.workerId}-${variables.month}`,
    loadingMessage: t('Saving month inputs'),
    errorMessage: variables => t('Error saving the inputs of {month}', { month: variables.month }),
    select: ok,
    successToast: { description: t('Month inputs saved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useApproveMonthInputs(): Mutation<ApproveMonthInputsMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: ApproveMonthInputsDocument,
    notificationId: variables => `approveMonthInputs-${variables.month}`,
    loadingMessage: t('Approving month inputs'),
    errorMessage: variables =>
      t('Error approving the inputs of {month}', { month: variables.month }),
    select: ok,
    successToast: { description: t('Month inputs approved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}
