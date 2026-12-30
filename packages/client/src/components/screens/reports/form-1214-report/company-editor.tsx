import { useMemo, type ReactElement } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useUpdateReport1214Profile } from '../../../../hooks/use-update-report-1214-profile.js';
import { t } from '../../../../i18n/index.js';
import { Form } from '../../../ui/form.js';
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
  PhoneFields,
  TextField,
  useReportDirtyState,
  useResetAfterSave,
} from './profile-editor-parts.js';
import {
  companyFormSchema,
  companyFormToInput,
  companyToForm,
  preparerFormSchema,
  preparerFormToInput,
  preparerToForm,
  type CompanyOverridesValue,
  type PreparerFormState,
  type PreparerValue,
} from './profile-forms.js';
import { useForm1214Report } from './report-context.js';
import { CodeChip, FormText } from './sections/section-layout.js';

const BANK_ACCOUNT = otherDetailsBlock('bankAccount');

/**
 * Part ב is one form: the company overrides, and the company's bank account, which the profile
 * keeps as a block of its own.
 */
const partBFormSchema = z.intersection(
  companyFormSchema,
  z.object({ bankAccount: otherDetailsTextsSchema }).superRefine((form, ctx) => {
    addOtherDetailsIssues(ctx, BANK_ACCOUNT, form.bankAccount, 'bankAccount');
  }),
);

type PartBFormState = z.infer<typeof partBFormSchema>;

/** The company details the books give, shown where no override is filled in. */
type CompanyBooksValues = {
  [K in keyof CompanyOverridesValue]?: K extends 'phone' | 'fax'
    ? { prefix: string; number: string } | null
    : string | null;
};

const FROM_BOOKS = t('From the books');
const NOT_REPORTED = t('Not reported');

/**
 * Part ב of the form: the company details, in the form's order and wording. An empty field leaves
 * the value the books supply (shown in grey); a filled one replaces it in the report. Saves the
 * `company` block and the `bankAccount` block, each only when its fields were edited.
 */
