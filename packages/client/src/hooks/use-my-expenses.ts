import { graphql } from 'react-relay';
import { toast } from 'sonner';
import type { EmployeeExpenseInput, OpenMyBusinessTripInput } from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseMyExpensesApproveTeamExpensesMutation } from '../relay/__generated__/UseMyExpensesApproveTeamExpensesMutation.graphql.js';
import type { UseMyExpensesDeleteMyExpenseMutation } from '../relay/__generated__/UseMyExpensesDeleteMyExpenseMutation.graphql.js';
import type { UseMyExpensesOpenMyBusinessTripMutation } from '../relay/__generated__/UseMyExpensesOpenMyBusinessTripMutation.graphql.js';
import type { UseMyExpensesReadMyReceiptMutation } from '../relay/__generated__/UseMyExpensesReadMyReceiptMutation.graphql.js';
import type { UseMyExpensesRejectTeamExpenseMutation } from '../relay/__generated__/UseMyExpensesRejectTeamExpenseMutation.graphql.js';
import type { UseMyExpensesSaveMyExpenseMutation } from '../relay/__generated__/UseMyExpensesSaveMyExpenseMutation.graphql.js';
import type { UseMyExpensesSubmitMyExpensesMutation } from '../relay/__generated__/UseMyExpensesSubmitMyExpensesMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';
import { asRead, type ExpenseAsRead } from './use-employee-expenses.js';

type SaveVariables = { input: EmployeeExpenseInput; receipt: File | null; submit: boolean };

const saveMutation: MutationNode<WithVariables<UseMyExpensesSaveMyExpenseMutation, SaveVariables>> =
  graphql`
    mutation UseMyExpensesSaveMyExpenseMutation(
      $input: EmployeeExpenseInput!
      $receipt: FileScalar
      $submit: Boolean
    ) {
      saveMyExpense(input: $input, receipt: $receipt, submit: $submit) {
        id
        status
      }
    }
  `;

/** Saves an expense of the caller, as a draft or sent for approval. */
export function useSaveMyExpense(): {
  fetching: boolean;
  saveMyExpense: (variables: SaveVariables) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: saveMutation,
    notificationId: 'saveMyExpense',
    loadingMessage: t('Saving the expense'),
    errorMessage: t('Could not save the expense'),
    select: () => true,
    successToast: (_, { submit }) => ({
      description: submit ? t('Sent for approval') : t('Saved. You can send it later'),
    }),
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });
  return { fetching, saveMyExpense: async variables => (await execute(variables)) ?? false };
}

type ReadVariables = { receipt: File };

const READ_RECEIPT = 'readMyReceipt';

const readReceiptMutation: MutationNode<
  WithVariables<UseMyExpensesReadMyReceiptMutation, ReadVariables>
> = graphql`
  mutation UseMyExpensesReadMyReceiptMutation($receipt: FileScalar!) {
    readMyReceipt(receipt: $receipt) {
      date
      amount
      currency
      vat
      merchant
      description
    }
  }
`;

export type ReceiptDetails = UseMyExpensesReadMyReceiptMutation['response']['readMyReceipt'];

/**
 * What a receipt says, to fill the form with. Null when it could not be read: the form says so
 * itself, since whoever holds the receipt can still type it in.
 */
export function useReadMyReceipt(): {
  reading: boolean;
  readMyReceipt: (receipt: File) => Promise<ReceiptDetails | null>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: readReceiptMutation,
    notificationId: READ_RECEIPT,
    loadingMessage: t('Reading the receipt'),
    errorMessage: t('Could not read the receipt'),
    select: (data): ReceiptDetails | null => data.readMyReceipt,
    // the form says what came of it, next to the receipt
    successToast: false,
    onSuccess: () => void toast.dismiss(READ_RECEIPT),
    refusal: () => null,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });
  return {
    reading: fetching,
    readMyReceipt: async receipt => (await execute({ receipt })) ?? null,
  };
}

const submitMutation: MutationNode<UseMyExpensesSubmitMyExpensesMutation> = graphql`
  mutation UseMyExpensesSubmitMyExpensesMutation($ids: [UUID!]!) {
    submitMyExpenses(ids: $ids) {
      id
      status
      submittedAt
      waitsForManager
    }
  }
`;

