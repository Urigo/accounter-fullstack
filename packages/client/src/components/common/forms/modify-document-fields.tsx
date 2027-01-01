import type { ReactElement } from 'react';
import { format } from 'date-fns';
import { Controller, useWatch, type UseFormReturn } from 'react-hook-form';
import { Currency, DocumentType } from '../../../gql/graphql.js';
import type { InsertDocumentInput, UpdateDocumentFieldsInput } from '../../../gql/schema-types.js';
import { TIMELESS_DATE_REGEX } from '../../../helpers/consts.js';
import { useGetFinancialEntities } from '../../../hooks/use-get-financial-entities.js';
import { t } from '../../../i18n/index.js';
import { isKeptFile } from '../../../lib/kept-files.js';
import { usePortalContainer } from '../../../providers/portal-container.js';
import type { EditDocumentQuery } from '../../../relay/__generated__/EditDocumentQuery.graphql.js';
import { MonthPickerInput } from '../../common/inputs/month-picker-input.js';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { FormSection, FULL_ROW } from '../form-panel/index.js';
import { ComboBox, CurrencyInput, DatePickerInput, NumberInput } from '../index.js';

/** The types whose financial fields (date, parties, amounts) are shown for editing. */
const FINANCIAL_DOCUMENT_TYPES: ReadonlySet<DocumentType> = new Set([
  DocumentType.Invoice,
  DocumentType.Receipt,
  DocumentType.InvoiceReceipt,
  DocumentType.Proforma,
  DocumentType.CreditInvoice,
]);

export interface ModifyDocumentFieldsProps {
  formManager: UseFormReturn<
    UpdateDocumentFieldsInput | InsertDocumentInput,
    unknown,
    UpdateDocumentFieldsInput | InsertDocumentInput
  >;
  document?: EditDocumentQuery['response']['documentById'];
  defaultCurrency?: Currency;
}

