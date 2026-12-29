import { useState, type ReactElement } from 'react';
import { t } from '../../../../i18n/index.js';
import { Checkbox } from '../../../ui/checkbox.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { DEFAULT_INTEGRAL_NOTES_LINE, DEFAULT_TITLES } from './document-captions.js';
import { TextField, type ChangeSettings } from './fields.js';
import { TEXT_VARIABLES } from './notes-section.js';
import {
  printsIntegralNotesLine,
  setIntegralNotesLine,
  setTitle,
  setZeroText,
} from './settings-draft.js';
import {
  TITLE_KEYS,
  ZERO_TEXT_KEYS,
  type StatementsSettings,
  type TitleKey,
  type ZeroTextKey,
} from './settings-types.js';

function titleName(key: TitleKey): string {
  switch (key) {
    case 'document':
      return t('The document, on the cover');
    case 'balanceSheet':
      return t('The balance sheet');
    case 'profitAndLoss':
      return t('The profit and loss statement');
    case 'notes':
      return t('The notes section');
    case 'contents':
      return t('The table of contents');
    case 'note':
      return t('The word before a note’s number, and over the note column');
    case 'currency':
      return t('The currency, under each year');
  }
}

function zeroName(key: ZeroTextKey): string {
  return key === 'statements'
    ? t('In the statements and the retained earnings movement')
    : t('In the breakdowns of the notes');
}

type Props = { settings: StatementsSettings; onChange: ChangeSettings };

/**
 * The words of the printed page that are not rows or notes: the captions, the line under each
 * statement, and how zero prints beside a figure of the other year. Each caption left empty
 * prints the standard one, shown in its field.
 */
export function WordingSection({ settings, onChange }: Props): ReactElement {
  const printsLine = printsIntegralNotesLine(settings);
  // A line of the person's own, kept while the line is switched off: no line is stored as an empty
  // text, which has no room for it, and switching it on again should not cost the typing.
  const [keptLine, setKeptLine] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-6" data-testid="wording">
      <section className="flex flex-col gap-3">
        <h3 className="font-semibold">{t('Captions')}</h3>
        <p className="text-sm text-gray-500">
          {t('A caption left empty prints the standard one, shown in its field.')}
          <br />
          {t(
            'Captions, row names, note titles and remarks can name these too, so that they follow the year:',
          )}{' '}
          <span dir="ltr">{TEXT_VARIABLES.join(' ')}</span>
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          {TITLE_KEYS.map(key => (
            <TextField
              key={key}
              label={titleName(key)}
              hebrew
              value={settings.titles?.[key] ?? ''}
              placeholder={DEFAULT_TITLES[key]}
              testId={`title-${key}`}
              onChange={title => onChange(current => setTitle(current, key, title))}
            />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-semibold">{t('The line under each statement')}</h3>
        <Label className="h-9">
          <Checkbox
            checked={printsLine}
            data-testid="integral-line-on"
            onCheckedChange={checked => {
              if (checked === true) {
                onChange(current => setIntegralNotesLine(current, keptLine));
                return;
              }
              setKeptLine(settings.texts?.integralNotesLine || null);
              onChange(current => setIntegralNotesLine(current, false));
            }}
          />
          {t('Print a line under the balance sheet and under the profit and loss')}
        </Label>
        {printsLine && (
          <TextField
            label={t('The line')}
            hebrew
            value={settings.texts?.integralNotesLine ?? ''}
            placeholder={DEFAULT_INTEGRAL_NOTES_LINE}
            testId="integral-line"
            onChange={line => onChange(current => setIntegralNotesLine(current, line))}
          />
        )}
        <p className="text-sm text-gray-500">
          {t('It prints when the statements have notes. Left empty, it is the standard line.')}
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-semibold">{t('Zero beside a figure of the other year')}</h3>
        <div className="flex flex-wrap gap-4">
          {ZERO_TEXT_KEYS.map(key => (
            <div key={key} className="flex min-w-56 flex-col gap-1.5" data-testid={`zero-${key}`}>
              <Label>{zeroName(key)}</Label>
              <Select
                // the two selects hold the same values: the value names which one this is
                value={`${key}:${settings.zeroText?.[key] ?? '-'}`}
                onValueChange={value =>
                  onChange(current => setZeroText(current, key, value.endsWith(':0') ? '0' : '-'))
                }
              >
                <SelectTrigger aria-label={zeroName(key)}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={`${key}:-`}>{t('A dash (-)')}</SelectItem>
                  <SelectItem value={`${key}:0`}>{t('A zero (0)')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
