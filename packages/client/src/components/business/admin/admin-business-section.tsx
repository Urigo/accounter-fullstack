'use client';

import type React from 'react';
import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import { LinkIcon, Plus, Save, Shield, X } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { graphql, useFragment } from 'react-relay';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.js';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form.js';
import { Input } from '@/components/ui/input.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import {
  AccountingMethod,
  AccountingSystem,
  BusinessType,
  ReportingMethod,
} from '@/gql/schema-types.js';
import type { UpdateAdminBusinessInput } from '@/gql/schema-types.js';
import {
  dirtyFieldMarker,
  formatTimelessDateString,
  relevantDataPicker,
  type MakeBoolean,
  type TimelessDateString,
} from '@/helpers/index.js';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard.js';
import { useUpdateAdminBusiness } from '@/hooks/use-update-admin-business.js';
import { t } from '../../../i18n/index.js';
import type {
  AdminBusinessSection_business$data,
  AdminBusinessSection_business$key,
} from '../../../relay/__generated__/AdminBusinessSection_business.graphql.js';
import {
  ACCOUNTING_METHOD_OPTIONS,
  ACCOUNTING_SYSTEM_OPTIONS,
  BUSINESS_TYPE_OPTIONS,
  choiceOptionLabel,
  REPORTING_METHOD_OPTIONS,
} from '../../screens/reports/shaam-6111-report/header-labels.js';
import { Label } from '../../ui/label';
import { Separator } from '../../ui/separator';

const businessFragment = graphql`
  fragment AdminBusinessSection_business on Business {
    __typename
    id
    ... on LtdFinancialEntity {
      adminInfo {
        id
        registrationDate
        withholdingTaxAnnualIds {
          id
          year
        }
        withholdingTaxCompanyId
        socialSecurityEmployerIds {
          id
          year
        }
        socialSecurityDeductionsId
        taxAdvancesAnnualIds {
          id
          year
        }
        taxAdvancesRates {
          date
          rate
        }
        taxAssessingOffice
        taxRepresentativeName
        taxRepresentativeLicense
        industryCode
        businessType
        reportingMethod
        accountingMethod
        accountingSystem
      }
    }
  }
`;

const annualIdSchema = z.object({
  year: z.number().min(2000).max(2100),
  id: z.string().min(1, { message: t('ID is required') }),
});

const adminBusinessFormSchema = z.object({
  registrationDate: z.string().min(1, {
    message: t('Business Registration Start Date is required'),
  }),
  withholdingTaxAnnualIds: z.array(annualIdSchema),
  withholdingTaxCompanyId: z
    .string()
    .min(1, { message: t('Withholding Tax Company ID is required') }),
  socialSecurityEmployerIds: z.array(annualIdSchema),
  socialSecurityDeductionsId: z
    .string()
    .min(1, { message: t('Social Security Deductions ID is required') }),
  taxAdvancesAnnualIds: z.array(annualIdSchema),
  taxAdvancesRates: z.array(
    z.object({
      date: z.iso.date(),
      rate: z
        .number()
        .min(0, { message: t('Rate must be at least 0') })
        .max(100, { message: t('Rate must be at most 100') }),
    }),
  ),
  taxAssessingOffice: z.string().trim().optional(),
  taxRepresentativeName: z.string().trim().optional(),
  taxRepresentativeLicense: z.string().trim().optional(),
  // SHAAM 6111 header facts of the business; '' is not set
  industryCode: z
    .string()
    .trim()
    .regex(/^(\d{4})?$/, { message: t('Industry code must be 4 digits') })
    .optional(),
  businessType: z.union([z.enum(BusinessType), z.literal('')]).optional(),
  reportingMethod: z.union([z.enum(ReportingMethod), z.literal('')]).optional(),
  accountingMethod: z.union([z.enum(AccountingMethod), z.literal('')]).optional(),
  accountingSystem: z.union([z.enum(AccountingSystem), z.literal('')]).optional(),
});

/**
 * Values the selects do not offer: the SHAAM file specification accepts business types 1 to 4
 * only, so "שילוב" (99) is listed only for a business that already has it.
 */
const SHAAM6111_UNOFFERED_VALUES: ReadonlySet<string> = new Set([BusinessType.Combination]);

