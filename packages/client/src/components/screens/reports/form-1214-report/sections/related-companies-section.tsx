import { useMemo, useRef, type ReactElement } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray } from 'react-hook-form';
import { graphql, useFragment } from 'react-relay';
import { zodResolver } from '@hookform/resolvers/zod';
import { type Report1214RelatedCompanyRelationType } from '../../../../../gql/schema-types.js';
import { t } from '../../../../../i18n/index.js';
import type { RelatedCompaniesSection_report$key } from '../../../../../relay/__generated__/RelatedCompaniesSection_report.graphql.js';
import { Button } from '../../../../ui/button.js';
import { Form, FormControl, FormField, FormItem, FormMessage } from '../../../../ui/form.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../ui/table.js';
import {
  emptyRelatedCompanyRow,
  RELATED_COMPANIES_FORM_LIMIT,
  relatedCompaniesFormSchema,
  relatedCompanyRowsFromProfile,
  relatedCompanyRowsToInput,
  RELATION_TYPE_LABELS,
  RELATION_TYPES,
  type RelatedCompaniesFormState,
} from '../editors/related-companies.js';
import { TableTextField } from '../editors/table-fields.js';
import { useProfileBlockForm } from '../editors/use-profile-block-form.js';
import { EditorActions } from '../profile-editor-parts.js';
import { useForm1214Report } from '../report-context.js';
import { Empty, Section } from './section-layout.js';

const reportFragment = graphql`
  fragment RelatedCompaniesSection_report on Report1214 {
    id
    profile {
      id
      relatedCompanies {
        companyName
        companyFileNumber
        relationType
        assessingOfficeCode
      }
    }
  }
`;

type Props = {
  data: RelatedCompaniesSection_report$key;
};

type StoredRelatedCompanies = Parameters<typeof relatedCompanyRowsFromProfile>[0];

/** Related companies (records 1010): edited as a list and saved whole. */
export function Form1214RelatedCompaniesSection({ data }: Props): ReactElement {
  const { profile } = useFragment(reportFragment, data);
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return (
    <Section
      id="related-companies"
      letter="ג"
      title='פרטים על חברות קשורות בארץ ובחו"ל'
      subtitle="(חברות קשורות כגון: חברות אם, חברות בת, שותפויות ותאגידים הקשורים לקיבוץ, חברות שיש בהן שליטה משותפת, יש לציין סוג הקשר)"
    >
      <RelatedCompaniesEditor key={year} relatedCompanies={profile.relatedCompanies} />
    </Section>
  );
}

function RelatedCompaniesEditor({
  relatedCompanies,
}: {
  relatedCompanies: StoredRelatedCompanies;
}): ReactElement {
  const defaults = useMemo<RelatedCompaniesFormState>(
    () => ({ rows: relatedCompanyRowsFromProfile(relatedCompanies) }),
    [relatedCompanies],
  );
  const { form, saving, onSubmit, cancel } = useProfileBlockForm<RelatedCompaniesFormState>({
    section: 'related-companies',
    blockName: t('related companies'),
    defaults,
    resolver: zodResolver(relatedCompaniesFormSchema),
    toInput: values => {
      const input = relatedCompanyRowsToInput(values.rows);
      // The schema ran the same checks; `null` (never expected) sends nothing
      return input.ok ? { relatedCompanies: input.value } : null;
    },
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'rows' });
  const { isDirty } = form.formState;
  const addButton = useRef<HTMLButtonElement>(null);
  // The removed row's button disappears: move the focus to the add button
  const removeRow = (index: number): void => {
    remove(index);
    addButton.current?.focus();
  };

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="space-y-3" aria-label={t('Related companies')}>
        <fieldset disabled={saving} className="min-w-0 space-y-3">
          {fields.length === 0 ? (
            <Empty>
              {isDirty
                ? t('Every related company is removed: save to clear the year.')
                : t('No related companies are saved for this year.')}
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>שם החברה</TableHead>
                  <TableHead>מספר תיק החברה</TableHead>
                  <TableHead>סוג הקשר</TableHead>
                  <TableHead>משרד השומה בו מתנהל תיק החברה</TableHead>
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
                        label={t('Related company {n} name', { n: index + 1 })}
                        dir="auto"
                      />
                    </TableCell>
                    <TableCell>
                      <TableTextField
                        control={form.control}
                        name={`rows.${index}.companyFileNumber`}
                        label={t('Related company {n} file number', { n: index + 1 })}
                        inputMode="numeric"
                        className="w-32 font-mono"
                      />
                    </TableCell>
                    <TableCell>
                      <FormField
                        control={form.control}
                        name={`rows.${index}.relationType`}
                        render={({ field }): ReactElement => (
                          <FormItem className="gap-1">
                            <Select
                              value={field.value ?? ''}
                              onValueChange={value =>
                                field.onChange(value as Report1214RelatedCompanyRelationType)
                              }
                              disabled={saving}
                            >
                              <FormControl>
                                <SelectTrigger
                                  ref={field.ref}
                                  className="w-56"
                                  aria-label={t('Related company {n} relation', { n: index + 1 })}
                                >
                                  <SelectValue placeholder={t('Choose...')} />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {RELATION_TYPES.map(type => (
                                  <SelectItem key={type} value={type}>
                                    {RELATION_TYPE_LABELS[type]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage className="text-xs" />
                          </FormItem>
                        )}
                      />
                    </TableCell>
                    <TableCell>
                      <TableTextField
                        control={form.control}
                        name={`rows.${index}.assessingOfficeCode`}
                        label={t('Related company {n} assessing office code', { n: index + 1 })}
                        inputMode="numeric"
                        className="w-24 font-mono"
                      />
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('Remove related company {n}', { n: index + 1 })}
                        onClick={() => removeRow(index)}
                      >
                        <Trash2 />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {fields.length > RELATED_COMPANIES_FORM_LIMIT && (
            <p className="text-sm text-amber-700 ">
              {t(
                'The form has room for {limit} related companies. You can save more, but the report validation lists the extra ones as an issue.',
                { limit: RELATED_COMPANIES_FORM_LIMIT },
              )}
            </p>
          )}
          <Button
            ref={addButton}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => append(emptyRelatedCompanyRow())}
          >
            <Plus /> {t('Add company')}
          </Button>
        </fieldset>
        <EditorActions isDirty={isDirty} saving={saving} onCancel={cancel} />
      </form>
    </Form>
  );
}
