import { useState, type ReactElement } from 'react';
import { Pencil } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '../../../../router/routes.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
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
  draftForGroup,
  groupOverrideState,
  hasMembers,
  membersOfDraft,
  overrideListProblem,
  RND_ROWS,
  withGroupOverride,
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
  year: number;
  /** This year's classification overrides: the list a save replaces */
  overrides: readonly RndOverrideValue[];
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
  year,
  overrides,
  saving,
  onSave,
  onClose,
}: EditorProps): ReactElement {
  const state = groupOverrideState(overrides, group);
  const [draft, setDraft] = useState<RndOverrideDraft>(() => draftForGroup(group, overrides));
  const [error, setError] = useState<string | null>(null);
  const members = membersOfDraft(draft);
  const inherited = group.source === 'OVERRIDE' && state.kind === 'NONE';

  const save = async (next: RndOverrideValue[], what: string) => {
    const problem = overrideListProblem(next);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    if (await onSave(next, what)) {
      onClose();
    }
  };

  const name = group.counterpartyName ?? 'no counterparty';
  return (
    <div className="space-y-4" data-testid="classification-editor">
      <p className="text-sm text-muted-foreground">
        Applies to {group.chargeIds.length === 1 ? '1 charge' : `${group.chargeIds.length} charges`}{' '}
        of <span dir="auto">{name}</span> under <span dir="auto">{group.taxCategoryName}</span>. A
        member left as computed keeps what the rules give it.
      </p>
      {inherited && (
        <p className="text-sm text-amber-700" data-testid="inherited-override-note">
          These lines are overridden by the profile of {group.overrideYear ?? 'an earlier year'}.
          Saving here replaces that override as a whole from {year} on; the form below starts from
          what it gives now.
        </p>
      )}
      {state.kind === 'SET' && !state.uniform && (
        <p className="text-sm text-amber-700" data-testid="mixed-override-note">
          The lines of this group have different overrides this year. Saving sets them all alike.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="rnd-override-row">Row</Label>
          <Select
            value={toSelect(draft.row)}
            onValueChange={value => setDraft({ ...draft, row: fromSelect(value) })}
          >
            <SelectTrigger id="rnd-override-row" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={COMPUTED}>As computed</SelectItem>
              {RND_ROWS.map(item => (
                <SelectItem key={item.row} value={String(item.row)}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rnd-override-location">Place</Label>
          <Select
            value={toSelect(draft.location)}
            onValueChange={value => setDraft({ ...draft, location: fromSelect(value) })}
          >
            <SelectTrigger id="rnd-override-location" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={COMPUTED}>As computed</SelectItem>
              <SelectItem value="ISRAEL">Israel</SelectItem>
              <SelectItem value="ABROAD">Abroad</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rnd-override-qualifying">Qualifying</Label>
          <Select
            value={toSelect(draft.qualifying)}
            onValueChange={value => setDraft({ ...draft, qualifying: fromSelect(value) })}
          >
            <SelectTrigger id="rnd-override-qualifying" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={COMPUTED}>As computed</SelectItem>
              <SelectItem value="yes">Qualifying</SelectItem>
              <SelectItem value="no">Not qualifying</SelectItem>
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
            disabled={saving}
            data-testid="clear-override"
            onClick={() =>
              save(withoutGroupOverride(overrides, group), `cleared ${year} override of ${name}`)
            }
          >
            Clear {year}’s entry
          </Button>
        )}
        {(group.source === 'OVERRIDE' || state.kind === 'SET') && state.kind !== 'RESET' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            data-testid="reset-override"
            onClick={() =>
              save(
                withGroupOverride(overrides, group, {
                  row: null,
                  location: null,
                  qualifying: null,
                }),
                `reset of ${name} to computed`,
              )
            }
          >
            Reset to computed
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={saving || !hasMembers(members)}
          data-testid="save-override"
          onClick={() => save(withGroupOverride(overrides, group, members), `override of ${name}`)}
        >
          Save override
        </Button>
      </div>
    </div>
  );
}

type SectionProps = {
  rows: readonly ClassificationRowView[];
  year: number;
  /** Null while the profile loads or fails to: the table is then read-only */
  editing: {
    overrides: readonly RndOverrideValue[];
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
      aria-label="R&D classification"
    >
      <div>
        <h3 className="font-semibold">R&amp;D classification (Part D)</h3>
        <p className="text-sm text-muted-foreground">
          The R&amp;D lines of the books, grouped by counterparty and tax category, and how Part D
          counted each group. Override a group when one line is an exception. To change every line
          of a vendor, set its R&amp;D role or relation on the vendor’s page instead.
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="classification-empty">
          Part D counted no R&amp;D lines of the books.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="classification-table">
            <thead>
              <tr className="border-b text-start text-xs text-muted-foreground">
                <th className="px-2 py-1 text-start font-medium">Counterparty</th>
                <th className="px-2 py-1 text-start font-medium">Tax category</th>
                <th className="px-2 py-1 text-end font-medium">Amount (NIS)</th>
                <th className="px-2 py-1 text-start font-medium">Row</th>
                <th className="px-2 py-1 text-start font-medium">Place</th>
                <th className="px-2 py-1 text-start font-medium">Qualifying</th>
                <th className="px-2 py-1 text-start font-medium">Source</th>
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
                          title="Open the vendor, to set its R&D role or relation for every line"
                          data-testid="vendor-link"
                        >
                          {row.counterpartyName ?? row.counterpartyId}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">No counterparty</span>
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
                    <td className="px-2 py-1.5">{row.qualifying ? 'Yes' : 'No'}</td>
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
                          (reset to computed this year)
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-end">
                      {editing && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Override ${row.counterpartyName ?? 'lines'} under ${row.taxCategoryName ?? row.taxCategoryId}`}
                          data-testid="edit-classification"
                          onClick={() => setEditingGroup(row)}
                        >
                          <Pencil className="size-4" />
                          Override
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
      <Dialog open={editingGroup !== null} onOpenChange={open => !open && setEditingGroup(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Override the classification</DialogTitle>
            <DialogDescription>
              Saved on the {year} profile. Part D reads the overrides of every year up to {year}.
            </DialogDescription>
          </DialogHeader>
          {editingGroup && editing && (
            <ClassificationEditor
              // a new group starts a new draft
              key={editingGroup.id}
              group={editingGroup}
              year={year}
              overrides={editing.overrides}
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