/**
 * The SHAAM 6111 header facts set on the business, each with the answers form 6111 offers: their
 * number in the file and the form's Hebrew text
 */
const SHAAM6111_ENUM_FIELDS = [
  {
    name: 'businessType',
    label: 'סוג העסק המדווח / Business type',
    options: BUSINESS_TYPE_OPTIONS,
  },
  {
    name: 'reportingMethod',
    label: 'שיטת דיווח / Reporting method (accrual if not set)',
    options: REPORTING_METHOD_OPTIONS,
  },
  {
    name: 'accountingMethod',
    label: 'שיטת חשבונאות / Accounting method (double-entry if not set)',
    options: ACCOUNTING_METHOD_OPTIONS,
  },
  {
    name: 'accountingSystem',
    label: 'הנהלת חשבונות של העסק המדווח / Accounting system (computerized if not set)',
    options: ACCOUNTING_SYSTEM_OPTIONS,
  },
] as const;

const INTEGRATION_LINKS = {
  WITHHOLDING_TAX: 'https://secapp.taxes.gov.il/NikPay/StartPage.aspx#/Home',
  TAX_ADVANCES: 'https://secapp.taxes.gov.il/gmftashmh/main/entrance',
  SOCIAL_SECURITY: 'https://b2b.btl.gov.il/BTL.ILG.Payments/ChovDochMaasikInfo.aspx',
  VAT: 'https://secapp.taxes.gov.il/emdvhmfrt/wLogOnMenu.aspx',
};

const TAX_REPRESENTATION_FIELDS = [
  {
    name: 'taxAssessingOffice',
    label: 'משרד פקיד השומה / Tax assessing office',
    placeholder: 'פקיד שומה תל אביב 3',
  },
  {
    name: 'taxRepresentativeName',
    label: 'שם המייצג / Representative name',
    placeholder: 'רו"ח ישראל ישראלי',
  },
  {
    name: 'taxRepresentativeLicense',
    label: 'מ.ר. / CPA license no.',
    placeholder: '123456',
  },
] as const;

const LinkedSectionHeader = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <h3 className="flex flex-row gap-2 text-sm font-semibold text-foreground md:col-span-2">
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={event => event.stopPropagation()}
      className="inline-flex items-center font-semibold"
    >
      <LinkIcon size={12} />
    </a>
    <span>{children}</span>
  </h3>
);

type AdminBusinessFormValues = z.infer<typeof adminBusinessFormSchema>;

function BusinessAdminSectionFragmentToFormValues(
  admin?: AdminBusinessSection_business$data,
): Partial<AdminBusinessFormValues> {
  if (!admin || admin.__typename !== 'LtdFinancialEntity' || !admin.adminInfo) {
    return {};
  }

  return {
    registrationDate: admin.adminInfo.registrationDate,
    withholdingTaxAnnualIds: [...admin.adminInfo.withholdingTaxAnnualIds].sort(
      (a, b) => b.year - a.year,
    ),
    withholdingTaxCompanyId: admin.adminInfo.withholdingTaxCompanyId ?? undefined,
    socialSecurityEmployerIds: [...admin.adminInfo.socialSecurityEmployerIds].sort(
      (a, b) => b.year - a.year,
    ),
    socialSecurityDeductionsId: admin.adminInfo.socialSecurityDeductionsId ?? undefined,
    taxAdvancesAnnualIds: [...admin.adminInfo.taxAdvancesAnnualIds].sort((a, b) => b.year - a.year),
    taxAdvancesRates: admin.adminInfo.taxAdvancesRates?.map(rate => ({
      date: rate.date,
      rate: rate.rate * 100,
    })),
    taxAssessingOffice: admin.adminInfo.taxAssessingOffice ?? '',
    taxRepresentativeName: admin.adminInfo.taxRepresentativeName ?? '',
    taxRepresentativeLicense: admin.adminInfo.taxRepresentativeLicense ?? '',
    industryCode: admin.adminInfo.industryCode ?? '',
    businessType: admin.adminInfo.businessType ?? '',
    reportingMethod: admin.adminInfo.reportingMethod ?? '',
    accountingMethod: admin.adminInfo.accountingMethod ?? '',
    accountingSystem: admin.adminInfo.accountingSystem ?? '',
  };
}

