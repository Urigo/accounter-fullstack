import { useMemo, type ReactElement, type ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm, useWatch, type Control } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Report1214ConsolidatedReport,
  Report1214Form6111Obligation,
} from '../../../../gql/schema-types.js';
import type { TimelessDateString } from '../../../../helpers/index.js';
import { useUpdateReport1214Profile } from '../../../../hooks/use-update-report-1214-profile.js';
import { t } from '../../../../i18n/index.js';
import { DatePickerInput } from '../../../common/index.js';
import { Badge } from '../../../ui/badge.js';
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
import { BlockField } from './editors/block-field.js';
import { hasDirtyField } from './editors/form-values.js';
import {
  addOtherDetailsIssues,
  otherDetailsBlock,
  otherDetailsFormFromBlock,
  otherDetailsTextsSchema,
  otherDetailsTextsToInput,
} from './editors/other-details.js';
import {
  EditorActions,
  TextField,
  TriStateControl,
  UNSET_OPTION,
  useReportDirtyState,
  useResetAfterSave,
} from './profile-editor-parts.js';
import {
  BOOK_ANSWERED_DECLARATIONS,
  declarationsFormSchema,
  declarationsFormToInput,
  declarationsToForm,
  FORM_1214_MAX_REPORTABLE_POSITIONS,
  FORM_6111_OBLIGATION_UNSET_LABEL,
  OPTIONAL_FLAG_DECLARATIONS,
  OPTIONAL_YES_NO_DECLARATIONS,
  regimeDefaultedFlags,
  reportablePositionsFromForm,
  REQUIRED_DECLARATIONS,
  type BookAnsweredDeclarationKey,
  type BookDeclarationAnswers,
  type DeclarationsValue,
  type FlagDeclarationKey,
  type RegimeDeclarationDefaults,
  type TriState,
  type TriStateKey,
} from './profile-forms.js';
import { useForm1214Report } from './report-context.js';
import { FormText } from './sections/section-layout.js';

const QUALIFYING_COMPANY = otherDetailsBlock('qualifyingCompany');

/**
 * Part א is one form: the declarations block, and item 26 (the purchase of a "qualifying company"),
 * which the profile keeps as a block of its own.
 */
const partAFormSchema = z.intersection(
  declarationsFormSchema,
  z.object({ qualifyingCompany: otherDetailsTextsSchema }).superRefine((form, ctx) => {
    addOtherDetailsIssues(ctx, QUALIFYING_COMPANY, form.qualifyingCompany, 'qualifyingCompany');
  }),
);

type PartAFormState = z.infer<typeof partAFormSchema>;

type DeclarationText = {
  /** The item's position in record 1000 of the transmitted file. */
  field: string;
  /** The item in English, shown under the form's wording in the English interface. */
  label: string;
  /** The wording of the printed form. */
  labelHe: string;
};

const DECLARATIONS: Record<string, DeclarationText> = Object.fromEntries(
  [
    ...REQUIRED_DECLARATIONS,
    ...OPTIONAL_YES_NO_DECLARATIONS,
    ...BOOK_ANSWERED_DECLARATIONS,
    ...OPTIONAL_FLAG_DECLARATIONS,
  ].map(item => [item.key, item]),
);

const REQUIRED_KEYS: ReadonlySet<string> = new Set(REQUIRED_DECLARATIONS.map(item => item.key));

const FORM_6111_LABELS: Record<Report1214Form6111Obligation, string> = {
  [Report1214Form6111Obligation.Obliged]: 'חייב בטופס 6111',
  [Report1214Form6111Obligation.NotObliged]: 'לא חייב',
  [Report1214Form6111Obligation.NotRelevant]: t('Not relevant'),
};

const CONSOLIDATED_REPORT_LABELS: Record<Report1214ConsolidatedReport, string> = {
  [Report1214ConsolidatedReport.ConsolidatedUnderSection_23]:
    'דוח זה מאוחד לפי סעיף 23 לחוק עידוד תעשייה מסים',
  [Report1214ConsolidatedReport.ConsolidatesWithParent]:
    'החברה מאחדת את הדו"ח עם חברת האם לפי סעיף 23 לחוק עידוד תעשייה מסים',
  [Report1214ConsolidatedReport.NotRelevant]: t('Not relevant'),
};

