import { useEffect, type ReactElement } from 'react';
import { AlertCircle, Home, RefreshCw } from 'lucide-react';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';
import { t } from '../i18n/index.js';
import {
  isChunkLoadError,
  reloadForNewVersion,
  reloadWithFreshFiles,
} from '../lib/stale-chunk-reload.js';
import { ROUTES } from '../router/routes.js';
import { Button } from './ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card.js';

type ErrorBoundaryVariant = 'page' | 'content';

interface ErrorBoundaryProps {
  /**
   * `page` (default) fills the screen, for errors that took the whole layout down.
   * `content` fits the dashboard's content area, for page errors shown inside the shell.
   */
  variant?: ErrorBoundaryVariant;
}

/**
 * Error boundary for router errors
 * Handles different error types and provides appropriate UI
 */
export function ErrorBoundary({ variant = 'page' }: ErrorBoundaryProps = {}): ReactElement {
  const error = useRouteError();
  const isStaleChunk = isChunkLoadError(error);

  // A screen's chunk failed to load: almost always a tab opened before a deploy, asking for chunks
  // the new build renamed. Loading the page again picks up the new build (once; see the helper).
  useEffect(() => {
    if (isStaleChunk) {
      reloadForNewVersion();
    }
  }, [isStaleChunk, error]);

  if (isStaleChunk) {
    return (
      <ErrorLayout
        variant={variant}
        icon={<RefreshCw className="h-16 w-16 text-blue-500" />}
        title={t('New Version Available')}
        description={t(
          'Accounter was updated since this page was opened. Reload to get the latest version.',
        )}
      >
        <Button variant="default" onClick={() => void reloadWithFreshFiles()}>
          <RefreshCw className="me-2 h-4 w-4" />
          {t('Reload Page')}
        </Button>
      </ErrorLayout>
    );
  }

  // Handle route errors (404, 401, 500, etc.)
  if (isRouteErrorResponse(error)) {
    switch (error.status) {
      case 404:
        return (
          <ErrorLayout
            variant={variant}
            icon={<AlertCircle className="h-16 w-16 text-yellow-500" />}
            title={t('Page Not Found')}
            description={t("The page you're looking for doesn't exist.")}
            statusCode={404}
          >
            <div className="flex gap-4">
              <Link to={ROUTES.HOME}>
                <Button variant="default">
                  <Home className="me-2 h-4 w-4" />
                  {t('Go Home')}
                </Button>
              </Link>
              <Button variant="outline" onClick={() => window.history.back()}>
                {t('Go Back')}
              </Button>
            </div>
          </ErrorLayout>
        );

      case 401:
        return (
          <ErrorLayout
            variant={variant}
            icon={<AlertCircle className="h-16 w-16 text-red-500" />}
            title={t('Unauthorized')}
            description={t('You need to be logged in to access this page.')}
            statusCode={401}
          >
            <Link to={ROUTES.LOGIN}>
              <Button variant="default">{t('Go to Login')}</Button>
            </Link>
          </ErrorLayout>
        );

      case 403:
        return (
          <ErrorLayout
            variant={variant}
            icon={<AlertCircle className="h-16 w-16 text-red-500" />}
            title={t('Forbidden')}
            description={t("You don't have permission to access this resource.")}
            statusCode={403}
          >
            <Link to={ROUTES.HOME}>
              <Button variant="default">
                <Home className="me-2 h-4 w-4" />
                {t('Go Home')}
              </Button>
            </Link>
          </ErrorLayout>
        );

      case 500:
        return (
          <ErrorLayout
            variant={variant}
            icon={<AlertCircle className="h-16 w-16 text-red-500" />}
            title={t('Server Error')}
            description={t("Something went wrong on our end. We're working to fix it.")}
            statusCode={500}
          >
            <div className="flex gap-4">
              <Button variant="default" onClick={() => window.location.reload()}>
                <RefreshCw className="me-2 h-4 w-4" />
                {t('Reload Page')}
              </Button>
              <Link to={ROUTES.HOME}>
                <Button variant="outline">
                  <Home className="me-2 h-4 w-4" />
                  {t('Go Home')}
                </Button>
              </Link>
            </div>
          </ErrorLayout>
        );

      default:
        return (
          <ErrorLayout
            variant={variant}
            icon={<AlertCircle className="h-16 w-16 text-orange-500" />}
            title={t('Error {status}', { status: error.status })}
            description={error.statusText || t('An unexpected error occurred')}
            statusCode={error.status}
          >
            <Link to={ROUTES.HOME}>
              <Button variant="default">
                <Home className="me-2 h-4 w-4" />
                {t('Go Home')}
              </Button>
            </Link>
          </ErrorLayout>
        );
    }
  }

  // Handle generic JavaScript errors
  const genericError = error as Error;
  const isDevelopment = import.meta.env.DEV;

  return (
    <ErrorLayout
      variant={variant}
      icon={<AlertCircle className="h-16 w-16 text-red-500" />}
      title={t('Unexpected Error')}
      description={t('An unexpected error occurred. Please try again.')}
    >
      {isDevelopment && genericError.message && (
        <Card className="max-w-2xl mt-4 bg-red-50 border-red-200">
          <CardHeader>
            <CardTitle className="text-sm text-red-700">Error Details (Dev Only)</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="text-xs text-red-600 overflow-auto">
              {genericError.message}
              {genericError.stack && `\n\n${genericError.stack}`}
            </pre>
          </CardContent>
        </Card>
      )}
      <div className="flex gap-4 mt-4">
        <Button variant="default" onClick={() => window.location.reload()}>
          <RefreshCw className="me-2 h-4 w-4" />
          {t('Reload Page')}
        </Button>
        <Link to={ROUTES.HOME}>
          <Button variant="outline">
            <Home className="me-2 h-4 w-4" />
            {t('Go Home')}
          </Button>
        </Link>
      </div>
    </ErrorLayout>
  );
}

/**
 * Reusable error layout component
 */
interface ErrorLayoutProps {
  variant: ErrorBoundaryVariant;
  icon: ReactElement;
  title: string;
  description: string;
  statusCode?: number;
  children?: React.ReactNode;
}

function ErrorLayout({
  variant,
  icon,
  title,
  description,
  statusCode,
  children,
}: ErrorLayoutProps): ReactElement {
  return (
    <div
      className={
        variant === 'content'
          ? 'flex items-center justify-center py-16'
          : 'min-h-screen flex items-center justify-center bg-gray-50 p-4'
      }
    >
      <Card className="max-w-md w-full">
        <CardHeader className="text-center space-y-4">
          <div className="flex justify-center">{icon}</div>
          <div>
            <CardTitle className="text-2xl font-bold">
              {title}
              {statusCode && (
                <span className="ms-2 text-sm text-muted-foreground">({statusCode})</span>
              )}
            </CardTitle>
            <CardDescription className="mt-2">{description}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col items-center space-y-4">{children}</CardContent>
      </Card>
    </div>
  );
}