function convertFormDataToUpdateAdminBusinessInput(
  formData: Partial<AdminBusinessFormValues>,
): UpdateAdminBusinessInput {
  return {
    registrationDate: formData.registrationDate
      ? formatTimelessDateString(new Date(formData.registrationDate))
      : undefined,
    withholdingTaxAnnualIds: formData.withholdingTaxAnnualIds,
    withholdingTaxCompanyId: formData.withholdingTaxCompanyId,
    socialSecurityEmployerIds: formData.socialSecurityEmployerIds,
    taxAdvancesRates: formData.taxAdvancesRates?.map(rate => ({
      date: rate.date,
      rate: rate.rate / 100,
    })) as { date: TimelessDateString; rate: number }[] | undefined,
    taxAdvancesAnnualIds: formData.taxAdvancesAnnualIds,
    // An empty string clears the stored value on the server
    taxAssessingOffice: formData.taxAssessingOffice,
    taxRepresentativeName: formData.taxRepresentativeName,
    taxRepresentativeLicense: formData.taxRepresentativeLicense,
    industryCode: formData.industryCode,
    // an enum can't be '': null clears it
    businessType: formData.businessType === '' ? null : formData.businessType,
    reportingMethod: formData.reportingMethod === '' ? null : formData.reportingMethod,
    accountingMethod: formData.accountingMethod === '' ? null : formData.accountingMethod,
    accountingSystem: formData.accountingSystem === '' ? null : formData.accountingSystem,
  };
}

interface Props {
  business: AdminBusinessSection_business$key;
  refetchBusiness?: () => Promise<void>;
}

