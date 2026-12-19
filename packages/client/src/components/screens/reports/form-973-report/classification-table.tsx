import { useState, type ReactElement } from 'react';
import { Pencil } from 'lucide-react';
import { Link } from 'react-router-dom';
import { t } from '../../../../i18n/index.js';
import { ROUTES } from '../../../../router/routes.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../ui/dialog.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { formatFormAmount } from '../tax-form-print-kit/index.js';
import {
  describeMembers,
  draftForGroup,
  groupOverrideState,
  hasMembers,
  inheritedOverride,
  membersOfDraft,
  overrideListProblem,
  RND_ROWS,
  sharedGroups,
  staleOverrides,
  withGroupOverride,
  withoutEntries,
  withoutGroupOverride,
  type RndOverrideDraft,
  type RndOverrideValue,
} from './classification-overrides.js';
import {
  CLASSIFICATION_SOURCE_LABELS,
  LOCATION_LABELS,
  overrideOriginText,
  type ClassificationRowView,
} from './parts-bcd.js';

/** The select value that stands for "as computed" (a Select item cannot have an empty value) */
const COMPUTED = '__computed__';

const toSelect = (value: string): string => (value === '' ? COMPUTED : value);
const fromSelect = (value: string): string => (value === COMPUTED ? '' : value);

const rowLabel = (row: number): string =>
  RND_ROWS.find(item => item.row === row)?.label ?? String(row);

type EditorProps = {
  group: ClassificationRowView;
  /** Every group of the table: the ones that share a charge with this group change with it */
  rows: readonly ClassificationRowView[];
  year: number;
  /** This year's classification overrides: the list a save replaces */
  overrides: readonly RndOverrideValue[];
  /** The overrides in force, each with the year it was saved on (earlier years' included) */
  effective: readonly RndOverrideValue[];
  saving: boolean;
  /** Saves the whole list of the year's overrides; resolves to whether it saved */
  onSave: (overrides: RndOverrideValue[], what: string) => Promise<boolean>;
  onClose: () => void;
};

/**
 * The override of one group of R&D lines: the row, the place and whether it is qualifying, each
 * "as computed" or a choice. The override is saved on this year's profile as one entry per charge
 * of the group, merged into the year's list. An entry of this year replaces an earlier year's for
 * the same lines as a whole, "reset to computed" saves an entry that sets nothing (the lines
 * return to what the rules compute from this year on), and clearing removes this year's entry so
 * an earlier year's applies again.
 */
