import { useContext, useEffect, useMemo, type ReactElement } from 'react';
import { format } from 'date-fns';
import {
  useForm,
  type Control,
  type ControllerRenderProps,
  type Path,
  type SubmitHandler,
} from 'react-hook-form';
import { Currency, type SalaryRecordInput } from '../../../gql/schema-types.js';
import {
  relevantDataPicker,
  UUID_REGEX,
  type MakeBoolean,
  type TimelessDateString,
} from '../../../helpers/index.js';
import { useGetBusinesses } from '../../../hooks/use-get-businesses.js';
import { useGetEmployees } from '../../../hooks/use-get-employees.js';
import { useGetFunds } from '../../../hooks/use-get-funds.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-context.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { MonthPickerInput } from '../../common/inputs/month-picker-input.js';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../../ui/form.js';
import { Input } from '../../ui/input.js';
import { FormPanelForm, FormSection, FULL_ROW } from '../form-panel/index.js';
import { CurrencyInput } from '../index.js';
import { NumberInput } from '../inputs/number-input.js';

type Props = {
  isNewInsert: boolean;
  defaultValues?: SalaryRecordInput;
  month?: string;
  /** Saves the record, or closes the form when it is given none. */
  onDone: (salaryRecord?: SalaryRecordInput) => Promise<void> | void;
  isModifying?: boolean;
};

const toOption = ({ id, name }: { id: string; name: string }) => ({ value: id, label: name });

