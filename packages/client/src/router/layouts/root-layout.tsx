import type { ReactElement } from 'react';
import { Outlet } from 'react-router-dom';
import { DocumentTitle } from '../../components/layout/document-title.js';
import { NavigationProgress } from '../../components/layout/navigation-progress.js';
import { Toaster } from '../../components/ui/sonner.js';
import { FollowUpsProvider, UrqlProvider, UserProvider } from '../../providers/index.js';

/**
 * Root layout - wraps all routes
 * Provides all app-level providers and navigation progress indicator
 */
export function RootLayout(): ReactElement {
  return (
    <>
      <Toaster />
      <UrqlProvider>
        <UserProvider>
          <FollowUpsProvider>
            <DocumentTitle />
            <NavigationProgress />
            <Outlet />
          </FollowUpsProvider>
        </UserProvider>
      </UrqlProvider>
    </>
  );
}
