import { useState, type ReactElement } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog.js';
import { Alert, AlertDescription } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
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
import type { TaxRulingConditionDirection, TaxRulingConditionKind } from '@/gql/graphql.js';
import {
  useDeleteTaxRulingCondition,
  useInsertTaxRulingCondition,
  useUpdateTaxRulingCondition,
} from '@/hooks/use-tax-ruling-conditions.js';
import {
  CONDITION_DIRECTION_OPTIONS,
  CONDITION_KIND_OPTIONS,
  conditionFormToInput,
  conditionToFormState,
  defaultDirection,
  describeCondition,
  EMPTY_CONDITION_FORM,
  type TaxRulingConditionFormState,
} from './tax-ruling-condition-form.js';

export type RulingCondition = {
  readonly id: string;
  readonly kind: TaxRulingConditionKind;
  readonly direction: TaxRulingConditionDirection;
  readonly thresholdPercent: number;
  readonly fromYear?: number | null;
  readonly toYear?: number | null;
  readonly excludeAreaA: boolean;
};

type Props = {
  adminBusinessId: string;
  regimeId: string;
  conditions: readonly RulingCondition[];
  onChanged: () => void;
};

type Editing = { kind: 'new' } | { kind: 'edit'; condition: RulingCondition };

function yearsLabel(condition: RulingCondition): string {
  if (condition.fromYear == null && condition.toYear == null) {
    return 'all years of the regime';
  }
  return `${condition.fromYear ?? '…'}–${condition.toYear ?? '…'}`;
}

/**
 * The conditions of the tax ruling of one regime, which the corporate tax ruling compliance report
 * (annual audit step 14) checks. With none, the report checks the default conditions.
 */
export function TaxRulingConditions({
  adminBusinessId,
  regimeId,
  conditions,
  onChanged,
}: Props): ReactElement {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<RulingCondition | null>(null);
  const { deleteTaxRulingCondition, fetching: deletingNow } = useDeleteTaxRulingCondition();

  const onConfirmDelete = async () => {
    if (!deleting) {
      return;
    }
    const deleted = await deleteTaxRulingCondition({ ownerId: adminBusinessId, id: deleting.id });
    if (deleted) {
      setDeleting(null);
      onChanged();
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium">Tax ruling conditions</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7"
          onClick={() => setEditing({ kind: 'new' })}
        >
          <Plus className="size-3" />
          Add condition
        </Button>
      </div>
      {conditions.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          None set: the compliance report checks the defaults (R&D at least 7% of income, local and
          foreign development subcontracting under 10% of R&D each).
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {conditions.map(condition => (
            <li key={condition.id} className="flex items-center justify-between gap-2 text-sm">
              <span>
                {describeCondition(condition)}
                <span className="text-xs text-muted-foreground"> · {yearsLabel(condition)}</span>
              </span>
              <span className="flex gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label="Edit condition"
                  onClick={() => setEditing({ kind: 'edit', condition })}
                >
                  <Pencil className="size-3" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label="Delete condition"
                  onClick={() => setDeleting(condition)}
                >
                  <Trash2 className="size-3" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <ConditionDialog
          key={editing.kind === 'edit' ? editing.condition.id : 'new'}
          adminBusinessId={adminBusinessId}
          regimeId={regimeId}
          editing={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}

      <AlertDialog open={!!deleting} onOpenChange={open => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this condition?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting &&
                `${describeCondition(deleting)}, ${yearsLabel(deleting)}. A year left with no condition is checked against the defaults.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingNow}>Cancel</AlertDialogCancel>
            <Button type="button" disabled={deletingNow} onClick={onConfirmDelete}>
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type DialogProps = {
  adminBusinessId: string;
  regimeId: string;
  editing: Editing;
  onClose: () => void;
  onSaved: () => void;
};

function ConditionDialog({
  adminBusinessId,
  regimeId,
  editing,
  onClose,
  onSaved,
}: DialogProps): ReactElement {
  const [form, setForm] = useState<TaxRulingConditionFormState>(
    editing.kind === 'edit' ? conditionToFormState(editing.condition) : EMPTY_CONDITION_FORM,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const { insertTaxRulingCondition, fetching: inserting } = useInsertTaxRulingCondition();
  const { updateTaxRulingCondition, fetching: updating } = useUpdateTaxRulingCondition();
  const saving = inserting || updating;

  const set = <K extends keyof TaxRulingConditionFormState>(
    key: K,
    value: TaxRulingConditionFormState[K],
  ) => setForm(current => ({ ...current, [key]: value }));

  const onSave = async () => {
    const parsed = conditionFormToInput(form);
    if ('error' in parsed) {
      setProblem(parsed.error);
      return;
    }
    setProblem(null);
    const saved =
      editing.kind === 'edit'
        ? await updateTaxRulingCondition({
            ownerId: adminBusinessId,
            id: editing.condition.id,
            input: parsed.input,
          })
        : await insertTaxRulingCondition({
            ownerId: adminBusinessId,
            regimeId,
            input: parsed.input,
          });
    if (saved) {
      onSaved();
    }
  };

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editing.kind === 'edit' ? 'Edit tax ruling condition' : 'Add tax ruling condition'}
          </DialogTitle>
          <DialogDescription>
            As worded in the tax ruling. Years are inclusive and within the regime&apos;s years;
            leave them empty for every year of the regime.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2 md:col-span-2">
            <Label htmlFor="condition-kind">Condition</Label>
            <Select
              value={form.kind}
              onValueChange={value => {
                const kind = value as TaxRulingConditionKind;
                setForm(current => ({ ...current, kind, direction: defaultDirection(kind) }));
              }}
            >
              <SelectTrigger id="condition-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONDITION_KIND_OPTIONS.map(option => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="condition-direction">Direction</Label>
            <Select
              value={form.direction}
              onValueChange={value => set('direction', value as TaxRulingConditionDirection)}
            >
              <SelectTrigger id="condition-direction" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONDITION_DIRECTION_OPTIONS.map(option => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="condition-threshold">Threshold (%)</Label>
            <Input
              id="condition-threshold"
              inputMode="decimal"
              placeholder="10"
              value={form.thresholdPercent}
              onChange={event => set('thresholdPercent', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="condition-from-year">First year</Label>
            <Input
              id="condition-from-year"
              inputMode="numeric"
              placeholder="Regime's first year"
              value={form.fromYear}
              onChange={event => set('fromYear', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="condition-to-year">Last year</Label>
            <Input
              id="condition-to-year"
              inputMode="numeric"
              placeholder="Regime's last year"
              value={form.toYear}
              onChange={event => set('toYear', event.target.value)}
            />
          </div>
          {form.kind === 'LOCAL_SUBCONTRACTING_SHARE_OF_RND' && (
            <div className="flex items-start gap-2 md:col-span-2">
              <Switch
                id="condition-exclude-area-a"
                checked={form.excludeAreaA}
                onCheckedChange={checked => set('excludeAreaA', checked)}
              />
              <Label htmlFor="condition-exclude-area-a" className="leading-snug">
                Leave out subcontractors in development area A (the usual wording: &quot;in Israel,
                outside development area A&quot;). Their area is derived from their city.
              </Label>
            </div>
          )}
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
