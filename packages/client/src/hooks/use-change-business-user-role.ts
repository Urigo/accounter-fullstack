import { graphql } from 'react-relay';
import { t } from '../i18n/index.js';
import type { UseChangeBusinessUserRoleMutation } from '../relay/__generated__/UseChangeBusinessUserRoleMutation.graphql.js';
import type { MutationNode } from '../relay/use-mutation.js';
import { useApiMutation } from './use-api-mutation.js';

const mutation: MutationNode<UseChangeBusinessUserRoleMutation> = graphql`
  mutation UseChangeBusinessUserRoleMutation($userId: ID!, $roleId: String!) {
    changeBusinessUserRole(userId: $userId, roleId: $roleId) {
      id
      roleId
    }
  }
`;

type UseChangeBusinessUserRole = {
  fetching: boolean;
  /** Resolves to true once the role is changed, and to false when they are not a member. */
  changeBusinessUserRole: (
    variables: UseChangeBusinessUserRoleMutation['variables'],
  ) => Promise<boolean | void>;
};

/** Changes what a member of the current business can do in it. Owners only (the server checks). */
export const useChangeBusinessUserRole = (): UseChangeBusinessUserRole => {
  const { fetching, execute } = useApiMutation({
    mutation,
    notificationId: 'changeBusinessUserRole',
    loadingMessage: t('Changing the role'),
    errorMessage: t('Error changing the role'),
    select: data => !!data.changeBusinessUserRole,
    successToast: isMember =>
      isMember
        ? { description: t('The role was changed') }
        : {
            variant: 'error',
            title: t('Error'),
            description: t('They no longer have access to this business.'),
          },
  });

  return { fetching, changeBusinessUserRole: execute };
};