export const ModifySalaryRecord = ({
  isNewInsert = true,
  defaultValues,
  month,
  onDone,
  isModifying,
}: Props): ReactElement => {
  const { selectableBusinesses: businesses, fetching: fetchingBusinesses } = useGetBusinesses();
  const { userContext } = useContext(UserContext);
  const { pensionFunds, trainingFunds, fetching: fetchingFunds } = useGetFunds();
  const { employees, fetching: employeesFetching } = useGetEmployees();
  const pensionFundOptions = useMemo(() => pensionFunds.map(toOption), [pensionFunds]);
  const trainingFundOptions = useMemo(() => trainingFunds.map(toOption), [trainingFunds]);
  const employeeOptions = useMemo(
    () =>
      employees
        // stands for several employees paid together in old records
        .filter(({ name }) => !name.toLocaleLowerCase().includes('batched'))
        .map(toOption),
    [employees],
  );

  const defaultMonth = defaultValues?.month ?? month;
  const formManager = useForm<SalaryRecordInput>({
    defaultValues: {
      ...(isNewInsert ? { jobPercentage: 100 } : {}),
      ...defaultValues,
      month: defaultMonth,
    },
  });

  const {
    control,
    formState: { dirtyFields: dirtySalaryRecordFields },
    setValue,
  } = formManager;

  useEffect(() => {
    if (!defaultValues?.employer && userContext?.context.adminBusinessId) {
      setValue('employer', userContext.context.adminBusinessId);
    }
  }, [setValue, defaultValues?.employer, userContext?.context.adminBusinessId]);

  const onSalaryRecordSubmit: SubmitHandler<SalaryRecordInput> = async data => {
    // A new record is everything in the form, what it was prefilled with included.
    const dataToUpdate = isNewInsert
      ? data
      : relevantDataPicker(data, dirtySalaryRecordFields as MakeBoolean<typeof data>);

    if (dataToUpdate && Object.keys(dataToUpdate).length > 0) {
      if (!isNewInsert) {
        if (!defaultValues) {
          return;
        }
        dataToUpdate.employeeId ??= defaultValues.employeeId;
        dataToUpdate.month ??= defaultValues.month;
      }
      await onDone(dataToUpdate as SalaryRecordInput);
    } else {
      await onDone();
    }
  };

  function onSelectMonth(date: Date | null): void {
    if (!date) {
      return;
    }
    setValue('month', format(date, 'yyyy-MM-dd') as TimelessDateString, {
      shouldDirty: true,
      shouldTouch: true,
    });
  }

  return (
    <FormPanelForm
      form={formManager}
      onSubmit={onSalaryRecordSubmit}
      saving={!!isModifying}
      submitLabel={isNewInsert ? t('Add salary record') : undefined}
    >
      <FormSection title={t('Employee and month')}>
        <SalaryChoiceField
          control={control}
          name="employeeId"
          label={t('Employee')}
          options={employeeOptions}
          disabled={employeesFetching}
          required
        />
        <FormField
          name="month"
          control={control}
          rules={{ required: t('Required') }}
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Month')}</FormLabel>
              <FormControl>
                <MonthPickerInput
                  value={field.value ? new Date(field.value) : null}
                  onChange={onSelectMonth}
                  onBlur={field.onBlur}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <SalaryChoiceField
          control={control}
          name="employer"
          label={t('Employer')}
          options={businesses}
          disabled={fetchingBusinesses}
          required
        />
        <FormField
          name="chargeId"
          control={control}
          rules={{
            pattern: { value: UUID_REGEX, message: t('Invalid UUID') },
          }}
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Charge ID')}</FormLabel>
              <FormControl>
                <Input {...field} value={field.value ?? ''} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </FormSection>

      <FormSection title={t('Pay')}>
        <SalaryAmountField
          control={control}
          name="directPaymentAmount"
          label={t('Direct Payment')}
          required
        />
        <SalaryAmountField control={control} name="baseSalary" label={t('Base Salary')} />
        <SalaryAmountField
          control={control}
          name="globalAdditionalHours"
          label={t('Global Additional Hours')}
        />
        <SalaryAmountField control={control} name="bonus" label={t('Bonus')} />
        <SalaryAmountField control={control} name="gift" label={t('Gift')} />
        <SalaryAmountField
          control={control}
          name="travelAndSubsistence"
          label={t('Travel and Subsistence')}
        />
        <SalaryAmountField control={control} name="recovery" label={t('Recovery')} />
        <SalaryAmountField control={control} name="vacationTakeout" label={t('Vacation Takeout')} />
        <SalaryAmountField control={control} name="reserveDutyPay" label={t('Reserve Duty Pay')} />
        <SalaryAmountField
          control={control}
          name="voluntaryDeductions"
          label={t('Voluntary Deductions')}
        />
      </FormSection>

      <FormSection title={t('Pension and severance')}>
        <SalaryChoiceField
          control={control}
          name="pensionFundId"
          label={t('Pension Fund')}
          options={pensionFundOptions}
          disabled={fetchingFunds}
          fullRow
        />
        <SalaryAmountField
          control={control}
          name="pensionEmployeeAmount"
          label={t('Pension Employee Amount')}
        />
        <SalaryNumberField
          control={control}
          name="pensionEmployeePercentage"
          label={t('Pension Employee Percentage')}
          suffix="%"
        />
        <SalaryAmountField
          control={control}
          name="pensionEmployerAmount"
          label={t('Pension Employer Amount')}
        />
        <SalaryNumberField
          control={control}
          name="pensionEmployerPercentage"
          label={t('Pension Employer Percentage')}
          suffix="%"
        />
        <SalaryAmountField
          control={control}
          name="compensationsEmployerAmount"
          label={t('Compensations Amount')}
        />
        <SalaryNumberField
          control={control}
          name="compensationsEmployerPercentage"
          label={t('Compensations Percentage')}
          suffix="%"
        />
      </FormSection>

      <FormSection title={t('Training Fund')}>
        <SalaryChoiceField
          control={control}
          name="trainingFundId"
          label={t('Training Fund')}
          options={trainingFundOptions}
          disabled={fetchingFunds}
          fullRow
        />
        <SalaryAmountField
          control={control}
          name="trainingFundEmployeeAmount"
          label={t('Training Employee Amount')}
        />
        <SalaryNumberField
          control={control}
          name="trainingFundEmployeePercentage"
          label={t('Training Employee Percentage')}
          suffix="%"
        />
        <SalaryAmountField
          control={control}
          name="trainingFundEmployerAmount"
          label={t('Training Employer Amount')}
        />
        <SalaryNumberField
          control={control}
          name="trainingFundEmployerPercentage"
          label={t('Training Employer Percentage')}
          suffix="%"
        />
      </FormSection>

      <FormSection title={t('Taxes and social security')}>
        <SalaryAmountField control={control} name="taxAmount" label={t('Income Tax')} />
        <SalaryAmountField
          control={control}
          name="healthPaymentAmount"
          label={t('Health Insurance')}
        />
        <SalaryAmountField
          control={control}
          name="socialSecurityAmountEmployee"
          label={t('Social Security - Employee')}
        />
        <SalaryAmountField
          control={control}
          name="socialSecurityAmountEmployer"
          label={t('Social Security - Employer')}
        />
        <SalaryAmountField
          control={control}
          name="zkufot"
          label={t('Notional Expense')}
          decimalScale={0}
        />
      </FormSection>

      <FormSection title={t('Work, vacation and sick days')}>
        <SalaryNumberField
          control={control}
          name="jobPercentage"
          label={t('Job %')}
          description={t('0 for a worker paid by the hour')}
          suffix="%"
        />
        <SalaryNumberField control={control} name="workDays" label={t('Work Days')} />
        <SalaryNumberField control={control} name="hours" label={t('Hours Worked')} />
        <SalaryAmountField control={control} name="hourlyRate" label={t('Hourly Rate')} />
        <SalaryNumberField
          control={control}
          name="vacationDaysAccrued"
          label={t('Vacation Days Accrued')}
        />
        <SalaryNumberField
          control={control}
          name="vacationDaysTaken"
          label={t('Vacation Days Taken')}
        />
        <SalaryNumberField
          control={control}
          name="vacationDaysRedeemed"
          label={t('Vacation Days Redeemed')}
        />
        <SalaryNumberField
          control={control}
          name="vacationDaysBalance"
          label={t('Vacation Balance (Month End)')}
        />
        <SalaryNumberField
          control={control}
          name="sicknessDaysAccrued"
          label={t('Sick Days Accrued')}
        />
        <SalaryNumberField
          control={control}
          name="sicknessDaysTaken"
          label={t('Sick Days Taken')}
        />
        <SalaryNumberField
          control={control}
          name="sicknessDaysBalance"
          label={t('Sick Balance (Month End)')}
        />
      </FormSection>
    </FormPanelForm>
  );
};

