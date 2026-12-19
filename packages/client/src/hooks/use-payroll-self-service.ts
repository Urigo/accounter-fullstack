import {
  GiveMyPayslipConsentDocument,
  SubmitMyMonthInputsDocument,
  type SubmitMyMonthInputsMutationVariables,
} from '../gql/graphql.js';
import { t } from '../i18n/index.js';
import { useApiMutation } from './use-api-mutation.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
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

export function useSubmitMyMonthInputs(): {
  fetching: boolean;
  submitMyMonthInputs: (variables: SubmitMyMonthInputsMutationVariables) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    document: SubmitMyMonthInputsDocument,
    notificationId: variables => `submitMyMonthInputs-${variables.month}`,
    loadingMessage: t('Submitting your days'),
    errorMessage: t('Error submitting your days'),
    select: () => true,
    successToast: { description: t('Submitted for approval') },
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
    loadingMessage: t('Recording your consent'),
    errorMessage: t('Error recording your consent'),
    select: () => true,
    successToast: { description: t('You will receive your payslips digitally') },
  });
  return { fetching, giveMyPayslipConsent: async () => (await execute({})) ?? false };
}
