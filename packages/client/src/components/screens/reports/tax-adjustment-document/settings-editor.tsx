import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Plus, Save } from 'lucide-react';
import { formatLongDate } from '../../../../helpers/dates.js';
import { useSaveTaxAdjustmentDocumentSettings } from '../../../../hooks/use-save-tax-adjustment-document-settings.js';
import { t } from '../../../../i18n/index.js';
import { serverText } from '../../../../i18n/server-text.js';
import { Alert, AlertDescription, AlertTitle } from '../../../ui/alert.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import { Label } from '../../../ui/label.js';
import { Spinner } from '../../../ui/spinner.js';
import { ListActions, TextAreaField, TextField } from '../financial-statements/fields.js';
import {
  labelName,
  TEXT_VARIABLES,
  withLabel,
  withLetterText,
  withTableTitle,
  type DocumentSettings,
} from './settings.js';

type Props = {
  year: number;
  /** The saved settings the draft starts from */
  settings: DocumentSettings;
  /** When they were last saved, sent back with the save so it does not overwrite a later one */
  updatedAt: string | null;
  /** The standard captions, shown where a caption is left empty */
  defaultLabels: readonly { readonly key: string; readonly label: string }[];
  defaultTableTitle: string;
  /** When the year was last finalized; a save then changes the draft only */
  finalizedAt: string | null;
  /** Told after a save went through, to read the document again */
  onSaved: () => void;
  onDirtyChange: (dirty: boolean) => void;
  /** Reads the stored settings again, dropping the draft; offered after a refused save */
  onReadStored: () => void;
};

/**
 * The settings of a year's tax adjustment document: the covering letter and whether a person
 * reviewed it this year, the captions of the table, and who signs. The whole settings are saved at
 * once, as the settings of the financial statements are; the server checks them and refuses a save
 * over settings someone else changed meanwhile.
 */