export const ModifyDocumentFields = ({
  formManager,
  document,
  defaultCurrency,
}: ModifyDocumentFieldsProps): ReactElement => {
  const { control, trigger } = formManager;
  // These fields render inside a FormPanel, whose focus-trapping dialog blocks interaction with
  // anything portaled to `document.body`. See `usePortalContainer`.
  const portalContainer = usePortalContainer();

  const { selectableFinancialEntities: financialEntities, fetching: fetchingFinancialEntities } =
    useGetFinancialEntities();

  // Financial metadata may already be stored on the document row even when it is currently
  // classified as "Unprocessed"/"Other" (e.g. a document inserted carrying full data but
  // categorized as "other"). The edit query now selects these fields on every document type, so
  // read them regardless of the current type to immediately pre-fill the stored values when
  // switching to a financial type instead of showing empty fields.
  const processedDoc = document ?? undefined;

  // `useWatch` rather than `watch`: the form is created before the document loads, so the type is
  // only known once the field below registers its default, and `watch` does not re-render for that.
  const type = useWatch({ control, name: 'documentType' }) ?? document?.documentType;
  const showExtendedFields = !!type && FINANCIAL_DOCUMENT_TYPES.has(type);

  // The currency of the amount is the currency of the whole document.
  const currency = document?.amount?.currency ?? defaultCurrency ?? Currency.Ils;
  const amountCurrency = useWatch({ control, name: 'amount.currency' }) ?? currency;

  return (
    <>
      <FormSection title={t('Document')}>
        <FormField
          name="documentType"
          control={control}
          rules={{ required: t('Required') }}
          defaultValue={document?.documentType ?? DocumentType.Unprocessed}
          render={({ field }): ReactElement => (
            <FormItem>
              <FormLabel>{t('Type')}</FormLabel>
              <Select onValueChange={field.onChange} value={field.value ?? undefined}>
                <FormControl>
                  <SelectTrigger className="w-full truncate">
                    <SelectValue placeholder={t('Select type')} />
                  </SelectTrigger>
                </FormControl>
                <SelectContent
                  onClick={event => event.stopPropagation()}
                  container={portalContainer}
                >
                  {Object.entries(DocumentType).map(([label, value]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
        {showExtendedFields && (
          <>
            <FormField
              name="date"
              control={control}
              defaultValue={processedDoc?.date}
              rules={{
                pattern: {
                  value: TIMELESS_DATE_REGEX,
                  message: t('Date must be in format yyyy-mm-dd'),
                },
              }}
              render={({ field, fieldState }): ReactElement => (
                <FormItem>
                  <FormLabel>{t('Date')}</FormLabel>
                  <FormControl>
                    <DatePickerInput
                      value={field.value ?? undefined}
                      onChange={date => {
                        if (date !== field.value) field.onChange(date);
                      }}
                      aria-invalid={!!fieldState.error}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              name="serialNumber"
              control={control}
              defaultValue={processedDoc?.serialNumber}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Serial Number')}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      value={!field || field.value === 'Missing' ? '' : field.value!}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              name="allocationNumber"
              control={control}
              defaultValue={processedDoc?.allocationNumber}
              rules={{
                pattern: {
                  value: /^\d{9}$/,
                  message: t('Allocation number must be 9 characters long'),
                },
              }}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Allocation Number')}</FormLabel>
                  <FormControl>
                    <Input {...field} value={field.value ?? undefined} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        )}
      </FormSection>

      {showExtendedFields && (
        <FormSection title={t('Issued by and to')}>
          <FormField
            name="creditorId"
            control={control}
            defaultValue={processedDoc?.creditor?.id}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Creditor')}</FormLabel>
                <ComboBox
                  {...field}
                  data={financialEntities}
                  value={field.value ?? undefined}
                  disabled={fetchingFinancialEntities}
                  placeholder={t('Select business')}
                  formPart
                />
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            name="debtorId"
            control={control}
            defaultValue={processedDoc?.debtor?.id}
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Debtor')}</FormLabel>
                <ComboBox
                  {...field}
                  data={financialEntities}
                  value={field.value ?? undefined}
                  disabled={fetchingFinancialEntities}
                  placeholder={t('Select business')}
                  formPart
                />
                <FormMessage />
              </FormItem>
            )}
          />
        </FormSection>
      )}

      <FormSection title={t('Amounts and VAT')}>
        {showExtendedFields && (
          <>
            <FormField
              name="amount.raw"
              control={control}
              defaultValue={processedDoc?.amount?.raw}
              render={({ field }): ReactElement => (
                <FormItem>
                  <FormLabel>{t('Amount')}</FormLabel>
                  <Controller
                    name="amount.currency"
                    control={control}
                    defaultValue={currency}
                    render={({ field: currencyField }): ReactElement => (
                      <FormControl>
                        <CurrencyInput
                          {...field}
                          currencyCodeProps={{ ...currencyField, label: t('Currency') }}
                        />
                      </FormControl>
                    )}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              name="vat.raw"
              control={control}
              defaultValue={processedDoc?.vat?.raw}
              render={({ field }): ReactElement => (
                <FormItem>
                  <FormLabel>{t('VAT')}</FormLabel>
                  <Controller
                    name="vat.currency"
                    control={control}
                    defaultValue={currency}
                    render={({ field: currencyField }): ReactElement => (
                      <FormControl>
                        <CurrencyInput
                          {...field}
                          currencyCodeProps={{
                            ...currencyField,
                            label: t('Currency'),
                            disabled: true,
                          }}
                        />
                      </FormControl>
                    )}
                  />
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              name="noVatAmount"
              control={control}
              defaultValue={processedDoc?.noVatAmount ?? undefined}
              render={({ field }): ReactElement => (
                <FormItem>
                  <FormLabel>{t('Amount without VAT')}</FormLabel>
                  <FormControl>
                    <CurrencyInput
                      {...field}
                      value={field.value ?? undefined}
                      currencyCodeProps={{
                        value: amountCurrency,
                        label: t('Currency'),
                        disabled: true,
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              name="vatReportDateOverride"
              control={control}
              defaultValue={processedDoc?.vatReportDateOverride}
              rules={{
                pattern: {
                  value: TIMELESS_DATE_REGEX,
                  message: t('Date must be in format yyyy-mm-dd'),
                },
              }}
              render={({ field }): ReactElement => (
                <FormItem>
                  <FormLabel>{t('VAT report date')}</FormLabel>
                  <FormControl>
                    <MonthPickerInput
                      {...field}
                      value={field.value ? new Date(field.value) : undefined}
                      onChange={date => {
                        trigger('vatReportDateOverride');
                        field.onChange(date ? `${format(date, 'yyyy-MM')}-15` : undefined);
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        )}
        <FormField
          name="exchangeRateOverride"
          control={control}
          defaultValue={processedDoc?.exchangeRateOverride}
          render={({ field }): ReactElement => (
            <FormItem>
              <FormLabel>
                {t('Exchange Rate Override')}
                <span className="text-xs text-muted-foreground">
                  {`(${amountCurrency} → ${Currency.Ils})`}
                </span>
              </FormLabel>
              <FormControl>
                <NumberInput
                  className="text-end tabular-nums"
                  onValueChange={value => field.onChange(Number(value))}
                  value={field.value ?? undefined}
                  hideControls
                  decimalScale={5}
                  thousandSeparator=","
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </FormSection>

      <FormSection title={t('Notes')}>
        <FormField
          name="description"
          control={control}
          defaultValue={document?.description}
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
          name="remarks"
          control={control}
          defaultValue={document?.remarks}
          render={({ field }) => (
            <FormItem className={FULL_ROW}>
              <FormLabel>{t('Remarks')}</FormLabel>
              <FormControl>
                <Input {...field} value={field.value ?? ''} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </FormSection>

      {/* A file that Accounter keeps is the document itself: no link can take its place. */}
      {!isKeptFile(document?.image) && !isKeptFile(document?.file) && (
        <FormSection title={t('File links')}>
          <FormField
            name="image"
            control={control}
            defaultValue={document?.image}
            render={({ field }) => (
              <FormItem className={FULL_ROW}>
                <FormLabel>{t('Image URL')}</FormLabel>
                <FormControl>
                  <Input {...field} value={field.value?.toString()} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            name="file"
            control={control}
            defaultValue={document?.file}
            render={({ field }) => (
              <FormItem className={FULL_ROW}>
                <FormLabel>{t('File URL')}</FormLabel>
                <FormControl>
                  <Input {...field} value={field.value?.toString()} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </FormSection>
      )}
    </>
  );
};
