import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { Building2, Plus, Search } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { CountryCode } from '@/helpers/countries.js';
import { formatTimelessDate, type TimelessDateString } from '@/helpers/dates.js';
import { useAdminTenants, type AdminTenant } from '@/hooks/use-admin-tenants.js';
import { useSessionViewer } from '@/hooks/use-viewer.js';
import { AdminTenantInvitationStatus } from '../../../gql/graphql.js';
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
import { CreateTenantForm } from './create-tenant.js';

/** Query parameter that opens the create-tenant dialog, so the form can be linked to directly. */
export const CREATE_TENANT_PARAM = 'create';

const COUNTRY_NAMES: Record<string, string> = Object.fromEntries(
  Object.entries(CountryCode).map(([name, code]) => [code, name]),
);

const INVITATION_LABELS: Record<AdminTenantInvitationStatus, string> = {
  [AdminTenantInvitationStatus.Pending]: 'Pending',
  [AdminTenantInvitationStatus.Accepted]: 'Accepted',
  [AdminTenantInvitationStatus.Expired]: 'Expired',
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
            <Badge variant="secondary" title="You are a member and can switch to this tenant">
              Member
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
      <TableCell className="text-right tabular-nums">
        {tenant.memberCount}
        {tenant.pendingInvitationCount > 0 && (
          <span className="ml-1 text-xs text-muted-foreground">
            +{tenant.pendingInvitationCount} invited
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
 * Super-admin dashboard: every tenant on the platform, and the form that creates a new one.
 * The server refuses `adminTenants` and `bootstrapNewClient` to anyone else; the check here only
 * keeps the screen out of sight.
 */
export function AdminDashboardScreen(): ReactElement {
  const { viewer, fetching: viewerFetching } = useSessionViewer();
  const isSuperAdmin = viewer?.isSuperAdmin === true;
  const { tenants, fetching, error, refresh } = useAdminTenants({ pause: !isSuperAdmin });
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');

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
          <AlertTitle>Super-admin access required</AlertTitle>
          <AlertDescription>
            Only platform super-admins can see and create tenants.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <PageLayout
      title="Super Admin"
      description="Every tenant on the platform. Create a new one to onboard a client."
      headerActions={
        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" />
          Create tenant
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className="relative w-full max-w-sm">
            <Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Search by name, id or invited email"
              aria-label="Search tenants"
              value={search}
              onChange={event => setSearch(event.target.value)}
            />
          </div>
          <span className="text-sm text-muted-foreground" data-testid="admin-tenant-count">
            {search.trim()
              ? `${visibleTenants.length} of ${tenants.length} tenants`
              : `${tenants.length} ${tenants.length === 1 ? 'tenant' : 'tenants'}`}
          </span>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertTitle>Could not load tenants</AlertTitle>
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
                  <TableHead>Tenant</TableHead>
                  <TableHead>Country</TableHead>
                  <TableHead>Registered</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Members</TableHead>
                  <TableHead>Latest invitation</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleTenants.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                      {tenants.length === 0 ? 'No tenants yet.' : 'No tenant matches the search.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  visibleTenants.map(tenant => <TenantRow key={tenant.id} tenant={tenant} />)
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent
          className="max-h-screen overflow-y-auto sm:max-w-xl"
          // A stray click outside must not close the dialog: that unmounts the form, losing a
          // half-filled form or the invitation link, which is shown only once.
          onInteractOutside={event => event.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="size-5" />
              Create tenant
            </DialogTitle>
            <DialogDescription>
              Creates a new client business with its default tax categories and authorities, and an
              invitation for its first owner.
            </DialogDescription>
          </DialogHeader>
          {createOpen && (
            <CreateTenantForm onCreated={refresh} onDone={() => setCreateOpen(false)} />
          )}
        </DialogContent>
      </Dialog>
    </PageLayout>
  );
}
