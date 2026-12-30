import { useState, type ReactElement } from 'react';
import { Cpu, Pencil, Plus, Trash2 } from 'lucide-react';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import type { BenefitedIntangibleAssetKind } from '@/gql/schema-types.js';
import { useDeleteBenefitedIntangibleAsset } from '@/hooks/use-delete-benefited-intangible-asset.js';
import { useInsertBenefitedIntangibleAsset } from '@/hooks/use-insert-benefited-intangible-asset.js';
import { useUpdateBenefitedIntangibleAsset } from '@/hooks/use-update-benefited-intangible-asset.js';
import { ltr, t } from '../../../i18n/index.js';
import type { BenefitedIntangibleAssetsSectionQuery } from '../../../relay/__generated__/BenefitedIntangibleAssetsSectionQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import {
  ASSET_KIND_OPTIONS,
  assetKindLabel,
  assetToFormState,
  EMPTY_ASSET_FORM,
  formStateToInput,
  type BenefitedIntangibleAssetFormState,
} from './benefited-intangible-asset-form.js';
import { formatYearRange } from './tax-incentive-regime-form.js';

const benefitedIntangibleAssetsSectionQuery = graphql`
  query BenefitedIntangibleAssetsSectionQuery($adminBusinessId: UUID!) {
    adminBusiness(id: $adminBusinessId) {
      id
      taxIncentiveRegimes {
        id
        regime
      }
      benefitedIntangibleAssets {
        id
        kind
        description
        developmentStartDate
        fromYear
        toYear
        productGroup
        openingQualifyingRd
        openingTotalRd
        openingAsOfYear
      }
    }
  }
`;

type Asset =
  BenefitedIntangibleAssetsSectionQuery['response']['adminBusiness']['benefitedIntangibleAssets'][number];

type Props = {
  /** The admin business whose page this is */
  adminBusinessId: string;
};

/** The regimes whose enterprise has benefited intangible assets (form 973 Parts C and D). */
const TECHNOLOGY_REGIMES = new Set([
  'PREFERRED_TECHNOLOGY_ENTERPRISE',
  'SPECIAL_PREFERRED_TECHNOLOGY_ENTERPRISE',
]);

const amountFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** The dialog's target: a new asset, or the one being edited. */
type Editing = { kind: 'new' } | { kind: 'edit'; asset: Asset };

/**
 * The business's benefited intangible assets (נכס בלתי מוחשי מוטב): the patents, software and
 * know-how whose income is taxed under a technology regime. Form 973 Part C lists the assets active
 * in the tax year, and Part D takes its opening balances from them.
 *
 * The caller (`TaxIncentivesSection`) decides who sees it: the single business in the active scope,
 * for the roles the server allows. The card matters only to a technological enterprise, so it stays
 * hidden until the business has a PTE or SPTE regime (in any year) or already has assets to manage.
 */
