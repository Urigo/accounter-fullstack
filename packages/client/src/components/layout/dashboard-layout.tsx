import { lazy, Suspense, type ReactElement } from 'react';
import { useSidebar } from '../../hooks/use-sidebar.js';
import { Breadcrumbs } from './breadcrumbs.js';
import { Footer } from './footer.js';
import { NavigationProgress } from './navigation-progress.js';
import { SecondStepNotice } from './second-step-notice.js';

/*
 * The header and sidebar load on their own, not with the entry chunk: every page waits for that
 * chunk, and they (with their badges, menus and dialogs) are a sixth of it. Their placeholders
 * keep their size, so the page does not move when they arrive.
 */
const Header = lazy(() => import('./header.js').then(m => ({ default: m.Header })));
const Sidebar = lazy(() => import('./sidebar.js').then(m => ({ default: m.Sidebar })));

function HeaderPlaceholder(): ReactElement {
  return (
    <div className="fixed start-0 end-0 top-0 z-20 h-14 border-b bg-hc-canvas/95 print:hidden" />
  );
}

function SidebarPlaceholder({ isMinimized }: { isMinimized: boolean }): ReactElement {
  return (
    <div
      className={`hidden h-screen flex-none border-e bg-hc-canvas md:block print:hidden ${isMinimized ? 'w-[72px]' : 'w-[240px]'}`}
    />
  );
}

type DashboardLayoutProps = {
  filtersContext: ReactElement | null;
  children: ReactElement;
};

export function DashboardLayout({ children, filtersContext }: DashboardLayoutProps): ReactElement {
  const { isMinimized } = useSidebar();

  return (
    <main>
      <NavigationProgress />
      <Suspense fallback={<HeaderPlaceholder />}>
        <Header />
      </Suspense>
      {/* Clip, not hidden: scrollIntoView on a screen would scroll a hidden frame, and nothing
          the user does scrolls it back. */}
      <div className="flex h-screen overflow-clip bg-hc-canvas print:block print:h-auto print:overflow-visible print:bg-white">
        <Suspense fallback={<SidebarPlaceholder isMinimized={isMinimized} />}>
          <Sidebar />
        </Suspense>
        <div
          className={`overflow-scroll flex flex-col justify-start gap-6 z-0 mt-14 mb-14 pb-6 ps-10 flex-1 ${isMinimized ? 'pe-10' : 'pe-5'} transition-all print:m-0 print:block print:overflow-visible print:p-0`}
        >
          {/* The top spacing is the breadcrumbs' margin, not the scroller's padding: a sticky row
              sticks below a scroller's padding, so rows would show through above it. */}
          <div className="mt-4 print:hidden">
            <Breadcrumbs />
          </div>
          <SecondStepNotice />
          {children}
        </div>
      </div>
      <Footer filtersContext={filtersContext} />
    </main>
  );
}
