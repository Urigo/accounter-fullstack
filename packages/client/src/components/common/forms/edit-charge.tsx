import { useMemo, type ReactElement } from 'react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import type { UpdateChargeInput } from '../../../gql/schema-types.js';
import {
  CHARGE_TYPE_NAME,
  EMPTY_UUID,
  getChargeTypeInputValue,
  relevantDataPicker,
  type MakeBoolean,
  type TimelessDateString,
} from '../../../helpers/index.js';
import { useGetBusinessTrips } from '../../../hooks/use-get-business-trips.js';
import { useGetTags } from '../../../hooks/use-get-tags.js';
import { useSetChargePriorPeriodYear } from '../../../hooks/use-set-charge-prior-period-year.js';
import { useUpdateCharge } from '../../../hooks/use-update-charge.js';
import { t } from '../../../i18n/index.js';
import { useOfferSimilarCharges } from '../../../providers/follow-ups.js';
import type { EditChargeModalQuery } from '../../../relay/__generated__/EditChargeModalQuery.graphql.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { TaxCategorySelect } from '../../common/inputs/tax-category-select.js';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import {
  FormPanelForm,
  FormSection,
  FULL_ROW,
  SwitchField,
  SwitchList,
} from '../form-panel/index.js';
import { ChargeSpreadInput, InsertBusinessTripModal, MultiSelect } from '../index.js';

const chargeTypes = Object.entries(CHARGE_TYPE_NAME).map(([value, label]) => ({
  value: getChargeTypeInputValue(value as keyof typeof CHARGE_TYPE_NAME),
  label,
}));

/** The charge's own fields, and its prior period: another mutation, with a year typed as text */
type EditChargeFields = UpdateChargeInput & { priorPeriodYear: string };

type Props = {
  charge: NonNullable<EditChargeModalQuery['response']['charge']>;
  close: () => void;
  onChange: () => void;
};