export function BenefitedIntangibleAssetsCard({ adminBusinessId }: Props): ReactElement | null {
  const [{ data, fetching, error }, refetch] =
    useSectionQuery<BenefitedIntangibleAssetsSectionQuery>(benefitedIntangibleAssetsSectionQuery, {
      adminBusinessId,
    });
  const assets = data?.adminBusiness.benefitedIntangibleAssets;
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Asset | null>(null);
  const { deleteBenefitedIntangibleAsset, fetching: deletingNow } =
    useDeleteBenefitedIntangibleAsset();

  const reload = () => refetch();
  const productGroups = [
    ...new Set((assets ?? []).flatMap(asset => (asset.productGroup ? [asset.productGroup] : []))),
  ];

  const onConfirmDelete = async () => {
    if (!deleting) {
      return;
    }
    const deleted = await deleteBenefitedIntangibleAsset({
      ownerId: adminBusinessId,
      id: deleting.id,
    });
    if (deleted) {
      setDeleting(null);
      reload();
    }
  };

  const relevant =
    !!error ||
    !!assets?.length ||
    !!data?.adminBusiness.taxIncentiveRegimes.some(found => TECHNOLOGY_REGIMES.has(found.regime));
  if (!relevant) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-col gap-1.5">
            <CardTitle className="flex items-center gap-2">
              <Cpu className="size-5" />
              {t('Benefited intangible assets')}
            </CardTitle>
            <CardDescription>
              {t(
                'The patents, software and know-how the business holds under a technology regime, by tax year. Annual form 973 lists the assets active in its year (Part C); assets under one product group are reported together.',
              )}
            </CardDescription>
          </div>
          <Button type="button" size="sm" onClick={() => setEditing({ kind: 'new' })}>
            <Plus className="size-4" />
            {t('Add asset')}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {fetching && !assets && <AccounterSpinner className="size-12 self-center" />}
        {error && (
          <Alert variant="destructive">
            <AlertTitle>{t('Failed to load benefited intangible assets')}</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}
        {assets && assets.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t('No benefited intangible asset is set.')}
          </p>
        )}
        {assets && assets.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Asset')}</TableHead>
                <TableHead>{t('Years')}</TableHead>
                <TableHead>{t('Development started')}</TableHead>
                <TableHead>{t('Product group')}</TableHead>
                <TableHead>{t('Opening R&D (qualifying / total)')}</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {assets.map(asset => (
                <TableRow key={asset.id}>
                  <TableCell>
                    <div className="flex flex-col gap-1">
                      <span>{asset.description}</span>
                      <span className="text-xs text-muted-foreground">
                        {assetKindLabel(asset.kind)}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>{formatYearRange(asset.fromYear, asset.toYear)}</TableCell>
                  <TableCell>{asset.developmentStartDate}</TableCell>
                  <TableCell>{asset.productGroup ?? '-'}</TableCell>
                  <TableCell>
                    {asset.openingAsOfYear == null
                      ? '-'
                      : t('{qualifying} / {total} (as of {year})', {
                          qualifying: ltr(amountFormat.format(asset.openingQualifyingRd)),
                          total: ltr(amountFormat.format(asset.openingTotalRd)),
                          year: asset.openingAsOfYear,
                        })}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('Edit asset')}
                        onClick={() => setEditing({ kind: 'edit', asset })}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('Delete asset')}
                        onClick={() => setDeleting(asset)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {editing && (
        <AssetDialog
          key={editing.kind === 'edit' ? editing.asset.id : 'new'}
          adminBusinessId={adminBusinessId}
          editing={editing}
          productGroups={productGroups}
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
            <AlertDialogTitle>{t('Delete this asset?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting &&
                t(
                  '{description} ({kind}), {years}. Form 973 for those years will no longer list it.',
                  {
                    description: deleting.description,
                    kind: assetKindLabel(deleting.kind),
                    years: formatYearRange(deleting.fromYear, deleting.toYear),
                  },
                )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingNow}>{t('Cancel')}</AlertDialogCancel>
            {/* a plain button: an AlertDialogAction closes the dialog even when the delete fails */}
            <Button type="button" disabled={deletingNow} onClick={onConfirmDelete}>
              {t('Delete')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

type DialogProps = {
  adminBusinessId: string;
  editing: Editing;
  /** The product groups of the business's assets, offered as suggestions */
  productGroups: readonly string[];
  onClose: () => void;
  onSaved: () => void;
};

function AssetDialog({
  adminBusinessId,
  editing,
  productGroups,
  onClose,
  onSaved,
}: DialogProps): ReactElement {
  const [form, setForm] = useState<BenefitedIntangibleAssetFormState>(
    editing.kind === 'edit' ? assetToFormState(editing.asset) : EMPTY_ASSET_FORM,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const { insertBenefitedIntangibleAsset, fetching: inserting } =
    useInsertBenefitedIntangibleAsset();
  const { updateBenefitedIntangibleAsset, fetching: updating } =
    useUpdateBenefitedIntangibleAsset();
  const saving = inserting || updating;

  const set = <K extends keyof BenefitedIntangibleAssetFormState>(
    key: K,
    value: BenefitedIntangibleAssetFormState[K],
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
        ? await updateBenefitedIntangibleAsset({
            ownerId: adminBusinessId,
            id: editing.asset.id,
            input: parsed.input,
          })
        : await insertBenefitedIntangibleAsset({ ownerId: adminBusinessId, input: parsed.input });
    if (saved) {
      onSaved();
    }
  };

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing.kind === 'edit' ? t('Edit asset') : t('Add asset')}</DialogTitle>
          <DialogDescription>
            {t('Years are inclusive. Leave the last year empty for an asset still benefited.')}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="asset-kind">{t('Kind')}</Label>
            <Select
              value={form.kind}
              onValueChange={value => set('kind', value as BenefitedIntangibleAssetKind)}
            >
              <SelectTrigger id="asset-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ASSET_KIND_OPTIONS.map(option => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="asset-start-date">{t('Development started on')}</Label>
            <Input
              id="asset-start-date"
              type="date"
              value={form.developmentStartDate}
              onChange={event => set('developmentStartDate', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2 md:col-span-2">
            <Label htmlFor="asset-description">{t('Description')}</Label>
            <Input
              id="asset-description"
              value={form.description}
              onChange={event => set('description', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="asset-from-year">{t('First year')}</Label>
            <Input
              id="asset-from-year"
              inputMode="numeric"
              placeholder="2022"
              value={form.fromYear}
              onChange={event => set('fromYear', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="asset-to-year">{t('Last year')}</Label>
            <Input
              id="asset-to-year"
              inputMode="numeric"
              placeholder={t('Still benefited')}
              value={form.toYear}
              onChange={event => set('toYear', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2 md:col-span-2">
            <Label htmlFor="asset-product-group">{t('Product group')}</Label>
            <Input
              id="asset-product-group"
              list="asset-product-groups"
              placeholder={t('Assets under one group are reported together')}
              value={form.productGroup}
              onChange={event => set('productGroup', event.target.value)}
            />
            <datalist id="asset-product-groups">
              {productGroups.map(group => (
                <option key={group} value={group} />
              ))}
            </datalist>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="asset-opening-qualifying">{t('Opening qualifying R&D')}</Label>
            <Input
              id="asset-opening-qualifying"
              inputMode="decimal"
              value={form.openingQualifyingRd}
              onChange={event => set('openingQualifyingRd', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="asset-opening-total">{t('Opening total R&D')}</Label>
            <Input
              id="asset-opening-total"
              inputMode="decimal"
              value={form.openingTotalRd}
              onChange={event => set('openingTotalRd', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="asset-opening-year">{t('Opening balance as of (year)')}</Label>
            <Input
              id="asset-opening-year"
              inputMode="numeric"
              value={form.openingAsOfYear}
              onChange={event => set('openingAsOfYear', event.target.value)}
            />
          </div>
          <p className="text-xs text-muted-foreground md:col-span-2">
            {t(
              "R&D spent on this asset before the books start, up to and including the year below; Part D adds the books' R&D of the later years. When several assets share the same pre-books R&D, enter it on one asset only. Leave it empty if there is none.",
            )}
          </p>
        </div>
        {problem && (
          <Alert variant="destructive">
            <AlertDescription>{problem}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="button" disabled={saving} onClick={onSave}>
            {t('Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
