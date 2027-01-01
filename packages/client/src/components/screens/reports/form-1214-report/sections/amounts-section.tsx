import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray, type Control } from 'react-hook-form';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { t } from '../../../../../i18n/index.js';
import { cn } from '../../../../../lib/utils.js';
import type {
  AmountsSection_report$data,
  AmountsSection_report$key,
} from '../../../../../relay/__generated__/AmountsSection_report.graphql.js';
import { ROUTES } from '../../../../../router/routes.js';
import { Badge } from '../../../../ui/badge.js';
import { Button } from '../../../../ui/button.js';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../../../ui/form.js';
import { Input } from '../../../../ui/input.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../ui/select.js';
import {
  addAmountDraftIssues,
  amountDiffersFromHint,
  amountDraftsSchema,
  amountFormDrafts,
  buildAmountOverridesInput,
  newOverrideCodeError,
  overrideAmountError,
  reportAmountHints,
  type AmountReferenceSource,
  type ReportAmountHint,
} from '../editors/amount-overrides.js';
import { BlockField } from '../editors/block-field.js';
import { hasDirtyField } from '../editors/form-values.js';
import {
  addOtherDetailsIssues,
  otherDetailsBlock,
  otherDetailsFormFromBlock,
  otherDetailsTextsSchema,
  otherDetailsTextsToInput,
} from '../editors/other-details.js';
import { useProfileBlockForm } from '../editors/use-profile-block-form.js';
import {
  FORM_1214_AMOUNT_PARTS,
  FORM_1214_FOOTNOTES,
  form1214ChoiceText,
  form1214Lines,
  form1214Text,
  isForm1214LineInYear,
  type Form1214Line,
  type Form1214Part,
} from '../form-layout.js';
import { EditorActions, UNSET_OPTION } from '../profile-editor-parts.js';
import { useForm1214Report } from '../report-context.js';
import { CodeChip, formatNumber, PartLetter, Section } from './section-layout.js';

const reportFragment = graphql`
  fragment AmountsSection_report on Report1214 {
    id
    profile {
      id
      amountOverrides {
        code
        amount
      }
      attachments {
        donationReceiptsCount
        withholdingCertificatesCount
      }
      otherTaxableIncome {
        source
        amount
        ratePercent
      }
      capitalGainsSummary {
        totalAppendicesCount
        untransmittedCount
        reasons {
          lossOrNoGain
          overFiveImprovementBalances
          over14Appendices
          other
          otherText
        }
      }
      declarations {
        directorsReceivedOpinion
        tookReportablePosition
        appliesAccountingStandards
      }
    }
    amounts {
      code
      amount
      source
      computedAmount
      defaultAmount
      label
    }
  }
`;

type Props = {
  data: AmountsSection_report$key;
};

type Report = AmountsSection_report$data;

const ATTACHMENTS = otherDetailsBlock('attachments');
const OTHER_TAXABLE_INCOME = otherDetailsBlock('otherTaxableIncome');
const CAPITAL_GAINS_SUMMARY = otherDetailsBlock('capitalGainsSummary');

/**
 * The form state of the second and third pages: a row per line that is filled in by hand (blank =
 * not filled in), then the codes with no line on the form, and the three small blocks the form
 * prints among the lines.
 */
const amountsFormSchema = z
  .object({
    overrides: amountDraftsSchema,
    attachments: otherDetailsTextsSchema,
    otherTaxableIncome: otherDetailsTextsSchema,
    capitalGainsSummary: otherDetailsTextsSchema,
  })
  .superRefine((form, ctx) => {
    addAmountDraftIssues(ctx, 'overrides', form.overrides);
    addOtherDetailsIssues(ctx, ATTACHMENTS, form.attachments, 'attachments');
    addOtherDetailsIssues(ctx, OTHER_TAXABLE_INCOME, form.otherTaxableIncome, 'otherTaxableIncome');
    addOtherDetailsIssues(
      ctx,
      CAPITAL_GAINS_SUMMARY,
      form.capitalGainsSummary,
      'capitalGainsSummary',
    );
  });

