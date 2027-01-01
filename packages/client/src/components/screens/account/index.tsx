import type { ReactElement } from 'react';
import { graphql } from 'react-relay';
import { useSessionViewer } from '../../../hooks/use-viewer.js';
import { t } from '../../../i18n/index.js';
import type { AccountQuery } from '../../../relay/__generated__/AccountQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { AccessTokensCard } from './access-tokens-card.js';
import { ConnectedAppsCard } from './connected-apps-card.js';
import { SecondStepCard } from './second-step-card.js';
import { SessionsCard } from './sessions-card.js';
import { SignInMethodsCard } from './sign-in-methods-card.js';

const accountQuery = graphql`
  query AccountQuery {
    myAccount {
      id
      ...SignInMethodsCard_account
      ...SecondStepCard_account
      ...SessionsCard_account
      ...AccessTokensCard_account
      ...ConnectedAppsCard_account
    }
  }
`;

/** The person's own account: how they sign in, where they are signed in, and what acts for them. */
export function AccountScreen(): ReactElement {
  const { viewer } = useSessionViewer();
  const [{ data, error }, refetch] = useSectionQuery<AccountQuery>(
    accountQuery,
    {},
    { unscoped: true, quiet: true },
  );

  return (
    <PageLayout title={t('Your account')} description={viewer?.email ?? undefined}>
      {data ? (
        <RelayProvider>
          <div className="flex max-w-4xl flex-col gap-5">
            <SignInMethodsCard account={data.myAccount} onAdded={() => void refetch()} />
            <SecondStepCard account={data.myAccount} onAdded={() => void refetch()} />
            <SessionsCard account={data.myAccount} />
            <ConnectedAppsCard account={data.myAccount} />
            <AccessTokensCard account={data.myAccount} />
          </div>
        </RelayProvider>
      ) : error ? (
        <Alert variant="destructive">
          <AlertTitle>{t('Failed to load your account')}</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      ) : (
        <div className="flex justify-center p-8">
          <AccounterBarSpinner />
        </div>
      )}
    </PageLayout>
  );
}
