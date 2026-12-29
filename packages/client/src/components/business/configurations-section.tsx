import { useContext, useEffect, useState } from 'react';
import { Info, Plus, Save, X } from 'lucide-react';
import { useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import { graphql, useFragment } from 'react-relay';
import { Badge } from '@/components/ui/badge.js';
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
import { Separator } from '@/components/ui/separator.js';
import { Switch } from '@/components/ui/switch.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip.js';
import { EmailAttachmentType, Pcn874RecordType } from '@/gql/graphql.js';
import type { UpdateBusinessInput } from '@/gql/schema-types.js';
import {
  dirtyFieldMarker,
  pcn874RecordEnum,
  relevantDataPicker,
  type MakeBoolean,
} from '@/helpers/index.js';
import { formatIrsCode, shouldClearIrsCodeOnSortCodeChange } from '@/helpers/irs-codes.js';
import {
  duplicateEmailError,
  duplicateExactError,
  phraseConflictError,
} from '@/helpers/list-input-validation.js';
import { useGetSortCodes } from '@/hooks/use-get-sort-codes.js';
import { useGetTags } from '@/hooks/use-get-tags.js';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard.js';
import { useUpdateBusiness } from '@/hooks/use-update-business.js';
import { UserContext } from '@/providers/user-context.js';
import { t } from '../../i18n/index.js';
import type {
  ConfigurationsSection_business$data,
  ConfigurationsSection_business$key,
} from '../../relay/__generated__/ConfigurationsSection_business.graphql.js';
import { ModifyClientDialog } from '../clients/modify-client-dialog.js';
import {
  IrsCodeSelect,
  IrsCodeSourceNote,
  MultiSelect,
  SimilarChargesByBusinessModal,
  SortCodeSelect,
  TaxCategorySelect,
  type SortCode as SortCodeOption,
} from '../common/index.js';

const businessFragment = graphql`
  fragment ConfigurationsSection_business on Business {
    __typename
    id
    pcn874RecordType
    irsCode
    isActive
    ownerId
    ... on LtdFinancialEntity {
      optionalVAT
      exemptDealer
      isReceiptEnough
      isDocumentsOptional
      sortCode {
        id
        key
        defaultIrsCode
      }
      taxCategory {
        id
      }
      suggestions {
        phrases
        emails
        tags {
          id
        }
        description
        emailListener {
          internalEmailLinks
          emailBody
          attachments
        }
      }
      clientInfo {
        id
      }
    }
  }
`;

interface ConfigurationFormValues {
  isClient: boolean;
  isActive: boolean;
  isReceiptEnough: boolean;
  isDocumentsOptional: boolean;
  isVatOptional: boolean;
  isExemptDealer: boolean;
  sortCode: string;
  taxCategory: string;
  pcn874RecordType: Pcn874RecordType;
  irsCode: number | null;
  description: string;
  tags: string[];
  phrases: string[];
  emails: string[];
  internalLinks: string[];
  attachmentTypes: EmailAttachmentType[];
  useMessageBody: boolean;
}

const availableAttachmentTypes = Object.values(EmailAttachmentType);

function ConfigurationsSectionFragmentToFormValues(
  business?: ConfigurationsSection_business$data,
): Partial<ConfigurationFormValues> {
  if (!business || business.__typename !== 'LtdFinancialEntity') {
    return {} as ConfigurationFormValues;
  }

  return {
    isClient: !!business.clientInfo?.id,
    isActive: business.isActive,
    isReceiptEnough: business.isReceiptEnough ?? undefined,
    isDocumentsOptional: business.isDocumentsOptional ?? undefined,
    isVatOptional: business.optionalVAT ?? undefined,
    isExemptDealer: business.exemptDealer ?? undefined,
    sortCode: business.sortCode?.key?.toString() ?? undefined,
    taxCategory: business.taxCategory?.id ?? undefined,
    pcn874RecordType: business?.pcn874RecordType ?? undefined,
    irsCode: business?.irsCode ?? undefined,
    description: business.suggestions?.description ?? undefined,
    tags: business.suggestions?.tags?.map(tag => tag.id) ?? [],
    phrases: [...(business.suggestions?.phrases ?? [])],
    emails: [...(business.suggestions?.emails ?? [])],
    internalLinks: [...(business.suggestions?.emailListener?.internalEmailLinks ?? [])],
    attachmentTypes: [...(business.suggestions?.emailListener?.attachments ?? [])],
    useMessageBody: business.suggestions?.emailListener?.emailBody ?? undefined,
  };
}

function convertFormDataToUpdateBusinessInput(
  formData: Partial<ConfigurationFormValues>,
): UpdateBusinessInput {
  const emailListenerDataExists =
    formData.internalLinks || formData.useMessageBody || formData.attachmentTypes;
  const emailListener:
    NonNullable<UpdateBusinessInput['suggestions']>['emailListener'] | undefined =
    emailListenerDataExists
      ? {
          internalEmailLinks: formData.internalLinks,
          emailBody: formData.useMessageBody,
          attachments: formData.attachmentTypes,
        }
      : undefined;

  const suggestionsDataExists =
    formData.description || formData.tags || formData.phrases || formData.emails || emailListener;
  const suggestions: UpdateBusinessInput['suggestions'] | undefined = suggestionsDataExists
    ? {
        description: formData.description,
        tags: formData.tags?.map(id => ({ id })),
        phrases: formData.phrases,
        emails: formData.emails,
        emailListener,
      }
    : undefined;

  return {
    optionalVAT: formData.isVatOptional,
    exemptDealer: formData.isExemptDealer,
    sortCode: formData.sortCode ? parseInt(formData.sortCode) : undefined,
    taxCategory: formData.taxCategory,
    pcn874RecordType: formData.pcn874RecordType,
    irsCode: formData.irsCode,
    isActive: formData.isActive,
    isReceiptEnough: formData.isReceiptEnough,
    isDocumentsOptional: formData.isDocumentsOptional,
    suggestions,
  };
}

interface Props {
  business: ConfigurationsSection_business$key;
  refetchBusiness?: () => Promise<void>;
}

export function ConfigurationsSection({ business: businessKey, refetchBusiness }: Props) {
  const business = useFragment(businessFragment, businessKey);
  const [defaultFormValues, setDefaultFormValues] = useState(
    ConfigurationsSectionFragmentToFormValues(business),
  );
  const { userContext } = useContext(UserContext);

  const { updateBusiness: updateDbBusiness, fetching: isBusinessUpdating } = useUpdateBusiness();

  const [similarChargesOpen, setSimilarChargesOpen] = useState(false);
  const [similarChargesData, setSimilarChargesData] = useState<
    | {
        tagIds?: { id: string }[];
        description?: string;
      }
    | undefined
  >(undefined);

  const form = useForm<ConfigurationFormValues>({
    defaultValues: defaultFormValues,
  });
  useUnsavedChangesGuard(
    Object.keys(form.formState.dirtyFields).length > 0,
    t('You have unsaved changes in the configuration. Discard them and leave?'),
  );

  const onSubmit = async (values: Partial<ConfigurationFormValues>) => {
    if (!business || !userContext?.context.adminBusinessId) {
      return;
    }

    const dirtyFields = form.formState.dirtyFields as MakeBoolean<typeof values>;
    const isIrsCodeCleared = dirtyFields.irsCode === true && values.irsCode === null;
    const valuesForDirtyPicker = isIrsCodeCleared ? { ...values, irsCode: undefined } : values;

    const dataToUpdate = relevantDataPicker(valuesForDirtyPicker, dirtyFields);

    const normalizedDataToUpdate = isIrsCodeCleared
      ? { ...dataToUpdate, irsCode: null }
      : dataToUpdate;

    if (!normalizedDataToUpdate) return;

    const updateBusinessInput = convertFormDataToUpdateBusinessInput(normalizedDataToUpdate);

    const updated = await updateDbBusiness({
      businessId: business.id,
      ownerId: userContext.context.adminBusinessId,
      fields: updateBusinessInput,
    });
    if (!updated) return;

    // Before the similar charges are looked for: with none, their modal never opens, so it never
    // closes either, and the other tabs would keep the old values.
    refetchBusiness?.();

    if (normalizedDataToUpdate.tags?.length || normalizedDataToUpdate.description) {
      // Show similar charges modal if tags or description were updated
      setSimilarChargesData({
        tagIds: normalizedDataToUpdate.tags?.map(id => ({ id })),
        description: normalizedDataToUpdate.description,
      });
      setSimilarChargesOpen(true);
    }
  };

  useEffect(() => {
    if (business) {
      const formValues = ConfigurationsSectionFragmentToFormValues(business);
      setDefaultFormValues(formValues);
      form.reset(formValues);
    }
  }, [business, form]);

  if (!business) {
    return <div />;
  }

  const isClient = form.watch('isClient');

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{t('Configurations')}</CardTitle>
            <CardDescription>
              {t('Business status, tax settings, automation rules, and integration preferences')}
            </CardDescription>
          </div>
          {!isClient && <ModifyClientDialog businessId={business.id} onDone={refetchBusiness} />}
        </div>
      </CardHeader>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)}>
          <CardContent className="space-y-6">
            <BusinessBehaviorSubSection form={form} />

            <Separator />

            <DefaultSettingsSubSection form={form} business={business} />

            <Separator />

            <AutoMatchingConfigurationSubSection form={form} />

            <Separator />

            <GmailConfigurationSubSection form={form} />
          </CardContent>
          <CardFooter className="flex justify-end border-t pt-6">
            <Button
              type="submit"
              disabled={isBusinessUpdating || Object.keys(form.formState.dirtyFields).length === 0}
            >
              <Save className="h-4 w-4 me-2" />
              {t('Save Changes')}
            </Button>
          </CardFooter>
        </form>
      </Form>

      <SimilarChargesByBusinessModal
        businessId={business.id}
        tagIds={similarChargesData?.tagIds}
        description={similarChargesData?.description}
        open={similarChargesOpen}
        onOpenChange={setSimilarChargesOpen}
        onClose={refetchBusiness}
      />
    </Card>
  );
}

