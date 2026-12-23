import { useMemo, useRef, type ReactElement } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Form1214RelatedCompaniesSectionFragmentDoc,
  type Report1214RelatedCompanyRelationType,
} from '../../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../../gql/index.js';
import { t } from '../../../../../i18n/index.js';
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

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment Form1214RelatedCompaniesSection on Report1214 {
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
  data: FragmentType<typeof Form1214RelatedCompaniesSectionFragmentDoc>;
};

type StoredRelatedCompanies = Parameters<typeof relatedCompanyRowsFromProfile>[0];

/** Related companies (records 1010): edited as a list and saved whole. */
export function Form1214RelatedCompaniesSection({ data }: Props): ReactElement {
  const { profile } = getFragmentData(Form1214RelatedCompaniesSectionFragmentDoc, data);
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return (
    <Section id="related-companies" title={t('Related companies')}>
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
                  <TableHead>{t('Company')}</TableHead>
                  <TableHead>{t('File number')}</TableHead>
                  <TableHead>{t('Relation')}</TableHead>
                  <TableHead>{t('Assessing office')}</TableHead>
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