type AmountsFormState = z.infer<typeof amountsFormSchema>;

/**
 * Parts ו to יח of the form and the transmitter's box, in the form's order and wording. A line
 * that is filled in is saved as an amount override of its code; an empty one is left to what
 * Accounter computes. Code 165 always follows the R&D investments.
 */
export function Form1214AmountsSection({ data }: Props): ReactElement {
  const { profile, amounts } = useFragment(reportFragment, data);
  // A draft belongs to its year: another year starts a fresh one
  const { year } = useForm1214Report();
  return <AmountsEditor key={year} profile={profile} amounts={amounts} />;
}

const NEW_CODE_ERROR_ID = 'form-1214-new-override-code-error';
const NEW_AMOUNT_ERROR_ID = 'form-1214-new-override-amount-error';

function AmountsEditor({
  profile,
  amounts,
}: {
  profile: Report['profile'];
  amounts: Report['amounts'];
}): ReactElement {
  const { year } = useForm1214Report();
  const lines = useMemo(() => form1214Lines(year), [year]);
  // The lines the report sets by itself are shown, not edited
  const lineCodes = useMemo(
    () => lines.filter(line => !line.derivedFrom).map(line => line.code),
    [lines],
  );
  const codesOnForm = useMemo(() => new Set(lines.map(line => line.code)), [lines]);

  const { amountOverrides, attachments, otherTaxableIncome, capitalGainsSummary } = profile;
  const defaults = useMemo<AmountsFormState>(
    () => ({
      overrides: amountFormDrafts(lineCodes, amountOverrides),
      attachments: otherDetailsFormFromBlock(ATTACHMENTS, attachments).values,
      otherTaxableIncome: otherDetailsFormFromBlock(OTHER_TAXABLE_INCOME, otherTaxableIncome)
        .values,
      capitalGainsSummary: otherDetailsFormFromBlock(CAPITAL_GAINS_SUMMARY, capitalGainsSummary)
        .values,
    }),
    [lineCodes, amountOverrides, attachments, otherTaxableIncome, capitalGainsSummary],
  );
  const { form, saving, onSubmit, cancel } = useProfileBlockForm<AmountsFormState>({
    section: 'amounts',
    blockName: t('amounts'),
    defaults,
    resolver: zodResolver(amountsFormSchema),
    toInput: (values, dirty) => {
      const overrides = buildAmountOverridesInput(values.overrides);
      const blocks = {
        attachments: otherDetailsTextsToInput('attachments', values.attachments),
        otherTaxableIncome: otherDetailsTextsToInput(
          'otherTaxableIncome',
          values.otherTaxableIncome,
        ),
        capitalGainsSummary: otherDetailsTextsToInput(
          'capitalGainsSummary',
          values.capitalGainsSummary,
        ),
      };
      // The schema ran the same checks; `null` (never expected) sends nothing
      if (!overrides.ok || Object.values(blocks).includes(undefined)) {
        return null;
      }
      // Only the blocks that were edited: one that is sent is replaced whole
      return {
        ...(hasDirtyField(dirty.overrides) && { amountOverrides: overrides.value }),
        ...(hasDirtyField(dirty.attachments) && { attachments: blocks.attachments }),
        ...(hasDirtyField(dirty.otherTaxableIncome) && {
          otherTaxableIncome: blocks.otherTaxableIncome,
        }),
        ...(hasDirtyField(dirty.capitalGainsSummary) && {
          capitalGainsSummary: blocks.capitalGainsSummary,
        }),
      };
    },
  });
  const { control } = form;
  const { fields, append, remove } = useFieldArray({ control, name: 'overrides' });
  const { isDirty } = form.formState;

  // The codes do not change once a row exists, so the field array's snapshot is enough for them
  const indexByCode = new Map(fields.map((field, index) => [field.code, index]));
  const hints = useMemo(() => reportAmountHints(amounts), [amounts]);
  const extraRows = fields
    .map((field, index) => ({ code: field.code, index }))
    // A code with a line on the form shows there, also one the report sets by itself
    .filter(row => !codesOnForm.has(row.code));

  // The pending new code is deliberately outside the form: it is not part of the block until
  // "Add" checks it and appends it, and it must not make the block dirty or be validated on Save
  const [newCode, setNewCode] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [addErrors, setAddErrors] = useState<{ code?: string; amount?: string }>({});
  const addButton = useRef<HTMLButtonElement>(null);

  // The removed row's button disappears: move the focus to "Add code"
  const removeExtra = (index: number): void => {
    remove(index);
    addButton.current?.focus();
  };

  // The new-code inputs are checked when "Add" is pressed, not while typing
  const onAdd = (): void => {
    const errors = {
      code: newOverrideCodeError(newCode, fields, codesOnForm) ?? undefined,
      amount: overrideAmountError(newAmount) ?? undefined,
    };
    setAddErrors(errors);
    if (errors.code || errors.amount) {
      return;
    }
    // `append` focuses the new row's amount input
    append({ code: newCode.trim(), amount: newAmount });
    setNewCode('');
    setNewAmount('');
  };

  // Enter adds the pending code instead of submitting the whole form
  const addOnEnter = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onAdd();
    }
  };

  const derivedValues: Record<NonNullable<Form1214Line['derivedFrom']>, string | null> = {
    rdInvestments: null,
    capitalGains: null,
    opinionAndPosition: opinionAndPositionCode(profile.declarations),
    accountingStandards: profile.declarations?.appliesAccountingStandards ? '1' : null,
  };

  return (
    <Form {...form}>
      <form id="amounts" onSubmit={onSubmit} className="scroll-mt-4" aria-label={t('Amounts')}>
        <fieldset disabled={saving} className="min-w-0 space-y-4">
          <p dir="auto" className="text-sm text-muted-foreground">
            {t(
              'Parts ו to יח follow the printed form. A line you fill in is reported as you wrote it, 0 included; an empty line is left to what Accounter computes or to the default of its code, or out of the report. The number beside each line is its code in the transmitted file.',
            )}
          </p>
          <div className="gap-4 xl:columns-2">
            {FORM_1214_AMOUNT_PARTS.map(part => (
              <PartCard key={part.id} part={part} year={year}>
                {part.groups.map((group, groupIndex) => {
                  const groupLines = group.lines.filter(line => isForm1214LineInYear(line, year));
                  if (groupLines.length === 0) {
                    return null;
                  }
                  return (
                    <LineGroup
                      key={group.title ?? groupIndex}
                      title={group.title && form1214Text(group.title, year)}
                      source={
                        groupLines.some(({ fromForm1344 }) => fromForm1344) && (
                          <Form1344Source year={year} />
                        )
                      }
                    >
                      {groupLines.map(line => {
                        const index = indexByCode.get(line.code);
                        if (line.derivedFrom) {
                          return (
                            <DerivedLine
                              key={line.code}
                              line={line}
                              year={year}
                              control={control}
                              overrideIndex={index}
                              hint={hints.get(line.code)}
                              value={derivedValues[line.derivedFrom]}
                              onRemoveOverride={
                                index === undefined ? undefined : () => removeExtra(index)
                              }
                            />
                          );
                        }
                        return index === undefined ? null : (
                          <LineRow
                            key={line.code}
                            line={line}
                            year={year}
                            control={control}
                            index={index}
                            hint={hints.get(line.code)}
                          />
                        );
                      })}
                    </LineGroup>
                  );
                })}
                {part.extra === 'otherTaxableIncome' && <OtherTaxableIncome control={control} />}
                {part.extra === 'capitalGainsSummary' && <CapitalGainsSummary control={control} />}
              </PartCard>
            ))}
          </div>

          <Section id="form-notes" title="הערות">
            <ol className="space-y-1.5 text-sm text-muted-foreground" lang="he">
              {FORM_1214_FOOTNOTES.map(note => (
                <li key={note.number} className="flex gap-2">
                  <span className="shrink-0 font-semibold text-foreground">{note.number}.</span>
                  <span>{note.text}</span>
                </li>
              ))}
            </ol>
          </Section>

          <Section
            id="extra-codes"
            title="שדות נוספים שאינם בדוח"
            description={t(
              'Codes of the transmitted file that have no line on the printed form. Add one by its 3-digit code.',
            )}
          >
            <div className="space-y-3">
              {extraRows.map(row => (
                <FormField
                  key={row.code}
                  control={control}
                  name={`overrides.${row.index}.amount`}
                  render={({ field }): ReactElement => (
                    <FormItem className="flex flex-wrap items-start gap-x-3 gap-y-1">
                      <FormLabel className="flex h-9 items-center gap-2 font-normal">
                        <CodeChip code={row.code} />
                        <span className="sr-only">{t('Code {code}', { code: row.code })}</span>
                      </FormLabel>
                      <div className="w-44">
                        <FormControl>
                          <Input {...field} dir="ltr" inputMode="decimal" className="text-end" />
                        </FormControl>
                        <FormMessage className="mt-1 text-xs" />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('Remove code {code}', { code: row.code })}
                        onClick={() => removeExtra(row.index)}
                      >
                        <Trash2 />
                      </Button>
                    </FormItem>
                  )}
                />
              ))}
              <div className="flex flex-wrap items-start gap-2">
                <div>
                  <Input
                    dir="ltr"
                    inputMode="numeric"
                    className="w-24 font-mono"
                    placeholder={t('Code')}
                    aria-label={t('New code')}
                    aria-invalid={addErrors.code ? true : undefined}
                    aria-describedby={addErrors.code ? NEW_CODE_ERROR_ID : undefined}
                    value={newCode}
                    onChange={event => {
                      setNewCode(event.target.value);
                      setAddErrors(errors => ({ ...errors, code: undefined }));
                    }}
                    onKeyDown={addOnEnter}
                  />
                  {addErrors.code && <AddError id={NEW_CODE_ERROR_ID} message={addErrors.code} />}
                </div>
                <div>
                  <Input
                    dir="ltr"
                    inputMode="decimal"
                    className="w-44 text-end"
                    placeholder={t('Amount')}
                    aria-label={t('Amount of the new code')}
                    aria-invalid={addErrors.amount ? true : undefined}
                    aria-describedby={addErrors.amount ? NEW_AMOUNT_ERROR_ID : undefined}
                    value={newAmount}
                    onChange={event => {
                      setNewAmount(event.target.value);
                      setAddErrors(errors => ({ ...errors, amount: undefined }));
                    }}
                    onKeyDown={addOnEnter}
                  />
                  {addErrors.amount && (
                    <AddError id={NEW_AMOUNT_ERROR_ID} message={addErrors.amount} />
                  )}
                </div>
                <Button ref={addButton} type="button" variant="outline" size="sm" onClick={onAdd}>
                  <Plus /> {t('Add code')}
                </Button>
              </div>
            </div>
          </Section>
        </fieldset>
        {/* The form is long: its Save stays in view while it is scrolled */}
        <div className="sticky bottom-0 z-10 mt-4 rounded-xl border bg-card/95 p-3 shadow-sm backdrop-blur">
          <EditorActions isDirty={isDirty} saving={saving} onCancel={cancel} />
        </div>
      </form>
    </Form>
  );
}