export function useSubmitMyExpenses(): {
  fetching: boolean;
  submitMyExpenses: (ids: readonly string[]) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: submitMutation,
    notificationId: 'submitMyExpenses',
    loadingMessage: t('Sending for approval'),
    errorMessage: t('Could not send the expenses'),
    select: () => true,
    successToast: { description: t('Sent for approval') },
  });
  return { fetching, submitMyExpenses: async ids => (await execute({ ids })) ?? false };
}

const deleteMutation: MutationNode<UseMyExpensesDeleteMyExpenseMutation> = graphql`
  mutation UseMyExpensesDeleteMyExpenseMutation($id: UUID!) {
    deleteMyExpense(id: $id)
  }
`;

export function useDeleteMyExpense(): {
  fetching: boolean;
  deleteMyExpense: (id: string) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: deleteMutation,
    notificationId: variables => `deleteMyExpense-${variables.id}`,
    loadingMessage: t('Deleting the expense'),
    errorMessage: t('Could not delete the expense'),
    select: data => data.deleteMyExpense,
    successToast: { description: t('The expense was deleted') },
  });
  return { fetching, deleteMyExpense: async id => (await execute({ id })) ?? false };
}

type OpenTripVariables = { input: OpenMyBusinessTripInput };

const openTripMutation: MutationNode<
  WithVariables<UseMyExpensesOpenMyBusinessTripMutation, OpenTripVariables>
> = graphql`
  mutation UseMyExpensesOpenMyBusinessTripMutation($input: OpenMyBusinessTripInput!) {
    openMyBusinessTrip(input: $input) {
      id
      businessTripId
      name
      destination {
        id
        code
        name
      }
      destinationCity
      purpose
      fromDate
      toDate
    }
  }
`;

export type OpenedTrip = UseMyExpensesOpenMyBusinessTripMutation['response']['openMyBusinessTrip'];

export function useOpenMyBusinessTrip(): {
  fetching: boolean;
  openMyBusinessTrip: (input: OpenMyBusinessTripInput) => Promise<OpenedTrip | null>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: openTripMutation,
    notificationId: 'openMyBusinessTrip',
    loadingMessage: t('Opening the trip'),
    errorMessage: t('Could not open the trip'),
    select: data => data.openMyBusinessTrip,
    successToast: trip => ({ description: t('Trip {name} is open', { name: trip.name }) }),
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });
  return { fetching, openMyBusinessTrip: async input => (await execute({ input })) ?? null };
}

const approveTeamMutation: MutationNode<UseMyExpensesApproveTeamExpensesMutation> = graphql`
  mutation UseMyExpensesApproveTeamExpensesMutation($expenses: [ExpenseToApproveInput!]!) {
    approveTeamExpenses(expenses: $expenses) {
      id
      waitsForManager
      managerApprovedAt
    }
  }
`;

export function useApproveTeamExpenses(): {
  fetching: boolean;
  approveTeamExpenses: (expenses: readonly ExpenseAsRead[]) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: approveTeamMutation,
    notificationId: 'approveTeamExpenses',
    loadingMessage: t('Approving'),
    errorMessage: t('Could not approve the expenses'),
    select: () => true,
    successToast: { description: t('Approved, and passed on to the bookkeeper') },
  });
  return {
    fetching,
    approveTeamExpenses: async expenses => (await execute({ expenses: asRead(expenses) })) ?? false,
  };
}

const rejectTeamMutation: MutationNode<UseMyExpensesRejectTeamExpenseMutation> = graphql`
  mutation UseMyExpensesRejectTeamExpenseMutation($id: UUID!, $reason: String!) {
    rejectTeamExpense(id: $id, reason: $reason) {
      id
      status
      rejectionReason
    }
  }
`;

export function useRejectTeamExpense(): {
  fetching: boolean;
  rejectTeamExpense: (variables: { id: string; reason: string }) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: rejectTeamMutation,
    notificationId: variables => `rejectTeamExpense-${variables.id}`,
    loadingMessage: t('Sending the expense back'),
    errorMessage: t('Could not send the expense back'),
    select: () => true,
    successToast: { description: t('Sent back to the employee') },
  });
  return { fetching, rejectTeamExpense: async variables => (await execute(variables)) ?? false };
}
