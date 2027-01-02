import { graphql } from 'react-relay';
import type {
  AuthorityAccountInput,
  AuthoritySnapshotInput,
  AuthoritySnapshotRowsInput,
  ReadAuthorityDocumentInput,
  ResolveAuthorityDifferenceInput,
} from '../gql/schema-types.js';
import { MUTATION_DEDUPE_WINDOW_MS } from '../helpers/mutation-dedupe.js';
import { t } from '../i18n/index.js';
import type { UseAuthorityRecordsConfirmMutation } from '../relay/__generated__/UseAuthorityRecordsConfirmMutation.graphql.js';
import type { UseAuthorityRecordsDiscardMutation } from '../relay/__generated__/UseAuthorityRecordsDiscardMutation.graphql.js';
import type { UseAuthorityRecordsLoadMutation } from '../relay/__generated__/UseAuthorityRecordsLoadMutation.graphql.js';
import type { UseAuthorityRecordsReadDocumentMutation } from '../relay/__generated__/UseAuthorityRecordsReadDocumentMutation.graphql.js';
import type { UseAuthorityRecordsRefreshRegistryMutation } from '../relay/__generated__/UseAuthorityRecordsRefreshRegistryMutation.graphql.js';
import type { UseAuthorityRecordsReopenMutation } from '../relay/__generated__/UseAuthorityRecordsReopenMutation.graphql.js';
import type { UseAuthorityRecordsReplaceRowsMutation } from '../relay/__generated__/UseAuthorityRecordsReplaceRowsMutation.graphql.js';
import type { UseAuthorityRecordsResolveMutation } from '../relay/__generated__/UseAuthorityRecordsResolveMutation.graphql.js';
import type { UseAuthorityRecordsSaveAccountMutation } from '../relay/__generated__/UseAuthorityRecordsSaveAccountMutation.graphql.js';
import type { MutationNode, WithVariables } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

/** What a person does with the records of the government authorities. */

/** A snapshot as a save hands it back: which one, and whether its rows add up. */
export type SavedSnapshot = { id: string; status: string; passed: boolean };

const saved = (snapshot: {
  id: string;
  status: string;
  check: { passed: boolean };
}): SavedSnapshot => ({
  id: snapshot.id,
  status: snapshot.status,
  passed: snapshot.check.passed,
});

const saveAccountMutation: MutationNode<UseAuthorityRecordsSaveAccountMutation> = graphql`
  mutation UseAuthorityRecordsSaveAccountMutation($input: AuthorityAccountInput!) {
    saveAuthorityAccount(input: $input) {
      id
      kind
      fileNumber
      reportingFrequency
      note
    }
  }
`;

export function useSaveAuthorityAccount(): {
  fetching: boolean;
  saveAuthorityAccount: (input: AuthorityAccountInput) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: saveAccountMutation,
    notificationId: variables => `saveAuthorityAccount-${variables.input.kind}`,
    loadingMessage: t('Saving the file'),
    errorMessage: t('Could not save the file'),
    select: () => true,
    successToast: { description: t('The file was saved') },
  });
  return { fetching, saveAuthorityAccount: async input => (await execute({ input })) ?? false };
}

const loadMutation: MutationNode<UseAuthorityRecordsLoadMutation> = graphql`
  mutation UseAuthorityRecordsLoadMutation($input: AuthoritySnapshotInput!) {
    loadAuthoritySnapshot(input: $input) {
      id
      status
      check {
        passed
      }
    }
  }
`;

export function useLoadAuthoritySnapshot(): {
  fetching: boolean;
  loadAuthoritySnapshot: (input: AuthoritySnapshotInput) => Promise<SavedSnapshot | null>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: loadMutation,
    notificationId: 'loadAuthoritySnapshot',
    loadingMessage: t('Saving the draft'),
    errorMessage: t('Could not save the draft'),
    select: data => saved(data.loadAuthoritySnapshot),
    successToast: { description: t('Saved as a draft. Check it, then confirm it.') },
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });
  return { fetching, loadAuthoritySnapshot: async input => (await execute({ input })) ?? null };
}

const replaceRowsMutation: MutationNode<UseAuthorityRecordsReplaceRowsMutation> = graphql`
  mutation UseAuthorityRecordsReplaceRowsMutation($id: UUID!, $input: AuthoritySnapshotRowsInput!) {
    replaceAuthoritySnapshotRows(id: $id, input: $input) {
      id
      status
      check {
        passed
      }
    }
  }
`;

export function useReplaceAuthoritySnapshotRows(): {
  fetching: boolean;
  replaceAuthoritySnapshotRows: (
    id: string,
    input: AuthoritySnapshotRowsInput,
  ) => Promise<SavedSnapshot | null>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: replaceRowsMutation,
    notificationId: variables => `replaceAuthoritySnapshotRows-${variables.id}`,
    loadingMessage: t('Saving the draft'),
    errorMessage: t('Could not save the draft'),
    select: data => saved(data.replaceAuthoritySnapshotRows),
    successToast: { description: t('The draft was saved') },
  });
  return {
    fetching,
    replaceAuthoritySnapshotRows: async (id, input) => (await execute({ id, input })) ?? null,
  };
}

type ReadVariables = { input: ReadAuthorityDocumentInput; file: File };

const readDocumentMutation: MutationNode<
  WithVariables<UseAuthorityRecordsReadDocumentMutation, ReadVariables>
