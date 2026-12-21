import { useMemo, type ReactElement } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm, useWatch, type Control } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { TimelessDateString } from '../../../../helpers/index.js';
import { useUpdateReport1214Profile } from '../../../../hooks/use-update-report-1214-profile.js';
import { language, t } from '../../../../i18n/index.js';
import { DatePickerInput } from '../../../common/index.js';
import { Button } from '../../../ui/button.js';
import { Checkbox } from '../../../ui/checkbox.js';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../../ui/form.js';
import { Input } from '../../../ui/input.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { Separator } from '../../../ui/separator.js';
import {
  EditorActions,
  TextField,
  TriStateControl,
  UNSET_OPTION,
  useReportDirtyState,
  useResetAfterSave,
} from './profile-editor-parts.js';
import {
  CONSOLIDATED_REPORT_OPTIONS,
  declarationsFormSchema,
  declarationsFormToInput,
  declarationsToForm,
  FORM_1214_MAX_REPORTABLE_POSITIONS,
  FORM_6111_OBLIGATION_OPTIONS,
  FORM_6111_OBLIGATION_UNSET_LABEL,
  OPTIONAL_FLAG_DECLARATIONS,
  OPTIONAL_YES_NO_DECLARATIONS,
  reportablePositionsFromForm,
  REQUIRED_DECLARATIONS,
  type DeclarationsFormState,
  type DeclarationsValue,
  type FlagDeclarationKey,
  type TriState,
  type TriStateKey,
} from './profile-forms.js';
import { useForm1214Report } from './report-context.js';

type DeclarationItem<K extends string = string> = {
  key: K;
  field: string;
  label: string;
  labelHe: string;
};

function DeclarationLabel({ item }: { item: DeclarationItem }): ReactElement {
  return (
    <span className="flex flex-col">
      <span>
        {item.label} <span className="text-muted-foreground">({item.field})</span>
      </span>
      {/* In Hebrew the label above already is the official wording: the gloss would repeat it */}
      {language !== 'he' && (
        <span dir="rtl" lang="he" className="text-xs text-muted-foreground">
          {item.labelHe}
        </span>
      )}
    </span>
  );
}

function TriStateRow({
  control,
  item,
}: {
  control: Control<DeclarationsFormState>;
  item: DeclarationItem<TriStateKey>;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={`answers.${item.key}`}
      render={({ field }): ReactElement => (
        <FormItem className="flex flex-row flex-wrap items-center justify-between gap-2 py-1">
          <FormLabel className="font-normal">
            <DeclarationLabel item={item} />
          </FormLabel>
          <FormControl>
            <TriStateControl
              label={item.label}
              value={(field.value ?? '') as TriState}
              onChange={field.onChange}
            />
          </FormControl>
        </FormItem>
      )}
    />
  );
}

function FlagRow({
  control,
  item,
}: {
  control: Control<DeclarationsFormState>;
  item: DeclarationItem<FlagDeclarationKey>;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={`flags.${item.key}`}
      render={({ field }): ReactElement => (
        <FormItem className="flex flex-row items-start gap-3 py-1">
          <FormControl>
            <Checkbox
              checked={!!field.value}
              onCheckedChange={checked => field.onChange(checked === true)}
            />
          </FormControl>
          <FormLabel className="font-normal">
            <DeclarationLabel item={item} />
          </FormLabel>
        </FormItem>
      )}
    />
  );
}

/** A checkbox that reveals the details of a nested declaration while it is checked. */
function ToggleField({
  control,
  name,
  item,
}: {
  control: Control<DeclarationsFormState>;
  name: 'isFamilyCompany' | 'isBeneficiaryEnterprise' | 'isSpecialYear';
  item: DeclarationItem;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }): ReactElement => (
        <FormItem className="flex flex-row items-start gap-3 py-1">
          <FormControl>
            <Checkbox
              checked={field.value}
              onCheckedChange={checked => field.onChange(checked === true)}
            />
          </FormControl>
          <FormLabel className="font-normal">
            <DeclarationLabel item={item} />
          </FormLabel>
        </FormItem>
      )}
    />
  );
}

