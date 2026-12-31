import { describe, expect, it } from 'vitest';
import {
  EmployeeExpenseSource,
  EmployeeExpenseStatus,
  NetSuiteSyncState,
} from '../../../gql/schema-types.js';
import { canDo, type ActionsOf, type ExpenseAction } from '../expense-actions.js';

const ACTIONS: ExpenseAction[] = [
  'approve',
  'sendBack',
  'correct',
  'undoApproval',
  'markPaid',
  'undoPaid',
  'sendToNetSuite',
  'setTaxCode',
];

function possible(
  expense: Partial<ActionsOf>,
  caller: { isOwner?: boolean; netSuite?: boolean } = {},
): ExpenseAction[] {
  const whole: ActionsOf = {
    status: EmployeeExpenseStatus.Submitted,
    source: EmployeeExpenseSource.Accounter,
    waitsForManager: false,
    isMarkedPaid: false,
    netSuiteDocument: null,
    ...expense,
  };
  return ACTIONS.filter(action => canDo(action, whole, { isOwner: false, netSuite: false, ...caller }));
}

describe('what the bookkeeper can do with an expense', () => {
  it('decides on one that was sent, unless its manager has to be first', () => {
    expect(possible({})).toEqual(['approve', 'sendBack', 'correct']);
    expect(possible({ waitsForManager: true })).toEqual(['sendBack', 'correct']);
    // the owner is above every manager
    expect(possible({ waitsForManager: true }, { isOwner: true })).toContain('approve');
  });

  it('corrects one that was sent back, and nothing else', () => {
    expect(possible({ status: EmployeeExpenseStatus.Rejected })).toEqual(['correct']);
  });

  it('pays back an approved one, or takes the approval back', () => {
    expect(possible({ status: EmployeeExpenseStatus.Approved })).toEqual([
      'undoApproval',
      'markPaid',
    ]);
  });

  it('takes back only a payment that a person marked', () => {
    // paid by a bank transfer, a salary or NetSuite: there is nothing here to undo
    expect(possible({ status: EmployeeExpenseStatus.Paid })).toEqual([]);
    expect(possible({ status: EmployeeExpenseStatus.Paid, isMarkedPaid: true })).toEqual([
      'undoPaid',
    ]);
  });

  it('sends to NetSuite what was approved or paid, once', () => {
    const netSuite = { netSuite: true };
    expect(possible({}, netSuite)).not.toContain('sendToNetSuite');
    expect(possible({ status: EmployeeExpenseStatus.Approved }, netSuite)).toContain(
      'sendToNetSuite',
    );
    expect(possible({ status: EmployeeExpenseStatus.Paid }, netSuite)).toContain('sendToNetSuite');
    const sent = possible(
      {
        status: EmployeeExpenseStatus.Approved,
        netSuiteDocument: { syncState: NetSuiteSyncState.Synced },
      },
      netSuite,
    );
    // its books are in NetSuite now, so neither the approval nor the tax code changes here
    expect(sent).toEqual(['markPaid']);
  });

  it('still changes the tax code of a record that NetSuite refused', () => {
    expect(
      possible(
        {
          status: EmployeeExpenseStatus.Approved,
          netSuiteDocument: { syncState: NetSuiteSyncState.Failed },
        },
        { netSuite: true },
      ),
    ).toEqual(['markPaid', 'setTaxCode']);
  });

  it('leaves the ones that came from NetSuite as they are there', () => {
    expect(
      possible(
        {
          status: EmployeeExpenseStatus.Approved,
          source: EmployeeExpenseSource.Netsuite,
          netSuiteDocument: { syncState: NetSuiteSyncState.Synced },
        },
        { netSuite: true, isOwner: true },
      ),
    ).toEqual(['markPaid']);
  });
});
