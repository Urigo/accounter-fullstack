import { useContext, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { ContractsOverview } from '@/components/contracts/contracts-overview.js';
import { TableSkeleton } from '@/components/layout/page-skeleton.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import { UserContext } from '@/providers/user-context.js';
import { t } from '../../../../../i18n/index.js';
import type { ContractsQuery } from '../../../../../relay/__generated__/ContractsQuery.graphql.js';
import { RelayProvider } from '../../../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../../../relay/section-query.js';
import { rememberedUserContext } from '../../../../../router/loaders/root-loader.js';

/** The page's query, which its route loader starts (`contractsLoader`). */
const contractsQuery = graphql`
  query ContractsQuery($adminId: UUID!) {
    contractsByAdmin(adminId: $adminId) {
      id
      ...ContractsOverview_contracts
    }
  }
`;

export const ContractsScreen = (): ReactElement => (
  <RelayProvider>
    <ContractsScreenContent />
  </RelayProvider>
);

const ContractsScreenContent = (): ReactElement => {
  const { userContext } = useContext(UserContext);
  // The business the route loader used: the remembered one until the user context is read.
  const adminId =
    userContext?.context.adminBusinessId ?? rememberedUserContext()?.adminBusinessId ?? '';
  const [{ data, error }, refetch] = useSectionQuery<ContractsQuery>(
    contractsQuery,
    { adminId },
    { pause: !adminId, keepPreviousData: true },
  );

  if (data) {
    return <ContractsOverview contracts={data.contractsByAdmin} refetch={refetch} />;
  }
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t("Couldn't load the contracts")}</AlertTitle>
        <AlertDescription>
          <Button variant="outline" size="sm" onClick={() => void refetch()}>
            {t('Try again')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  return <TableSkeleton />;
};