export const EditCharge = ({ charge, close, onChange }: Props): ReactElement => {
  const { updateCharge, fetching: isChargeLoading } = useUpdateCharge();
  const { setChargePriorPeriodYear, fetching: isPriorPeriodLoading } =
    useSetChargePriorPeriodYear();
  const offerSimilarCharges = useOfferSimilarCharges();

  const chargeInputData: EditChargeFields = useMemo(
    () => ({
      tags: charge.tags?.map(tag => ({ id: tag.id })),
      counterpartyId: charge.counterparty?.id,
      businessTripID: 'businessTrip' in charge ? charge.businessTrip?.id : undefined,
      defaultTaxCategoryID: charge.taxCategory?.id,
      isDecreasedVAT: charge.decreasedVAT,
      isInvoicePaymentDifferentCurrency: charge.isInvoicePaymentDifferentCurrency,
      optionalDocuments: charge.optionalDocuments,
      optionalVAT: charge.optionalVAT,
      ownerId: charge.owner?.id,
      type: getChargeTypeInputValue(charge.__typename as keyof typeof CHARGE_TYPE_NAME),
      userDescription: charge.userDescription,
      yearsOfRelevance: charge.yearsOfRelevance
        ?.map(record => ({
          year: record.year as TimelessDateString,
          amount: record.amount,
        }))
        .sort((a, b) => (a.year > b.year ? 1 : -1)),
      priorPeriodYear: charge.priorPeriodYear?.toString() ?? '',
    }),
    [charge],
  );

  const formManager = useForm<EditChargeFields>({
    defaultValues: chargeInputData,
  });

  const {
    control,
    formState: { dirtyFields: dirtyChargeFields },
  } = formManager;

  const onChargeSubmit: SubmitHandler<EditChargeFields> = async ({ priorPeriodYear, ...data }) => {
    if (dirtyChargeFields.priorPeriodYear) {
      const marked = await setChargePriorPeriodYear({
        chargeId: charge.id,
        belongsToYear: priorPeriodYear ? Number(priorPeriodYear) : null,
      });
      if (!marked) {
        // Refused, for example by the ledger lock: nothing was saved, so the form stays open.
        return;
      }
      onChange();
      if (Object.keys(dirtyChargeFields).every(field => field === 'priorPeriodYear')) {
        close();
        return;
      }
    }
    const dataToUpdate = relevantDataPicker(data, dirtyChargeFields as MakeBoolean<typeof data>);
    if (dataToUpdate && Object.keys(dataToUpdate).length > 0) {
      const updated = await updateCharge({
        chargeId: charge.id,
        fields: {
          ...dataToUpdate,
          yearsOfRelevance: data.yearsOfRelevance
            ? Object.values(data.yearsOfRelevance)
            : undefined,
        },
      });
      if (!updated) {
        // The update failed (the hook has already reported it) — leave the form open and untouched.
        return;
      }
      // Tell the host the charge changed as soon as it actually did. This used to be deferred to
      // the similar-charges follow-up below, so editing a description or tags — the two most common
      // edits — left the host showing pre-edit data whenever that dialog resolved without closing.
      onChange();
      if (dataToUpdate.tags?.length || dataToUpdate.userDescription) {
        const nonSimilarData: {
          tagIds?: { id: string }[];
          description?: string;
        } = {};
        if (dataToUpdate.tags) {
          const suggestedTags = charge?.missingInfoSuggestions?.tags ?? [];
          const suggestedTagIds = new Set(suggestedTags.map(t => t.id));
          const updatedTagIds = new Set(dataToUpdate.tags.map(t => t.id));

          // Check if tags differ from suggestions
          const tagsAreDifferent =
            suggestedTagIds.size !== updatedTagIds.size ||
            [...suggestedTagIds].some(id => !updatedTagIds.has(id));

          if (tagsAreDifferent) {
            nonSimilarData.tagIds = dataToUpdate.tags.map(tag => ({ id: tag.id }));
          }
        }
        // if (
        //   dataToUpdate.userDescription &&
        //   dataToUpdate.userDescription !== charge.missingInfoSuggestions?.description
        // ) {
        //   nonSimilarData.description = dataToUpdate.userDescription;
        // }
        if (nonSimilarData.tagIds?.length) {
          const tagNames = new Map(selectableTags.map(tag => [tag.value, tag.label]));
          // Offered as a follow-up, not a dialog: it need not be decided before the form closes.
          void offerSimilarCharges({
            chargeId: charge.id,
            tagIds: nonSimilarData.tagIds,
            showChargesWithExistingSuggestions: true,
            summary: t('Tags: {tags}', {
              tags: nonSimilarData.tagIds.map(tag => tagNames.get(tag.id) ?? tag.id).join(', '),
            }),
          });
        }
      }
      close();
    }
  };

  const { selectableTags, fetching: fetchingTags } = useGetTags();

  const {
    selectableBusinessTrips,
    fetching: fetchingBusinessTrips,
    refresh: refreshBusinessTrips,
  } = useGetBusinessTrips();
  const businessTrips = useMemo(
    () =>
      selectableBusinessTrips.length > 0
        ? [...selectableBusinessTrips, { value: EMPTY_UUID, label: t('None') }]
        : [],
    [selectableBusinessTrips],
  );

  return (
    <FormPanelForm
      form={formManager}
      onSubmit={onChargeSubmit}
      saving={isChargeLoading || isPriorPeriodLoading}
    >
      <FormSection title={t('Details')}>
        <FormField
          name="userDescription"
          control={control}
          rules={{
            required: t('Required'),
            minLength: { value: 2, message: t('Must be at least 2 characters') },
          }}
          render={({ field }) => (
            <FormItem className={FULL_ROW}>
              <FormLabel>{t('Description')}</FormLabel>
              <FormControl>
                <Input {...field} value={field.value ?? ''} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          name="tags"
          control={control}
          render={({ field, fieldState }): ReactElement => {
            const selectedTagIds = field.value?.map(tag => tag.id) ?? [];

            return (
              <FormItem className={FULL_ROW}>
                <FormLabel>{t('Tags')}</FormLabel>
                <FormControl>
                  <MultiSelect
                    asChild
                    options={Object.values(selectableTags)}
                    onValueChange={selectedIds => field.onChange(selectedIds.map(id => ({ id })))}
                    defaultValue={selectedTagIds}
                    value={selectedTagIds}
                    placeholder={t('Select Tags')}
                    variant="default"
                    disabled={fetchingTags}
                    className={fieldState.error ? 'border-red-500' : undefined}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            );
          }}
        />
        <FormField
          name="type"
          control={control}
          render={({ field }): ReactElement => (
            <FormItem>
              <FormLabel>{t('Charge Type')}</FormLabel>
              <ComboBox
                {...field}
                data={chargeTypes}
                value={field.value}
                placeholder={t('Select type')}
                formPart
              />
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          name="defaultTaxCategoryID"
          control={control}
          render={({ field }): ReactElement => (
            <FormItem>
              <FormLabel>{t('Tax Category Override')}</FormLabel>
              <FormControl>
                <TaxCategorySelect {...field} value={field.value} formPart />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          name="businessTripID"
          control={control}
          render={({ field }): ReactElement => (
            <FormItem className={FULL_ROW}>
              <FormLabel>{t('Business Trip')}</FormLabel>
              <div className="flex items-center gap-2">
                <ComboBox
                  {...field}
                  data={businessTrips}
                  value={field.value}
                  disabled={fetchingBusinessTrips}
                  placeholder={t('None')}
                  formPart
                />
                <InsertBusinessTripModal onDone={refreshBusinessTrips} />
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
      </FormSection>

      <FormSection title={t('VAT and documents')}>
        <SwitchList className={FULL_ROW}>
          <SwitchField
            control={control}
            name="isDecreasedVAT"
            label={t('Decreased VAT')}
            description={t('Only part of the VAT is counted.')}
          />
          <SwitchField
            control={control}
            name="optionalVAT"
            label={t('Optional VAT')}
            description={t('A missing VAT amount is not reported as missing info.')}
          />
          <SwitchField
            control={control}
            name="optionalDocuments"
            label={t('Optional Documents')}
            description={t('The charge is complete without an invoice or a receipt.')}
          />
          <SwitchField
            control={control}
            name="isInvoicePaymentDifferentCurrency"
            label={t('Invoice and payment currencies differ')}
            description={t('The invoice is in one currency and was paid in another.')}
          />
        </SwitchList>
      </FormSection>

      <FormSection
        title={t('Charge Spread')}
        description={t('Divide the amount between the years it belongs to.')}
      >
        <div className={FULL_ROW}>
          <ChargeSpreadInput formManager={formManager} chargeSpreadPath="yearsOfRelevance" />
        </div>
      </FormSection>

      <FormSection
        title={t('Prior-period adjustment')}
        description={t(
          'For an expense or income of an earlier tax year that was booked later, because that year was closed. The tax report takes it out of the taxable income of the year it is booked in. The ledger does not change. Nothing is added to the earlier year: amend its tax report by hand if needed. Foreign tax withheld, donations and R&D in the charge get no tax credit or three-year spread.',
        )}
      >
        <FormField
          name="priorPeriodYear"
          control={control}
          rules={{
            pattern: { value: /^20\d{2}$/, message: t('Enter a year, such as 2024') },
          }}
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Belongs to tax year')}</FormLabel>
              <FormControl>
                <Input {...field} inputMode="numeric" maxLength={4} placeholder={t('None')} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </FormSection>
    </FormPanelForm>
  );
};