export function Form1214CompanyEditor({
  company,
  bankAccount,
  books,
}: {
  company: CompanyOverridesValue | null | undefined;
  bankAccount?: object | null;
  /** What the books give for each detail, for the placeholders. */
  books?: CompanyBooksValues | null;
}): ReactElement {
  const { year, refresh } = useForm1214Report();
  const defaults = useMemo<PartBFormState>(
    () => ({
      ...companyToForm(company),
      bankAccount: otherDetailsFormFromBlock(BANK_ACCOUNT, bankAccount).values,
    }),
    [company, bankAccount],
  );
  const form = useForm<PartBFormState>({
    // Field errors show once a field is left (or on Save); Cancel and Save clear them
    mode: 'onTouched',
    resolver: zodResolver(partBFormSchema),
    defaultValues: defaults,
  });
  const { markSaved, cancel } = useResetAfterSave(form, defaults);
  const { updateReport1214Profile, fetching } = useUpdateReport1214Profile();
  // Read while rendering, so the form state tracks them for the submit handler below
  const { isDirty, dirtyFields } = form.formState;
  useReportDirtyState('company', isDirty);

  const onSubmit = async (values: PartBFormState): Promise<void> => {
    const { bankAccount: bankAccountDirty, ...companyDirty } = dirtyFields;
    const bank = otherDetailsTextsToInput('bankAccount', values.bankAccount);
    if (bank === undefined) {
      // The schema ran the same checks: never expected, and nothing is sent
      return;
    }
    const saved = await updateReport1214Profile(
      {
        year,
        // Only the blocks that were edited: one that is sent is replaced whole
        input: {
          ...(hasDirtyField(companyDirty) && { company: companyFormToInput(values) }),
          ...(hasDirtyField(bankAccountDirty) && { bankAccount: bank }),
        },
      },
      t('company details'),
    );
    if (saved) {
      markSaved(values);
      refresh();
    }
  };

  /**
   * The grey text of an empty field: what the books give. "From the books" only until they are
   * loaded; once they are and have nothing, the detail is not reported, and saying otherwise would
   * make clearing an override look safe when it removes the detail from the report.
   */
  const fromBooks = (value: string | null | undefined, whileLoading: string): string =>
    books ? (value ?? NOT_REPORTED) : whileLoading;

  const { control } = form;
  const bankField = (path: string): ReactElement => (
    <BlockField control={control} name="bankAccount" block={BANK_ACCOUNT} path={path} />
  );
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {/* No edits while a save is in flight: they would be lost when the saved block lands */}
        <fieldset disabled={fetching} className="min-w-0 space-y-4">
          <p dir="auto" className="text-sm text-muted-foreground">
            {t(
              'Leave a field empty to use the value from the books, shown in grey. A value you fill in replaces it in the report.',
            )}
          </p>
          <div className="grid grid-cols-1 gap-x-10 gap-y-4 lg:grid-cols-2">
            {/* The form's right-hand box: the company's identity, then its bank account */}
            <div className="space-y-4">
              <TextField
                control={control}
                name="registeredName"
                label={<FormText he="השם הרשום" en={t('Registered name')} />}
                placeholder={fromBooks(books?.registeredName, t('From the books (business name)'))}
              />
              <TextField
                control={control}
                name="withholdingFileNumber"
                label={<FormText he="מספר תיק ניכויים" en={t('Withholding file number')} />}
                placeholder={fromBooks(books?.withholdingFileNumber, FROM_BOOKS)}
                inputMode="numeric"
              />
              <TextField
                control={control}
                name="occupationDescription"
                label={<FormText he="תיאור העיסוק של החברה" en={t('Occupation description')} />}
                placeholder={books?.occupationDescription ?? NOT_REPORTED}
              />
              <div
                role="group"
                aria-labelledby="form-1214-bank-account"
                className="space-y-3 rounded-md border bg-muted/40 p-3"
              >
                <div>
                  <p id="form-1214-bank-account" className="text-sm font-medium">
                    <FormText he="חשבון הבנק של החברה" en={BANK_ACCOUNT.title} />
                  </p>
                  <p dir="auto" className="text-sm text-muted-foreground">
                    {BANK_ACCOUNT.description}
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="flex items-end gap-2">
                    <CodeChip code="277" />
                    <div className="flex-1">{bankField('account')}</div>
                  </div>
                  <div className="flex items-end gap-2">
                    <CodeChip code="278" />
                    <div className="flex-1">{bankField('branch')}</div>
                  </div>
                  {bankField('bank')}
                </div>
              </div>
            </div>
            {/* The form's left-hand box: the addresses, then the email and the phones */}
            <div className="space-y-4">
              <TextField
                control={control}
                name="mailingAddress"
                label={<FormText he="כתובת למשלוח דואר (כולל מיקוד)" en={t('Mailing address')} />}
                placeholder={fromBooks(
                  books?.mailingAddress,
                  t('From the books (business address)'),
                )}
              />
              <TextField
                control={control}
                name="businessAddress"
                label={<FormText he="כתובת העסק" en={t('Business address')} />}
                placeholder={fromBooks(
                  books?.businessAddress,
                  t('From the books (business address)'),
                )}
              />
              <TextField
                control={control}
                name="booksAddress"
                label={
                  <FormText
                    he="כתובת בה מוחזקת מערכת החשבונות"
                    en={t('Where the books are kept')}
                  />
                }
                placeholder={books?.booksAddress ?? NOT_REPORTED}
              />
              <TextField
                control={control}
                name="email"
                label={<FormText he="כתובת דואר אלקטרוני של מורשה חתימה" en={t('Email')} />}
                placeholder={fromBooks(books?.email, FROM_BOOKS)}
                inputMode="email"
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <PhoneFields
                  control={control}
                  name="phone"
                  label={t('Phone')}
                  text={<FormText he="מספר טלפון נייד של מורשה חתימה" en={t('Phone')} />}
                  placeholder={fromBooks(books?.phone?.number, FROM_BOOKS)}
                />
                <PhoneFields
                  control={control}
                  name="fax"
                  label={t('Fax')}
                  text={<FormText he="מספר טלפון/פקס" en={t('Fax')} />}
                  placeholder={books?.fax?.number ?? NOT_REPORTED}
                />
              </div>
            </div>
          </div>
        </fieldset>
        <EditorActions isDirty={form.formState.isDirty} saving={fetching} onCancel={cancel} />
      </form>
    </Form>
  );
}

