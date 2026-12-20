import { useContext, useState, type ReactElement } from 'react';
import { Award, Pencil, Plus, Trash2 } from 'lucide-react';
import { graphql } from 'react-relay';
import { AccounterSpinner } from '@/components/ui/accounter-spinner.js';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import { Switch } from '@/components/ui/switch.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import type {
  DevelopmentArea,
  TaxIncentiveApprovalAuthority,
  TaxIncentiveApprovalStatus,
  TaxIncentiveRegimeType,
} from '@/gql/graphql.js';
import { getMembershipRole } from '@/helpers/memberships.js';
import { useDeleteTaxIncentiveRegime } from '@/hooks/use-delete-tax-incentive-regime.js';
import { useInsertTaxIncentiveRegime } from '@/hooks/use-insert-tax-incentive-regime.js';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard.js';
import { useUpdateAdminBusiness } from '@/hooks/use-update-admin-business.js';
import { useUpdateTaxIncentiveRegime } from '@/hooks/use-update-tax-incentive-regime.js';
import { UserContext } from '@/providers/index.js';
import type { TaxIncentivesSectionQuery } from '../../../relay/__generated__/TaxIncentivesSectionQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { BenefitedIntangibleAssetsCard } from './benefited-intangible-assets-section.js';
import {
  APPROVAL_AUTHORITY_OPTIONS,
  APPROVAL_STATUS_OPTIONS,
  approvalLabel,
  DEVELOPMENT_AREA_OPTIONS,
  developmentAreaLabel,
  EMPTY_REGIME_FORM,
  formatYearRange,
  formStateToInput,
  REGIME_TYPE_OPTIONS,
  regimeLabel,
  regimeToFormState,
  type TaxIncentiveRegimeFormState,
} from './tax-incentive-regime-form.js';
import { TaxRulingConditions } from './tax-ruling-conditions.js';

const taxIncentivesSectionQuery = graphql`
  query TaxIncentivesSectionQuery($adminBusinessId: UUID!) {
    adminBusiness(id: $adminBusinessId) {
      id
      vcInvestmentYear
      taxIncentiveRegimes {
        id
        regime
        isIndustrial
        developmentArea
        areaAShare
        fromYear
        toYear
        electionYear
        form908FiledOn
        noticeDate
        taxRulingReference
        approvalStatus
        approvalAuthority
        approvalDate
        rulingConditions {
          id
          kind
          direction
          thresholdPercent
          fromYear
          toYear
          excludeAreaA
        }
      }
    }
  }
`;

type Regime = TaxIncentivesSectionQuery['response']['adminBusiness']['taxIncentiveRegimes'][number];

/** The roles the server lets read and change a business's tax incentive regimes. */
const ALLOWED_ROLES = new Set(['business_owner', 'accountant']);

type Props = {
  /** The admin business whose page this is */
  adminBusinessId: string;
};

type CardProps = Props & {
  /** Whether the caller may change the admin business itself (the server allows its owner only) */
  canEditBusiness: boolean;
};

/**
 * The business's tax incentive regimes (Law for the Encouragement of Capital Investments): which
 * regime it holds in which years. Form 1214, form 901a and form 973 derive their defaults from these
 * rows.
 * Shown only on the admin page of the single business in the active scope, and only to the roles
 * the server allows. The business's benefited intangible assets (form 973 Parts C and D) sit in a
 * card of their own below it, under the same conditions.
 */
export function TaxIncentivesSection({ adminBusinessId }: Props): ReactElement | null {
  const { userContext } = useContext(UserContext);
  const activeReadScope = userContext?.context.activeReadScope ?? [];
  const role = getMembershipRole(userContext?.context, adminBusinessId);

  if (
    activeReadScope.length !== 1 ||
    activeReadScope[0] !== adminBusinessId ||
    !role ||
    !ALLOWED_ROLES.has(role)
  ) {
    return null;
  }

  return (
    <>
      <TaxIncentivesCard
        adminBusinessId={adminBusinessId}
        canEditBusiness={role === 'business_owner'}
      />
      <BenefitedIntangibleAssetsCard adminBusinessId={adminBusinessId} />
    </>
  );
}

