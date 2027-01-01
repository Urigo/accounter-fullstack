import { useContext, useMemo, useState, type ReactElement } from 'react';
import { Plus } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Currency, FlightClass } from '../../../gql/schema-types.js';
import { FLIGHT_CLASS_LABELS } from '../../../helpers/business-trips.js';
import { FIAT_CURRENCIES } from '../../../helpers/currency.js';
import { formatTimelessDateString } from '../../../helpers/dates.js';
import { shrinkPhoto } from '../../../helpers/shrink-photo.js';
import { useReadMyReceipt, type OpenedTrip } from '../../../hooks/use-my-expenses.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-context.js';
import { FormPanel, FormPanelForm, FormSection, FULL_ROW } from '../../common/form-panel/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { CurrencyInput } from '../../common/inputs/currency-input.js';
import { NumberInput } from '../../common/inputs/number-input.js';
import { Button } from '../../ui/button.js';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Switch } from '../../ui/switch.js';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { Textarea } from '../../ui/textarea.js';
import { formatDates } from '../labels.js';
import {
  detailsNeeded,
  expenseFormSchema,
  expenseInput,
  filledFromReceipt,
  initialExpense,
  missingForApproval,
  typesFor,
  type ExpenseFormValues,
  type FormExpense,
  type FormExpenseType,
} from './expense-form-model.js';
import { NewTripDialog } from './new-trip-dialog.js';
import { ReceiptField } from './receipt-field.js';

export type FormTrip = {
  readonly id: string;
  readonly businessTripId: string;
  readonly name: string;
  readonly fromDate: string | null | undefined;
  readonly toDate: string | null | undefined;
};

const FLIGHT_CLASSES = [
  FlightClass.Economy,
  FlightClass.PremiumEconomy,
  FlightClass.Business,
  FlightClass.FirstClass,
];

type Props = {
  /** The expense to correct; null for a new one */
  expense: FormExpense | null;
  /** Whose it is, when the bookkeeper writes it for them */
  employeeName?: string;
  types: readonly FormExpenseType[];
  trips: readonly FormTrip[];
  /** The trip a new expense starts on */
  businessTripId?: string | null;
  saving: boolean;
  /** Whether it can be kept for later without sending it */
  canSaveForLater?: boolean;
  /** Whether a trip can be opened from here: the caller's own */
  canOpenTrip?: boolean;
  /** Whether it can be sent without a receipt its type asks for: the bookkeeper may, when it is lost */
  receiptOptional?: boolean;
  submitLabel: string;
  onSave: (
    save: { input: ReturnType<typeof expenseInput>; receipt: File | null },
    send: boolean,
  ) => Promise<boolean>;
  onClose: () => void;
  onTripOpened?: () => void;
};

