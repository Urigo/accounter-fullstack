import { graphql } from 'react-relay';
import type { EmployeeExpenseInput } from '../gql/schema-types.js';
import type { TimelessDateString } from '../helpers/dates.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseEmployeeExpensesApproveMutation } from '../relay/__generated__/UseEmployeeExpensesApproveMutation.graphql.js';
import type { UseEmployeeExpensesMarkPaidMutation } from '../relay/__generated__/UseEmployeeExpensesMarkPaidMutation.graphql.js';
import type { UseEmployeeExpensesRejectMutation } from '../relay/__generated__/UseEmployeeExpensesRejectMutation.graphql.js';
import type { UseEmployeeExpensesSaveMutation } from '../relay/__generated__/UseEmployeeExpensesSaveMutation.graphql.js';
import type { UseEmployeeExpensesUndoApprovalMutation } from '../relay/__generated__/UseEmployeeExpensesUndoApprovalMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

/** What the bookkeeper does with the expenses of the employees. */

type SaveVariables = { employeeId: string; input: EmployeeExpenseInput; receipt: File | null };

const saveMutation: MutationNode<WithVariables<UseEmployeeExpensesSaveMutation, SaveVariables>> =
  graphql`
    mutation UseEmployeeExpensesSaveMutation(
      $employeeId: UUID!
      $input: EmployeeExpenseInput!
      $receipt: FileScalar
    ) {
      saveEmployeeExpense(employeeId: $employeeId, input: $input, receipt: $receipt) {
        id
      }
    }
  `;

export function useSaveEmployeeExpense(): {
  fetching: boolean;
  saveEmployeeExpense: (variables: SaveVariables) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: saveMutation,
    notificationId: 'saveEmployeeExpense',
    loadingMessage: t('Saving the expense'),
    errorMessage: t('Could not save the expense'),
    select: () => true,
    successToast: { description: t('The expense was saved, and waits for approval') },
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });
  return { fetching, saveEmployeeExpense: async variables => (await execute(variables)) ?? false };
}

/** An expense somebody approves; `updatedAt` as they read it, or the server refuses the approval. */
export type ExpenseAsRead = { id: string; updatedAt: string };

/** Only what an approval sends, of an expense that may hold everything a screen shows. */
export const asRead = (expenses: readonly ExpenseAsRead[]): ExpenseAsRead[] =>
  expenses.map(({ id, updatedAt }) => ({ id, updatedAt }));

const approveMutation: MutationNode<UseEmployeeExpensesApproveMutation> = graphql`
  mutation UseEmployeeExpensesApproveMutation($expenses: [ExpenseToApproveInput!]!) {
    approveEmployeeExpenses(expenses: $expenses) {
      id
      status
      waitsForManager
    }
  }
`;

export function useApproveEmployeeExpenses(): {
  fetching: boolean;
  approveEmployeeExpenses: (expenses: readonly ExpenseAsRead[]) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: approveMutation,
    notificationId: 'approveEmployeeExpenses',
    loadingMessage: t('Approving'),
    errorMessage: t('Could not approve the expenses'),
    select: data => data.approveEmployeeExpenses.length,
    successToast: count => ({
      description:
        count === 1
          ? t('The expense is approved and in the books')
          : t('{count} expenses are approved and in the books', { count }),
    }),
  });
  return {
    fetching,
    approveEmployeeExpenses: async expenses => !!(await execute({ expenses: asRead(expenses) })),
  };
}

const rejectMutation: MutationNode<UseEmployeeExpensesRejectMutation> = graphql`
  mutation UseEmployeeExpensesRejectMutation($id: UUID!, $reason: String!) {
    rejectEmployeeExpense(id: $id, reason: $reason) {
      id
      status
      rejectionReason
    }
  }
`;

export function useRejectEmployeeExpense(): {
  fetching: boolean;
  rejectEmployeeExpense: (variables: { id: string; reason: string }) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: rejectMutation,
    notificationId: variables => `rejectEmployeeExpense-${variables.id}`,
    loadingMessage: t('Sending the expense back'),
    errorMessage: t('Could not send the expense back'),
    select: () => true,
    successToast: { description: t('Sent back to the employee') },
  });
  return {
    fetching,
    rejectEmployeeExpense: async variables => (await execute(variables)) ?? false,
  };
}

const undoMutation: MutationNode<UseEmployeeExpensesUndoApprovalMutation> = graphql`
  mutation UseEmployeeExpensesUndoApprovalMutation($id: UUID!) {
    undoEmployeeExpenseApproval(id: $id) {
      id
      status
    }
  }
`;

export function useUndoEmployeeExpenseApproval(): {
  fetching: boolean;
  undoEmployeeExpenseApproval: (id: string) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: undoMutation,
    notificationId: variables => `undoEmployeeExpenseApproval-${variables.id}`,
    loadingMessage: t('Undoing the approval'),
    errorMessage: t('Could not undo the approval'),
    select: () => true,
    successToast: { description: t('The approval was undone, and its records left the books') },
  });
  return {
    fetching,
    undoEmployeeExpenseApproval: async id => (await execute({ id })) ?? false,
  };
}

const markPaidMutation: MutationNode<UseEmployeeExpensesMarkPaidMutation> = graphql`
  mutation UseEmployeeExpensesMarkPaidMutation($ids: [UUID!]!, $paidAt: TimelessDate) {
    markEmployeeExpensesPaid(ids: $ids, paidAt: $paidAt) {
      id
      status
      paidAt
      isMarkedPaid
    }
  }
`;

export function useMarkEmployeeExpensesPaid(): {
  fetching: boolean;
  markEmployeeExpensesPaid: (variables: {
    ids: readonly string[];
    /** Null takes the mark off again */
    paidAt: TimelessDateString | null;
  }) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: markPaidMutation,
    notificationId: 'markEmployeeExpensesPaid',
    loadingMessage: ({ paidAt }) => (paidAt ? t('Marking as paid back') : t('Undoing paid back')),
    errorMessage: ({ paidAt }) =>
      paidAt ? t('Could not mark the expenses as paid back') : t('Could not undo paid back'),
    select: () => true,
    successToast: (_done, { paidAt }) => ({
      description: paidAt ? t('Marked as paid back') : t('Approved, not paid back yet'),
    }),
  });
  return {
    fetching,
    markEmployeeExpensesPaid: async variables => (await execute(variables)) ?? false,
  };
}