/**
 * The second half of part ה: the person or office that helped fill in the report. Saves the whole
 * `preparer` block; with every field empty the block is cleared.
 */
export function Form1214PreparerEditor({
  preparer,
}: {
  preparer: PreparerValue | null | undefined;
}): ReactElement {
  const { year, refresh } = useForm1214Report();
  const defaults = useMemo(() => preparerToForm(preparer), [preparer]);
  const form = useForm<PreparerFormState>({
    // Field errors show once a field is left (or on Save); Cancel and Save clear them
    mode: 'onTouched',
    resolver: zodResolver(preparerFormSchema),
    defaultValues: defaults,
  });
  const { markSaved, cancel } = useResetAfterSave(form, defaults);
  const { updateReport1214Profile, fetching } = useUpdateReport1214Profile();
  useReportDirtyState('preparer', form.formState.isDirty);

  const onSubmit = async (values: PreparerFormState): Promise<void> => {
    const saved = await updateReport1214Profile(
      {
        year,
        input: { preparer: preparerFormToInput(values) },
      },
      t('preparer details'),
    );
    if (saved) {
      markSaved(values);
      refresh();
    }
  };

  const { control } = form;
  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        {/* No edits while a save is in flight: they would be lost when the saved block lands */}
        <fieldset disabled={fetching} className="min-w-0 space-y-4">
          <div>
            <h3 className="font-semibold" lang="he">
              פרטי המסייע/ת במילוי הדוח
            </h3>
            <p className="text-sm text-muted-foreground">
              {t(
                'The person or office that helped fill in the report. Leave every field empty when there is none.',
              )}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <TextField
              control={control}
              name="officeName"
              label={<FormText he="שם המשרד המסייע" en={t('Office name')} />}
            />
            <TextField
              control={control}
              name="contactName"
              label={<FormText he="שם איש קשר במשרד" en={t('Contact person')} />}
            />
            <TextField
              control={control}
              name="name"
              label={<FormText he="שם המסייע/ת" en={t('Preparer name')} />}
            />
            <TextField
              control={control}
              name="profession"
              label={<FormText he="מקצוע" en={t('Profession')} />}
            />
            <TextField
              control={control}
              name="licensedDealerNumber"
              label={<FormText he="מספר עוסק מורשה" en={t('Licensed dealer number')} />}
              placeholder={t('Up to 9 digits')}
              inputMode="numeric"
            />
            <TextField
              control={control}
              name="address"
              label={<FormText he="כתובת (כולל מיקוד)" en={t('Address')} />}
            />
            <PhoneFields
              control={control}
              name="phone"
              label={t('Phone')}
              text={<FormText he="מספר טלפון" en={t('Phone')} />}
            />
          </div>
          <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground" lang="he">
            עפ"י סעיף 143 לפקודת מס הכנסה, אני שפרטי מצויינים למעלה, מצהיר/ה בזה כי סייעתי, תמורת
            תשלום, למגיש/ת הדוח בעריכת הדין וחשבון וההצהרה. הנני מודע/ת לאחריות המוטלת עלי בהקשר זה
            עפ"י סעיף 224 לפקודת מס הכנסה.
          </p>
        </fieldset>
        <EditorActions isDirty={form.formState.isDirty} saving={fetching} onCancel={cancel} />
      </form>
    </Form>
  );
}
