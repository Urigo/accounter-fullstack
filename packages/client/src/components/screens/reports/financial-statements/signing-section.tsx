import type { ReactElement } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { TextAreaField, TextField, type ChangeSettings } from './fields.js';
import { setAuditorSignatureLine } from './settings-draft.js';
import type { AuditorReportSettings, StatementsSettings } from './settings-types.js';

type Props = { settings: StatementsSettings; onChange: ChangeSettings };

/** Who signs the statements and when, the auditor's report, and whether the prior year prints. */
export function SigningSection({ settings, onChange }: Props): ReactElement {
  const { approval, auditorReport } = settings;
  const setAuditor = (patch: Partial<AuditorReportSettings>) =>
    onChange(current => ({ ...current, auditorReport: { ...current.auditorReport, ...patch } }));
  const setSignatory = (index: number, patch: Partial<{ name: string; title: string }>) =>
    onChange(current => ({
      ...current,
      approval: {
        ...current.approval,
        signatories: current.approval.signatories.map((signatory, at) =>
          at === index ? { ...signatory, ...patch } : signatory,
        ),
      },
    }));

  return (
    <div className="flex flex-col gap-6" data-testid="signing">
      <section className="flex flex-wrap items-end gap-4">
        <TextField
          label={t('Company name on the statements')}
          hebrew
          placeholder={t('As registered')}
          value={settings.company.nameOverride ?? ''}
          testId="company-name"
          onChange={name =>
            onChange(current => ({
              ...current,
              company: { nameOverride: name.trim() ? name : null },
            }))
          }
        />
        <TextField
          label={t('Approval date')}
          type="date"
          value={approval.date ?? ''}
          testId="approval-date"
          onChange={date =>
            onChange(current => ({
              ...current,
              approval: { ...current.approval, date: date || null },
            }))
          }
        />
        <div className="flex flex-col gap-1.5">
          <Label>{t('Prior year figures')}</Label>
          <Select
            value={settings.comparatives}
            onValueChange={value =>
              onChange(current => ({
                ...current,
                comparatives: value === 'none' ? 'none' : 'auto',
              }))
            }
          >
            <SelectTrigger className="w-64" aria-label={t('Prior year figures')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">{t('Printed when the prior year has figures')}</SelectItem>
              <SelectItem value="none">{t('Not printed')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">{t('Signatories')}</h3>
        <ul className="flex flex-col gap-2">
          {approval.signatories.map((signatory, index) => (
            // A signatory has no identity but its place
            // oxlint-disable-next-line react/no-array-index-key
            <li key={index} className="flex flex-wrap items-end gap-3" data-signatory={index}>
              <TextField
                label={t('Name')}
                hebrew
                value={signatory.name}
                onChange={name => setSignatory(index, { name })}
              />
              <TextField
                label={t('Role')}
                hebrew
                value={signatory.title}
                onChange={title => setSignatory(index, { title })}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('Remove signatory {number}', { number: index + 1 })}
                onClick={() =>
                  onChange(current => ({
                    ...current,
                    approval: {
                      ...current.approval,
                      signatories: current.approval.signatories.filter((_s, at) => at !== index),
                    },
                  }))
                }
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          data-testid="add-signatory"
          onClick={() =>
            onChange(current => ({
              ...current,
              approval: {
                ...current.approval,
                signatories: [...current.approval.signatories, { name: '', title: '' }],
              },
            }))
          }
        >
          <Plus aria-hidden="true" />
          {t('Add a signatory')}
        </Button>
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="font-semibold">{t("Auditor's report")}</h3>
        <p className="text-sm text-gray-500">
          {t('The report prints when its body is not empty.')}
        </p>
        <TextField
          label={t('Title')}
          hebrew
          value={auditorReport.title}
          onChange={title => setAuditor({ title })}
        />
        <TextAreaField
          label={t('Body')}
          value={auditorReport.body}
          testId="auditor-body"
          onChange={body => setAuditor({ body })}
        />
        <div className="flex flex-wrap items-end gap-4">
          <TextField
            label={t('Signer name')}
            hebrew
            value={auditorReport.signerName}
            onChange={signerName => setAuditor({ signerName })}
          />
          <TextField
            label={t('Signer role')}
            hebrew
            value={auditorReport.signerTitle}
            onChange={signerTitle => setAuditor({ signerTitle })}
          />
          <TextField
            label={t('Report date')}
            type="date"
            value={auditorReport.date ?? ''}
            onChange={date => setAuditor({ date: date || null })}
          />
        </div>
        <Label className="h-9">
          <Checkbox
            checked={auditorReport.signatureLine === true}
            data-testid="auditor-signature-line"
            onCheckedChange={checked =>
              onChange(current => setAuditorSignatureLine(current, checked === true))
            }
          />
          {t("Print a line for the auditor's signature under the report")}
        </Label>
      </section>
    </div>
  );
}