type SalaryFieldProps = {
  control: Control<SalaryRecordInput>;
  name: Exclude<Path<SalaryRecordInput>, 'month'>;
  label: string;
  /** what to know when filling it in, under the control */
  description?: string;
  required?: boolean;
  fullRow?: boolean;
};

/** A field of the record: the label, the control `children` draws, and what is wrong with it. */
function SalaryField({
  control,
  name,
  label,
  description,
  required,
  fullRow,
  children,
}: SalaryFieldProps & {
  children: (field: ControllerRenderProps<SalaryRecordInput>) => ReactElement;
}): ReactElement {
  return (
    <FormField
      name={name}
      control={control}
      rules={required ? { required: t('Required') } : undefined}
      render={({ field }) => (
        <FormItem className={fullRow ? FULL_ROW : undefined}>
          <FormLabel>{label}</FormLabel>
          {children(field as ControllerRenderProps<SalaryRecordInput>)}
          {description && <FormDescription>{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function SalaryAmountField({
  decimalScale,
  ...props
}: SalaryFieldProps & { decimalScale?: number }): ReactElement {
  return (
    <SalaryField {...props}>
      {({ value, ...field }) => (
        <FormControl>
          <CurrencyInput
            {...field}
            value={(value as number | null) ?? undefined}
            {...(decimalScale === undefined ? {} : { decimalScale })}
            currencyCodeProps={{ value: Currency.Ils, label: t('Currency'), disabled: true }}
          />
        </FormControl>
      )}
    </SalaryField>
  );
}

function SalaryNumberField({
  suffix,
  ...props
}: SalaryFieldProps & { suffix?: string }): ReactElement {
  return (
    <SalaryField {...props}>
      {({ value, ...field }) => (
        <FormControl>
          <NumberInput
            {...field}
            className="text-end tabular-nums"
            hideControls
            decimalScale={2}
            suffix={suffix}
            value={(value as number | null) ?? undefined}
          />
        </FormControl>
      )}
    </SalaryField>
  );
}

function SalaryChoiceField({
  options,
  disabled,
  ...props
}: SalaryFieldProps & {
  options: { value: string; label: string }[];
  disabled: boolean;
}): ReactElement {
  return (
    <SalaryField {...props}>
      {field => (
        <ComboBox
          {...field}
          data={options}
          value={field.value as string | null | undefined}
          disabled={disabled}
          placeholder={t('Select')}
          formPart
        />
      )}
    </SalaryField>
  );
}