/** Code 273 from the answers of items 18 and 19; `null` while neither is answered. */
function opinionAndPositionCode(declarations: Report['profile']['declarations']): string | null {
  const opinion = declarations?.directorsReceivedOpinion;
  const position = declarations?.tookReportablePosition;
  if (opinion == null && position == null) {
    return null;
  }
  if (opinion && position) {
    return '3';
  }
  if (opinion) {
    return '1';
  }
  return position ? '2' : '9';
}

function PartCard({
  part,
  year,
  children,
}: {
  part: Form1214Part;
  year: number;
  children: ReactNode;
}): ReactElement {
  return (
    <section
      id={part.id}
      aria-labelledby={`${part.id}-title`}
      className="mb-4 scroll-mt-4 break-inside-avoid rounded-xl border border-hc-line bg-card text-card-foreground shadow-hc-card"
    >
      <h2
        id={`${part.id}-title`}
        className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-3 text-base leading-tight font-semibold"
      >
        {part.letter && <PartLetter letter={part.letter} />}
        <span>{form1214Text(part.title, year)}</span>
        {part.subtitle && (
          <span className="text-sm font-normal text-muted-foreground">{part.subtitle}</span>
        )}
      </h2>
      <div className="divide-y px-4">{children}</div>
    </section>
  );
}

