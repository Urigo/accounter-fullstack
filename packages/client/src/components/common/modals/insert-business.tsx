import { useContext, useState } from 'react';
import { Globe, Mail, MapPin, Phone, Plus, X } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  IsraeliCorporationLookup,
  REGISTRY_FORM_FIELDS,
  type RegistryFormFields,
} from '@/components/business/israeli-corporation-lookup.js';
import {
  ModifyClientDialog,
  type ClientFormValues,
} from '@/components/clients/modify-client-dialog.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog.js';
import {
  Form,
  FormControl,
  FormDescription,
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
import { Switch } from '@/components/ui/switch.js';
import { Textarea } from '@/components/ui/textarea.js';
import { DocumentType } from '@/gql/graphql.js';
import { CountryCode } from '@/helpers/countries.js';
import { pcn874RecordEnum } from '@/helpers/index.js';
import {
  formatIrsCode,
  shouldClearIrsCodeOnSortCodeChange,
  toOwnIrsCode,
} from '@/helpers/irs-codes.js';
import {
  duplicateEmailError,
  hasNoDuplicateEmails,
  hasNoPhraseOverlap,
  phraseConflictError,
} from '@/helpers/list-input-validation.js';
import { useAllCountries } from '@/hooks/use-get-countries.js';
import { useGetSortCodes } from '@/hooks/use-get-sort-codes.js';
import { useGetTags } from '@/hooks/use-get-tags.js';
import { UserContext } from '@/providers/user-context.js';
import type { Pcn874RecordType } from '../../../gql/graphql.js';
import type { InsertNewBusinessInput } from '../../../gql/schema-types.js';
import { useInsertBusiness } from '../../../hooks/use-insert-business.js';
import { t } from '../../../i18n/index.js';
import {
  ComboBox,
  IrsCodeSelect,
  IrsCodeSourceNote,
  MultiSelect,
  TaxCategorySelect,
} from '../index.js';

// Zod schema for the business form
const businessFormSchema = z
  .object({
    businessName: z.string().min(1, t('Business name is required')),
    locality: z.string().min(1, t('Locality is required')),
    localName: z.string().optional(),
    govId: z.string().optional(),
    address: z.string().optional(),
    city: z.string().optional(),
    zipCode: z.string().optional(),
    generalContacts: z
      .array(z.email())
      .refine(hasNoDuplicateEmails, { message: t('Contacts must be unique') }),
    website: z.url().optional().or(z.literal('')),
    phone: z.string().optional(),
    taxCategory: z.string().optional(),
    sortCode: z.string().optional(),
    pcn874RecordType: z.string().optional(),
    irsCode: z.int().optional(),
    defaultDescription: z.string().optional(),
    defaultTags: z.array(z.string()),
    isClient: z.boolean().default(false).optional(),
    transactionPhrases: z.array(z.string()).refine(hasNoPhraseOverlap, {
      message: t('Phrases must be unique and not overlap one another'),
    }),
    emailAddresses: z
      .array(z.email())
      .refine(hasNoDuplicateEmails, { message: t('Emails must be unique') }),
  })
  .superRefine((data, ctx) => {
    if (data.locality !== CountryCode.Israel) {
      return;
    }
    if (!data.localName?.trim()) {
      ctx.addIssue({
        code: 'custom',
        message: t('Local name is required for Israeli businesses'),
        path: ['localName'],
      });
    }
    if (!data.govId?.trim()) {
      ctx.addIssue({
        code: 'custom',
        message: t('Government ID is required for Israeli businesses'),
        path: ['govId'],
      });
    }
  });

type BusinessFormValues = z.infer<typeof businessFormSchema>;

function convertFormDataToInsertNewBusinessInput(
  formData: BusinessFormValues,
): InsertNewBusinessInput {
  const suggestionsDataExists =
    formData.defaultDescription ||
    formData.defaultTags?.length ||
    formData.transactionPhrases?.length ||
    formData.emailAddresses?.length;
  const suggestions: InsertNewBusinessInput['suggestions'] | undefined = suggestionsDataExists
    ? {
        description: formData.defaultDescription,
        tags: formData.defaultTags?.map(id => ({ id })),
        phrases: formData.transactionPhrases,
        emails: formData.emailAddresses,
      }
    : undefined;

  return {
    name: formData.businessName,
    country: formData.locality,
    hebrewName: formData.localName,
    governmentId: formData.govId,
    address: formData.address,
    city: formData.city,
    zipCode: formData.zipCode,
    phoneNumber: formData.phone,
    website: formData.website,
    email: formData.generalContacts.join(', ') || undefined,
    sortCode: formData.sortCode ? parseInt(formData.sortCode) : undefined,
    taxCategory: formData.taxCategory,
    pcn874RecordType: formData.pcn874RecordType as Pcn874RecordType,
    irsCode: formData.irsCode,
    suggestions,
  };
}

export function InsertBusiness({
  description,
  onAdd,
}: {
  description?: string;
  onAdd?: (businessId: string) => void;
}) {
  const [isNewBusinessOpen, setIsNewBusinessOpen] = useState(false);
  const [client, setClient] = useState<ClientFormValues | null>(null);

  const { insertBusiness, fetching: addingInProcess } = useInsertBusiness();

  const form = useForm<BusinessFormValues>({
    resolver: zodResolver(businessFormSchema),
    defaultValues: {
      businessName: description,
      generalContacts: [],
      defaultTags: [],
      transactionPhrases: description ? [description] : [],
      emailAddresses: [],
      locality: 'GAB', // TODO: set default based on DB
    },
  });

  const onSubmit = async (data: BusinessFormValues) => {
    const newBusiness = await insertBusiness({
      fields: convertFormDataToInsertNewBusinessInput(data),
    });
    if (data.isClient && newBusiness?.id) {
      setClient({
        businessId: newBusiness.id,
        generatedDocumentType: DocumentType.Proforma,
        emails: [],
      });
    } else {
      onComplete(newBusiness?.id);
    }
  };

  const onComplete = (businessId: string = '') => {
    setClient(null);
    setIsNewBusinessOpen(false);
    form.reset();
    onAdd?.(businessId);
  };

  return (
    <>
      <Dialog open={isNewBusinessOpen} onOpenChange={setIsNewBusinessOpen}>
        <DialogTrigger asChild>
          <Button>
            <Plus className="size-4 me-2" />
            {t('New Business')}
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('Create New Business')}</DialogTitle>
            <DialogDescription>{t('Add a new business to Accounter.')}</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <ContactInformationSection form={form} />

              <DefaultsSection form={form} />

              <AutoMatchingSection form={form} />

              <div className="flex justify-end gap-3 pt-4 border-t">
                <Button type="button" variant="outline" onClick={() => setIsNewBusinessOpen(false)}>
                  {t('Cancel')}
                </Button>
                <Button type="submit" disabled={addingInProcess}>
                  {t('Create Business')}
                </Button>
              </div>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
      {client?.businessId && (
        <ModifyClientDialog
          businessId={client.businessId}
          showTrigger={false}
          onDone={() => {
            onComplete(client.businessId);
          }}
        />
      )}
    </>
  );
}