/** An item of part א: its number on the form, then its content. */
function Item({ n, children }: { n?: string; children: ReactNode }): ReactElement {
  return (
    <div className="grid break-inside-avoid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-1 border-b py-2.5">
      <span className="pt-0.5 text-sm font-semibold text-muted-foreground" aria-hidden="true">
        {n && `${n}.`}
      </span>
      <div className="min-w-0 space-y-2">{children}</div>
    </div>
  );
}

/** The form's wording of an item, with its position in the file and whether it must be answered. */
function ItemText({
  text,
  he,
  required,
}: {
  text: DeclarationText;
  /** The wording, when the form splits the item's text differently from the catalogue. */
  he?: string;
  required?: boolean;
}): ReactElement {
  return (
    <FormText
      he={
        <>
          {he ?? text.labelHe}{' '}
          <span
            dir="ltr"
            className="font-mono text-xs text-muted-foreground"
            title={t('Position {field} of the transmitted file', { field: text.field })}
          >
            {text.field}
          </span>
          {required && (
            <Badge variant="outline" className="ms-1.5 align-middle text-xs font-normal">
              {t('Required')}
            </Badge>
          )}
        </>
      }
      en={text.label}
    />
  );
}

function YesNo({
  control,
  name,
  yes,
  he,
  required,
}: {
  control: Control<PartAFormState>;
  name: TriStateKey;
  /** The form's wording of "yes" where it names a form to attach. */
  yes?: string;
  he?: string;
  required?: boolean;
}): ReactElement {
  const text = DECLARATIONS[name];
  return (
    <FormField
      control={control}
      name={`answers.${name}`}
      render={({ field }): ReactElement => (
        <FormItem className="flex flex-row flex-wrap items-center justify-between gap-2">
          <FormLabel className="font-normal">
            <ItemText text={text} he={he} required={required ?? REQUIRED_KEYS.has(name)} />
          </FormLabel>
          <FormControl>
            <TriStateControl
              label={text.labelHe}
              yesLabel={yes}
              value={(field.value ?? '') as TriState}
              onChange={field.onChange}
            />
          </FormControl>
        </FormItem>
      )}
    />
  );
}

/** Says where the answer of a book-answered item comes from, and whether it agrees with the books. */
function bookAnswerNote(value: TriState, fromBooks: boolean | null | undefined): string {
  if (value === '') {
    if (fromBooks == null) {
      return t(
        'The books cannot answer this item. It stays unmarked until it is answered by hand.',
      );
    }
    return fromBooks
      ? t('From the books: yes. The report marks the item.')
      : t('From the books: no. The report leaves the item unmarked.');
  }
  if (fromBooks == null || fromBooks === (value === 'yes')) {
    return t('Answered by hand.');
  }
  return fromBooks
    ? t('Answered by hand. The books say yes.')
    : t('Answered by hand. The books say no.');
}

/** An item the report answers from the books while it is left open: yes, no or follow the books. */
function BookAnswered({
  control,
  name,
  fromBooks,
}: {
  control: Control<PartAFormState>;
  name: BookAnsweredDeclarationKey;
  /** The books' answer; null when they cannot tell. */
  fromBooks: boolean | null | undefined;
}): ReactElement {
  const text = DECLARATIONS[name];
  return (
    <FormField
      control={control}
      name={`answers.${name}`}
      render={({ field }): ReactElement => {
        const value = (field.value ?? '') as TriState;
        const differs = value !== '' && fromBooks != null && fromBooks !== (value === 'yes');
        return (
          <FormItem className="space-y-1">
            <div className="flex flex-row flex-wrap items-center justify-between gap-2">
              <FormLabel className="font-normal">
                <ItemText text={text} />
              </FormLabel>
              <FormControl>
                <TriStateControl
                  label={text.labelHe}
                  unsetLabel={t('Follow the books')}
                  value={value}
                  onChange={field.onChange}
                />
              </FormControl>
            </div>
            <p
              dir="auto"
              className={differs ? 'text-xs text-amber-600' : 'text-xs text-muted-foreground'}
            >
              {bookAnswerNote(value, fromBooks)}
            </p>
          </FormItem>
        );
      }}
    />
  );
}

