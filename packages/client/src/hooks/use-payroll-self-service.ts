import { graphql } from 'react-relay';
import { PayrollMonthInputsStatus } from '../gql/schema-types.js';
import { t } from '../i18n/index.js';
import type { UsePayrollSelfServiceGiveMyPayslipConsentMutation } from '../relay/__generated__/UsePayrollSelfServiceGiveMyPayslipConsentMutation.graphql.js';
import type { UsePayrollSelfServiceLogMyLeaveDaysMutation } from '../relay/__generated__/UsePayrollSelfServiceLogMyLeaveDaysMutation.graphql.js';
import type { UsePayrollSelfServiceRemoveMyLeaveDayMutation } from '../relay/__generated__/UsePayrollSelfServiceRemoveMyLeaveDayMutation.graphql.js';
import type { UsePayrollSelfServiceSubmitMyMonthInputsMutation } from '../relay/__generated__/UsePayrollSelfServiceSubmitMyMonthInputsMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const submitMyMonthInputsMutation: MutationNode<UsePayrollSelfServiceSubmitMyMonthInputsMutation> = graphql`
  mutation UsePayrollSelfServiceSubmitMyMonthInputsMutation(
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

const giveMyPayslipConsentMutation: MutationNode<UsePayrollSelfServiceGiveMyPayslipConsentMutation> = graphql`
  mutation UsePayrollSelfServiceGiveMyPayslipConsentMutation {
    giveMyPayslipConsent {
      id
      payslipConsent {
        consentedAt
        method
      }
    }
  }
`;

const logMyLeaveDaysMutation: MutationNode<UsePayrollSelfServiceLogMyLeaveDaysMutation> = graphql`
  mutation UsePayrollSelfServiceLogMyLeaveDaysMutation(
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

const removeMyLeaveDayMutation: MutationNode<UsePayrollSelfServiceRemoveMyLeaveDayMutation> = graphql`
  mutation UsePayrollSelfServiceRemoveMyLeaveDayMutation($id: UUID!) {
    removeMyLeaveDay(id: $id)
  }
`;

export function useLogMyLeaveDays(): {
  fetching: boolean;
  logMyLeaveDays: (
    variables: UsePayrollSelfServiceLogMyLeaveDaysMutation['variables'],
  ) => Promise<number | null>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: logMyLeaveDaysMutation,
    notificationId: variables => `logMyLeaveDays-${variables.from}`,
    loadingMessage: t('Logging your days'),
    errorMessage: t('Error logging your days'),
    select: data => data.logMyLeaveDays.length,
    successToast: { description: t('Logged, and sent to your employer for approval') },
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
    mutation: removeMyLeaveDayMutation,
    notificationId: variables => `removeMyLeaveDay-${variables.id}`,
    loadingMessage: t('Removing the day'),
    errorMessage: t('Error removing the day'),
    select: data => data.removeMyLeaveDay,
    successToast: { description: t('Removed') },
  });
  return { fetching, removeMyLeaveDay: async id => (await execute({ id })) ?? false };
}

export function useSubmitMyMonthInputs(): {
  fetching: boolean;
  submitMyMonthInputs: (
    variables: UsePayrollSelfServiceSubmitMyMonthInputsMutation['variables'],
  ) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: submitMyMonthInputsMutation,
    notificationId: variables => `submitMyMonthInputs-${variables.month}`,
    loadingMessage: t('Submitting your days'),
    errorMessage: t('Error submitting your days'),
    select: data => data.submitMyMonthInputs.status,
    successToast: (status, { vacationDays, sickDays, reserveDays }) => ({
      description:
        !vacationDays && !sickDays && !reserveDays
          ? t('Your employer will see that you had no days off')
          : status === PayrollMonthInputsStatus.Approved
            ? t('Your employer will see that you confirmed the days')
            : t('Submitted for approval'),
    }),
  });
  return {
    fetching,
    submitMyMonthInputs: async variables => !!(await execute(variables)),
  };
}

export function useGiveMyPayslipConsent(): {
  fetching: boolean;
  giveMyPayslipConsent: () => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: giveMyPayslipConsentMutation,
    notificationId: 'giveMyPayslipConsent',
    loadingMessage: t('Recording your consent'),
    errorMessage: t('Error recording your consent'),
    select: () => true,
    successToast: { description: t('You will receive your payslips digitally') },
  });
  return { fetching, giveMyPayslipConsent: async () => (await execute({})) ?? false };
}
