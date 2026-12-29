import { useMemo, useRef, type ReactElement } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useWatch } from 'react-hook-form';
import { graphql, useFragment } from 'react-relay';
import { zodResolver } from '@hookform/resolvers/zod';
import { t } from '../../../../../i18n/index.js';
import type { RdInvestmentsSection_report$key } from '../../../../../relay/__generated__/RdInvestmentsSection_report.graphql.js';
import { Button } from '../../../../ui/button.js';
import { Form } from '../../../../ui/form.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table.js';
import { RD_TOTAL_CODE } from '../editors/amount-overrides.js';
import {
  emptyRdInvestmentRow,
  RD_INVESTMENTS_FORM_LIMIT,
  rdInvestmentRowsFromProfile,
  rdInvestmentRowsToInput,
  rdInvestmentsFormSchema,
  rdInvestmentsTotal,
  type RdInvestmentsFormState,
} from '../editors/rd-investments.js';
import { TableTextField } from '../editors/table-fields.js';
import { useProfileBlockForm } from '../editors/use-profile-block-form.js';
import { EditorActions } from '../profile-editor-parts.js';
import { useForm1214Report } from '../report-context.js';
import { Empty, Section } from './section-layout.js';

const reportFragment = graphql`
  fragment RdInvestmentsSection_report on Report1214 {
    id
    profile {
      id
      rdInvestments {
        companyName
        companyFileNumber
        investmentAmount
      }
    }
  }
`;

type Props = {
  data: RdInvestmentsSection_report$key;
};

type StoredRdInvestments = Parameters<typeof rdInvestmentRowsFromProfile>[0];

const totalFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** Investments in R&D companies (records 1030): edited as a list and saved whole. */
export function Form1214RdInvestmentsSection({ data }: Props): ReactElement {
  const { profile } = useFragment(reportFragment, data);
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return (
    <Section
      id="rd-investments"
      title='השקעות בחברות מו"פ (טופס 991)'
      description={t(
        'The investments behind code {code} of part טז. The report totals them into the code.',
        { code: RD_TOTAL_CODE },
      )}
    >
      <RdInvestmentsEditor key={year} rdInvestments={profile.rdInvestments} />
    </Section>
  );
}

function RdInvestmentsEditor({
  rdInvestments,
}: {
  rdInvestments: StoredRdInvestments;
}): ReactElement {
  const defaults = useMemo<RdInvestmentsFormState>(
    () => ({ rows: rdInvestmentRowsFromProfile(rdInvestments) }),
    [rdInvestments],
  );
  const { form, saving, onSubmit, cancel } = useProfileBlockForm<RdInvestmentsFormState>({
    section: 'rd-investments',
    blockName: t('R&D investments'),
    defaults,
    resolver: zodResolver(rdInvestmentsFormSchema),
    toInput: values => {
      const input = rdInvestmentRowsToInput(values.rows);
      // The schema ran the same checks; `null` (never expected) sends nothing
      return input.ok ? { rdInvestments: input.value } : null;
    },
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'rows' });
  const rows = useWatch({ control: form.control, name: 'rows' });
  const { isDirty } = form.formState;
  const addButton = useRef<HTMLButtonElement>(null);
  // The removed row's button disappears: move the focus to the add button
  const removeRow = (index: number): void => {
    remove(index);
    addButton.current?.focus();
  };

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="space-y-3" aria-label={t('R&D investments')}>
        <fieldset disabled={saving} className="min-w-0 space-y-3">
          {fields.length === 0 ? (
            <Empty>
              {isDirty
                ? t('Every R&D investment is removed: save to clear the year.')
                : t('No R&D investments are saved for this year.')}
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>שם החברה</TableHead>
                  <TableHead>מספר תיק החברה</TableHead>
                  <TableHead className="text-end">סכום ההשקעה</TableHead>
                  <TableHead className="w-10">
                    <span className="sr-only">{t('Actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fields.map((row, index) => (
                  <TableRow key={row.id} className="align-top">
                    <TableCell>
                      <TableTextField
                        control={form.control}
                        name={`rows.${index}.companyName`}
                        label={t('R&D investment {n} company name', { n: index + 1 })}
                        dir="auto"
                      />
                    </TableCell>
                    <TableCell>
                      <TableTextField
                        control={form.control}
                        name={`rows.${index}.companyFileNumber`}
                        label={t('R&D investment {n} file number', { n: index + 1 })}
                        inputMode="numeric"
                        className="w-32 font-mono"
                      />
                    </TableCell>
                    <TableCell>
                      <TableTextField
                        control={form.control}
                        name={`rows.${index}.investmentAmount`}
                        label={t('R&D investment {n} amount', { n: index + 1 })}
                        inputMode="decimal"
                        className="ms-auto w-36 text-end"
                      />
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('Remove R&D investment {n}', { n: index + 1 })}
                        onClick={() => removeRow(index)}
                      >
                        <Trash2 />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell colSpan={2} className="font-semibold">
                    {t('Total (code {code})', { code: RD_TOTAL_CODE })}
                  </TableCell>
                  <TableCell className="text-end font-semibold">
                    {totalFormat.format(rdInvestmentsTotal(rows ?? []))}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableBody>
            </Table>
          )}
          <p className="text-sm text-muted-foreground">
            {t(
              'The total is reported as code {code} automatically, each amount rounded to whole shekels.',
              { code: RD_TOTAL_CODE },
            )}
          </p>
          {fields.length > RD_INVESTMENTS_FORM_LIMIT && (
            <p className="text-sm text-amber-700 ">
              {t(
                'The form has room for {limit} R&D investments. You can save more, but the report validation lists the extra ones as an issue.',
                { limit: RD_INVESTMENTS_FORM_LIMIT },
              )}
            </p>
          )}
          <Button
            ref={addButton}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => append(emptyRdInvestmentRow())}
          >
            <Plus /> {t('Add investment')}
          </Button>
        </fieldset>
        <EditorActions isDirty={isDirty} saving={saving} onCancel={cancel} />
      </form>
    </Form>
  );
}
