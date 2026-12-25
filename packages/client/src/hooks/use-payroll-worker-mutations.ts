import { graphql } from 'react-relay';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { refusedWith } from '../helpers/refused-with.js';
import { t } from '../i18n/index.js';
import type { UsePayrollWorkerMutationsAddEmployeeFundAccountMutation } from '../relay/__generated__/UsePayrollWorkerMutationsAddEmployeeFundAccountMutation.graphql.js';
import type { UsePayrollWorkerMutationsAddEmployeeTaxProfileMutation } from '../relay/__generated__/UsePayrollWorkerMutationsAddEmployeeTaxProfileMutation.graphql.js';
import type { UsePayrollWorkerMutationsAddEmployeeTermsMutation } from '../relay/__generated__/UsePayrollWorkerMutationsAddEmployeeTermsMutation.graphql.js';
import type { UsePayrollWorkerMutationsCreateWorkerMutation } from '../relay/__generated__/UsePayrollWorkerMutationsCreateWorkerMutation.graphql.js';
import type { UsePayrollWorkerMutationsRecordPayslipConsentMutation } from '../relay/__generated__/UsePayrollWorkerMutationsRecordPayslipConsentMutation.graphql.js';
import type { UsePayrollWorkerMutationsSetUpWorkerSelfServiceMutation } from '../relay/__generated__/UsePayrollWorkerMutationsSetUpWorkerSelfServiceMutation.graphql.js';
import type { UsePayrollWorkerMutationsUpdateWorkerMutation } from '../relay/__generated__/UsePayrollWorkerMutationsUpdateWorkerMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const createWorkerMutation: MutationNode<UsePayrollWorkerMutationsCreateWorkerMutation> = graphql`
  mutation UsePayrollWorkerMutationsCreateWorkerMutation($input: CreateWorkerInput!) {
    createWorker(input: $input) {
      id
      name
    }
  }
`;

const updateWorkerMutation: MutationNode<UsePayrollWorkerMutationsUpdateWorkerMutation> = graphql`
  mutation UsePayrollWorkerMutationsUpdateWorkerMutation($id: UUID!, $input: UpdateWorkerInput!) {
    updateWorker(id: $id, input: $input) {
      id
      name
    }
  }
`;

const addEmployeeTermsMutation: MutationNode<UsePayrollWorkerMutationsAddEmployeeTermsMutation> = graphql`
  mutation UsePayrollWorkerMutationsAddEmployeeTermsMutation(
    $workerId: UUID!
    $input: EmployeeTermsInput!
  ) {
    addEmployeeTerms(workerId: $workerId, input: $input) {
      id
      effectiveFrom
    }
  }
`;

const addEmployeeFundAccountMutation: MutationNode<UsePayrollWorkerMutationsAddEmployeeFundAccountMutation> = graphql`
  mutation UsePayrollWorkerMutationsAddEmployeeFundAccountMutation(
    $workerId: UUID!
    $input: EmployeeFundAccountInput!
  ) {
    addEmployeeFundAccount(workerId: $workerId, input: $input) {
      id
      effectiveFrom
    }
  }
`;

const addEmployeeTaxProfileMutation: MutationNode<UsePayrollWorkerMutationsAddEmployeeTaxProfileMutation> = graphql`
  mutation UsePayrollWorkerMutationsAddEmployeeTaxProfileMutation(
    $workerId: UUID!
    $input: EmployeeTaxProfileInput!
  ) {
    addEmployeeTaxProfile(workerId: $workerId, input: $input) {
      id
      taxYear
      effectiveFrom
    }
  }
`;

const recordPayslipConsentMutation: MutationNode<UsePayrollWorkerMutationsRecordPayslipConsentMutation> = graphql`
  mutation UsePayrollWorkerMutationsRecordPayslipConsentMutation(
    $workerId: UUID!
    $method: PayslipConsentMethod
    $consentedAt: DateTime
  ) {
    recordPayslipConsent(workerId: $workerId, method: $method, consentedAt: $consentedAt) {
      id
      payslipConsent {
        consentedAt
        method
      }
    }
  }
`;

const setUpWorkerSelfServiceMutation: MutationNode<UsePayrollWorkerMutationsSetUpWorkerSelfServiceMutation> = graphql`
  mutation UsePayrollWorkerMutationsSetUpWorkerSelfServiceMutation(
    $workerId: UUID!
    $email: String!
    $inviteRemovedMember: Boolean
  ) {
    setUpWorkerSelfService(
      workerId: $workerId
      email: $email
      inviteRemovedMember: $inviteRemovedMember
    ) {
      worker {
        id
        invitationPending
        hasLogin
      }
      invitation {
        id
        email
        emailSent
        expiresAt
        token
      }
    }
  }
