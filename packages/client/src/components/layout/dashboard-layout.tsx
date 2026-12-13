import type { ReactElement } from 'react';
import { useSidebar } from '../../hooks/use-sidebar.js';
import { Breadcrumbs } from './breadcrumbs.js';
import { Footer } from './footer.js';
import { Header } from './header.js';
import { NavigationProgress } from './navigation-progress.js';
import { Sidebar } from './sidebar.js';

type DashboardLayoutProps = {
  filtersContext: ReactElement | null;
  children: ReactElement;
};

export function DashboardLayout({ children, filtersContext }: DashboardLayoutProps): ReactElement {
  const { isMinimized } = useSidebar();

  return (
    <main>
      <NavigationProgress />
      <Header />
      <div className="flex h-screen overflow-hidden bg-gray-100 print:block print:h-auto print:overflow-visible print:bg-white">
        <Sidebar />
        <div
          className={`overflow-scroll flex flex-col justify-start gap-6 z-0 mt-14 mb-14 pb-6 pl-10 flex-1 ${isMinimized ? 'pr-10' : 'pr-5'} transition-all print:m-0 print:block print:overflow-visible print:p-0`}
        >
          {/* The top spacing is the breadcrumbs' margin, not the scroller's padding: a sticky row
              sticks below a scroller's padding, so rows would show through above it. */}
          <div className="mt-4 print:hidden">
            <Breadcrumbs />
          </div>
          {children}
        </div>
      </div>
      <Footer filtersContext={filtersContext} />
    </main>
  );
}
