import {
  AddEmployeeFundAccountDocument,
  AddEmployeeTaxProfileDocument,
  AddEmployeeTermsDocument,
  CreateWorkerDocument,
  RecordPayslipConsentDocument,
  SetUpWorkerSelfServiceDocument,
  UpdateWorkerDocument,
  type AddEmployeeFundAccountMutationVariables,
  type AddEmployeeTaxProfileMutationVariables,
  type AddEmployeeTermsMutationVariables,
  type CreateWorkerMutationVariables,
  type RecordPayslipConsentMutationVariables,
  type SetUpWorkerSelfServiceMutationVariables,
  type UpdateWorkerMutationVariables,
} from '../gql/graphql.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { useApiMutation } from './use-api-mutation.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation CreateWorker($input: CreateWorkerInput!) {
    createWorker(input: $input) {
      id
      name
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation UpdateWorker($id: UUID!, $input: UpdateWorkerInput!) {
    updateWorker(id: $id, input: $input) {
      id
      name
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation AddEmployeeTerms($workerId: UUID!, $input: EmployeeTermsInput!) {
    addEmployeeTerms(workerId: $workerId, input: $input) {
      id
      effectiveFrom
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation AddEmployeeFundAccount($workerId: UUID!, $input: EmployeeFundAccountInput!) {
    addEmployeeFundAccount(workerId: $workerId, input: $input) {
      id
      effectiveFrom
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation AddEmployeeTaxProfile($workerId: UUID!, $input: EmployeeTaxProfileInput!) {
    addEmployeeTaxProfile(workerId: $workerId, input: $input) {
      id
      taxYear
      effectiveFrom
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation RecordPayslipConsent(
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

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  mutation SetUpWorkerSelfService($workerId: UUID!, $email: String!) {
    setUpWorkerSelfService(workerId: $workerId, email: $email) {
      worker {
        id
        invitationPending
        hasLogin
      }
      invitation {
        id
        email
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
  createWorker: (variables: CreateWorkerMutationVariables) => Promise<string | void>;
} {
  const { fetching, execute } = useApiMutation({
    document: CreateWorkerDocument,
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: 'createWorker',
    loadingMessage: 'Adding worker',
    errorMessage: 'Error adding worker',
    select: data => data.createWorker.id,
    successToast: { description: 'Worker added' },
  });
  return { fetching, createWorker: execute };
}

export function useUpdateWorker(): Mutation<UpdateWorkerMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: UpdateWorkerDocument,
    notificationId: variables => `updateWorker-${variables.id}`,
    loadingMessage: 'Saving worker',
    errorMessage: 'Error saving worker',
    select: ok,
    successToast: { description: 'Worker saved' },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useAddEmployeeTerms(): Mutation<AddEmployeeTermsMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: AddEmployeeTermsDocument,
    notificationId: variables => `addEmployeeTerms-${variables.workerId}`,
    loadingMessage: 'Saving employment terms',
    errorMessage: 'Error saving employment terms',
    select: ok,
    successToast: (_, variables) => ({
      description: `Terms from ${variables.input.effectiveFrom} saved`,
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useAddEmployeeFundAccount(): Mutation<AddEmployeeFundAccountMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: AddEmployeeFundAccountDocument,
    notificationId: variables => `addEmployeeFundAccount-${variables.workerId}`,
    loadingMessage: 'Saving fund account',
    errorMessage: 'Error saving fund account',
    select: ok,
    successToast: { description: 'Fund account saved' },
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useAddEmployeeTaxProfile(): Mutation<AddEmployeeTaxProfileMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: AddEmployeeTaxProfileDocument,
    notificationId: variables => `addEmployeeTaxProfile-${variables.workerId}`,
    loadingMessage: 'Saving tax profile',
    errorMessage: 'Error saving tax profile',
    select: ok,
    successToast: (_, variables) => ({
      description: `Tax profile for ${variables.input.taxYear} saved`,
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

export function useRecordPayslipConsent(): Mutation<RecordPayslipConsentMutationVariables> {
  const { fetching, execute } = useApiMutation({
    document: RecordPayslipConsentDocument,
    notificationId: variables => `recordPayslipConsent-${variables.workerId}`,
    loadingMessage: 'Recording payslip consent',
    errorMessage: 'Error recording payslip consent',
    select: ok,
    successToast: (_, variables) => ({
      description: variables.method ? 'Consent recorded' : 'Consent cleared',
    }),
  });
  return { fetching, execute: async variables => (await execute(variables)) ?? false };
}

/** What an invitation came to: a link to give the worker, or a login linked at once. */
export type InviteEmployeeOutcome =
  { kind: 'invitation'; token: string; email: string } | { kind: 'linked' };

export function useInviteEmployee(): {
  fetching: boolean;
  execute: (
    variables: SetUpWorkerSelfServiceMutationVariables,
  ) => Promise<InviteEmployeeOutcome | void>;
} {
  const { fetching, execute } = useApiMutation({
    document: SetUpWorkerSelfServiceDocument,
    // Creates an invitation (or links a login): a double click must not make two.
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
    notificationId: variables => `inviteEmployee-${variables.workerId}`,
    loadingMessage: 'Creating invitation',
    errorMessage: 'Error inviting employee',
    select: (data): InviteEmployeeOutcome =>
      data.setUpWorkerSelfService.invitation
        ? {
            kind: 'invitation',
            token: data.setUpWorkerSelfService.invitation.token,
            email: data.setUpWorkerSelfService.invitation.email,
          }
        : { kind: 'linked' },
    successToast: (outcome, variables) => ({
      description:
        outcome.kind === 'linked'
          ? `Linked to the existing login of ${variables.email}`
          : `Invitation created for ${variables.email}: copy the link and send it to them`,
    }),
  });
  return { fetching, execute };
}