/** One expense: the receipt first, since most of the rest can be read from it. */
export function ExpenseFormPanel({
  expense,
  employeeName,
  types,
  trips,
  businessTripId = null,
  saving,
  canSaveForLater = false,
  canOpenTrip = false,
  receiptOptional = false,
  submitLabel,
  onSave,
  onClose,
  onTripOpened,
}: Props): ReactElement {
  const { userContext } = useContext(UserContext);
  const localCurrency = userContext?.context.defaultLocalCurrency || Currency.Ils;
  const form = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseFormSchema),
    defaultValues: initialExpense(expense, {
      currency: localCurrency as Currency,
      businessTripId,
    }),
  });
  const { control, setValue, setError, clearErrors, getValues } = form;
  const [onTrip, typeId, currency, flightClass, isFuel, receipt] = useWatch({
    control,
    name: ['onTrip', 'typeId', 'currency', 'flightClass', 'isFuel', 'receipt'],
  });
  const { reading, readMyReceipt } = useReadMyReceipt();
  const [readNote, setReadNote] = useState<string | null>(null);
  const [openingTrip, setOpeningTrip] = useState(false);
  // a trip that was just opened, until the list of the screen has it
  const [openedTrips, setOpenedTrips] = useState<OpenedTrip[]>([]);

  const type = types.find(({ id }) => id === typeId);
  const needed = detailsNeeded({ onTrip, isFuel, flightClass }, type);
  const typeOptions = useMemo(
    () => typesFor(types, onTrip).map(({ id, name }) => ({ value: id, label: name })),
    [types, onTrip],
  );
  const tripOptions = useMemo(() => {
    const known = new Set(trips.map(({ id }) => id));
    return [...openedTrips.filter(({ id }) => !known.has(id)), ...trips].map(trip => ({
      value: trip.businessTripId,
      label: trip.name,
      description: formatDates(trip.fromDate ?? null, trip.toDate ?? null),
    }));
  }, [trips, openedTrips]);
  const hasSavedReceipt = !!expense?.receiptUrl || !!expense?.receiptImageUrl;

  async function pickReceipt(picked: File): Promise<void> {
    const file = await shrinkPhoto(picked);
    setValue('receipt', file, { shouldDirty: true });
    clearErrors('receipt');
    setReadNote(null);
    const read = await readMyReceipt(file);
    if (getValues('receipt') !== file) {
      // replaced while it was read
      return;
    }
    if (!read) {
      setReadNote(t('The receipt could not be read, so fill in the details yourself.'));
      return;
    }
    const filled = filledFromReceipt(getValues(), read, {
      localCurrency,
      today: formatTimelessDateString(new Date()),
    });
    for (const [name, value] of Object.entries(filled)) {
      setValue(name as keyof ExpenseFormValues, value, { shouldDirty: true, shouldValidate: true });
    }
    setReadNote(
      Object.keys(filled).length > 0
        ? t('Filled in from the receipt. Check the details before you send.')
        : t('Nothing new was found on the receipt.'),
    );
  }

  async function save(values: ExpenseFormValues, send: boolean): Promise<void> {
    if (send) {
      const missing = Object.entries(
        missingForApproval(values, type, hasSavedReceipt || receiptOptional),
      );
      for (const [index, [name, message]] of missing.entries()) {
        setError(name as keyof ExpenseFormValues, { message }, { shouldFocus: index === 0 });
      }
      if (missing.length > 0) {
        return;
      }
    }
    const saved = await onSave(
      {
        input: expenseInput(values, type, { id: expense?.id ?? null, localCurrency }),
        receipt: values.receipt,
      },
      send,
    );
    if (saved) {
      onClose();
    }
  }

  function chooseWhere(trip: boolean): void {
    setValue('onTrip', trip, { shouldDirty: true });
    clearErrors('businessTripId');
    if (!typesFor(types, trip).some(({ id }) => id === getValues('typeId'))) {
      setValue('typeId', '');
    }
    if (trip && !getValues('businessTripId') && tripOptions.length === 1) {
      setValue('businessTripId', tripOptions[0].value);
    }
  }

  return (
    <FormPanel
      onClose={onClose}
      title={expense ? t('Correct the expense') : t('Add an expense')}
      description={employeeName}
    >
      <FormPanelForm
        form={form}
        onSubmit={values => save(values, true)}
        saving={saving}
        submitLabel={submitLabel}
        otherAction={
          canSaveForLater
            ? canSave => (
                <Button
                  type="button"
                  variant="outline"
                  disabled={!canSave}
                  onClick={form.handleSubmit(values => save(values, false))}
                >
                  {t('Save for later')}
                </Button>
              )
            : undefined
        }
      >
        <FormSection title={t('Receipt')}>
          <FormField
            control={control}
            name="receipt"
            render={({ field, fieldState }) => (
              <div className={FULL_ROW}>
                <ReceiptField
                  ref={field.ref}
                  file={receipt}
                  savedUrl={expense?.receiptUrl ?? null}
                  savedImageUrl={expense?.receiptImageUrl ?? null}
                  reading={reading}
                  note={readNote}
                  error={fieldState.error?.message}
                  onPick={file => void pickReceipt(file)}
                />
              </div>
            )}
          />
        </FormSection>

        <FormSection title={t('What it was')}>
          <div className={FULL_ROW}>
            <Tabs
              value={onTrip ? 'trip' : 'local'}
              onValueChange={value => chooseWhere(value === 'trip')}
            >
              <TabsList className="w-full" aria-label={t('What the expense is for')}>
                <TabsTrigger value="local">{t('Office or local')}</TabsTrigger>
                <TabsTrigger value="trip">{t('Business trip abroad')}</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          {onTrip && (
            <FormField
              control={control}
              name="businessTripId"
              render={({ field }) => (
                <FormItem className={FULL_ROW}>
                  <FormLabel>{t('Trip')}</FormLabel>
                  <div className="flex gap-2">
                    <div className="min-w-0 flex-1">
                      <ComboBox
                        {...field}
                        data={tripOptions}
                        value={field.value}
                        onChange={value => field.onChange(value ?? '')}
                        formPart
                        placeholder={
                          tripOptions.length > 0 ? t('Choose the trip') : t('No trips yet')
                        }
                      />
                    </div>
                    {canOpenTrip && (
                      <Button type="button" variant="outline" onClick={() => setOpeningTrip(true)}>
                        <Plus className="size-4" />
                        {t('New trip')}
                      </Button>
                    )}
                  </div>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          <FormField
            control={control}
            name="typeId"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Type')}</FormLabel>
                <ComboBox
                  {...field}
                  data={typeOptions}
                  value={field.value}
                  onChange={value => field.onChange(value ?? '')}
                  formPart
                  placeholder={t('Choose what this was')}
                />
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="date"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Date')}</FormLabel>
                <FormControl>
                  <Input type="date" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          {needed.flight && (
            <FormField
              control={control}
              name="flightClass"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Flight class')}</FormLabel>
                  <Select value={field.value ?? ''} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="w-full" ref={field.ref} onBlur={field.onBlur}>
                        <SelectValue placeholder={t('Choose the class')} />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {FLIGHT_CLASSES.map(value => (
                        <SelectItem key={value} value={value}>
                          {FLIGHT_CLASS_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
          {needed.businessClassPrice && (
            <NumberField
              control={control}
              name="businessClassPriceUsd"
              label={t('Price of a business class ticket ($)')}
              description={t(
                'On the same flight, if you know it. It decides how much is deductible.',
              )}
              decimals={2}
            />
          )}
          {needed.nights && (
            <NumberField control={control} name="nights" label={t('Nights on this bill')} />
          )}
          {needed.car && (
            <FormField
              control={control}
              name="isFuel"
              render={({ field }) => (
                <FormItem className="flex h-9 items-center gap-3 self-end">
                  <FormControl>
                    <Switch
                      ref={field.ref}
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      onBlur={field.onBlur}
                    />
                  </FormControl>
                  <FormLabel>{t('This is fuel for the rented car')}</FormLabel>
                </FormItem>
              )}
            />
          )}
          {needed.days && (
            <NumberField control={control} name="rentalDays" label={t('Days the car was rented')} />
          )}
        </FormSection>

        <FormSection title={t('How much')}>
          <FormField
            control={control}
            name="amount"
            render={({ field, fieldState }) => (
              <FormItem>
                <FormField
                  control={control}
                  name="currency"
                  render={({ field: currencyField }) => (
                    <CurrencyInput
                      label={t('Amount paid')}
                      ref={field.ref}
                      name={field.name}
                      onBlur={field.onBlur}
                      value={field.value}
                      onValueChange={field.onChange}
                      thousandSeparator=","
                      inputMode="decimal"
                      min={0}
                      error={fieldState.error?.message}
                      currencyCodeProps={{
                        value: currencyField.value,
                        onChange: value => value && currencyField.onChange(value),
                        currencies: FIAT_CURRENCIES,
                      }}
                    />
                  )}
                />
                <FormDescription>
                  {t('In another currency? Enter what your card was charged.')}
                </FormDescription>
              </FormItem>
            )}
          />
          {currency === localCurrency && (
            <NumberField
              control={control}
              name="vat"
              label={t('VAT in it')}
              description={t('Leave empty if the receipt shows none.')}
              decimals={2}
            />
          )}
          <FormField
            control={control}
            name="merchant"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Merchant')}</FormLabel>
                <FormControl>
                  <Input {...field} />
                </FormControl>
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="description"
            render={({ field }) => (
              <FormItem className={FULL_ROW}>
                <FormLabel>{t('Comment')}</FormLabel>
                <FormControl>
                  <Textarea
                    rows={2}
                    {...field}
                    placeholder={t('Who was there, or what it was for')}
                  />
                </FormControl>
              </FormItem>
            )}
          />
        </FormSection>
        {/* Outside the fields' own labels, and mounted only while it is used. */}
        {openingTrip && (
          <NewTripDialog
            onClose={() => setOpeningTrip(false)}
            onOpened={trip => {
              setOpeningTrip(false);
              setOpenedTrips(opened => [trip, ...opened]);
              setValue('businessTripId', trip.businessTripId, {
                shouldDirty: true,
                shouldValidate: true,
              });
              onTripOpened?.();
            }}
          />
        )}
      </FormPanelForm>
    </FormPanel>
  );
}

function NumberField({
  control,
  name,
  label,
  description,
  decimals = 0,
}: {
  control: ReturnType<typeof useForm<ExpenseFormValues>>['control'];
  name: 'vat' | 'nights' | 'rentalDays' | 'businessClassPriceUsd';
  label: string;
  description?: string;
  decimals?: number;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FormItem>
          <Label htmlFor={`expense-${name}`}>{label}</Label>
          <NumberInput
            id={`expense-${name}`}
            ref={field.ref}
            name={field.name}
            onBlur={field.onBlur}
            value={field.value}
            onValueChange={field.onChange}
            decimalScale={decimals}
            min={0}
            thousandSeparator=","
            inputMode={decimals > 0 ? 'decimal' : 'numeric'}
            hideControls
            error={fieldState.error?.message}
          />
          {description && <FormDescription>{description}</FormDescription>}
        </FormItem>
      )}
    />
  );
}