function DateField({
  control,
  name,
  label,
}: {
  control: Control<DeclarationsFormState>;
  name: 'beneficiaryNoticeDate' | 'specialYearBalanceSheetDate';
  label: string;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }): ReactElement => (
        <FormItem className="ms-7 max-w-xs">
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <DatePickerInput
              value={(field.value || undefined) as TimelessDateString | undefined}
              onChange={date => field.onChange(date ?? '')}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function EnumSelect({
  control,
  name,
  label,
  options,
  unsetLabel,
}: {
  control: Control<DeclarationsFormState>;
  name: 'form6111Obligation' | 'consolidatedReport';
  label: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  /** The option that leaves the declaration unanswered; "Not answered" by default. */
  unsetLabel?: string;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }): ReactElement => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <Select
            value={field.value || UNSET_OPTION}
            onValueChange={value => field.onChange(value === UNSET_OPTION ? '' : value)}
          >
            <FormControl>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              <SelectItem value={UNSET_OPTION}>{unsetLabel ?? t('Not answered')}</SelectItem>
              {options.map(option => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function ReportablePositions({
  control,
}: {
  control: Control<DeclarationsFormState>;
}): ReactElement {
  const { fields, append, remove } = useFieldArray({ control, name: 'reportablePositions' });
  const positions = useWatch({ control, name: 'reportablePositions' });
  const count = reportablePositionsFromForm(positions ?? []).length;
  return (
    <div className="space-y-2">
      <div>
        <span className="text-sm font-medium">{t('Reportable positions (1034-1046)')}</span>
        <p className="text-sm text-muted-foreground">
          {t('Position numbers from form 1346, 1 to 999 each.')}
        </p>
      </div>
      {fields.map((item, index) => (
        <FormField
          key={item.id}
          control={control}
          name={`reportablePositions.${index}.value`}
          render={({ field }): ReactElement => (
            <FormItem>
              <div className="flex items-center gap-2">
                <FormControl>
                  <Input
                    {...field}
                    className="w-28"
                    inputMode="numeric"
                    aria-label={t('Reportable position {n}', { n: index + 1 })}
                  />
                </FormControl>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('Remove reportable position {n}', { n: index + 1 })}
                  onClick={(): void => remove(index)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
      ))}
      {count > FORM_1214_MAX_REPORTABLE_POSITIONS && (
        <p className="text-sm text-amber-600">
          {t(
            'The form has room for {limit} positions; the report validation will flag the extra ones.',
            { limit: FORM_1214_MAX_REPORTABLE_POSITIONS },
          )}
        </p>
      )}
      <Button type="button" variant="outline" size="sm" onClick={(): void => append({ value: '' })}>
        <Plus className="size-4" />
        {t('Add position')}
      </Button>
    </div>
  );
}

const FAMILY_COMPANY = {
  key: 'familyCompany',
  field: '836',
  label: t('Family company'),
  labelHe: 'החברה היא חברה משפחתית לפי סעיף 64א לפקודה',
};
const BENEFICIARY_ENTERPRISE = {
  key: 'beneficiaryEnterprise',
  field: '851',
  label: t('Beneficiary enterprise'),
  labelHe: 'במפעל מוטב יש לצרף טופסי 900 ו-901 בשנת הבחירה וטופס 901 בכל אחת משנות ההטבה',
};
const SPECIAL_YEAR = {
  key: 'specialYear',
  field: '863',
  label: t('Special (non-calendar) tax year'),
  labelHe: 'אושרה לחברה שנת מס מיוחדת',
};

/**
 * The declarations of record 1000: the 7 required yes/no answers, then the optional ones. Saves the
 * whole `declarations` block.
 */
export function Form1214DeclarationsEditor({
  declarations,
}: {
  declarations: DeclarationsValue | null | undefined;
}): ReactElement {
  const { year, refresh } = useForm1214Report();
  const defaults = useMemo(() => declarationsToForm(declarations), [declarations]);
  const form = useForm<DeclarationsFormState>({
    // Field errors show once a field is left (or on Save); Cancel and Save clear them
    mode: 'onTouched',
    resolver: zodResolver(declarationsFormSchema),
    defaultValues: defaults,
  });
  const { markSaved, cancel } = useResetAfterSave(form, defaults);
  const { updateReport1214Profile, fetching } = useUpdateReport1214Profile();
  useReportDirtyState('declarations', form.formState.isDirty);

  const { control } = form;
  const [isFamilyCompany, isBeneficiaryEnterprise, isSpecialYear] = useWatch({
    control,
    name: ['isFamilyCompany', 'isBeneficiaryEnterprise', 'isSpecialYear'],
  });
  // The positions stay in form state while hidden; they are only checked and saved on "yes"
  const tookReportablePosition = useWatch({ control, name: 'answers.tookReportablePosition' });

  const onSubmit = async (values: DeclarationsFormState): Promise<void> => {
    const saved = await updateReport1214Profile(
      {
        year,
        input: { declarations: declarationsFormToInput(values) },
      },
      t('declarations'),
    );
    if (saved) {
      markSaved(values);
      refresh();
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {/* No edits while a save is in flight: they would be lost when the saved block lands */}
        <fieldset disabled={fetching} className="min-w-0 space-y-4">
          <div>
            <h3 className="font-semibold">{t('Required declarations')}</h3>
            <p className="text-sm text-muted-foreground">
              {t('The report needs an answer to each of these.')}
            </p>
          </div>
          <div className="divide-y">
            {REQUIRED_DECLARATIONS.map(item => (
              <TriStateRow key={item.key} control={control} item={item} />
            ))}
          </div>

          <Separator />
          <h3 className="font-semibold">{t('Optional declarations')}</h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <EnumSelect
              control={control}
              name="form6111Obligation"
              label={t('Form 6111 obligation (834)')}
              options={FORM_6111_OBLIGATION_OPTIONS}
              unsetLabel={FORM_6111_OBLIGATION_UNSET_LABEL}
            />
            <EnumSelect
              control={control}
              name="consolidatedReport"
              label={t('Consolidated report (875)')}
              options={CONSOLIDATED_REPORT_OPTIONS}
            />
          </div>
          <div className="divide-y">
            {OPTIONAL_YES_NO_DECLARATIONS.map(item => (
              <TriStateRow key={item.key} control={control} item={item} />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
            {OPTIONAL_FLAG_DECLARATIONS.map(item => (
              <FlagRow key={item.key} control={control} item={item} />
            ))}
          </div>

          <div className="space-y-2">
            <ToggleField control={control} name="isFamilyCompany" item={FAMILY_COMPANY} />
            {isFamilyCompany && (
              <TextField
                control={control}
                name="representativeFileNumber"
                label={t("Representative's file number (837)")}
                placeholder={t('Up to 9 digits')}
                inputMode="numeric"
                className="ms-7 max-w-xs"
              />
            )}
            <ToggleField
              control={control}
              name="isBeneficiaryEnterprise"
              item={BENEFICIARY_ENTERPRISE}
            />
            {isBeneficiaryEnterprise && (
              <DateField
                control={control}
                name="beneficiaryNoticeDate"
                label={t('Notice date (852)')}
              />
            )}
            <ToggleField control={control} name="isSpecialYear" item={SPECIAL_YEAR} />
            {isSpecialYear && (
              <DateField
                control={control}
                name="specialYearBalanceSheetDate"
                label={t('Balance sheet date (864)')}
              />
            )}
          </div>

          {tookReportablePosition === 'yes' && <ReportablePositions control={control} />}
        </fieldset>
        <EditorActions isDirty={form.formState.isDirty} saving={fetching} onCancel={cancel} />
      </form>
    </Form>
  );
}
