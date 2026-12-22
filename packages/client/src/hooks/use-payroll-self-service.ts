import {
  GiveMyPayslipConsentDocument,
  LogMyLeaveDaysDocument,
  RemoveMyLeaveDayDocument,
  SubmitMyMonthInputsDocument,
  type LogMyLeaveDaysMutationVariables,
  type SubmitMyMonthInputsMutationVariables,
} from '../gql/graphql.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SubmitMyMonthInputs(
    $month: String!
    $vacationDays: Float!
    $sickDays: Float!
    $reserveDays: Float
    $note: String
  ) {
    submitMyMonthInputs(
      month: $month
      vacationDays: $vacationDays
      sickDays: $sickDays
      reserveDays: $reserveDays
      note: $note
    ) {
      id
      status
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation GiveMyPayslipConsent {
    giveMyPayslipConsent {
      id
      payslipConsent {
        consentedAt
        method
      }
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation LogMyLeaveDays(
    $from: TimelessDate!
    $to: TimelessDate
    $kind: PayrollLeaveKind!
    $portion: Float
    $note: String
  ) {
    logMyLeaveDays(from: $from, to: $to, kind: $kind, portion: $portion, note: $note) {
      id
      date
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation RemoveMyLeaveDay($id: UUID!) {
    removeMyLeaveDay(id: $id)
  }
`;

export function useLogMyLeaveDays(): {
  fetching: boolean;
  logMyLeaveDays: (variables: LogMyLeaveDaysMutationVariables) => Promise<number | null>;
} {
  const { fetching, execute } = useApiMutation({
    document: LogMyLeaveDaysDocument,
    notificationId: variables => `logMyLeaveDays-${variables.from}`,
    loadingMessage: 'Logging your days',
    errorMessage: 'Error logging your days',
    select: data => data.logMyLeaveDays.length,
    successToast: { description: 'Logged, and sent to your employer for approval' },
  });
  return {
    fetching,
    logMyLeaveDays: async variables => (await execute(variables)) ?? null,
  };
}

export function useRemoveMyLeaveDay(): {
  fetching: boolean;
  removeMyLeaveDay: (id: string) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    document: RemoveMyLeaveDayDocument,
    notificationId: variables => `removeMyLeaveDay-${variables.id}`,
    loadingMessage: 'Removing the day',
    errorMessage: 'Error removing the day',
    select: data => data.removeMyLeaveDay,
    successToast: { description: 'Removed' },
  });
  return { fetching, removeMyLeaveDay: async id => (await execute({ id })) ?? false };
}

export function useSubmitMyMonthInputs(): {
  fetching: boolean;
  submitMyMonthInputs: (variables: SubmitMyMonthInputsMutationVariables) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    document: SubmitMyMonthInputsDocument,
    notificationId: variables => `submitMyMonthInputs-${variables.month}`,
    loadingMessage: 'Submitting your days',
    errorMessage: 'Error submitting your days',
    select: () => true,
    successToast: { description: 'Submitted for approval' },
  });
  return {
    fetching,
    submitMyMonthInputs: async variables => (await execute(variables)) ?? false,
  };
}

export function useGiveMyPayslipConsent(): {
  fetching: boolean;
  giveMyPayslipConsent: () => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    document: GiveMyPayslipConsentDocument,
    notificationId: 'giveMyPayslipConsent',
    loadingMessage: 'Recording your consent',
    errorMessage: 'Error recording your consent',
    select: () => true,
    successToast: { description: 'You will receive your payslips digitally' },
  });
  return { fetching, giveMyPayslipConsent: async () => (await execute({})) ?? false };
}
