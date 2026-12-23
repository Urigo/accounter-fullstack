import type { ReactElement } from 'react';
import { Direction } from 'radix-ui';
import { Outlet } from 'react-router';
import { DocumentTitle } from '../../components/layout/document-title.js';
import { NavigationProgress } from '../../components/layout/navigation-progress.js';
import { UnsavedChangesBlocker } from '../../components/layout/unsaved-changes-blocker.js';
import { Toaster } from '../../components/ui/sonner.js';
import { direction } from '../../i18n/index.js';
import { FollowUpsProvider, UrqlProvider, UserProvider } from '../../providers/index.js';
import { ThemeProvider } from '../../providers/theme-provider.js';

/**
 * Root layout - wraps all routes
 * Provides all app-level providers, the navigation progress indicator and the one blocker that
 * guards unsaved changes on every screen
 */
export function RootLayout(): ReactElement {
  return (
    <ThemeProvider>
      <Direction.Provider dir={direction}>
        <Toaster />
        <UrqlProvider>
          <UserProvider>
            <FollowUpsProvider>
              <DocumentTitle />
              <NavigationProgress />
              <UnsavedChangesBlocker />
              <Outlet />
            </FollowUpsProvider>
          </UserProvider>
        </UrqlProvider>
      </Direction.Provider>
    </ThemeProvider>
  );
}