export function AdminBusinessSection({
  business: businessKey,
  refetchBusiness,
}: Props): React.ReactElement {
  const admin = useFragment(businessFragment, businessKey);
  const [defaultFormValues, setDefaultFormValues] = useState(
    BusinessAdminSectionFragmentToFormValues(admin),
  );

  const { updateAdminBusiness, fetching: isUpdating } = useUpdateAdminBusiness();

  const form = useForm<AdminBusinessFormValues>({
    resolver: zodResolver(adminBusinessFormSchema),
    defaultValues: defaultFormValues,
  });
  useUnsavedChangesGuard(
    Object.keys(form.formState.dirtyFields).length > 0,
    t('You have unsaved changes in the admin settings. Discard them and leave?'),
  );

  const onSubmit = async (data: AdminBusinessFormValues) => {
    if (!admin) {
      return;
    }

    const dataToUpdate = relevantDataPicker(
      data,
      form.formState.dirtyFields as MakeBoolean<typeof data>,
    );

    if (!dataToUpdate) return;

    const updateBusinessInput = convertFormDataToUpdateAdminBusinessInput(dataToUpdate);

    await updateAdminBusiness({
      adminBusinessId: admin.id,
      fields: updateBusinessInput,
    });

    refetchBusiness?.();
  };

  useEffect(() => {
    if (admin) {
      const formValues = BusinessAdminSectionFragmentToFormValues(admin);
      setDefaultFormValues(formValues);
      form.reset(formValues);
    }
  }, [admin, form]);

  // Make taxAdvancesAnnualIds a controlled field array using RHF's useFieldArray
  const {
    fields: taxAdvancesFields,
    append: appendTaxAdvances,
    remove: removeTaxAdvances,
  } = useFieldArray({ control: form.control, name: 'taxAdvancesAnnualIds' as const });

  // Make withholdingTaxAnnualIds a controlled field array using RHF's useFieldArray
  const {
    fields: withholdingTaxFields,
    append: appendWithholdingTax,
    remove: removeWithholdingTax,
  } = useFieldArray({ control: form.control, name: 'withholdingTaxAnnualIds' as const });

  // Make socialSecurityEmployerIds a controlled field array using RHF's useFieldArray
  const {
    fields: socialSecurityFields,
    append: appendSocialSecurity,
    remove: removeSocialSecurity,
  } = useFieldArray({ control: form.control, name: 'socialSecurityEmployerIds' as const });

  const annualIdActions = {
    withholdingTaxAnnualIds: { append: appendWithholdingTax, remove: removeWithholdingTax },
    taxAdvancesAnnualIds: { append: appendTaxAdvances, remove: removeTaxAdvances },
    socialSecurityEmployerIds: { append: appendSocialSecurity, remove: removeSocialSecurity },
  };

  type AnnualIdField = keyof typeof annualIdActions;

  const addAnnualId = (field: AnnualIdField) => {
    annualIdActions[field].append({ year: new Date().getFullYear(), id: '' });
  };

  const removeAnnualId = (field: AnnualIdField, index: number): void => {
    annualIdActions[field].remove(index);
  };

  // Make taxAdvancesRates a controlled field array using RHF's useFieldArray
  const {
    fields: taxAdvancesRateFields,
    append: appendTaxAdvancesRate,
    remove: removeTaxAdvancesRate,
  } = useFieldArray({ control: form.control, name: 'taxAdvancesRates' as const });

  const addRate = () => {
    appendTaxAdvancesRate({ date: format(new Date(), 'yyyy-MM-dd'), rate: 0 });
  };

  const removeRate = (index: number): void => {
    removeTaxAdvancesRate(index);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-hc-accent-fg" />
          <CardTitle>{t('Admin Business Configuration')}</CardTitle>
        </div>
        <CardDescription>
          {t('Tax and registration information for the business operating this application')}
        </CardDescription>
      </CardHeader>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <CardContent>
            <div className="grid gap-6 md:grid-cols-2">
              <LinkedSectionHeader href={INTEGRATION_LINKS.VAT}>{t('VAT')}</LinkedSectionHeader>

              <Separator className="md:col-span-2" />

              <LinkedSectionHeader href={INTEGRATION_LINKS.TAX_ADVANCES}>
                {t('Tax Advances')}
              </LinkedSectionHeader>

              <Separator className="md:col-span-2" />

              <LinkedSectionHeader href={INTEGRATION_LINKS.WITHHOLDING_TAX}>
                {t('Withholding Tax')}
              </LinkedSectionHeader>

              <FormField
                control={form.control}
                name="withholdingTaxCompanyId"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>{t('Company Tax ID')}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder={t('Enter company ID')}
                        {...field}
                        className={dirtyFieldMarker(fieldState)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <Label>{t('Annual IDs')}</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => addAnnualId('withholdingTaxAnnualIds')}
                  >
                    <Plus className="size-4" />
                  </Button>
                </div>
                <div className="space-y-3">
                  {withholdingTaxFields.map((field, index) => (
                    <div key={field.id} className="flex gap-2 items-start">
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <Input
                          placeholder={t('Year')}
                          type="number"
                          {...form.register(`withholdingTaxAnnualIds.${index}.year`, {
                            valueAsNumber: true,
                          })}
                        />
                        <Input
                          placeholder={t('ID')}
                          {...form.register(`withholdingTaxAnnualIds.${index}.id`)}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeAnnualId('withholdingTaxAnnualIds', index)}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              <Separator className="md:col-span-2" />

              <LinkedSectionHeader href={INTEGRATION_LINKS.TAX_ADVANCES}>
                {t('Tax Advances')}
              </LinkedSectionHeader>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <Label>{t('Annual IDs')}</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => addAnnualId('taxAdvancesAnnualIds')}
                  >
                    <Plus className="size-4" />
                  </Button>
                </div>
                <div className="space-y-3">
                  {taxAdvancesFields.map((field, index) => (
                    <div key={field.id} className="flex gap-2 items-start">
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <Input
                          placeholder={t('Year')}
                          type="number"
                          {...form.register(`taxAdvancesAnnualIds.${index}.year`, {
                            valueAsNumber: true,
                          })}
                        />
                        <Input
                          placeholder={t('ID')}
                          {...form.register(`taxAdvancesAnnualIds.${index}.id`)}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeAnnualId('taxAdvancesAnnualIds', index)}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <Label>{t('Rates (%)')}</Label>
                  <Button type="button" variant="outline" size="sm" onClick={addRate}>
                    <Plus className="size-4" />
                  </Button>
                </div>
                <div className="space-y-3">
                  {taxAdvancesRateFields.map((field, index) => (
                    <div key={field.id} className="flex gap-2 items-start">
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <Input
                          placeholder={t('Date')}
                          type="date"
                          {...form.register(`taxAdvancesRates.${index}.date`)}
                        />
                        <Input
                          placeholder={t('Rate')}
                          {...form.register(`taxAdvancesRates.${index}.rate`, {
                            valueAsNumber: true,
                          })}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeRate(index)}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              <Separator className="md:col-span-2" />

              <LinkedSectionHeader href={INTEGRATION_LINKS.SOCIAL_SECURITY}>
                {t('Social Security')}
              </LinkedSectionHeader>

              <FormField
                control={form.control}
                name="socialSecurityDeductionsId"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>{t('Deductions ID')}</FormLabel>
                    <FormControl>
                      <Input
                        placeholder={t('Enter deductions ID')}
                        {...field}
                        className={dirtyFieldMarker(fieldState)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <Label>{t('Annual Employer IDs')}</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => addAnnualId('socialSecurityEmployerIds')}
                  >
                    <Plus className="size-4" />
                  </Button>
                </div>
                <div className="space-y-3">
                  {socialSecurityFields.map((field, index) => (
                    <div key={field.id} className="flex gap-2 items-start">
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <Input
                          placeholder={t('Year')}
                          type="number"
                          {...form.register(`socialSecurityEmployerIds.${index}.year`, {
                            valueAsNumber: true,
                          })}
                        />
                        <Input
                          placeholder={t('ID')}
                          {...form.register(`socialSecurityEmployerIds.${index}.id`)}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeAnnualId('socialSecurityEmployerIds', index)}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              <Separator className="md:col-span-2" />

              <h3 className="text-sm font-semibold text-foreground md:col-span-2">
                Tax Authority Representation / ייצוג מול רשות המסים
              </h3>

              {TAX_REPRESENTATION_FIELDS.map(({ name, label, placeholder }) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={name}
                  render={({ field, fieldState }) => (
                    <FormItem>
                      <FormLabel>{label}</FormLabel>
                      <FormControl>
                        <Input
                          dir="auto"
                          placeholder={placeholder}
                          {...field}
                          value={field.value ?? ''}
                          className={dirtyFieldMarker(fieldState)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}

              <Separator className="md:col-span-2" />

              <h3
                id="shaam-6111-header"
                className="text-sm font-semibold text-foreground md:col-span-2"
              >
                SHAAM 6111 header / כותרת טופס 6111
              </h3>

              <FormField
                control={form.control}
                name="industryCode"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>מספר ענף / Industry code (4 digits)</FormLabel>
                    <FormControl>
                      <Input
                        dir="ltr"
                        inputMode="numeric"
                        placeholder="6201"
                        {...field}
                        value={field.value ?? ''}
                        className={dirtyFieldMarker(fieldState)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {SHAAM6111_ENUM_FIELDS.map(({ name, label, options }) => (
                <FormField
                  key={name}
                  control={form.control}
                  name={name}
                  render={({ field, fieldState }) => (
                    <FormItem>
                      <FormLabel>{label}</FormLabel>
                      <Select value={field.value ?? ''} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className={dirtyFieldMarker(fieldState)} dir="rtl">
                            <SelectValue placeholder="לא הוגדר" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent dir="rtl">
                          {options
                            .filter(
                              option =>
                                !SHAAM6111_UNOFFERED_VALUES.has(option.value) ||
                                option.value === field.value,
                            )
                            .map(option => (
                              <SelectItem key={option.value} value={option.value}>
                                {choiceOptionLabel(option)}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}

              <Separator className="md:col-span-2" />

              {/* Business Registration Start Date */}
              <FormField
                control={form.control}
                name="registrationDate"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>{t('Business Registration Start Date')}</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} className={dirtyFieldMarker(fieldState)} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </CardContent>
          <CardFooter className="flex justify-end border-t mt-4 pt-6">
            <Button
              type="submit"
              disabled={
                isUpdating ||
                Object.keys(form.formState.dirtyFields).length === 0 ||
                !form.formState.isValid
              }
            >
              <Save className="h-4 w-4" />
              {t('Save Changes')}
            </Button>
          </CardFooter>
        </form>
      </Form>
    </Card>
  );
}