function Flag({
  control,
  name,
  he,
  fromRegimes = false,
}: {
  control: Control<PartAFormState>;
  name: FlagDeclarationKey;
  he?: string;
  /** The profile stores no answer and the report marks the item from the tax incentive regimes. */
  fromRegimes?: boolean;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={`flags.${name}`}
      render={({ field }): ReactElement => (
        <FormItem className="flex flex-row items-start gap-3">
          <FormControl>
            <Checkbox
              checked={!!field.value}
              onCheckedChange={checked => field.onChange(checked === true)}
            />
          </FormControl>
          <div className="space-y-1">
            <FormLabel className="font-normal">
              <ItemText text={DECLARATIONS[name]} he={he} />
            </FormLabel>
            {fromRegimes && field.value && (
              <p dir="auto" className="text-xs text-muted-foreground">
                {t(
                  "Marked from the business's tax incentive regimes for the year, as no answer is saved. Unmark it and save to answer no.",
                )}
              </p>
            )}
          </div>
        </FormItem>
      )}
    />
  );
}

/** A checkbox that reveals the details of a nested declaration while it is checked. */
function Toggle({
  control,
  name,
  text,
}: {
  control: Control<PartAFormState>;
  name: 'isFamilyCompany' | 'isBeneficiaryEnterprise' | 'isSpecialYear';
  text: DeclarationText;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }): ReactElement => (
        <FormItem className="flex flex-row items-start gap-3">
          <FormControl>
            <Checkbox
              checked={field.value}
              onCheckedChange={checked => field.onChange(checked === true)}
            />
          </FormControl>
          <FormLabel className="font-normal">
            <ItemText text={text} />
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
  control: Control<PartAFormState>;
  name: 'beneficiaryNoticeDate' | 'specialYearBalanceSheetDate';
  label: ReactNode;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }): ReactElement => (
        <FormItem className="ms-7 max-w-md">
          <FormLabel className="font-normal">{label}</FormLabel>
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

/** One of the answers the form prints for an item, each with the form's wording. */
function Choice({
  control,
  name,
  label,
  options,
  unsetLabel,
}: {
  control: Control<PartAFormState>;
  name: 'form6111Obligation' | 'consolidatedReport';
  label: ReactNode;
  options: Record<string, string>;
  /** The option that leaves the item unanswered; "Not answered" by default. */
  unsetLabel?: string;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }): ReactElement => (
        <FormItem className="gap-1.5">
          <FormLabel className="font-normal">{label}</FormLabel>
          <Select
            dir="rtl"
            value={field.value || UNSET_OPTION}
            onValueChange={value => field.onChange(value === UNSET_OPTION ? '' : value)}
          >
            <FormControl>
              <SelectTrigger className="w-full [&>span]:truncate">
                <SelectValue />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              <SelectItem value={UNSET_OPTION}>{unsetLabel ?? t('Not answered')}</SelectItem>
              {Object.entries(options).map(([value, text]) => (
                <SelectItem key={value} value={value}>
                  {text}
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

function ReportablePositions({ control }: { control: Control<PartAFormState> }): ReactElement {
  const { fields, append, remove } = useFieldArray({ control, name: 'reportablePositions' });
  const positions = useWatch({ control, name: 'reportablePositions' });
  const count = reportablePositionsFromForm(positions ?? []).length;
  return (
    <div className="space-y-2 rounded-md border bg-muted/40 p-3">
      <div>
        <FormText he="מס' עמדה" en={t('Reportable positions (1034-1046)')} />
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
                    dir="ltr"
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

const FAMILY_COMPANY: DeclarationText = {
  field: '836',
  label: t('Family company'),
  labelHe: 'החברה היא חברה משפחתית לפי סעיף 64א לפקודה',
};
const BENEFICIARY_ENTERPRISE: DeclarationText = {
  field: '851',
  label: t('Beneficiary enterprise'),
  labelHe: 'ב. במפעל מוטב יש לצרף טופסי 900 ו-901 בשנת הבחירה וטופס 901 בכל אחת משנות ההטבה',
};
const SPECIAL_YEAR: DeclarationText = {
  field: '863',
  label: t('Special (non-calendar) tax year'),
  labelHe: 'אושרה לחברה שנת מס מיוחדת',
};
const FORM_6111: DeclarationText = {
  field: '834',
  label: t('Form 6111 obligation (834)'),
  labelHe: 'המחזור מכלל העסקים הוא מעל הסכום הקובע (ללא מע"מ)',
};
const CONSOLIDATED_REPORT: DeclarationText = {
  field: '875',
  label: t('Consolidated report (875)'),
  labelHe: 'דוח מאוחד לפי סעיף 23 לחוק עידוד תעשייה מסים',
};

/**
 * Part א of the form: its 26 items, in the form's order and wording. Saves the whole `declarations`
 * block together with item 26, the `qualifyingCompany` block.
 */
export function Form1214DeclarationsEditor({
  declarations,
  qualifyingCompany,
  regimeDefaults,
  bookAnswers,
  turnoverThreshold,
}: {
  declarations: DeclarationsValue | null | undefined;
  qualifyingCompany?: object | null;
  /** What the tax incentive regimes say about item 9; the report uses it where no answer is saved. */
  regimeDefaults?: RegimeDeclarationDefaults | null;
  /** What the books say about items 7 and 10; the report uses it where no answer is saved. */
  bookAnswers?: BookDeclarationAnswers | null;
  /**
   * The turnover above which form 6111 is due in the report's tax year, as the year's form prints
   * it. Absent for a year whose form is not supported yet.
   */
  turnoverThreshold?: number | null;
}): ReactElement {
  const { year, refresh } = useForm1214Report();
  const defaults = useMemo<PartAFormState>(
    () => ({
      ...declarationsToForm(declarations, regimeDefaults),
      qualifyingCompany: otherDetailsFormFromBlock(QUALIFYING_COMPANY, qualifyingCompany).values,
    }),
    [declarations, qualifyingCompany, regimeDefaults],
  );
  const fromRegimes = useMemo(
    () => regimeDefaultedFlags(declarations, regimeDefaults),
    [declarations, regimeDefaults],
  );
  const form = useForm<PartAFormState>({
    // Field errors show once a field is left (or on Save); Cancel and Save clear them
    mode: 'onTouched',
    resolver: zodResolver(partAFormSchema),
    defaultValues: defaults,
  });
  const { markSaved, cancel } = useResetAfterSave(form, defaults);
  const { updateReport1214Profile, fetching } = useUpdateReport1214Profile();
  // Read while rendering, so the form state tracks them for the submit handler below
  const { isDirty, dirtyFields } = form.formState;
  useReportDirtyState('declarations', isDirty);

  const { control } = form;
  const [isFamilyCompany, isBeneficiaryEnterprise, isSpecialYear] = useWatch({
    control,
    name: ['isFamilyCompany', 'isBeneficiaryEnterprise', 'isSpecialYear'],
  });
  // The positions stay in form state while hidden; they are only checked and saved on "yes"
  const tookReportablePosition = useWatch({ control, name: 'answers.tookReportablePosition' });

  const onSubmit = async (values: PartAFormState): Promise<void> => {
    const { qualifyingCompany: qualifyingDirty, ...declarationsDirty } = dirtyFields;
    const qualifying = otherDetailsTextsToInput('qualifyingCompany', values.qualifyingCompany);
    if (qualifying === undefined) {
      // The schema ran the same checks: never expected, and nothing is sent
      return;
    }
    const saved = await updateReport1214Profile(
      {
        year,
        // Only the blocks that were edited: one that is sent is replaced whole
        input: {
          ...(hasDirtyField(declarationsDirty) && {
            declarations: declarationsFormToInput(values, declarations, regimeDefaults),
          }),
          ...(hasDirtyField(qualifyingDirty) && { qualifyingCompany: qualifying }),
        },
      },
      t('declarations'),
    );
    if (saved) {
      markSaved(values);
      refresh();
    }
  };

  // as the form prints it: 256,410
  const threshold = turnoverThreshold?.toLocaleString('en-US');
  const qualifyingField = (path: string, yesLabel?: string): ReactElement => (
    <BlockField
      control={control}
      name="qualifyingCompany"
      block={QUALIFYING_COMPANY}
      path={path}
      yesLabel={yesLabel}
    />
  );

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {/* No edits while a save is in flight: they would be lost when the saved block lands */}
        <fieldset disabled={fetching} className="min-w-0 space-y-4">
          <p dir="auto" className="text-sm text-muted-foreground">
            {t(
              'The items follow part א of the printed form. The ones marked "Required" must be answered yes or no for the report to be transmitted.',
            )}
          </p>
          {/* Two columns on a wide screen, as on the form: items 1 to 15, then 16 to 26 */}
          <div className="gap-x-10 lg:columns-2">
            <Item>
              <Choice
                control={control}
                name="form6111Obligation"
                label={
                  <ItemText
                    text={FORM_6111}
                    he={threshold && `המחזור מכלל העסקים הוא מעל ${threshold} ש"ח (ללא מע"מ)`}
                  />
                }
                options={FORM_6111_LABELS}
                unsetLabel={FORM_6111_OBLIGATION_UNSET_LABEL}
              />
            </Item>
            <Item n="1">
              <Flag control={control} name="financialStatementsAttached" />
            </Item>
            <Item n="2">
              <Toggle control={control} name="isFamilyCompany" text={FAMILY_COMPANY} />
              {isFamilyCompany && (
                <TextField
                  control={control}
                  name="representativeFileNumber"
                  label="מספר תיק הנישום המייצג"
                  placeholder={t('Up to 9 digits')}
                  inputMode="numeric"
                  className="ms-7 max-w-xs"
                />
              )}
            </Item>
            <Item n="3">
              <Flag control={control} name="isHouseCompany" />
            </Item>
            <Item n="4">
              {/* A mark in tax year 2024 ("no" is written like blank); required from 2025 */}
              <YesNo control={control} name="fewMembersCompany62A" required={year >= 2025} />
            </Item>
            {/* The form has this item from tax year 2025; an earlier year's report leaves it out */}
            {year >= 2025 && (
              <Item n="5">
                <YesNo control={control} name="undistributedProfitsSection6Applies" />
              </Item>
            )}
            <Item n="6">
              <Flag control={control} name="form1343Attached" />
            </Item>
            <Item n="7">
              <BookAnswered
                control={control}
                name="form1344Attached"
                fromBooks={bookAnswers?.form1344Attached}
              />
            </Item>
            <Item n="8">
              <Choice
                control={control}
                name="consolidatedReport"
                label={<ItemText text={CONSOLIDATED_REPORT} />}
                options={CONSOLIDATED_REPORT_LABELS}
              />
            </Item>
            <Item n="9">
              <Flag
                control={control}
                name="claimsCapitalInvestmentLawBenefits"
                fromRegimes={fromRegimes.has('claimsCapitalInvestmentLawBenefits')}
              />
              <div className="space-y-2 ps-7">
                <Flag
                  control={control}
                  name="preferredEnterprise"
                  fromRegimes={fromRegimes.has('preferredEnterprise')}
                  he="א. במפעל מועדף/טכנולוגי, יש לצרף טופס 901א וכן טופס 973 בכל אחת משנות ההטבה"
                />
                <Toggle
                  control={control}
                  name="isBeneficiaryEnterprise"
                  text={BENEFICIARY_ENTERPRISE}
                />
                {isBeneficiaryEnterprise && (
                  <DateField
                    control={control}
                    name="beneficiaryNoticeDate"
                    label={
                      <FormText
                        he='החברה (בתי מלון) מודיעה בזאת/הודיעה ביום זה על שנת המס כשנת בחירה, בהתאם להוראות סעיף 51ד לחוק (מצ"ב טופס 900)'
                        en={t('Notice date (852)')}
                      />
                    }
                  />
                )}
              </div>
            </Item>
            <Item n="10">
              <BookAnswered
                control={control}
                name="dividendDistributed"
                fromBooks={bookAnswers?.dividendDistributed}
              />
            </Item>
            <Item n="11">
              <Toggle control={control} name="isSpecialYear" text={SPECIAL_YEAR} />
              {isSpecialYear && (
                <DateField
                  control={control}
                  name="specialYearBalanceSheetDate"
                  label={<FormText he="תאריך המאזן" en={t('Balance sheet date (864)')} />}
                />
              )}
            </Item>
            <Item n="12">
              <Flag control={control} name="foreignInvestors" />
            </Item>
            <Item n="13">
              <Flag control={control} name="partnerInPartnership" />
            </Item>
            <Item n="14">
              <Flag control={control} name="isKibbutz" />
            </Item>
            <Item n="15">
              <YesNo control={control} name="hasTaxPlanningAction" yes='כן, מצ"ב טופס 1213' />
            </Item>
            <Item n="16">
              <YesNo
                control={control}
                name="hadRelatedPartyTransactions"
                yes='כן, מצ"ב טופס 1385'
              />
            </Item>
            <Item n="17">
              <YesNo control={control} name="partOfMultinationalGroup" yes='כן, מצ"ב טופס 1585' />
            </Item>
            <Item n="18">
              <YesNo control={control} name="directorsReceivedOpinion" yes='כן, מצ"ב טופס 1345' />
            </Item>
            <Item n="19">
              <YesNo control={control} name="tookReportablePosition" yes='כן, מצ"ב טופס 1346' />
              {tookReportablePosition === 'yes' && <ReportablePositions control={control} />}
            </Item>
            <Item n="20">
              <YesNo control={control} name="controlsBodyOfPersons" yes='כן, מצ"ב טופס 150' />
              <YesNo control={control} name="holdsRightsInBodyOfPersons" yes='כן, מצ"ב טופס 150' />
            </Item>
            <Item n="21">
              <YesNo control={control} name="appliesAccountingStandards" />
            </Item>
            <Item n="22">
              <YesNo control={control} name="requestsAdvancePayments" yes='כן, מצ"ב טופס 1227' />
            </Item>
            <Item n="23">
              <YesNo control={control} name="hasBuildingIncome" yes='כן, מצ"ב טופס 702' />
            </Item>
            <Item n="24">
              <Flag control={control} name="isTrustBeneficiary" />
            </Item>
            <Item n="25">
              <Flag control={control} name="nonDeductibleSalaryExpenses" />
            </Item>
            <Item n="26">
              <p className="text-sm" lang="he">
                החברה ביצעה בשנת המס:
              </p>
              {qualifyingField('purchased', 'כן, מצ"ב טופס 992')}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {qualifyingField('israeliPurchaseAmount')}
                {qualifyingField('foreignPurchaseAmount')}
              </div>
              {qualifyingField('amortizationClaimed', 'כן, מצ"ב טופס 992')}
              <div className="max-w-xs">{qualifyingField('amortizationAmount')}</div>
            </Item>
          </div>

          <div className="rounded-md border bg-muted/40 p-3">
            <p className="text-sm font-medium">
              {t('Asked by the transmitted file, with no item on the printed form')}
            </p>
            <div className="mt-2 grid grid-cols-1 gap-x-10 gap-y-2 lg:grid-cols-2">
              <Flag control={control} name="noBankAccount" />
              <Flag control={control} name="hasCapitalGainsAppendix" />
            </div>
          </div>
        </fieldset>
        <EditorActions isDirty={form.formState.isDirty} saving={fetching} onCancel={cancel} />
      </form>
    </Form>
  );
}
