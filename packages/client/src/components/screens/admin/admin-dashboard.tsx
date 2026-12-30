import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { Building2, Plus, Search } from 'lucide-react';
import { graphql } from 'react-relay';
import { useSearchParams } from 'react-router';
import { CountryCode } from '@/helpers/countries.js';
import { formatTimelessDate, type TimelessDateString } from '@/helpers/dates.js';
import { useAdminTenants, type AdminTenant } from '@/hooks/use-admin-tenants.js';
import { useSessionViewer } from '@/hooks/use-viewer.js';
import { AdminTenantInvitationStatus } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
import type { AdminDashboardWorkspaceRequestsQuery } from '../../../relay/__generated__/AdminDashboardWorkspaceRequestsQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { PageLayout } from '../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { CreateTenantForm } from './create-tenant.js';
import { WorkspaceRequestsList, type AdminWorkspaceRequest } from './workspace-requests.js';

/** Query parameter that opens the create-tenant dialog, so the form can be linked to directly. */
export const CREATE_TENANT_PARAM = 'create';

/** Query parameter that names the open tab, so the requests can be linked to directly. */
export const ADMIN_TAB_PARAM = 'tab';
const TENANTS_TAB = 'tenants';
export const REQUESTS_TAB = 'requests';

/** The workspace requests waiting for an answer, oldest first. */
const workspaceRequestsQuery = graphql`
  query AdminDashboardWorkspaceRequestsQuery {
    adminWorkspaceRequests {
      id
      email
      companyName
      companyNumber
      banks
      accountant
      note
      createdAt
    }
  }
`;

const COUNTRY_NAMES: Record<string, string> = Object.fromEntries(
  Object.entries(CountryCode).map(([name, code]) => [code, name]),
);

const INVITATION_LABELS: Record<AdminTenantInvitationStatus, string> = {
  [AdminTenantInvitationStatus.Pending]: t('Pending'),
  [AdminTenantInvitationStatus.Accepted]: t('Accepted'),
  [AdminTenantInvitationStatus.Expired]: t('Expired'),
};

const INVITATION_VARIANTS: Record<
  AdminTenantInvitationStatus,
  'default' | 'secondary' | 'destructive' | 'outline'
> = {
  [AdminTenantInvitationStatus.Pending]: 'outline',
  [AdminTenantInvitationStatus.Accepted]: 'secondary',
  [AdminTenantInvitationStatus.Expired]: 'destructive',
};

/** A `DateTime` is typed as a `Date` but arrives as an ISO string: read either. */
function formatDateTime(value: Date | string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('en-GB');
}

function matches(tenant: AdminTenant, search: string): boolean {
  if (!search) {
    return true;
  }
  const needle = search.toLowerCase();
  return [tenant.name, tenant.id, tenant.latestInvitation?.email ?? ''].some(value =>
    value.toLowerCase().includes(needle),
  );
}

