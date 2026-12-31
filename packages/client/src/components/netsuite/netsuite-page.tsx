import { useContext, type ComponentProps, type ReactElement } from 'react';
import { UserContext } from '../../providers/user-context.js';
import { PageLayout } from '../layout/page-layout.js';
import { NotConnected } from './not-connected.js';

/**
 * A screen of a business that connected NetSuite; one that did not is told how to. The server may
 * have been unable to say which it is. Then the screen shows what became of its own request.
 */
export function NetSuitePage({
  children,
  headerActions,
  ...layout
}: ComponentProps<typeof PageLayout>): ReactElement {
  const isMissing = useContext(UserContext).features?.netSuite === false;
  return (
    <PageLayout {...layout} headerActions={isMissing ? undefined : headerActions}>
      {isMissing ? <NotConnected /> : children}
    </PageLayout>
  );
}
