import { Fragment, useMemo, type ReactElement, type ReactNode } from 'react';
import { ChevronRight, Home } from 'lucide-react';
import { Link, useLocation, useMatches } from 'react-router';
import type { BreadcrumbItem, RouteHandle } from '@/router/types.js';
import { t } from '../../i18n/index.js';

interface Crumb {
  title: ReactNode;
  path: string;
  isLast: boolean;
}

/**
 * Breadcrumbs component - displays navigation path
 * Reads breadcrumb data from route handles. A breadcrumb function gets the route's params, its
 * loader data and the current search params, and may return several crumbs.
 */
export function Breadcrumbs(): ReactElement {
  const matches = useMatches();
  const { search } = useLocation();
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);

  // Build breadcrumb trail from matched routes
  const crumbs: Crumb[] = matches
    .filter(match => {
      const handle = match.handle as RouteHandle | undefined;
      return handle?.breadcrumb;
    })
    .flatMap((match): Omit<Crumb, 'isLast'>[] => {
      const handle = match.handle as RouteHandle;
      const breadcrumb =
        typeof handle.breadcrumb === 'function'
          ? handle.breadcrumb(match.params, { data: match.loaderData, searchParams })
          : handle.breadcrumb || t('Page');

      const items: BreadcrumbItem[] =
        typeof breadcrumb === 'string' ? [{ title: breadcrumb }] : breadcrumb;
      return items.map(({ title, path = match.pathname }) => ({ title, path }));
    })
    .map((crumb, index, array) => ({ ...crumb, isLast: index === array.length - 1 }));

  // Don't render if no breadcrumbs
  if (crumbs.length === 0) {
    return <div className="h-8" />; // Spacer to maintain layout
  }

  return (
    <nav aria-label={t('Breadcrumb')} className="flex items-center gap-1 text-sm text-gray-600">
      {/* Home icon as first item */}
      <Link
        to="/"
        className="flex items-center hover:text-gray-900 transition-colors"
        aria-label={t('Home')}
      >
        <Home className="h-4 w-4" />
      </Link>

      {/* Breadcrumb items */}
      {crumbs.map((crumb, index) => (
        <Fragment key={`${crumb.path}-${index}`}>
          <ChevronRight className="h-4 w-4 text-gray-400 rtl:rotate-180" />
          {crumb.isLast ? (
            <span className="font-medium text-gray-900" aria-current="page">
              {crumb.title}
            </span>
          ) : (
            <Link to={crumb.path} className="hover:text-gray-900 transition-colors">
              {crumb.title}
            </Link>
          )}
        </Fragment>
      ))}
    </nav>
  );
}