interface SubSectionProps {
  form: UseFormReturn<ConfigurationFormValues, unknown, ConfigurationFormValues>;
}

function BusinessBehaviorSubSection({ form }: SubSectionProps) {
  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-foreground">{t('Business Status & Behavior')}</h3>
      <div className="space-y-4">
        <FormField
          control={form.control}
          name="isClient"
          render={({ field, fieldState }) => (
            <FormItem className="flex items-center justify-between">
              <div className="space-y-0.5">
                <FormLabel>{t('Is Client')}</FormLabel>
                <FormDescription>{t('Mark this business as a client')}</FormDescription>
              </div>
              <FormControl>
                <Switch
                  disabled
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  className={dirtyFieldMarker(fieldState)}
                />
              </FormControl>
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="isActive"
          render={({ field, fieldState }) => (
            <FormItem className="flex items-center justify-between">
              <div className="space-y-0.5">
                <FormLabel>{t('Is Active')}</FormLabel>
                <FormDescription>{t('Business is currently active')}</FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  className={dirtyFieldMarker(fieldState)}
                />
              </FormControl>
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="isReceiptEnough"
          render={({ field, fieldState }) => (
            <FormItem className="flex items-center justify-between">
              <div className="space-y-0.5">
                <FormLabel>{t('Is Receipt Enough')}</FormLabel>
                <FormDescription>
                  {t('Generate ledger for receipt documents if no invoice available')}
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  className={dirtyFieldMarker(fieldState)}
                />
              </FormControl>
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="isDocumentsOptional"
          render={({ field, fieldState }) => (
            <FormItem className="flex items-center justify-between">
              <div className="space-y-0.5">
                <FormLabel>{t('No Docs Required')}</FormLabel>
                <FormDescription>
                  {t('Skip document validation for common charges')}
                </FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  className={dirtyFieldMarker(fieldState)}
                />
              </FormControl>
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="isVatOptional"
          render={({ field, fieldState }) => (
            <FormItem className="flex items-center justify-between">
              <div className="space-y-0.5">
                <FormLabel>{t('Is VAT Optional')}</FormLabel>
                <FormDescription>{t('Mute missing VAT indicator')}</FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  className={dirtyFieldMarker(fieldState)}
                />
              </FormControl>
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="isExemptDealer"
          render={({ field, fieldState }) => (
            <FormItem className="flex items-center justify-between">
              <div className="space-y-0.5">
                <FormLabel>{t('Is Exempt Dealer')}</FormLabel>
                <FormDescription>{t('Business is exempt from VAT requirements')}</FormDescription>
              </div>
              <FormControl>
                <Switch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  className={dirtyFieldMarker(fieldState)}
                />
              </FormControl>
            </FormItem>
          )}
        />
      </div>
    </div>
  );
}

function DefaultSettingsSubSection({
  form,
  business,
}: SubSectionProps & { business: ConfigurationsSection_business$data }) {
  const { selectableTags, fetching: fetchingTags } = useGetTags();

  // The select fetches the same sort codes: urql sends one request for both.
  const { sortCodes } = useGetSortCodes({ ownerId: business.ownerId });
  const [sortCodeKey, irsCode] = useWatch({ control: form.control, name: ['sortCode', 'irsCode'] });
  const selectedSortCode = sortCodeKey
    ? sortCodes.find(sortCode => Number(sortCode.key) === Number(sortCodeKey))
    : undefined;

  // Picking a sort code may drop the business's own IRS code, so it follows the new sort code's
  // default (see `shouldClearIrsCodeOnSortCodeChange`). Called before the sort code changes, while
  // `selectedSortCode` is still the one being replaced.
  const onSortCodeChangeUpdateIrsCode = (sortCode?: SortCodeOption | null): void => {
    if (
      shouldClearIrsCodeOnSortCodeChange({
        irsCode,
        previousDefaultIrsCode: selectedSortCode?.defaultIrsCode,
        nextDefaultIrsCode: sortCode?.defaultIrsCode,
      })
    ) {
      form.setValue('irsCode', null, { shouldDirty: true });
    }
  };

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-foreground">{t('Default Settings')}</h3>
      <div className="grid gap-4 md:grid-cols-2">
        <FormField
          control={form.control}
          name="sortCode"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('Sort Code')}</FormLabel>
              <FormControl>
                <SortCodeSelect
                  ownerId={business.ownerId}
                  value={field.value}
                  onChange={(sortCode, sortCodeObj) => {
                    onSortCodeChangeUpdateIrsCode(sortCodeObj);
                    field.onChange(sortCode?.toString() ?? '');
                  }}
                  formPart
                  triggerClassName={dirtyFieldMarker(fieldState)}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="taxCategory"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('Tax Category')}</FormLabel>
              <FormControl>
                <TaxCategorySelect
                  value={field.value}
                  onChange={field.onChange}
                  formPart
                  triggerProps={{
                    className: dirtyFieldMarker(fieldState),
                  }}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="pcn874RecordType"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('PCN874 Record Type')}</FormLabel>
              <Select onValueChange={field.onChange} value={field.value}>
                <FormControl>
                  <SelectTrigger className={dirtyFieldMarker(fieldState)}>
                    <SelectValue />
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
          control={form.control}
          name="irsCode"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('IRS Code')}</FormLabel>
              <FormControl>
                <IrsCodeSelect
                  value={field.value}
                  onChange={field.onChange}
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
                  triggerClassName={dirtyFieldMarker(fieldState)}
                />
              </FormControl>
              <IrsCodeSourceNote
                irsCode={irsCode}
                sortCode={selectedSortCode}
                onUseDefault={() => form.setValue('irsCode', null, { shouldDirty: true })}
              />
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="description"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('Charge Description')}</FormLabel>
              <FormControl>
                <Input
                  placeholder={t('Enter default charge description')}
                  {...field}
                  className={dirtyFieldMarker(fieldState)}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name="tags"
          render={({ field, fieldState }) => (
            <FormItem>
              <FormLabel>{t('Tags')}</FormLabel>
              <FormControl>
                <MultiSelect
                  options={Object.values(selectableTags)}
                  onValueChange={field.onChange}
                  defaultValue={field.value}
                  value={field.value}
                  placeholder={t('Select Default Tags')}
                  variant="default"
                  disabled={fetchingTags}
                  className={dirtyFieldMarker(fieldState)}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>
    </div>
  );
}

function AutoMatchingConfigurationSubSection({ form }: SubSectionProps) {
  const [newPhrase, setNewPhrase] = useState('');
  const [newEmail, setNewEmail] = useState('');

  const addPhrase = () => {
    if (newPhrase.trim()) {
      const currentPhrases = form.getValues('phrases') ?? [];
      const conflict = phraseConflictError(currentPhrases, newPhrase);
      if (conflict) {
        form.setError('phrases', { type: 'manual', message: conflict });
        return;
      }
      form.clearErrors('phrases');
      form.setValue('phrases', [...currentPhrases, newPhrase.trim()], { shouldDirty: true });
      setNewPhrase('');
    }
  };

  const addEmail = () => {
    if (newEmail.trim()) {
      const currentEmails = form.getValues('emails') ?? [];
      const conflict = duplicateEmailError(currentEmails, newEmail);
      if (conflict) {
        form.setError('emails', { type: 'manual', message: conflict });
        return;
      }
      form.clearErrors('emails');
      form.setValue('emails', [...currentEmails, newEmail.trim()], { shouldDirty: true });
      setNewEmail('');
    }
  };

  const removePhrase = (index: number) => {
    const currentPhrases = form.getValues('phrases');
    form.setValue(
      'phrases',
      currentPhrases.filter((_, i) => i !== index),
      { shouldDirty: true },
    );
  };

  const removeEmail = (index: number) => {
    const currentEmails = form.getValues('emails');
    form.setValue(
      'emails',
      currentEmails.filter((_, i) => i !== index),
      { shouldDirty: true },
    );
  };

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-foreground">{t('Auto-matching Configuration')}</h3>
      <p className="text-sm text-muted-foreground">
        {t('Configure patterns for automatic matching of bank transactions and documents')}
      </p>

      <FormField
        control={form.control}
        name="phrases"
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel>{t('Phrases')}</FormLabel>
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
                className={dirtyFieldMarker(fieldState)}
              />
              <Button type="button" size="sm" onClick={addPhrase}>
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              {field.value?.map((phrase, index) => (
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
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="emails"
        render={({ field, fieldState }) => (
          <FormItem>
            <div className="flex items-center gap-1.5">
              <FormLabel>{t('Email Addresses')}</FormLabel>
              {/* The tooltip hangs off an icon rather than the label: recognition
                  entries accept wildcards, which is not discoverable otherwise. */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" aria-label={t('About email addresses')} className="flex">
                    <Info className="size-3.5 text-muted-foreground" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-72">
                  <p>
                    {t('An entry can be a plain address, or a wildcard pattern where')}{' '}
                    <code>*</code> {t('matches any run of characters — e.g.')}{' '}
                    <code>*@cloudflare.com</code>{' '}
                    {t(
                      'matches every sender on that domain. Useful for suppliers that send each invoice from a different address. The domain must still contain a concrete label, so an over-broad pattern like',
                    )}{' '}
                    <code>*@*.com</code> {t('is rejected.')}
                  </p>
                </TooltipContent>
              </Tooltip>
            </div>
            <div className="flex gap-2">
              <Input
                // Deliberately not type="email": a wildcard pattern such as
                // `*@*.cloudflare.com` is a valid recognition entry but fails the
                // browser's built-in email constraint validation.
                type="text"
                placeholder={t('Add email or wildcard pattern...')}
                value={newEmail}
                onChange={e => setNewEmail(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addEmail();
                  }
                }}
                className={dirtyFieldMarker(fieldState)}
              />
              <Button type="button" size="sm" onClick={addEmail}>
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              {field.value?.map((email, index) => (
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
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  );
}

function GmailConfigurationSubSection({ form }: SubSectionProps) {
  const [newLink, setNewLink] = useState('');

  const addLink = () => {
    if (newLink.trim()) {
      const currentLinks = form.getValues('internalLinks') ?? [];
      const conflict = duplicateExactError(currentLinks, newLink);
      if (conflict) {
        form.setError('internalLinks', { type: 'manual', message: conflict });
        return;
      }
      form.clearErrors('internalLinks');
      form.setValue('internalLinks', [...currentLinks, newLink.trim()], { shouldDirty: true });
      setNewLink('');
    }
  };

  const toggleAttachmentType = (type: EmailAttachmentType) => {
    const currentTypes = form.getValues('attachmentTypes');
    form.setValue(
      'attachmentTypes',
      currentTypes?.includes(type) ? currentTypes.filter(t => t !== type) : [...currentTypes, type],
      { shouldDirty: true },
    );
  };

  const removeLink = (index: number) => {
    const currentLinks = form.getValues('internalLinks');
    form.setValue(
      'internalLinks',
      currentLinks.filter((_, i) => i !== index),
      { shouldDirty: true },
    );
  };

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-foreground">{t('Gmail Feature Configuration')}</h3>
      <p className="text-sm text-muted-foreground">
        {t('Configure Gmail integration settings for document processing')}
      </p>

      <FormField
        control={form.control}
        name="attachmentTypes"
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel>{t('Attachment Types')}</FormLabel>
            <div className={dirtyFieldMarker(fieldState) + ' rounded-md flex flex-wrap gap-2'}>
              {availableAttachmentTypes.map(type => (
                <Badge
                  key={type}
                  variant={field.value?.includes(type) ? 'default' : 'outline'}
                  className="cursor-pointer"
                  onClick={() => toggleAttachmentType(type)}
                >
                  {type}
                </Badge>
              ))}
            </div>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="internalLinks"
        render={({ field, fieldState }) => (
          <FormItem>
            <FormLabel>{t('Internal Links')}</FormLabel>
            <div className="flex gap-2">
              <Input
                type="url"
                placeholder={t('Add internal link...')}
                value={newLink}
                onChange={e => setNewLink(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addLink();
                  }
                }}
              />
              <Button type="button" size="sm" onClick={addLink}>
                <Plus className="h-4 w-4" />
              </Button>
            </div>
            <div className={dirtyFieldMarker(fieldState) + ' flex flex-wrap gap-2 rounded-md'}>
              {field.value?.map((link, index) => (
                <Badge key={index} variant="secondary" className="gap-1 max-w-xs truncate">
                  {link}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="p-0 size-3"
                    onClick={() => removeLink(index)}
                  >
                    <X className="size-3 cursor-pointer flex-shrink-0" />
                  </Button>
                </Badge>
              ))}
            </div>
            <FormMessage />
          </FormItem>
        )}
      />

      <FormField
        control={form.control}
        name="useMessageBody"
        render={({ field, fieldState }) => (
          <FormItem className="flex items-center justify-between">
            <div className="space-y-0.5">
              <FormLabel>{t('Should Use Message Body')}</FormLabel>
              <FormDescription>{t('Extract information from email message body')}</FormDescription>
            </div>
            <FormControl>
              <Switch
                checked={field.value}
                onCheckedChange={field.onChange}
                className={dirtyFieldMarker(fieldState)}
              />
            </FormControl>
          </FormItem>
        )}
      />
    </div>
  );
}
