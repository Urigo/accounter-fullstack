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
    loadingMessage: 'Calculating payroll run',
    errorMessage: variables => `Error calculating the payroll run of ${variables.month}`,
    select: ok,
    successToast: (_, variables) => ({ description: `Draft run of ${variables.month} saved` }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useSubmitPayrollRunForReview(): Mutation<SubmitPayrollRunForReviewMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: SubmitPayrollRunForReviewDocument,
    notificationId: variables => `submitPayrollRun-${variables.month}`,
    loadingMessage: 'Sending run for review',
    errorMessage: variables => `Error sending the run of ${variables.month} for review`,
    select: ok,
    successToast: { description: 'Sent to the accountant for review' },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useCommentOnPayrollRun(): Mutation<CommentOnPayrollRunMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: CommentOnPayrollRunDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `commentOnPayrollRun-${variables.month}`,
    loadingMessage: 'Adding comment',
    errorMessage: 'Error adding comment',
    select: ok,
    successToast: { description: 'Comment added' },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useApprovePayrollRun(): Mutation<ApprovePayrollRunMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: ApprovePayrollRunDocument,
    notificationId: variables => `approvePayrollRun-${variables.month}`,
    loadingMessage: 'Approving run',
    errorMessage: variables => `Error approving the run of ${variables.month}`,
    select: ok,
    successToast: { description: 'Run approved' },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useFinalizePayrollRun(): Mutation<FinalizePayrollRunMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: FinalizePayrollRunDocument,
    // Writes the month's salary records: never twice by accident.
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `finalizePayrollRun-${variables.month}`,
    loadingMessage: 'Finalizing run',
    errorMessage: variables => `Error finalizing the run of ${variables.month}`,
    select: ok,
    successToast: { description: 'Run finalized: the salary charge was filled' },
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
    loadingMessage: 'Generating payroll files',
    errorMessage: variables => `Error generating the files of ${variables.month}`,
    select: data => data.generatePayrollRunFiles,
    successToast: result =>
      result.skipped.length > 0
        ? {
            variant: 'warning',
            title: 'Some files were skipped',
            description: `${result.files.length} generated, ${result.skipped.length} skipped`,
          }
        : { description: `${result.files.length} files generated` },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? null };
}

export function useSetPayrollMonthInputs(): Mutation<SetPayrollMonthInputsMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: SetPayrollMonthInputsDocument,
    notificationId: variables => `setPayrollMonthInputs-${variables.workerId}-${variables.month}`,
    loadingMessage: 'Saving month inputs',
    errorMessage: variables => `Error saving the inputs of ${variables.month}`,
    select: ok,
    successToast: { description: 'Month inputs saved' },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useApproveMonthInputs(): Mutation<ApproveMonthInputsMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: ApproveMonthInputsDocument,
    notificationId: variables => `approveMonthInputs-${variables.month}`,
    loadingMessage: 'Approving month inputs',
    errorMessage: variables => `Error approving the inputs of ${variables.month}`,
    select: ok,
    successToast: { description: 'Month inputs approved' },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}