`;

type Mutation<TVariables> = {
  fetching: boolean;
  /** Resolves to true when the change was saved. */
  execute: (variables: TVariables) => Promise<boolean>;
};

const ok = (): true => true;

export function useCreateWorker(): {
  fetching: boolean;
  createWorker: (
    variables: UsePayrollWorkerMutationsCreateWorkerMutation['variables'],
  ) => Promise<string | void>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: createWorkerMutation,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: 'createWorker',
    loadingMessage: t('Adding worker'),
    errorMessage: t('Error adding worker'),
    select: data => data.createWorker.id,
    successToast: { description: t('Worker added') },
  });
  return { fetching, createWorker: execute };
}

export function useUpdateWorker(): Mutation<
  UsePayrollWorkerMutationsUpdateWorkerMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: updateWorkerMutation,
    notificationId: variables => `updateWorker-${variables.id}`,
    loadingMessage: t('Saving worker'),
    errorMessage: t('Error saving worker'),
    select: ok,
    successToast: { description: t('Worker saved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useAddEmployeeTerms(): Mutation<
  UsePayrollWorkerMutationsAddEmployeeTermsMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: addEmployeeTermsMutation,
    notificationId: variables => `addEmployeeTerms-${variables.workerId}`,
    loadingMessage: t('Saving employment terms'),
    errorMessage: t('Error saving employment terms'),
    select: ok,
    successToast: (_, variables) => ({
      description: t('Terms from {effectiveFrom} saved', {
        effectiveFrom: variables.input.effectiveFrom,
      }),
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useAddEmployeeFundAccount(): Mutation<
  UsePayrollWorkerMutationsAddEmployeeFundAccountMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: addEmployeeFundAccountMutation,
    notificationId: variables => `addEmployeeFundAccount-${variables.workerId}`,
    loadingMessage: t('Saving fund account'),
    errorMessage: t('Error saving fund account'),
    select: ok,
    successToast: { description: t('Fund account saved') },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useAddEmployeeTaxProfile(): Mutation<
  UsePayrollWorkerMutationsAddEmployeeTaxProfileMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: addEmployeeTaxProfileMutation,
    notificationId: variables => `addEmployeeTaxProfile-${variables.workerId}`,
    loadingMessage: t('Saving tax profile'),
    errorMessage: t('Error saving tax profile'),
    select: ok,
    successToast: (_, variables) => ({
      description: t('Tax profile for {taxYear} saved', { taxYear: variables.input.taxYear }),
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useRecordPayslipConsent(): Mutation<
  UsePayrollWorkerMutationsRecordPayslipConsentMutation['variables']
> {
  const { fetching, execute } = useApiMutation({
    mutation: recordPayslipConsentMutation,
    notificationId: variables => `recordPayslipConsent-${variables.workerId}`,
    loadingMessage: t('Recording payslip consent'),
    errorMessage: t('Error recording payslip consent'),
    select: ok,
    successToast: (_, variables) => ({
      description: variables.method ? t('Consent recorded') : t('Consent cleared'),
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

/**
 * What an invitation came to: one for the worker to accept, or a login linked at once. Or nothing
 * yet, because somebody who was removed from the business still signs in with the address.
 */
export type InviteEmployeeOutcome =
  | { kind: 'invitation'; token: string; email: string; isEmailed: boolean }
  | { kind: 'linked' }
  | { kind: 'removed-member' };

export function useInviteEmployee(): {
  fetching: boolean;
  execute: (
    variables: UsePayrollWorkerMutationsSetUpWorkerSelfServiceMutation['variables'],
  ) => Promise<InviteEmployeeOutcome | void>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: setUpWorkerSelfServiceMutation,
    // Creates an invitation (or links a login): a double click must not make two.
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `inviteEmployee-${variables.workerId}`,
    loadingMessage: t('Creating invitation'),
    errorMessage: t('Error inviting employee'),
    select: (data): InviteEmployeeOutcome =>
      data.setUpWorkerSelfService.invitation
        ? {
            kind: 'invitation',
            token: data.setUpWorkerSelfService.invitation.token,
            email: data.setUpWorkerSelfService.invitation.email,
            isEmailed: data.setUpWorkerSelfService.invitation.emailSent,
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
  return { fetching, execute };
}
