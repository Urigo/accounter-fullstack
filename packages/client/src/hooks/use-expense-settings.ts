import { useContext } from 'react';
import { graphql } from 'react-relay';
import type { EmployeeExpenseTypeInput, ExpenseTypesLanguage } from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { refusedWith } from '../helpers/refused-with.js';
import { t } from '../i18n/index.js';
import { UserContext } from '../providers/user-context.js';
import type { UseExpenseSettingsAddEmployeeMutation } from '../relay/__generated__/UseExpenseSettingsAddEmployeeMutation.graphql.js';
import type { UseExpenseSettingsAddNetSuiteTypesMutation } from '../relay/__generated__/UseExpenseSettingsAddNetSuiteTypesMutation.graphql.js';
import type { UseExpenseSettingsInviteMutation } from '../relay/__generated__/UseExpenseSettingsInviteMutation.graphql.js';
import type { UseExpenseSettingsSaveTypeMutation } from '../relay/__generated__/UseExpenseSettingsSaveTypeMutation.graphql.js';
import type { UseExpenseSettingsSetManagerMutation } from '../relay/__generated__/UseExpenseSettingsSetManagerMutation.graphql.js';
import type { UseExpenseSettingsSetUpMutation } from '../relay/__generated__/UseExpenseSettingsSetUpMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';
import type { InviteEmployeeOutcome } from './use-payroll-worker-mutations.js';

/** Setting employee expenses up: what employees can choose from, and who they are. */

const DEDUPE = { windowMs: MUTATION_DEDUPE_WINDOW_MS };

const setUpMutation: MutationNode<UseExpenseSettingsSetUpMutation> = graphql`
  mutation UseExpenseSettingsSetUpMutation($language: ExpenseTypesLanguage!) {
    setUpEmployeeExpenses(language: $language) {
      id
    }
  }
`;

export function useSetUpEmployeeExpenses(): {
  fetching: boolean;
  setUpEmployeeExpenses: (language: ExpenseTypesLanguage) => Promise<boolean>;
} {
  const { refreshUserContext } = useContext(UserContext);
  const { fetching, execute } = useApiMutation({
    mutation: setUpMutation,
    notificationId: 'setUpEmployeeExpenses',
    loadingMessage: t('Setting up employee expenses'),
    errorMessage: t('Could not set up employee expenses'),
    select: () => true,
    successToast: { description: t('Employee expenses are set up. Now add the people.') },
    onSuccess: () => void refreshUserContext?.(),
    dedupe: DEDUPE,
  });
  return {
    fetching,
    setUpEmployeeExpenses: async language => (await execute({ language })) ?? false,
  };
}

const addNetSuiteTypesMutation: MutationNode<UseExpenseSettingsAddNetSuiteTypesMutation> = graphql`
  mutation UseExpenseSettingsAddNetSuiteTypesMutation($categoryIds: [ID!]!) {
    addExpenseTypesFromNetSuite(categoryIds: $categoryIds) {
      id
    }
  }
`;

export function useAddExpenseTypesFromNetSuite(): {
  fetching: boolean;
  addExpenseTypesFromNetSuite: (categoryIds: readonly string[]) => Promise<boolean>;
} {
  const { refreshUserContext } = useContext(UserContext);
  const { fetching, execute } = useApiMutation({
    mutation: addNetSuiteTypesMutation,
    notificationId: 'addExpenseTypesFromNetSuite',
    loadingMessage: t('Adding the types'),
    errorMessage: t('Could not add the types'),
    select: () => true,
    successToast: {
      description: t('The types were added. Check where each one can be used.'),
    },
    onSuccess: () => void refreshUserContext?.(),
    dedupe: DEDUPE,
  });
  return {
    fetching,
    addExpenseTypesFromNetSuite: async categoryIds => (await execute({ categoryIds })) ?? false,
  };
}

const saveTypeMutation: MutationNode<UseExpenseSettingsSaveTypeMutation> = graphql`
  mutation UseExpenseSettingsSaveTypeMutation($input: EmployeeExpenseTypeInput!) {
    saveEmployeeExpenseType(input: $input) {
      id
      name
      scope
      tripCategory
      needsReceipt
      isActive
      position
      taxCategory {
        id
        name
      }
    }
  }
`;