interface SectionProps {
  form: ReturnType<typeof useForm<BusinessFormValues>>;
}

function ContactInformationSection({ form }: SectionProps) {
  const [newContact, setNewContact] = useState('');

  const { userContext } = useContext(UserContext);
  const { countries, fetching: fetchingCountries } = useAllCountries();

  const { watch, setValue, getValues, control } = form;

  const locality = watch('locality');
  const govId = watch('govId');

  const addGeneralContact = (currentContacts: string[]) => {
    if (newContact.trim()) {
      const conflict = duplicateEmailError(currentContacts, newContact);
      if (conflict) {
        form.setError('generalContacts', { type: 'manual', message: conflict });
        return;
      }
      form.clearErrors('generalContacts');
      setValue('generalContacts', [...currentContacts, newContact.trim()], {
        shouldDirty: true,
      });
      setNewContact('');
    }
  };

  const removeGeneralContact = (currentContacts: string[], index: number) => {
    setValue(
      'generalContacts',
      currentContacts.filter((_, i) => i !== index),
      { shouldDirty: true },
    );
  };

  const isIsraeli = locality === CountryCode.Israel;
  // Israeli businesses require these fields, so they show even when the tenant isn't Israeli
  const showLocalFields = locality === userContext?.context.locality || isIsraeli;

  const fillEmptyFields = (fields: RegistryFormFields) => {
    for (const name of REGISTRY_FORM_FIELDS) {
      const value = fields[name];
      if (value && !getValues(name)?.trim()) {
        setValue(name, value, { shouldDirty: true, shouldValidate: true });
      }
    }
  };

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-foreground">{t('Contact Information')}</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormField
          control={control}
          name="businessName"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Business Name *')}</FormLabel>
              <FormControl>
                <Input {...field} required />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="locality"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Locality / Country *')}</FormLabel>
              <ComboBox
                onChange={field.onChange}
                data={countries.map(country => ({
                  value: country.code,
                  label: country.name,
                }))}
                value={field.value}
                disabled={fetchingCountries}
                placeholder={t('Scroll to see all options')}
                formPart
              />
              <FormMessage />
            </FormItem>
          )}
        />

        {showLocalFields && (
          <>
            <FormField
              control={control}
              name="localName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Local Name *')}</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder={t('Business name in local language')} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={control}
              name="govId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Government ID *')}</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder={t('Enter Government ID')} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {isIsraeli && <IsraeliCorporationLookup govId={govId} onApply={fillEmptyFields} />}
          </>
        )}

        <FormField
          control={control}
          name="address"
          render={({ field }) => (
            <FormItem className="md:col-span-2">
              <FormLabel>
                <MapPin className="size-4" />
                {t('Address')}
              </FormLabel>
              <FormControl>
                <Textarea {...field} rows={2} placeholder={t('Enter business address')} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="city"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('City')}</FormLabel>
              <FormControl>
                <Input {...field} placeholder={t('Enter business city')} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="zipCode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Zip Code')}</FormLabel>
              <FormControl>
                <Input {...field} placeholder={t('Enter business zip code')} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="generalContacts"
          render={({ field }) => (
            <FormItem className="md:col-span-2">
              <FormLabel className="flex items-center gap-2">
                <Mail className="size-4" />
                {t('General Contacts')}
              </FormLabel>
              <FormControl>
                <div className="space-y-2">
                  {field.value?.map((contact, index) => (
                    <Badge key={index} variant="secondary" className="gap-1 pe-1">
                      {contact}
                      <button
                        type="button"
                        onClick={() => removeGeneralContact(field.value ?? [], index)}
                        className="ms-1 hover:bg-muted rounded-sm p-0.5"
                      >
                        <X className="size-3" />
                      </button>
                    </Badge>
                  ))}
                  <div className="flex gap-2">
                    <Input
                      value={newContact}
                      onChange={e => setNewContact(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addGeneralContact(field.value ?? []);
                        }
                      }}
                      placeholder={t('Add contact email')}
                      type="email"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={!newContact.trim()}
                      onClick={() => addGeneralContact(field.value ?? [])}
                    >
                      <Plus className="size-4" />
                    </Button>
                  </div>
                </div>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="website"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Globe className="size-4" />
                {t('Website')}
              </FormLabel>
              <FormControl>
                <Input {...field} type="url" placeholder="https://example.com" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={control}
          name="phone"
          render={({ field }) => (
            <FormItem>
              <FormLabel>
                <Phone className="size-4" />
                {t('Phone')}
              </FormLabel>
              <FormControl>
                <Input {...field} type="tel" />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>
    </div>
  );
}

function DefaultsSection({ form }: SectionProps) {
  const { userContext } = useContext(UserContext);

  const {
    selectableSortCodes,
    fetching: fetchingSortCodes,
    sortCodes,
  } = useGetSortCodes({ ownerId: userContext?.context.adminBusinessId });
  const { selectableTags, fetching: fetchingTags } = useGetTags();

  const { setValue, control } = form;

  const [sortCodeKey, irsCode] = useWatch({ control, name: ['sortCode', 'irsCode'] });
  const selectedSortCode = sortCodeKey
    ? sortCodes.find(sortCode => Number(sortCode.key) === Number(sortCodeKey))
    : undefined;

  // Picking a sort code may drop the business's own IRS code, so it follows the new sort code's
  // default (see `shouldClearIrsCodeOnSortCodeChange`). Called before the sort code changes, while
  // `selectedSortCode` is still the one being replaced.
  const onSortCodeChangeUpdateIrsCode = (sortCode: string | null): void => {
    const nextSortCode = sortCode
      ? sortCodes.find(sc => Number(sc.key) === Number(sortCode))
      : undefined;
    if (
      shouldClearIrsCodeOnSortCodeChange({
        irsCode,
        previousDefaultIrsCode: selectedSortCode?.defaultIrsCode,
        nextDefaultIrsCode: nextSortCode?.defaultIrsCode,
      })
    ) {
      setValue('irsCode', undefined, { shouldDirty: true });
    }
  };

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-foreground">{t('Defaults')}</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormField
          control={control}
          name="sortCode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Sort Code')}</FormLabel>
              <FormControl>
                <ComboBox
                  onChange={sortCode => {
                    onSortCodeChangeUpdateIrsCode(sortCode);
                    field.onChange(sortCode);
                  }}
                  data={selectableSortCodes}
                  value={field.value}
                  disabled={fetchingSortCodes}
                  placeholder={t('Scroll to see all options')}
                  formPart
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="taxCategory"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Tax Category')}</FormLabel>
              <FormControl>
                <TaxCategorySelect
                  value={field.value}
                  // The schema takes `undefined`, not `null`, for "no tax category".
                  onChange={value => field.onChange(value ?? undefined)}
                  formPart
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="pcn874RecordType"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('PCN874 Record Type')}</FormLabel>
              <Select value={field.value} onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger>
                    <SelectValue placeholder={t('Select record type')} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {Object.entries(pcn874RecordEnum).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {`${label} (${value})`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="irsCode"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('IRS Code')}</FormLabel>
              <FormControl>
                <IrsCodeSelect
                  value={field.value}
                  // The schema takes `undefined`, not `null`, for "no IRS code".
                  onChange={value =>
                    field.onChange(
                      toOwnIrsCode(value, selectedSortCode?.defaultIrsCode) ?? undefined,
                    )
                  }
                  onBlur={field.onBlur}
                  ref={field.ref}
                  formPart
                  placeholder={
                    selectedSortCode?.defaultIrsCode == null
                      ? undefined
                      : t('Sort code default: {code}', {
                          code: formatIrsCode(selectedSortCode.defaultIrsCode),
                        })
                  }
                />
              </FormControl>
              <IrsCodeSourceNote
                irsCode={irsCode}
                sortCode={selectedSortCode}
                onUseDefault={() => setValue('irsCode', undefined, { shouldDirty: true })}
              />
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="defaultDescription"
          render={({ field }) => (
            <FormItem className="md:col-span-2">
              <FormLabel>{t('Default Description')}</FormLabel>
              <FormControl>
                <Input placeholder={t('Enter default charge description')} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="defaultTags"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Tags')}</FormLabel>
              <FormControl>
                <MultiSelect
                  options={Object.values(selectableTags).map(({ value, label }) => ({
                    label,
                    value,
                  }))}
                  onValueChange={field.onChange}
                  defaultValue={field.value}
                  value={field.value}
                  placeholder={t('Select Default Tags')}
                  variant="default"
                  disabled={fetchingTags}
                  asChild
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="isClient"
          render={({ field }) => (
            <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3 shadow-sm">
              <div className="space-y-0.5">
                <FormLabel>{t('Client')}</FormLabel>
                <FormDescription>{t('Business is a client')}</FormDescription>
              </div>
              <FormControl>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </FormControl>
            </FormItem>
          )}
        />
      </div>
    </div>
  );
}

function AutoMatchingSection({ form }: SectionProps) {
  const [newPhrase, setNewPhrase] = useState('');
  const [newEmail, setNewEmail] = useState('');

  const { getValues, setValue, control } = form;

  const addPhrase = () => {
    if (newPhrase.trim()) {
      const currentPhrases = getValues('transactionPhrases') ?? [];
      const conflict = phraseConflictError(currentPhrases, newPhrase);
      if (conflict) {
        form.setError('transactionPhrases', { type: 'manual', message: conflict });
        return;
      }
      form.clearErrors('transactionPhrases');
      form.setValue('transactionPhrases', [...currentPhrases, newPhrase.trim()], {
        shouldDirty: true,
      });
      setNewPhrase('');
    }
  };

  const addEmail = () => {
    if (newEmail.trim()) {
      const currentEmails = getValues('emailAddresses') ?? [];
      const conflict = duplicateEmailError(currentEmails, newEmail);
      if (conflict) {
        form.setError('emailAddresses', { type: 'manual', message: conflict });
        return;
      }
      form.clearErrors('emailAddresses');
      setValue('emailAddresses', [...currentEmails, newEmail.trim()], { shouldDirty: true });
      setNewEmail('');
    }
  };

  const removePhrase = (index: number) => {
    const currentPhrases = getValues('transactionPhrases');
    setValue(
      'transactionPhrases',
      currentPhrases.filter((_, i) => i !== index),
      { shouldDirty: true },
    );
  };

  const removeEmail = (index: number) => {
    const currentEmails = getValues('emailAddresses');
    setValue(
      'emailAddresses',
      currentEmails.filter((_, i) => i !== index),
      { shouldDirty: true },
    );
  };

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-foreground">{t('Auto Matching')}</h3>{' '}
      <p className="text-sm text-muted-foreground">
        {t('Configure patterns for automatic matching of bank transactions and documents')}
      </p>
      <div className="grid grid-cols-1 gap-4">
        <FormField
          control={control}
          name="transactionPhrases"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Transaction Phrases')}</FormLabel>
              {!!field.value?.length && (
                <div className="flex flex-wrap gap-2">
                  {field.value.map((phrase, index) => (
                    <Badge key={index} variant="secondary" className="gap-1">
                      {phrase}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="p-0 size-3"
                        onClick={() => removePhrase(index)}
                      >
                        <X className="size-3 cursor-pointer" onClick={() => removePhrase(index)} />
                      </Button>
                    </Badge>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <Input
                  placeholder={t('Add phrase...')}
                  value={newPhrase}
                  onChange={e => setNewPhrase(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addPhrase();
                    }
                  }}
                />
                <Button type="button" size="sm" onClick={addPhrase}>
                  <Plus className="size-4" />
                </Button>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={control}
          name="emailAddresses"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Email Addresses')}</FormLabel>
              {!!field.value?.length && (
                <div className="flex flex-wrap gap-2">
                  {field.value.map((email, index) => (
                    <Badge key={index} variant="secondary" className="gap-1">
                      {email}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="p-0 size-3"
                        onClick={() => removeEmail(index)}
                      >
                        <X className="size-3 cursor-pointer" />
                      </Button>
                    </Badge>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <Input
                  type="email"
                  placeholder={t('Add email...')}
                  value={newEmail}
                  onChange={e => setNewEmail(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addEmail();
                    }
                  }}
                />
                <Button type="button" size="sm" onClick={addEmail}>
                  <Plus className="size-4" />
                </Button>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>
    </div>
  );
}