> = graphql`
  mutation UseAuthorityRecordsReadDocumentMutation(
    $input: ReadAuthorityDocumentInput!
    $file: FileScalar!
  ) {
    readAuthorityDocument(input: $input, file: $file) {
      id
      status
      check {
        passed
      }
    }
  }
`;

export function useReadAuthorityDocument(): {
  fetching: boolean;
  readAuthorityDocument: (variables: ReadVariables) => Promise<SavedSnapshot | null>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: readDocumentMutation,
    notificationId: 'readAuthorityDocument',
    loadingMessage: t('Reading the page'),
    errorMessage: t('Could not read the page'),
    select: data => saved(data.readAuthorityDocument),
    successToast: {
      description: t('The page was read into a draft. Check every row against the page.'),
    },
    dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS },
  });
  return {
    fetching,
    readAuthorityDocument: async variables => (await execute(variables)) ?? null,
  };
}

const confirmMutation: MutationNode<UseAuthorityRecordsConfirmMutation> = graphql`
  mutation UseAuthorityRecordsConfirmMutation($id: UUID!) {
    confirmAuthoritySnapshot(id: $id) {
      id
      status
      confirmedAt
    }
  }
`;

export function useConfirmAuthoritySnapshot(): {
  fetching: boolean;
  confirmAuthoritySnapshot: (id: string) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: confirmMutation,
    notificationId: variables => `confirmAuthoritySnapshot-${variables.id}`,
    loadingMessage: t('Confirming the snapshot'),
    errorMessage: t('Could not confirm the snapshot'),
    select: () => true,
    successToast: { description: t('Confirmed. It is now compared with the books.') },
  });
  return { fetching, confirmAuthoritySnapshot: async id => (await execute({ id })) ?? false };
}

const discardMutation: MutationNode<UseAuthorityRecordsDiscardMutation> = graphql`
  mutation UseAuthorityRecordsDiscardMutation($id: UUID!) {
    discardAuthoritySnapshot(id: $id)
  }
`;

export function useDiscardAuthoritySnapshot(): {
  fetching: boolean;
  discardAuthoritySnapshot: (id: string) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: discardMutation,
    notificationId: variables => `discardAuthoritySnapshot-${variables.id}`,
    loadingMessage: t('Removing the draft'),
    errorMessage: t('Could not remove the draft'),
    select: () => true,
    successToast: { description: t('The draft was removed') },
  });
  return { fetching, discardAuthoritySnapshot: async id => (await execute({ id })) ?? false };
}

const resolveMutation: MutationNode<UseAuthorityRecordsResolveMutation> = graphql`
  mutation UseAuthorityRecordsResolveMutation($input: ResolveAuthorityDifferenceInput!) {
    resolveAuthorityDifference(input: $input) {
      subjectKey
      status
    }
  }
`;

export function useResolveAuthorityDifference(): {
  fetching: boolean;
  resolveAuthorityDifference: (input: ResolveAuthorityDifferenceInput) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: resolveMutation,
    notificationId: variables => `resolveAuthorityDifference-${variables.input.subjectKey}`,
    loadingMessage: t('Saving the decision'),
    errorMessage: t('Could not save the decision'),
    select: () => true,
    successToast: { description: t('The decision was saved') },
  });
  return {
    fetching,
    resolveAuthorityDifference: async input => (await execute({ input })) ?? false,
  };
}

const reopenMutation: MutationNode<UseAuthorityRecordsReopenMutation> = graphql`
  mutation UseAuthorityRecordsReopenMutation($accountId: UUID!, $subjectKey: String!) {
    reopenAuthorityDifference(accountId: $accountId, subjectKey: $subjectKey)
  }
`;

export function useReopenAuthorityDifference(): {
  fetching: boolean;
  reopenAuthorityDifference: (accountId: string, subjectKey: string) => Promise<boolean>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: reopenMutation,
    notificationId: variables => `reopenAuthorityDifference-${variables.subjectKey}`,
    loadingMessage: t('Opening the difference again'),
    errorMessage: t('Could not open the difference again'),
    select: () => true,
    successToast: { description: t('The difference is open again') },
  });
  return {
    fetching,
    reopenAuthorityDifference: async (accountId, subjectKey) =>
      (await execute({ accountId, subjectKey })) ?? false,
  };
}

const refreshRegistryMutation: MutationNode<UseAuthorityRecordsRefreshRegistryMutation> = graphql`
  mutation UseAuthorityRecordsRefreshRegistryMutation {
    refreshCompanyRegistryRecord {
      id
      asOfDate
    }
  }
`;

export function useRefreshCompanyRegistryRecord(): {
  fetching: boolean;
  /** True when the registrar lists the company, false when it does not, null when it failed. */
  refreshCompanyRegistryRecord: () => Promise<boolean | null>;
} {
  const { fetching, execute } = useApiMutation({
    mutation: refreshRegistryMutation,
    notificationId: 'refreshCompanyRegistryRecord',
    loadingMessage: t('Asking the Companies Registrar'),
    errorMessage: t('Could not reach the Companies Registrar'),
    select: data => data.refreshCompanyRegistryRecord !== null,
    successToast: found => ({
      description: found
        ? t('The record of the Companies Registrar is up to date')
        : t('The Companies Registrar does not list this business by its number'),
    }),
  });
  return { fetching, refreshCompanyRegistryRecord: async () => (await execute({})) ?? null };
}