export function useSaveExpenseType(): {
  fetching: boolean;
  saveExpenseType: (input: EmployeeExpenseTypeInput) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: saveTypeMutation,
    notificationId: 'saveExpenseType',
    loadingMessage: t('Saving the type'),
    errorMessage: t('Could not save the type'),
    select: () => true,
    successToast: { description: t('The type was saved') },
    dedupe: DEDUPE,
  });
  return { fetching, saveExpenseType: async input => (await execute({ input })) ?? false };
}

const addEmployeeMutation: MutationNode<UseExpenseSettingsAddEmployeeMutation> = graphql`
  mutation UseExpenseSettingsAddEmployeeMutation($businessId: UUID, $name: String, $email: String) {
    addExpenseEmployee(businessId: $businessId, name: $name, email: $email) {
      id
    }
  }
`;

export function useAddExpenseEmployee(): {
  fetching: boolean;
  addExpenseEmployee: (
    variables: UseExpenseSettingsAddEmployeeMutation['variables'],
  ) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: addEmployeeMutation,
    notificationId: 'addExpenseEmployee',
    loadingMessage: t('Adding the employee'),
    errorMessage: t('Could not add the employee'),
    select: () => true,
    successToast: { description: t('The employee was added') },
    dedupe: DEDUPE,
  });
  return { fetching, addExpenseEmployee: async variables => (await execute(variables)) ?? false };
}

const setManagerMutation: MutationNode<UseExpenseSettingsSetManagerMutation> = graphql`
  mutation UseExpenseSettingsSetManagerMutation($employeeId: UUID!, $managerId: UUID) {
    setExpenseManager(employeeId: $employeeId, managerId: $managerId) {
      id
      managerId
      managerName
    }
  }
`;

export function useSetExpenseManager(): {
  fetching: boolean;
  setExpenseManager: (variables: {
    employeeId: string;
    managerId: string | null;
  }) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: setManagerMutation,
    notificationId: variables => `setExpenseManager-${variables.employeeId}`,
    loadingMessage: t('Saving the manager'),
    errorMessage: t('Could not save the manager'),
    select: data => data.setExpenseManager,
    successToast: ({ managerName }) => ({
      description: managerName
        ? t('{name} now approves these expenses first', { name: managerName })
        : t('These expenses now go straight to the bookkeeper'),
    }),
  });
  return { fetching, setExpenseManager: async variables => !!(await execute(variables)) };
}

const inviteMutation: MutationNode<UseExpenseSettingsInviteMutation> = graphql`
  mutation UseExpenseSettingsInviteMutation(
    $employeeId: UUID!
    $email: String!
    $inviteRemovedMember: Boolean
  ) {
    inviteExpenseEmployee(
      employeeId: $employeeId
      email: $email
      inviteRemovedMember: $inviteRemovedMember
    ) {
      employee {
        id
        invitationPending
        hasLogin
      }
      invitation {
        id
        email
        emailSent
        token
      }
    }
  }
`;

export function useInviteExpenseEmployee(): {
  fetching: boolean;
  inviteExpenseEmployee: (
    variables: UseExpenseSettingsInviteMutation['variables'],
  ) => Promise<InviteEmployeeOutcome | void>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: inviteMutation,
    // Creates an invitation (or links a login): a double click must not make two.
    dedupe: DEDUPE,
    notificationId: variables => `inviteExpenseEmployee-${variables.employeeId}`,
    loadingMessage: t('Creating invitation'),
    errorMessage: t('Error inviting employee'),
    select: ({ inviteExpenseEmployee: { invitation } }): InviteEmployeeOutcome =>
      invitation
        ? {
            kind: 'invitation',
            token: invitation.token,
            email: invitation.email,
            isEmailed: invitation.emailSent,
          }
        : { kind: 'linked' },
    refusal: (error): InviteEmployeeOutcome | undefined =>
      refusedWith('REMOVED_MEMBER')(error) && { kind: 'removed-member' },
    successToast: (outcome, variables) => ({
      description:
        outcome.kind === 'linked'
          ? t('Linked to the existing login of {email}', { email: variables.email })
          : outcome.kind === 'invitation' && outcome.isEmailed
            ? t('Invitation emailed to {email}', { email: variables.email })
            : t('Invitation created for {email}: copy the link and send it to them', {
                email: variables.email,
              }),
    }),
  });
  return { fetching, inviteExpenseEmployee: execute };
}