/** The lines the form prints under one side heading. */
function LineGroup({
  title,
  source,
  children,
}: {
  title?: string;
  /** Where the group's lines are filled from, when it is another form */
  source?: ReactNode;
  children: ReactNode;
}): ReactElement {
  if (!title) {
    return <div className="divide-y">{children}</div>;
  }
  return (
    <div role="group" aria-label={title} className="py-2">
      <p className="pt-1 text-sm font-semibold">{title}</p>
      {source}
      <div className="divide-y ps-3">{children}</div>
    </div>
  );
}

const LINE_GRID = 'grid grid-cols-[2.5rem_minmax(0,1fr)_11rem] items-center gap-x-3 gap-y-1 py-2';

function LineLabel({ line, year }: { line: Form1214Line; year: number }): ReactElement {
  return (
    <span className="min-w-0 text-sm leading-snug" lang="he">
      {form1214Text(line.label, year)}
      {line.footnotes && (
        <sup className="ms-1 text-xs text-muted-foreground">({line.footnotes.join('+')})</sup>
      )}
      {line.note && <span className="block text-xs text-muted-foreground">{line.note}</span>}
    </span>
  );
}

/** What the report uses for a line that is not filled in, as the input's placeholder. */
function hintText(line: Form1214Line, hint: ReportAmountHint | undefined): string | undefined {
  if (!hint) {
    return undefined;
  }
  return line.kind === 'choice'
    ? form1214ChoiceText(line, String(hint.amount))
    : formatNumber(hint.amount);
}