/** The dialog's target: a new regime, or the one being edited. */
type Editing = { kind: 'new' } | { kind: 'edit'; regime: Regime };

function TaxIncentivesCard({ adminBusinessId, canEditBusiness }: CardProps): ReactElement {
  const [{ data, fetching, error }, refetch] = useSectionQuery<TaxIncentivesSectionQuery>(
    taxIncentivesSectionQuery,
    {
      adminBusinessId,
    },
  );
  const regimes = data?.adminBusiness.taxIncentiveRegimes;
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Regime | null>(null);
  const { deleteTaxIncentiveRegime, fetching: deletingNow } = useDeleteTaxIncentiveRegime();

  const reload = () => refetch();

  const onConfirmDelete = async () => {
    if (!deleting) {
      return;
    }
    const deleted = await deleteTaxIncentiveRegime({ ownerId: adminBusinessId, id: deleting.id });
    if (deleted) {
      setDeleting(null);
      reload();
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col gap-1.5">
            <CardTitle className="flex items-center gap-2">
              <Award className="size-5" />
              Tax incentives
            </CardTitle>
            <CardDescription>
              The regimes of the Law for the Encouragement of Capital Investments the business
              holds, by tax year. Annual reports take their defaults from these rows. Rows of the
              same regime cannot overlap.
            </CardDescription>
          </div>
          <Button type="button" size="sm" onClick={() => setEditing({ kind: 'new' })}>
            <Plus className="size-4" />
            Add regime
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {data && (
          <VentureCapitalYear
            key={data.adminBusiness.vcInvestmentYear ?? 'none'}
            adminBusinessId={adminBusinessId}
            year={data.adminBusiness.vcInvestmentYear ?? null}
            canEdit={canEditBusiness}
            onSaved={reload}
          />
        )}
        {fetching && !regimes && <AccounterSpinner className="size-12 self-center" />}
        {error && (
          <Alert variant="destructive">
            <AlertTitle>Failed to load tax incentives</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}
        {regimes && regimes.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No regime is set: the business is taxed at the regular rate.
          </p>
        )}
        {regimes && regimes.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Regime</TableHead>
                <TableHead>Years</TableHead>
                <TableHead>Area</TableHead>
                <TableHead>Election year</TableHead>
                <TableHead>Form 908</TableHead>
                <TableHead>Notice</TableHead>
                <TableHead>Approval</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {regimes.map(regime => [
                <TableRow key={regime.id} className="border-b-0">
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      <span>{regimeLabel(regime.regime)}</span>
                      {regime.isIndustrial && (
                        <Badge variant="secondary" className="w-fit">
                          Industrial
                        </Badge>
                      )}
                      {regime.taxRulingReference && (
                        <span className="text-xs text-muted-foreground">
                          {regime.taxRulingReference}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{formatYearRange(regime.fromYear, regime.toYear)}</TableCell>
                  <TableCell>
                    {developmentAreaLabel(regime.developmentArea, regime.areaAShare)}
                  </TableCell>
                  <TableCell>{regime.electionYear ?? '-'}</TableCell>
                  <TableCell>{regime.form908FiledOn ?? '-'}</TableCell>
                  <TableCell>{regime.noticeDate ?? '-'}</TableCell>
                  <TableCell>{approvalLabel(regime)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Edit regime"
                        onClick={() => setEditing({ kind: 'edit', regime })}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Delete regime"
                        onClick={() => setDeleting(regime)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>,
                <TableRow key={`${regime.id}-conditions`}>
                  <TableCell colSpan={8} className="pt-0">
                    <TaxRulingConditions
                      adminBusinessId={adminBusinessId}
                      regimeId={regime.id}
                      conditions={regime.rulingConditions}
                      onChanged={reload}
                    />
                  </TableCell>
                </TableRow>,
              ])}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {editing && (
        <RegimeDialog
          key={editing.kind === 'edit' ? editing.regime.id : 'new'}
          adminBusinessId={adminBusinessId}
          editing={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={open => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this regime?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting &&
                `${regimeLabel(deleting.regime)}, ${formatYearRange(deleting.fromYear, deleting.toYear)}. Reports for those years will no longer derive their defaults from it.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingNow}>Cancel</AlertDialogCancel>
            {/* a plain button: an AlertDialogAction closes the dialog even when the delete fails */}
            <Button type="button" disabled={deletingNow} onClick={onConfirmDelete}>
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

type VentureCapitalYearProps = {
  adminBusinessId: string;
  /** The recorded year, or null when there is none */
  year: number | null;
  canEdit: boolean;
  onSaved: () => void;
};

/**
 * The year of the venture capital investment (form 973 field 4: at least NIS 8M, activity unchanged
 * since). It counts for the tax years from that year on; leave it empty when there is none.
 */
function VentureCapitalYear({
  adminBusinessId,
  year,
  canEdit,
  onSaved,
}: VentureCapitalYearProps): ReactElement {
  const [value, setValue] = useState(year === null ? '' : String(year));
  const { updateAdminBusiness, fetching } = useUpdateAdminBusiness();
  const parsed = value.trim() === '' ? null : Number(value);
  const valid = parsed === null || (Number.isInteger(parsed) && parsed >= 1900 && parsed <= 2100);
  const changed = parsed !== year;
  useUnsavedChangesGuard(
    changed,
    'You have an unsaved venture capital investment year. Discard it and leave?',
  );

  const onSave = async () => {
    if (!valid || !changed) {
      return;
    }
    const saved = await updateAdminBusiness({
      adminBusinessId,
      fields: { vcInvestmentYear: parsed },
    });
    if (saved) {
      onSaved();
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-md border p-3">
      <Label htmlFor="vc-investment-year">Venture capital investment year</Label>
      <p className="text-sm text-muted-foreground">
        The year a venture capital fund completed an investment of at least NIS 8M in the business
        (field 4 of form 973; one way to qualify as a technological enterprise). It counts for that
        tax year and the ones after it. Leave empty when there is none.
      </p>
      <div className="flex items-center gap-2">
        <Input
          id="vc-investment-year"
          type="number"
          inputMode="numeric"
          min={1900}
          max={2100}
          className="w-32"
          value={value}
          disabled={!canEdit || fetching}
          aria-invalid={!valid}
          onChange={event => setValue(event.target.value)}
        />
        {canEdit && (
          <Button
            type="button"
            size="sm"
            disabled={!valid || !changed || fetching}
            onClick={onSave}
          >
            Save
          </Button>
        )}
      </div>
      {!valid && <p className="text-sm text-destructive">Enter a year from 1900 to 2100.</p>}
    </div>
  );
}

type DialogProps = {
  adminBusinessId: string;
  editing: Editing;
  onClose: () => void;
  onSaved: () => void;
};

function RegimeDialog({ adminBusinessId, editing, onClose, onSaved }: DialogProps): ReactElement {
  const [form, setForm] = useState<TaxIncentiveRegimeFormState>(
    editing.kind === 'edit' ? regimeToFormState(editing.regime) : EMPTY_REGIME_FORM,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const { insertTaxIncentiveRegime, fetching: inserting } = useInsertTaxIncentiveRegime();
  const { updateTaxIncentiveRegime, fetching: updating } = useUpdateTaxIncentiveRegime();
  const saving = inserting || updating;

  const set = <K extends keyof TaxIncentiveRegimeFormState>(
    key: K,
    value: TaxIncentiveRegimeFormState[K],
  ) => setForm(current => ({ ...current, [key]: value }));

  const onSave = async () => {
    const parsed = formStateToInput(form);
    if ('error' in parsed) {
      setProblem(parsed.error);
      return;
    }
    setProblem(null);
    const saved =
      editing.kind === 'edit'
        ? await updateTaxIncentiveRegime({
            ownerId: adminBusinessId,
            id: editing.regime.id,
            input: parsed.input,
          })
        : await insertTaxIncentiveRegime({ ownerId: adminBusinessId, input: parsed.input });
    if (saved) {
      onSaved();
    }
  };

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing.kind === 'edit' ? 'Edit regime' : 'Add regime'}</DialogTitle>
          <DialogDescription>
            Years are inclusive. Leave the last year empty for a regime still in force.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2 md:col-span-2">
            <Label htmlFor="regime-type">Regime</Label>
            <Select
              value={form.regime}
              onValueChange={value => set('regime', value as TaxIncentiveRegimeType)}
            >
              <SelectTrigger id="regime-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REGIME_TYPE_OPTIONS.map(option => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="regime-from-year">First year</Label>
            <Input
              id="regime-from-year"
              inputMode="numeric"
              placeholder="2020"
              value={form.fromYear}
              onChange={event => set('fromYear', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="regime-to-year">Last year</Label>
            <Input
              id="regime-to-year"
              inputMode="numeric"
              placeholder="Still in force"
              value={form.toYear}
              onChange={event => set('toYear', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="regime-area">Development area</Label>
            <Select
              value={form.developmentArea || 'NONE'}
              onValueChange={value =>
                set('developmentArea', value === 'NONE' ? '' : (value as DevelopmentArea))
              }
            >
              <SelectTrigger id="regime-area" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">Not set</SelectItem>
                {DEVELOPMENT_AREA_OPTIONS.map(option => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {form.developmentArea === 'DISTRIBUTED' && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="regime-area-a-share">Area A share (%)</Label>
              <Input
                id="regime-area-a-share"
                inputMode="decimal"
                placeholder="40"
                value={form.areaAShare}
                onChange={event => set('areaAShare', event.target.value)}
              />
            </div>
          )}
          <div className="flex items-center gap-2 self-end pb-2">
            <Switch
              id="regime-industrial"
              checked={form.isIndustrial}
              onCheckedChange={checked => set('isIndustrial', checked)}
            />
            <Label htmlFor="regime-industrial">Industrial enterprise</Label>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="regime-election-year">Election year</Label>
            <Input
              id="regime-election-year"
              inputMode="numeric"
              value={form.electionYear}
              onChange={event => set('electionYear', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="regime-form-908">Form 908 filed on</Label>
            <Input
              id="regime-form-908"
              type="date"
              value={form.form908FiledOn}
              onChange={event => set('form908FiledOn', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="regime-notice-date">Notice date</Label>
            <Input
              id="regime-notice-date"
              type="date"
              value={form.noticeDate}
              onChange={event => set('noticeDate', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="regime-ruling">Tax ruling reference</Label>
            <Input
              id="regime-ruling"
              value={form.taxRulingReference}
              onChange={event => set('taxRulingReference', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="regime-approval-status">Approval received (form 973)</Label>
            <Select
              value={form.approvalStatus || 'NOT_SET'}
              onValueChange={value =>
                set(
                  'approvalStatus',
                  value === 'NOT_SET' ? '' : (value as TaxIncentiveApprovalStatus),
                )
              }
            >
              <SelectTrigger id="regime-approval-status" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NOT_SET">Not set</SelectItem>
                {APPROVAL_STATUS_OPTIONS.map(option => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {form.approvalStatus === 'RECEIVED' && (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="regime-approval-authority">Approval granted by</Label>
                <Select
                  value={form.approvalAuthority || 'NOT_SET'}
                  onValueChange={value =>
                    set(
                      'approvalAuthority',
                      value === 'NOT_SET' ? '' : (value as TaxIncentiveApprovalAuthority),
                    )
                  }
                >
                  <SelectTrigger id="regime-approval-authority" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NOT_SET">Not set</SelectItem>
                    {APPROVAL_AUTHORITY_OPTIONS.map(option => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="regime-approval-date">Approval date</Label>
                <Input
                  id="regime-approval-date"
                  type="date"
                  value={form.approvalDate}
                  onChange={event => set('approvalDate', event.target.value)}
                />
              </div>
            </>
          )}
          <p className="text-xs text-muted-foreground md:col-span-2">
            If the status changed over the years (requested → received), split the regime into
            consecutive rows.
          </p>
        </div>
        {problem && (
          <Alert variant="destructive">
            <AlertDescription>{problem}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={saving} onClick={onSave}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