export function ClassificationEditor({
  group,
  rows,
  year,
  overrides,
  effective,
  saving,
  onSave,
  onClose,
}: EditorProps): ReactElement {
  const state = groupOverrideState(overrides, group);
  const [draft, setDraft] = useState<RndOverrideDraft>(() =>
    draftForGroup(group, overrides, effective, year),
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmedShared, setConfirmedShared] = useState(false);
  const members = membersOfDraft(draft);
  const inherited = state.kind === 'NONE' ? inheritedOverride(effective, group, year) : null;
  // an override is keyed by charge and tax category: these groups change with this one
  const alsoChanges = sharedGroups(rows, group);
  const alsoChangesNames = [
    ...new Set(alsoChanges.map(other => other.counterpartyName ?? t('no counterparty'))),
  ];
  // a change to a shared charge waits for an explicit confirmation
  const blocked = saving || (alsoChanges.length > 0 && !confirmedShared);

  const save = async (next: RndOverrideValue[], what: string) => {
    const problem = overrideListProblem(next, staleOverrides(overrides, rows).length);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    if (await onSave(next, what)) {
      onClose();
    }
  };

  const name = group.counterpartyName ?? t('no counterparty');
  const singleCharge = group.chargeIds.length === 1;
  const charges = singleCharge
    ? t('1 charge')
    : t('{count} charges', { count: group.chargeIds.length });
  return (
    <div className="space-y-4" data-testid="classification-editor">
      <p className="text-sm text-muted-foreground" data-testid="override-scope">
        {t('Applies to {charges} under', { charges })}{' '}
        <span dir="auto">{group.taxCategoryName}</span>
        {singleCharge
          ? t(
              ': every R&D line of that charge under that tax category, whichever counterparty it is with (this group is the lines with',
            )
          : t(
              ': every R&D line of those charges under that tax category, whichever counterparty it is with (this group is the lines with',
            )}{' '}
        <span dir="auto">{name}</span>
        {t('). A member left as computed keeps what the rules give it.')}
      </p>
      {alsoChanges.length > 0 && (
        <div
          className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
          data-testid="shared-charges-warning"
        >
          <p data-testid="also-changes">
            {t('Also changes:')} <span dir="auto">{alsoChangesNames.join(', ')}</span>
          </p>
          <p className="text-xs">
            {alsoChangesNames.length === 1
              ? t(
                  'These charges also have lines with that counterparty under the same tax category, and an override belongs to the charge, so it changes them too: saving, resetting or clearing here applies to them as well.',
                )
              : t(
                  'These charges also have lines with those counterparties under the same tax category, and an override belongs to the charge, so it changes them too: saving, resetting or clearing here applies to them as well.',
                )}
          </p>
          <div className="flex items-center gap-2">
            <Checkbox
              id="rnd-confirm-shared"
              checked={confirmedShared}
              onCheckedChange={checked => setConfirmedShared(checked === true)}
              data-testid="confirm-shared"
            />
            <Label htmlFor="rnd-confirm-shared">
              {t('I understand that these lines change too')}
            </Label>
          </div>
        </div>
      )}
      {inherited && (
        <div className="space-y-1 text-sm text-amber-700" data-testid="inherited-override-note">
          <p data-testid="inherited-in-force">
            {t('In force from {years}: {members}.', {
              years: inherited.years.length > 0 ? inherited.years.join(', ') : t('an earlier year'),
              members: describeMembers(inherited.members),
            })}
          </p>
          <p>
            {t(
              'Saving here replaces that override as a whole from {year} on. The form starts from its own members: what it leaves as computed stays as computed.',
              { year },
            )}
          </p>
          {!inherited.uniform && (
            <p>
              {t(
                'The lines of this group have different entries in force; the form starts from one.',
              )}
            </p>
          )}
        </div>
      )}
      {state.kind === 'SET' && !state.uniform && (
        <p className="text-sm text-amber-700" data-testid="mixed-override-note">
          {t(
            'The lines of this group have different overrides this year. Saving sets them all alike.',
          )}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="rnd-override-row">{t('Row')}</Label>
          <Select
            value={toSelect(draft.row)}
            onValueChange={value => setDraft({ ...draft, row: fromSelect(value) })}
          >
            <SelectTrigger id="rnd-override-row" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={COMPUTED}>{t('As computed')}</SelectItem>
              {RND_ROWS.map(item => (
                <SelectItem key={item.row} value={String(item.row)}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rnd-override-location">{t('Place')}</Label>
          <Select
            value={toSelect(draft.location)}
            onValueChange={value => setDraft({ ...draft, location: fromSelect(value) })}
          >
            <SelectTrigger id="rnd-override-location" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={COMPUTED}>{t('As computed')}</SelectItem>
              <SelectItem value="ISRAEL">{t('Israel')}</SelectItem>
              <SelectItem value="ABROAD">{t('Abroad')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rnd-override-qualifying">{t('Qualifying')}</Label>
          <Select
            value={toSelect(draft.qualifying)}
            onValueChange={value => setDraft({ ...draft, qualifying: fromSelect(value) })}
          >
            <SelectTrigger id="rnd-override-qualifying" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={COMPUTED}>{t('As computed')}</SelectItem>
              <SelectItem value="yes">{t('Qualifying')}</SelectItem>
              <SelectItem value="no">{t('Not qualifying')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600" data-testid="classification-error">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {state.kind !== 'NONE' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={blocked}
            data-testid="clear-override"
            onClick={() =>
              save(
                withoutGroupOverride(overrides, group),
                t('cleared {year} override of {name}', { year, name }),
              )
            }
          >
            {t('Clear {year}’s entry', { year })}
          </Button>
        )}
        {(group.source === 'OVERRIDE' || state.kind === 'SET') && state.kind !== 'RESET' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={blocked}
            data-testid="reset-override"
            onClick={() =>
              save(
                withGroupOverride(overrides, group, {
                  row: null,
                  location: null,
                  qualifying: null,
                }),
                t('reset of {name} to computed', { name }),
              )
            }
          >
            {t('Reset to computed')}
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={blocked || !hasMembers(members)}
          data-testid="save-override"
          onClick={() =>
            save(withGroupOverride(overrides, group, members), t('override of {name}', { name }))
          }
        >
          {t('Save override')}
        </Button>
      </div>
    </div>
  );
}

const shortId = (id: string): string => id.slice(0, 8);

/**
 * The entries of this year's list that match no line of the table (their charge is no longer
 * among the R&D lines, or is under another tax category). Nothing in the table shows them, yet they
 * count toward the year's limit of 500, so they are listed here to be removed.
 */
function StaleOverrides({
  rows,
  year,
  editing,
}: {
  rows: readonly ClassificationRowView[];
  year: number;
  editing: NonNullable<SectionProps['editing']>;
}): ReactElement | null {
  const stale = staleOverrides(editing.overrides, rows);
  if (stale.length === 0) {
    return null;
  }
  const remove = (entries: readonly RndOverrideValue[]) =>
    editing.save(
      withoutEntries(editing.overrides, entries),
      entries.length === 1
        ? t('removal of an unmatched override')
        : t('removal of unmatched overrides'),
    );
  return (
    <fieldset
      className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3"
      data-testid="stale-overrides"
    >
      <legend className="px-1 text-sm font-semibold text-amber-900">
        {t('Overrides that match no line ({count})', { count: stale.length })}
      </legend>
      <p className="text-xs text-amber-900">
        {stale.length === 1
          ? t(
              '{year}’s list holds an entry for charges that are not among the R&D lines above any more. They change nothing in the report, but they count toward the limit of 500 entries a year. Removing them is safe.',
              { year },
            )
          : t(
              '{year}’s list holds {count} entries for charges that are not among the R&D lines above any more. They change nothing in the report, but they count toward the limit of 500 entries a year. Removing them is safe.',
              { year, count: stale.length },
            )}
      </p>
      <ul className="space-y-1">
        {stale.map(entry => (
          <li
            key={`${entry.chargeId}:${entry.taxCategoryId}`}
            className="flex items-center justify-between gap-2 text-xs"
            data-testid="stale-override"
          >
            <span dir="ltr">
              {t('charge {charge} · tax category {category} · {members}', {
                charge: shortId(entry.chargeId),
                category: shortId(entry.taxCategoryId),
                members: describeMembers({
                  row: entry.row ?? null,
                  location: (entry.location as 'ISRAEL' | 'ABROAD' | null | undefined) ?? null,
                  qualifying: entry.qualifying ?? null,
                }),
              })}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={editing.saving}
              aria-label={t('Remove the override of charge {charge}', {
                charge: shortId(entry.chargeId),
              })}
              data-testid="remove-stale-override"
              onClick={() => remove([entry])}
            >
              {t('Remove')}
            </Button>
          </li>
        ))}
      </ul>
      {stale.length > 1 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={editing.saving}
          data-testid="remove-all-stale-overrides"
          onClick={() => remove(stale)}
        >
          {t('Remove all {count}', { count: stale.length })}
        </Button>
      )}
    </fieldset>
  );
}

type SectionProps = {
  rows: readonly ClassificationRowView[];
  year: number;
  /** Null while the profile loads or fails to: the table is then read-only */
  editing: {
    overrides: readonly RndOverrideValue[];
    /** The overrides in force, each with its year */
    effective: readonly RndOverrideValue[];
    saving: boolean;
    save: (overrides: RndOverrideValue[], what: string) => Promise<boolean>;
  } | null;
};

/**
 * The R&D lines Part D counted, grouped by counterparty and tax category, with how each group was
 * classified (row, place, qualifying) and why: the default, the vendor's setting or an override
 * (with the year it was saved on). An override is edited per group; a change for every line of a
 * vendor belongs on the vendor's business page. On screen only.
 */
export function ClassificationSection({ rows, year, editing }: SectionProps): ReactElement {
  const [editingGroup, setEditingGroup] = useState<ClassificationRowView | null>(null);

  return (
    <section
      className="mx-auto mt-6 w-full max-w-[210mm] space-y-3 rounded-xl border border-gray-200 bg-white p-4 print:hidden"
      data-testid="classification-section"
      aria-label={t('R&D classification')}
    >
      <div>
        <h3 className="font-semibold">{t('R&D classification (Part D)')}</h3>
        <p className="text-sm text-muted-foreground">
          {t(
            'The R&D lines of the books, grouped by counterparty and tax category, and how Part D counted each group. Override a group when one line is an exception. To change every line of a vendor, set its R&D role or relation on the vendor’s page instead.',
          )}
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="classification-empty">
          {t('Part D counted no R&D lines of the books.')}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="classification-table">
            <thead>
              <tr className="border-b text-start text-xs text-muted-foreground">
                <th className="px-2 py-1 text-start font-medium">{t('Counterparty')}</th>
                <th className="px-2 py-1 text-start font-medium">{t('Tax category')}</th>
                <th className="px-2 py-1 text-end font-medium">{t('Amount (NIS)')}</th>
                <th className="px-2 py-1 text-start font-medium">{t('Row')}</th>
                <th className="px-2 py-1 text-start font-medium">{t('Place')}</th>
                <th className="px-2 py-1 text-start font-medium">{t('Qualifying')}</th>
                <th className="px-2 py-1 text-start font-medium">{t('Source')}</th>
                <th className="px-2 py-1" />
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const own = editing ? groupOverrideState(editing.overrides, row) : null;
                return (
                  <tr
                    key={row.id}
                    className="border-b"
                    data-testid={`classification-row-${row.id}`}
                  >
                    <td className="px-2 py-1.5" dir="auto">
                      {row.counterpartyId ? (
                        <Link
                          to={ROUTES.BUSINESSES.DETAIL_TAB(row.counterpartyId, 'config')}
                          className="text-blue-700 underline"
                          title={t(
                            'Open the vendor, to set its R&D role or relation for every line',
                          )}
                          data-testid="vendor-link"
                        >
                          {row.counterpartyName ?? row.counterpartyId}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">{t('No counterparty')}</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5" dir="auto">
                      {row.taxCategoryName ?? row.taxCategoryId}{' '}
                      <span className="text-xs text-muted-foreground" dir="ltr">
                        ({row.sortCode})
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-end tabular-nums" dir="ltr">
                      {formatFormAmount(row.amount)}
                    </td>
                    <td className="px-2 py-1.5" data-testid="classification-row-number">
                      {rowLabel(row.row)}
                    </td>
                    <td className="px-2 py-1.5">{LOCATION_LABELS[row.location] ?? row.location}</td>
                    <td className="px-2 py-1.5">{row.qualifying ? t('Yes') : t('No')}</td>
                    <td className="px-2 py-1.5" data-testid="classification-source">
                      <Badge variant={row.source === 'OVERRIDE' ? 'default' : 'secondary'}>
                        {CLASSIFICATION_SOURCE_LABELS[row.source]}
                      </Badge>
                      {row.source === 'OVERRIDE' && (
                        <span
                          className="ms-1 text-xs text-muted-foreground"
                          data-testid="override-year"
                        >
                          {overrideOriginText(row.overrideYear, year)}
                        </span>
                      )}
                      {own?.kind === 'RESET' && (
                        <span className="ms-1 text-xs text-muted-foreground">
                          {t('(reset to computed this year)')}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-end">
                      {editing && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={t('Override {name} under {category}', {
                            name: row.counterpartyName ?? t('lines'),
                            category: row.taxCategoryName ?? row.taxCategoryId,
                          })}
                          data-testid="edit-classification"
                          onClick={() => setEditingGroup(row)}
                        >
                          <Pencil className="size-4" />
                          {t('Override')}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && <StaleOverrides rows={rows} year={year} editing={editing} />}
      <Dialog open={editingGroup !== null} onOpenChange={open => !open && setEditingGroup(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('Override the classification')}</DialogTitle>
            <DialogDescription>
              {t(
                'Saved on the {year} profile. Part D reads the overrides of every year up to {year}.',
                {
                  year,
                },
              )}
            </DialogDescription>
          </DialogHeader>
          {editingGroup && editing && (
            <ClassificationEditor
              // a new group starts a new draft
              key={editingGroup.id}
              group={editingGroup}
              rows={rows}
              year={year}
              overrides={editing.overrides}
              effective={editing.effective}
              saving={editing.saving}
              onSave={editing.save}
              onClose={() => setEditingGroup(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