export function DocumentSettingsEditor({
  year,
  settings,
  updatedAt,
  defaultLabels,
  defaultTableTitle,
  finalizedAt,
  onSaved,
  onDirtyChange,
  onReadStored,
}: Props): ReactElement {
  const [draft, setDraft] = useState(settings);
  const [refusal, setRefusal] = useState<string[]>([]);
  const { fetching, saveTaxAdjustmentDocumentSettings } = useSaveTaxAdjustmentDocumentSettings();
  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(settings),
    [draft, settings],
  );
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  // Leaving the screen for another one drops the draft with it
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const save = async () => {
    const result = await saveTaxAdjustmentDocumentSettings({
      year,
      settings: JSON.stringify(draft),
      expectedUpdatedAt: updatedAt,
    });
    if (!result) {
      return;
    }
    if (result.refusal) {
      setRefusal(result.refusal.flatMap(message => message.split('\n')));
      return;
    }
    setRefusal([]);
    onSaved();
  };

  const { letter, table, signature } = draft;
  const setLetter = (change: Partial<DocumentSettings['letter']>) =>
    setDraft(current => ({ ...current, letter: { ...current.letter, ...change } }));
  const setSignatories = (signatories: DocumentSettings['signature']['signatories']) =>
    setDraft(current => ({ ...current, signature: { ...current.signature, signatories } }));

  return (
    <div className="flex flex-col gap-8" data-testid="document-settings">
      {finalizedAt && (
        <Alert data-testid="settings-finalized-note">
          <AlertDescription>
            {t(
              'The year was finalized on {date}. Changes saved here change the draft only; the final copy stays as it was stored until the year is finalized again.',
              { date: formatLongDate(new Date(finalizedAt)) },
            )}
          </AlertDescription>
        </Alert>
      )}

      <section className="flex flex-col gap-3" data-testid="settings-letter">
        <h3 className="font-semibold">{t('The covering letter')}</h3>
        <p className="text-sm text-gray-500">
          {t(
            'The first page: the letter of the accountant who checked the report. Write the company, the year and the dates as variables, so that the text follows the year when it is copied to the next one:',
          )}{' '}
          <bdi dir="ltr" className="font-mono text-xs">
            {TEXT_VARIABLES.join(' ')}
          </bdi>
        </p>
        <TextField
          label={t('Title')}
          hebrew
          value={letter.title}
          testId="letter-title-input"
          onChange={title => setDraft(current => withLetterText(current, { title }))}
        />
        <TextAreaField
          label={t('Addressed to')}
          value={letter.addressee}
          hint={t('Each line prints on a line of its own.')}
          testId="letter-addressee-input"
          onChange={addressee => setDraft(current => withLetterText(current, { addressee }))}
        />
        <TextAreaField
          label={t('Text')}
          value={letter.body}
          hint={t('A blank line starts a new paragraph.')}
          testId="letter-body-input"
          onChange={body => setDraft(current => withLetterText(current, { body }))}
        />
        <Label className="items-start">
          <Checkbox
            checked={letter.reviewed}
            data-testid="letter-reviewed"
            onCheckedChange={checked => setLetter({ reviewed: checked === true })}
          />
          <span className="flex flex-col gap-0.5">
            {t('I read the letter and the captions of the table, and they are right for {year}', {
              year,
            })}
            <span className="text-xs font-normal text-gray-500">
              {t(
                'Texts copied from another year, or changed since, are not reviewed until a person ticks this.',
              )}
            </span>
          </span>
        </Label>
        <div className="grid gap-3 md:grid-cols-3">
          <TextField
            label={t('Signer of the letter')}
            hebrew
            value={letter.signerName}
            testId="letter-signer-name-input"
            onChange={signerName => setLetter({ signerName })}
          />
          <TextField
            label={t('Signer’s title')}
            hebrew
            value={letter.signerTitle}
            testId="letter-signer-title-input"
            onChange={signerTitle => setLetter({ signerTitle })}
          />
          <TextField
            label={t('Date of the letter')}
            type="date"
            value={letter.date ?? ''}
            testId="letter-date-input"
            onChange={date => setLetter({ date: date || null })}
          />
        </div>
      </section>

      <section className="flex flex-col gap-3" data-testid="settings-signature">
        <h3 className="font-semibold">{t('Signature under the table')}</h3>
        <p className="text-sm text-gray-500">
          {t('Who signs the report for the company, on the second page.')}
        </p>
        <TextField
          label={t('Date of the signature')}
          type="date"
          className="max-w-56"
          value={signature.date ?? ''}
          testId="signature-date-input"
          onChange={date =>
            setDraft(current => ({
              ...current,
              signature: { ...current.signature, date: date || null },
            }))
          }
        />
        {signature.signatories.map((signatory, index) => (
          <div key={index} className="flex flex-wrap items-end gap-3" data-testid="signatory-input">
            <TextField
              label={t('Name')}
              hebrew
              value={signatory.name}
              onChange={name =>
                setSignatories(
                  signature.signatories.map((other, at) =>
                    at === index ? { ...other, name } : other,
                  ),
                )
              }
            />
            <TextField
              label={t('Role (director, manager)')}
              hebrew
              value={signatory.title}
              onChange={title =>
                setSignatories(
                  signature.signatories.map((other, at) =>
                    at === index ? { ...other, title } : other,
                  ),
                )
              }
            />
            <ListActions
              name={signatory.name || t('signatory {number}', { number: index + 1 })}
              onRemove={() => setSignatories(signature.signatories.filter((_, at) => at !== index))}
            />
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="w-fit"
          disabled={signature.signatories.length >= 6}
          data-testid="add-signatory"
          onClick={() => setSignatories([...signature.signatories, { name: '', title: '' }])}
        >
          <Plus className="size-4" />
          {t('Add a signatory')}
        </Button>
      </section>

      <section className="flex flex-col gap-3" data-testid="settings-table">
        <h3 className="font-semibold">{t('Captions of the table')}</h3>
        <p className="text-sm text-gray-500">
          {t(
            'A caption left empty prints the standard one, shown in its field. The amounts are the tax report’s and cannot be typed.',
          )}
        </p>
        <TextField
          label={t('Title of the table')}
          hebrew
          value={table.title}
          placeholder={defaultTableTitle}
          testId="table-title-input"
          onChange={title => setDraft(current => withTableTitle(current, title))}
        />
        <div className="grid gap-3 md:grid-cols-2">
          {defaultLabels.map(({ key, label }) => (
            <TextField
              key={key}
              label={labelName(key)}
              hebrew
              value={table.labels[key] ?? ''}
              placeholder={label}
              testId={`label-${key}`}
              onChange={typed => setDraft(current => withLabel(current, key, typed))}
            />
          ))}
        </div>
      </section>

      {refusal.length > 0 && (
        <Alert variant="destructive" data-testid="save-refusal">
          <AlertTitle>{t('The settings were not saved')}</AlertTitle>
          <AlertDescription>
            <ul className="list-disc ps-5">
              {refusal.map((sentence, index) => (
                <li key={index} dir="auto">
                  {serverText(sentence)}
                </li>
              ))}
            </ul>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2 w-fit"
              data-testid="read-stored"
              onClick={onReadStored}
            >
              {t('Drop my changes and read the saved settings')}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="flex items-center gap-3">
        <Button
          type="button"
          disabled={!dirty || fetching}
          data-testid="save-settings"
          onClick={save}
        >
          {fetching ? <Spinner /> : <Save className="size-4" />}
          {t('Save')}
        </Button>
        {dirty && <span className="text-sm text-amber-800">{t('Unsaved changes')}</span>}
      </div>
    </div>
  );
}
