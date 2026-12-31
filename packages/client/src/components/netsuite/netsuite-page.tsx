import type { ComponentProps, ReactElement } from 'react';
import { useWorkspaceFeatures } from '../../hooks/use-workspace-features.js';
import { PageLayout } from '../layout/page-layout.js';
import { NotConnected } from './not-connected.js';

/** A screen of a business that connected NetSuite; any other is told how to connect it. */
export function NetSuitePage({
  children,
  headerActions,
  ...layout
}: ComponentProps<typeof PageLayout>): ReactElement {
  const { features, loaded } = useWorkspaceFeatures();
  const isMissing = loaded && !features.netSuite;
  return (
    <PageLayout {...layout} headerActions={isMissing ? undefined : headerActions}>
      {isMissing ? <NotConnected /> : children}
    </PageLayout>
  );
}
