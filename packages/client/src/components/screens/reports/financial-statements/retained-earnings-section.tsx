import type { ReactElement } from 'react';
import { t } from '../../../../i18n/index.js';
import { Alert, AlertDescription } from '../../../ui/alert.js';
import { Label } from '../../../ui/label.js';
import { TextField, type ChangeSettings } from './fields.js';
import { NodePicker } from './node-picker.js';
import { updateRetainedEarnings, type NodeOption } from './settings-draft.js';
import type { RetainedEarningsLabels, StatementsSettings } from './settings-types.js';

function labelNames(): [keyof RetainedEarningsLabels, string][] {
  return [
    ['opening', t('Opening balance line')],
    ['profit', t('Profit line')],
    ['loss', t('Loss line')],
    ['dividend', t('Dividend line')],
    ['closing', t('Closing balance line')],
  ];
}

type Props = {
  settings: StatementsSettings;
  /** The nodes of the balance sheet template; null when the year has none */
  balanceSheetOptions: readonly NodeOption[] | null;
  onChange: ChangeSettings;
};

/** The retained earnings movement: where the dividend is read from, and the lines' labels. */
export function RetainedEarningsSection({
  settings,
  balanceSheetOptions,
  onChange,
}: Props): ReactElement {
  const retained = settings.retainedEarnings;
  if (!retained) {
    return (
      <Alert data-testid="no-retained-earnings">
        <AlertDescription>
          {t(
            'These statements have no retained earnings movement. Add one in the structure dialog.',
          )}
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <div className="flex flex-col gap-4" data-testid="retained-earnings">
      <TextField
        label={t('Title')}
        hebrew
        value={retained.title}
        onChange={title =>
          onChange(current => updateRetainedEarnings(current, r => ({ ...r, title })))
        }
      />
      <div className="flex flex-col gap-1.5">
        <Label>{t('Balance sheet template rows whose movement in the year is the dividend')}</Label>
        <NodePicker
          options={balanceSheetOptions}
          value={retained.dividendNodeIds}
          label={t('the dividend')}
          testId="links-dividend"
          onChange={dividendNodeIds =>
            onChange(current => updateRetainedEarnings(current, r => ({ ...r, dividendNodeIds })))
          }
        />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {labelNames().map(([name, label]) => (
          <TextField
            key={name}
            label={label}
            hebrew
            value={retained.labels[name]}
            onChange={value =>
              onChange(current =>
                updateRetainedEarnings(current, r => ({
                  ...r,
                  labels: { ...r.labels, [name]: value },
                })),
              )
            }
          />
        ))}
      </div>
    </div>
  );
}
