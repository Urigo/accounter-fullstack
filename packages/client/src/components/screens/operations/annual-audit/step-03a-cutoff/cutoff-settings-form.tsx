import { useEffect, useState, type ReactElement } from 'react';
import { useSetAnnualAuditCutoffSettings } from '@/hooks/use-set-annual-audit-cutoff-settings.js';
import type { AnnualAuditCutoffQuery } from '../../../../../gql/graphql.js';
import { Button } from '../../../../ui/button.js';
import { Input } from '../../../../ui/input.js';
import { Label } from '../../../../ui/label.js';

type Settings = AnnualAuditCutoffQuery['annualAuditCutoff']['settings'];

const FIELDS = [
  { key: 'swingRatio', label: 'Swing: change over (share, 0.5 = 50%)' },
  { key: 'swingMinimumAmount', label: 'Swing: and over (local currency)' },
  { key: 'monthsAfterYearEnd', label: 'Months after year end searched' },
  { key: 'materialityAmount', label: 'Materiality (local currency)' },
] as const;

type FieldKey = (typeof FIELDS)[number]['key'];

const toDraft = (value: Settings) =>
  Object.fromEntries(FIELDS.map(({ key }) => [key, String(value[key])])) as Record<
    FieldKey,
    string
  >;

/**
 * The business's stored thresholds of the step. The step's status always follows the stored values,
 * so changing them here changes it for every screen.
 */
export function CutoffSettingsForm({
  ownerId,
  settings,
  onSaved,
}: {
  ownerId: string;
  settings: Settings;
  onSaved: () => void;
}): ReactElement {
  const [draft, setDraft] = useState(() => toDraft(settings));
  useEffect(() => setDraft(toDraft(settings)), [settings]);
  const { fetching, setCutoffSettings } = useSetAnnualAuditCutoffSettings();

  const changed = FIELDS.some(({ key }) => Number(draft[key]) !== settings[key]);
  const invalid = FIELDS.some(
    ({ key }) => draft[key].trim() === '' || !Number.isFinite(Number(draft[key])),
  );

  const save = async () => {
    const result = await setCutoffSettings({
      input: {
        ownerId,
        swingRatio: Number(draft.swingRatio),
        swingMinimumAmount: Number(draft.swingMinimumAmount),
        monthsAfterYearEnd: Number(draft.monthsAfterYearEnd),
        materialityAmount: Number(draft.materialityAmount),
      },
    });
    if (result) onSaved();
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {FIELDS.map(({ key, label }) => (
          <div key={key} className="space-y-1">
            <Label htmlFor={`cutoff-setting-${key}`} className="text-xs text-muted-foreground">
              {label}
            </Label>
            <Input
              id={`cutoff-setting-${key}`}
              inputMode="decimal"
              className="h-8 text-xs"
              value={draft[key]}
              onChange={event => setDraft(previous => ({ ...previous, [key]: event.target.value }))}
            />
          </div>
        ))}
      </div>
      <Button size="sm" variant="outline" disabled={!changed || invalid || fetching} onClick={save}>
        {fetching ? 'Saving...' : 'Save settings'}
      </Button>
    </div>
  );
}