function LineRow({
  line,
  year,
  control,
  index,
  hint,
}: {
  line: Form1214Line;
  year: number;
  control: Control<AmountsFormState>;
  index: number;
  hint: ReportAmountHint | undefined;
}): ReactElement {
  const placeholder = hintText(line, hint);
  return (
    <FormField
      control={control}
      name={`overrides.${index}.amount`}
      render={({ field }): ReactElement => (
        <FormItem className={LINE_GRID}>
          <CodeChip code={line.code} />
          <div className="min-w-0 space-y-1">
            <FormLabel className="font-normal">
              <LineLabel line={line} year={year} />
            </FormLabel>
            {line.attachmentsCount && (
              <BlockField
                control={control}
                name="attachments"
                block={ATTACHMENTS}
                path={line.attachmentsCount}
                label={
                  <span className="text-xs text-muted-foreground">מספר האישורים המצורפים</span>
                }
                className="flex w-fit flex-row-reverse items-center justify-end gap-2 [&_input]:h-7 [&_input]:w-16"
              />
            )}
          </div>
          {line.kind === 'choice' ? (
            <Select
              dir="rtl"
              value={field.value || UNSET_OPTION}
              onValueChange={value => field.onChange(value === UNSET_OPTION ? '' : value)}
            >
              <FormControl>
                <SelectTrigger ref={field.ref} className="w-full [&>span]:truncate">
                  <SelectValue />
                </SelectTrigger>
              </FormControl>
              <SelectContent>
                <SelectItem value={UNSET_OPTION}>
                  <span className="text-muted-foreground">{placeholder ?? t('Not filled in')}</span>
                </SelectItem>
                {choicesWithStored(line, field.value).map(choice => (
                  <SelectItem key={choice.value} value={choice.value}>
                    {form1214ChoiceText(line, choice.value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <FormControl>
              <Input
                {...field}
                dir="ltr"
                inputMode={line.kind === 'count' ? 'numeric' : 'decimal'}
                className="text-end"
                placeholder={placeholder}
              />
            </FormControl>
          )}
          {hint && (
            <p
              className={cn(
                'col-span-full text-end text-xs text-muted-foreground',
                // what is filled in replaces a different amount of the report
                amountDiffersFromHint(field.value, hint) && 'text-amber-700 dark:text-amber-400',
              )}
            >
              {field.value === ''
                ? hintSource(line, hint)
                : // filled in, also with the same amount: the line no longer follows the report
                  t('Filled in here, in place of {amount} ({source})', {
                    amount: placeholder ?? '',
                    source: hintSource(line, hint),
                  })}
            </p>
          )}
          <FormMessage className="col-span-full text-end text-xs" />
        </FormItem>
      )}
    />
  );
}

/** Where the amount of a line that is not filled in comes from. */
const HINT_SOURCES: Record<AmountReferenceSource, string> = {
  COMPUTED: t('Computed by Accounter'),
  REGIME: t("Filled in from the business's tax incentive regimes"),
  DEFAULT: t("The code's default"),
};

function hintSource(line: Form1214Line, hint: ReportAmountHint): string {
  return hint.source === 'COMPUTED' && line.fromForm1344
    ? t('From form 1344')
    : HINT_SOURCES[hint.source];
}

/** Says that the losses carried forward come from form 1344, and links to it */
function Form1344Source({ year }: { year: number }): ReactElement {
  return (
    <p className="text-xs text-muted-foreground" dir="auto" data-testid="form-1344-source">
      {t('Losses entered on form 1344 fill these lines, except 299, unless you fill them in here.')}{' '}
      <Link to={ROUTES.REPORTS.FORM_1344(year)} className="underline">
        {t('Open form 1344')}
      </Link>
    </p>
  );
}

/** The form's values of a line, plus a stored value the form does not list (kept selectable). */
function choicesWithStored(line: Form1214Line, stored: string) {
  const choices = line.choices ?? [];
  return stored === '' || choices.some(choice => choice.value === stored)
    ? choices
    : [...choices, { value: stored, label: stored }];
}

const DERIVED_SOURCES: Record<NonNullable<Form1214Line['derivedFrom']>, string> = {
  rdInvestments: t('From the R&D investments'),
  capitalGains: t('Counted from the capital-gains appendices'),
  opinionAndPosition: t('Follows items 18 and 19 of part א'),
  accountingStandards: t('Follows item 21 of part א'),
};

/** A line the report sets by itself: shown with where it comes from, never edited. */
function DerivedLine({
  line,
  year,
  control,
  overrideIndex,
  hint,
  value,
  onRemoveOverride,
}: {
  line: Form1214Line;
  year: number;
  control: Control<AmountsFormState>;
  /** The row of an override stored through the API (code 165 only), which can only be removed. */
  overrideIndex: number | undefined;
  hint: ReportAmountHint | undefined;
  /** The value the answers of part א give the code, when the page can tell. */
  value: string | null;
  onRemoveOverride?: () => void;
}): ReactElement {
  const shown =
    value == null
      ? hint
        ? formatNumber(hint.amount)
        : null
      : line.kind === 'choice'
        ? form1214ChoiceText(line, value)
        : value;
  return (
    <div className={LINE_GRID}>
      <CodeChip code={line.code} />
      <LineLabel line={line} year={year} />
      <div className="text-end text-sm">
        {overrideIndex === undefined ? (
          <span dir="auto" className="font-medium">
            {shown ?? '-'}
          </span>
        ) : (
          <FormField
            control={control}
            name={`overrides.${overrideIndex}.amount`}
            render={({ field }): ReactElement => (
              <span className="inline-flex items-center gap-1">
                <span
                  title={t('Remove it to let code {code} follow the R&D investments', {
                    code: line.code,
                  })}
                >
                  {field.value}
                </span>
                <Badge variant="outline">{t('Override')}</Badge>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('Remove the override of code {code}', { code: line.code })}
                  onClick={onRemoveOverride}
                >
                  <Trash2 />
                </Button>
              </span>
            )}
          />
        )}
      </div>
      <p className="col-span-full text-end text-xs text-muted-foreground">
        {line.derivedFrom === 'rdInvestments' ? (
          <a href="#rd-investments" className="underline underline-offset-2">
            {DERIVED_SOURCES.rdInvestments}
          </a>
        ) : (
          line.derivedFrom && DERIVED_SOURCES[line.derivedFrom]
        )}
      </p>
    </div>
  );
}

/** The last line of part ו: its source, amount and rate have fields of their own in the file. */
function OtherTaxableIncome({ control }: { control: Control<AmountsFormState> }): ReactElement {
  return (
    <div role="group" aria-labelledby="form-1214-other-taxable-income" className="space-y-2 py-3">
      <p id="form-1214-other-taxable-income" className="text-sm leading-snug" lang="he">
        הכנסה חייבת אחרת בארץ ובחו"ל שאינה כלולה בסעיף אחר בדוח
        <span className="block text-xs text-muted-foreground">
          (לרבות הכנסה אחרת ממפעל מאושר/מוטב/מועדף ודיבידנד בשיעור של 4%)
        </span>
      </p>
      <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        {OTHER_TAXABLE_INCOME.fields.map(field => (
          <BlockField
            key={field.path}
            control={control}
            name="otherTaxableIncome"
            block={OTHER_TAXABLE_INCOME}
            path={field.path}
          />
        ))}
      </div>
    </div>
  );
}

/** Part ז: the appendices that were not transmitted, and why. The file asks; the form does not. */
function CapitalGainsSummary({ control }: { control: Control<AmountsFormState> }): ReactElement {
  const field = (path: string, className?: string): ReactElement => (
    <BlockField
      control={control}
      name="capitalGainsSummary"
      block={CAPITAL_GAINS_SUMMARY}
      path={path}
      className={className}
    />
  );
  return (
    <div role="group" aria-labelledby="form-1214-capital-gains-summary" className="space-y-3 py-3">
      <div>
        <p id="form-1214-capital-gains-summary" className="text-sm font-semibold" lang="he">
          נספחי רווח הון
        </p>
        <p dir="auto" className="text-xs text-muted-foreground">
          {t(
            'Not on the printed form: the transmitted file asks how many capital-gains appendices there are, how many were not transmitted, and why.',
          )}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field('totalAppendicesCount')}
        {field('untransmittedCount')}
      </div>
      <div className="space-y-2">
        <p className="text-sm" lang="he">
          הסיבה שבגללה לא שודרו נספחים:
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {field('reasons.lossOrNoGain')}
          {field('reasons.overFiveImprovementBalances')}
          {field('reasons.over14Appendices')}
          {field('reasons.other')}
        </div>
        {field('reasons.otherText')}
      </div>
    </div>
  );
}

function AddError({ id, message }: { id: string; message: string }): ReactElement {
  return (
    <p id={id} className="mt-1 text-xs text-red-500 ">
      {message}
    </p>
  );
}