function TenantRow({ tenant }: { tenant: AdminTenant }): ReactElement {
  const invitation = tenant.latestInvitation;
  return (
    <TableRow data-testid="admin-tenant-row">
      <TableCell>
        <div className="flex items-center gap-2 font-medium">
          {tenant.name}
          {tenant.viewerIsMember && (
            <Badge variant="secondary" title={t('You are a member and can switch to this tenant')}>
              {t('Member')}
            </Badge>
          )}
        </div>
        <div className="font-mono text-xs text-muted-foreground">{tenant.id}</div>
      </TableCell>
      <TableCell>
        {tenant.countryCode ? (COUNTRY_NAMES[tenant.countryCode] ?? tenant.countryCode) : '—'}
      </TableCell>
      <TableCell>
        {tenant.registrationDate
          ? formatTimelessDate(tenant.registrationDate as TimelessDateString, 'dd/MM/yyyy')
          : '—'}
      </TableCell>
      <TableCell>{formatDateTime(tenant.createdAt)}</TableCell>
      <TableCell className="text-end rtl:text-start tabular-nums">
        {tenant.memberCount}
        {tenant.pendingInvitationCount > 0 && (
          <span className="ms-1 text-xs text-muted-foreground">
            {t('+{count} invited', { count: tenant.pendingInvitationCount })}
          </span>
        )}
      </TableCell>
      <TableCell>
        {invitation ? (
          <div className="flex flex-col gap-1">
            <span className="text-sm">{invitation.email}</span>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Badge variant={INVITATION_VARIANTS[invitation.status]}>
                {INVITATION_LABELS[invitation.status]}
              </Badge>
              {invitation.roleId.replaceAll('_', ' ')}
            </div>
          </div>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
    </TableRow>
  );
}

/**
 * Super-admin dashboard: every tenant on the platform, the form that creates a new one, and the
 * workspace requests waiting for an answer. Approving a request is creating its tenant, in the same
 * form. The server refuses `adminTenants`, `adminWorkspaceRequests` and `bootstrapNewClient` to
 * anyone else; the check here only keeps the screen out of sight.
 */
export function AdminDashboardScreen(): ReactElement {
  const { viewer, fetching: viewerFetching } = useSessionViewer();
  const isSuperAdmin = viewer?.isSuperAdmin === true;
  const { tenants, fetching, error, refresh } = useAdminTenants({ pause: !isSuperAdmin });
  // Its failure shows in the Requests tab, not as a toast over the tenants.
  const [requestsResult, refetchRequests] = useSectionQuery<AdminDashboardWorkspaceRequestsQuery>(
    workspaceRequestsQuery,
    {},
    { pause: !isSuperAdmin, quiet: true },
  );
  const requests: readonly AdminWorkspaceRequest[] =
    requestsResult.data?.adminWorkspaceRequests ?? [];
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  // The request being approved: the create-tenant dialog opens filled from it.
  const [approving, setApproving] = useState<AdminWorkspaceRequest | null>(null);

  const tab = searchParams.get(ADMIN_TAB_PARAM) === REQUESTS_TAB ? REQUESTS_TAB : TENANTS_TAB;
  const setTab = useCallback(
    (value: string) => {
      setSearchParams(
        params => {
          const next = new URLSearchParams(params);
          if (value === REQUESTS_TAB) {
            next.set(ADMIN_TAB_PARAM, REQUESTS_TAB);
          } else {
            next.delete(ADMIN_TAB_PARAM);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const createOpen = searchParams.has(CREATE_TENANT_PARAM);
  const setCreateOpen = useCallback(
    (open: boolean) => {
      setSearchParams(
        params => {
          const next = new URLSearchParams(params);
          if (open) {
            next.set(CREATE_TENANT_PARAM, '1');
          } else {
            next.delete(CREATE_TENANT_PARAM);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const dialogOpen = createOpen || approving !== null;
  const setDialogOpen = useCallback(
    (open: boolean) => {
      if (!open) {
        setApproving(null);
      }
      setCreateOpen(open);
    },
    [setCreateOpen],
  );

  const handleCreated = useCallback(() => {
    refresh();
    // A tenant created for a request answered it: the request leaves the list.
    void refetchRequests();
  }, [refresh, refetchRequests]);

  const visibleTenants = useMemo(
    () => tenants.filter(tenant => matches(tenant, search.trim())),
    [tenants, search],
  );

  if (viewerFetching) {
    return <div />;
  }

  if (!isSuperAdmin) {
    return (
      <div className="mx-auto max-w-xl p-4">
        <Alert variant="destructive">
          <AlertTitle>{t('Super-admin access required')}</AlertTitle>
          <AlertDescription>
            {t('Only platform super-admins can see and create tenants.')}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <PageLayout
      title={t('Super Admin')}
      description={t(
        'Every tenant on the platform, and the requests for a new one. Create a tenant to onboard a client.',
      )}
      headerActions={
        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" />
          {t('Create tenant')}
        </Button>
      }
    >
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList>
          <TabsTrigger value={TENANTS_TAB}>{t('Tenants')}</TabsTrigger>
          <TabsTrigger value={REQUESTS_TAB} data-testid="workspace-requests-tab">
            {t('Requests')}
            {requests.length > 0 ? (
              <Badge
                data-testid="workspace-request-count"
                aria-label={
                  requests.length === 1
                    ? t('1 open request')
                    : t('{count} open requests', { count: requests.length })
                }
              >
                {requests.length}
              </Badge>
            ) : null}
          </TabsTrigger>
        </TabsList>

        <TabsContent value={TENANTS_TAB} className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <div className="relative w-full max-w-sm">
              <Search className="absolute start-2 top-2.5 size-4 text-muted-foreground" />
              <Input
                className="ps-8"
                placeholder={t('Search by name, id or invited email')}
                aria-label={t('Search tenants')}
                value={search}
                onChange={event => setSearch(event.target.value)}
              />
            </div>
            <span className="text-sm text-muted-foreground" data-testid="admin-tenant-count">
              {search.trim()
                ? t('{shown} of {total} tenants', {
                    shown: visibleTenants.length,
                    total: tenants.length,
                  })
                : tenants.length === 1
                  ? t('1 tenant')
                  : t('{count} tenants', { count: tenants.length })}
            </span>
          </div>

          {error && (
            <Alert variant="destructive">
              <AlertTitle>{t('Could not load tenants')}</AlertTitle>
              <AlertDescription>{error.message}</AlertDescription>
            </Alert>
          )}

          {fetching && tenants.length === 0 ? (
            <div className="flex justify-center py-10">
              <AccounterBarSpinner />
            </div>
          ) : (
            <div className="rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('Tenant')}</TableHead>
                    <TableHead>{t('Country')}</TableHead>
                    <TableHead>{t('Registered')}</TableHead>
                    <TableHead>{t('Created')}</TableHead>
                    <TableHead className="text-end rtl:text-start">{t('Members')}</TableHead>
                    <TableHead>{t('Latest invitation')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleTenants.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                        {tenants.length === 0
                          ? t('No tenants yet.')
                          : t('No tenant matches the search.')}
                      </TableCell>
                    </TableRow>
                  ) : (
                    visibleTenants.map(tenant => <TenantRow key={tenant.id} tenant={tenant} />)
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value={REQUESTS_TAB}>
          <WorkspaceRequestsList
            requests={requests}
            fetching={requestsResult.fetching}
            error={requestsResult.error}
            onApprove={setApproving}
            onChanged={() => void refetchRequests()}
          />
        </TabsContent>
      </Tabs>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent
          className="max-h-screen overflow-y-auto sm:max-w-xl"
          // A stray click outside must not close the dialog: that unmounts the form, losing a
          // half-filled form or the invitation link, which is shown only once.
          onInteractOutside={event => event.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="size-5" />
              {approving ? t('Approve request') : t('Create tenant')}
            </DialogTitle>
            <DialogDescription>
              {approving
                ? t(
                    'Creates the business this request asks for, with its default tax categories and authorities, and invites the person who asked. Check the details before creating it.',
                  )
                : t(
                    'Creates a new client business with its default tax categories and authorities, and an invitation for its first owner.',
                  )}
            </DialogDescription>
          </DialogHeader>
          {dialogOpen && (
            <CreateTenantForm
              // A different request is a different form, not this one with stale values.
              key={approving?.id ?? 'new'}
              request={approving}
              onCreated={handleCreated}
              onDone={() => setDialogOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
}
