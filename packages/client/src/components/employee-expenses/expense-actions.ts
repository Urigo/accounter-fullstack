import {
  EmployeeExpenseSource,
  EmployeeExpenseStatus,
  type NetSuiteSyncState,
} from '../../gql/schema-types.js';

/** What the bookkeeper can do with an expense now. The server has the last word on each. */
export type ExpenseAction =
  | 'approve'
  | 'sendBack'
  | 'correct'
  | 'undoApproval'
  | 'markPaid'
  | 'undoPaid'
  | 'sendToNetSuite'
  | 'setTaxCode';

export type ActionsOf = {
  readonly status: EmployeeExpenseStatus;
  readonly source: EmployeeExpenseSource;
  readonly waitsForManager: boolean;
  readonly isMarkedPaid: boolean;
  readonly netSuiteDocument: { readonly syncState: NetSuiteSyncState } | null | undefined;
};

export function canDo(
  action: ExpenseAction,
  expense: ActionsOf,
  { isOwner, netSuite }: { isOwner: boolean; netSuite: boolean },
): boolean {
  const { status, netSuiteDocument } = expense;
  const isOurs = expense.source === EmployeeExpenseSource.Accounter;
  const isApproved = status === EmployeeExpenseStatus.Approved;
  switch (action) {
    case 'approve':
      return (
        status === EmployeeExpenseStatus.Submitted &&
        // the owner is above every manager
        (!expense.waitsForManager || isOwner)
      );
    case 'sendBack':
      return status === EmployeeExpenseStatus.Submitted;
    case 'correct':
      return (
        isOurs &&
        (status === EmployeeExpenseStatus.Submitted || status === EmployeeExpenseStatus.Rejected)
      );
    case 'undoApproval':
      return isOurs && isApproved && !netSuiteDocument;
    case 'markPaid':
      return isApproved;
    case 'undoPaid':
      return expense.isMarkedPaid;
    case 'sendToNetSuite':
      return (
        netSuite &&
        isOurs &&
        (isApproved || status === EmployeeExpenseStatus.Paid) &&
        !netSuiteDocument
      );
    case 'setTaxCode':
      return netSuite && isOurs && netSuiteDocument?.syncState !== 'SYNCED';
  }
}
