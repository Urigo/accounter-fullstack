import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Plus, X } from 'lucide-react';
import { useForm, type Control } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  BillingCycle,
  Currency,
  DocumentType,
  Product,
  SubscriptionPlan,
  type ContractClearableField,
  type UpdateContractInput,
} from '../../gql/schema-types.js';
import { productName, standardBillingCycle, standardPlan } from '../../helpers/contracts.js';
import type { TimelessDateString } from '../../helpers/dates.js';
import { getDocumentNameFromType } from '../../helpers/documents.js';
import { formatCompactNumber } from '../../helpers/numbers.js';
import { useCreateContract } from '../../hooks/use-create-contract.js';
import { useGetAllClients } from '../../hooks/use-get-all-clients.js';
import { useUpdateContract } from '../../hooks/use-update-contract.js';
import { t } from '../../i18n/index.js';
import {
  FormPanel,
  FormPanelForm,
  FormSection,
  FULL_ROW,
  SwitchField,
  SwitchList,
} from '../common/form-panel/index.js';
import { ComboBox } from '../common/index.js';
import { CurrencyInput } from '../common/inputs/currency-input.js';
import { Badge } from '../ui/badge.js';
import { Button } from '../ui/button.js';
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '../ui/form.js';
import { Input } from '../ui/input.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select.js';
import { Textarea } from '../ui/textarea.js';
import { nextTerm, type Contract } from './contracts-model.js';

/** What the form reads of a contract, from whichever list it was opened. */
export type FormContract = Omit<Contract, 'annualValue' | 'issueBlocker' | ' $fragmentType'>;

export type ContractFormTarget =
  | { mode: 'new'; client?: { id: string; name?: string } }
  /** Renewing starts from the next term, and retires the original. */
  | { mode: 'edit' | 'renew' | 'duplicate'; contract: FormContract };

/**
 * A limit below this is almost certainly a value typed in millions (a 500M plan entered as `500`):
 * a hint, not an error, since the server accepts any non-negative value.
 */
const LOOKS_LIKE_MILLIONS_BELOW = 1_000_000n;

const contractFormSchema = z
  .object({
    clientId: z.string().min(1, t('Client is required')),
    startDate: z.iso.date(t('Start date is required')),
    endDate: z.iso.date(t('End date is required')),
    purchaseOrders: z.array(z.string()),
    amount: z
      .number(t('Payment amount is required'))
      .min(0, t('Payment amount must be non-negative')),
    currency: z.enum(Currency, t('Currency is required')),
    product: z.enum(Product).optional(),
    plan: z.enum(SubscriptionPlan).optional(),
    billingCycle: z.enum(BillingCycle, t('Billing cycle is required')),
    documentType: z.enum(DocumentType),
    operationsLimit: z.bigint(),
    msCloud: z.url(t('Enter a full link, with https://')).or(z.literal('')),
    remarks: z.string(),
    isActive: z.boolean(),
    deactivateOriginal: z.boolean(),
  })
  .refine(({ startDate, endDate }) => endDate >= startDate, {
    path: ['endDate'],
    message: t('The end date is before the start date'),
  });

type ContractFormValues = z.infer<typeof contractFormSchema>;

function initialValues(target: ContractFormTarget): ContractFormValues {
  if (target.mode === 'new') {
    return {
      clientId: target.client?.id ?? '',
      startDate: '',
      endDate: '',
      purchaseOrders: [],
      amount: 0,
      currency: Currency.Usd,
      product: Product.Hive,
      plan: undefined,
      billingCycle: BillingCycle.Annual,
      documentType: DocumentType.Proforma,
      operationsLimit: 0n,
      msCloud: '',
      remarks: '',
      isActive: true,
      deactivateOriginal: false,
    };
  }
  const { contract } = target;
  return {
    clientId: contract.client.id,
    startDate: contract.startDate,
    endDate: contract.endDate,
    purchaseOrders: [...contract.purchaseOrders],
    amount: contract.amount.raw,
    currency: contract.amount.currency as Currency,
    product: (contract.product as Product | null) ?? undefined,
    plan: (contract.plan as SubscriptionPlan | null) ?? undefined,
    billingCycle: contract.billingCycle as BillingCycle,
    documentType: contract.documentType as DocumentType,
    // A BigInt arrives as JSON.
    operationsLimit: BigInt(contract.operationsLimit),
    msCloud: contract.msCloud ? String(contract.msCloud) : '',
    remarks: contract.remarks ?? '',
    isActive: contract.isActive,
    deactivateOriginal: false,
  };
}

type Dirty = Partial<Record<keyof ContractFormValues, unknown>>;

/** Only what was changed, so an edit does not undo what someone else saved meanwhile. */
export function contractChanges(values: ContractFormValues, dirty: Dirty): UpdateContractInput {
  const clearFields: ContractClearableField[] = [];
  if (dirty.remarks && !values.remarks.trim()) {
    clearFields.push('REMARKS' as ContractClearableField);
  }
  if (dirty.msCloud && !values.msCloud) {
    clearFields.push('MS_CLOUD' as ContractClearableField);
  }
  return {
    ...(dirty.startDate ? { startDate: values.startDate as TimelessDateString } : {}),
    ...(dirty.endDate ? { endDate: values.endDate as TimelessDateString } : {}),
    ...(dirty.purchaseOrders ? { purchaseOrders: values.purchaseOrders } : {}),
    ...(dirty.amount || dirty.currency
      ? { amount: { raw: values.amount, currency: values.currency } }
      : {}),
    ...(dirty.product ? { product: values.product } : {}),
    ...(dirty.plan ? { plan: values.plan } : {}),
    ...(dirty.billingCycle ? { billingCycle: values.billingCycle } : {}),
    ...(dirty.documentType ? { documentType: values.documentType } : {}),
    ...(dirty.operationsLimit ? { operationsLimit: values.operationsLimit } : {}),
    ...(dirty.msCloud && values.msCloud ? { msCloud: values.msCloud } : {}),
    ...(dirty.remarks && values.remarks.trim() ? { remarks: values.remarks } : {}),
    ...(dirty.isActive ? { isActive: values.isActive } : {}),
    ...(clearFields.length > 0 ? { clearFields } : {}),
  };
}

const TITLES: Record<ContractFormTarget['mode'], string> = {
  new: t('New Contract'),
  edit: t('Edit Contract'),
  renew: t('Renew Contract'),
  duplicate: t('Duplicate Contract'),
};

type Props = {
  target: ContractFormTarget;
  onClose: () => void;
  /** After a contract was added: an edited one updates wherever it is shown by itself. */
  onSaved: () => void;
};

/** Creates, edits, renews or duplicates a client's contract, in a side panel. */
export function ContractFormPanel({ target, onClose, onSaved }: Props): ReactElement {
  const clientName =
    target.mode === 'new' ? target.client?.name : target.contract.client.originalBusiness.name;
  return (
    <FormPanel title={TITLES[target.mode]} description={<bdi>{clientName}</bdi>} onClose={onClose}>
      <ContractForm target={target} onClose={onClose} onSaved={onSaved} />
    </FormPanel>
  );
}

function ContractForm({ target, onClose, onSaved }: Props): ReactElement {
  const { mode } = target;
  const source = target.mode === 'new' ? undefined : target.contract;
  const { updateContract, updating } = useUpdateContract();
  const { createContract, creating } = useCreateContract();

  const form = useForm<ContractFormValues>({
    resolver: zodResolver(contractFormSchema),
    defaultValues: useMemo(() => initialValues(target), [target]),
  });
  const { control, setValue } = form;
  const { dirtyFields } = form.formState;

  // What differs from the original is set as a change, so the form can be saved as it opens.
  useEffect(() => {
    if (!source || mode === 'edit') {
      return;
    }
    const term =
      mode === 'renew'
        ? nextTerm(source.startDate, source.endDate)
        : { startDate: '', endDate: '' };
    setValue('startDate', term.startDate, { shouldDirty: true });
    setValue('endDate', term.endDate, { shouldDirty: true });
    if (!source.isActive) {
      setValue('isActive', true, { shouldDirty: true });
    }
    if (mode === 'renew' && source.isActive) {
      setValue('deactivateOriginal', true, { shouldDirty: true });
    }
  }, [source, mode, setValue]);

  const onSubmit = async (values: ContractFormValues): Promise<void> => {
    if (source && mode === 'edit') {
      if (
        await updateContract({ contractId: source.id, input: contractChanges(values, dirtyFields) })
      ) {
        onClose();
      }
      return;
    }
    const created = await createContract({
      input: {
        clientId: values.clientId,
        startDate: values.startDate as TimelessDateString,
        endDate: values.endDate as TimelessDateString,
        purchaseOrders: values.purchaseOrders,
        amount: { raw: values.amount, currency: values.currency },
        product: values.product,
        plan: values.plan,
        billingCycle: values.billingCycle,
        documentType: values.documentType,
        operationsLimit: values.operationsLimit,
        msCloud: values.msCloud || null,
        remarks: values.remarks.trim() || null,
        isActive: values.isActive,
        deactivateContracts: source && values.deactivateOriginal ? [source.id] : undefined,
      },
    });
    // The hooks report a failure: the form stays open with what was entered.
    if (created) {
      onSaved();
      onClose();
    }
  };

  return (
    <FormPanelForm
      form={form}
      onSubmit={onSubmit}
      saving={updating || creating}
      submitLabel={mode === 'edit' ? t('Save') : t('Create Contract')}
    >
      {target.mode === 'new' && !target.client && <ClientSection control={control} />}

      <FormSection title={t('Term')}>
        <DateField control={control} name="startDate" label={t('Start Date')} />
        <DateField control={control} name="endDate" label={t('End Date')} />
        <SwitchList className={FULL_ROW}>
          <SwitchField
            control={control}
            name="isActive"
            label={t('Active')}
            description={t('Active contracts are billed, even after their end date')}
          />
          {source?.isActive && mode !== 'edit' && (
            <SwitchField
              control={control}
              name="deactivateOriginal"
              label={t('Mark the original as inactive')}
              description={t('With two active contracts, a client could be billed twice')}
            />
          )}
        </SwitchList>
      </FormSection>

      <FormSection title={t('What is sold')}>
        <SelectField
          control={control}
          name="product"
          label={t('Product')}
          options={Object.values(Product)}
          nameOf={productName}
        />
        <SelectField
          control={control}
          name="plan"
          label={t('Subscription Plan')}
          options={Object.values(SubscriptionPlan)}
          nameOf={standardPlan}
        />
        <FormField
          control={control}
          name="operationsLimit"
          render={({ field }) => (
            <FormItem className={FULL_ROW}>
              <FormLabel>{t('Operations limit (operations / month)')}</FormLabel>
              <FormControl>
                <Input
                  dir="ltr"
                  inputMode="numeric"
                  placeholder="30,000,000,000"
                  {...field}
                  value={field.value > 0n ? field.value.toLocaleString('en-US') : ''}
                  onChange={event =>
                    field.onChange(BigInt(event.target.value.replace(/[^0-9]/g, '') || 0))
                  }
                />
              </FormControl>
              <FormDescription>
                {field.value > 0n
                  ? `${t('= {value} operations a month.', { value: formatCompactNumber(field.value) })} `
                  : ''}
                {t('The full number, not millions.')}
              </FormDescription>
              {field.value > 0n && field.value < LOOKS_LIKE_MILLIONS_BELOW && (
                <p className="text-sm text-hc-warning">
                  {t(
                    'Looks like millions — enter the full number (30B a month is 30,000,000,000).',
                  )}
                </p>
              )}
              <FormMessage />
            </FormItem>
          )}
        />
      </FormSection>

      <FormSection title={t('Billing')}>
        <FormField
          control={control}
          name="currency"
          render={({ field: currencyField }) => (
            <FormField
              control={control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Payment Amount')}</FormLabel>
                  <FormControl>
                    <CurrencyInput
                      {...field}
                      currencyCodeProps={{ ...currencyField, label: t('Currency') }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
        />
        <SelectField
          control={control}
          name="billingCycle"
          label={t('Billing Cycle')}
          options={Object.values(BillingCycle)}
          nameOf={standardBillingCycle}
        />
        <SelectField
          control={control}
          name="documentType"
          label={t('Default Document Type')}
          options={Object.values(DocumentType)}
          nameOf={getDocumentNameFromType}
        />
        <PurchaseOrdersField control={control} />
        <FormField
          control={control}
          name="remarks"
          render={({ field }) => (
            <FormItem className={FULL_ROW}>
              <FormLabel>{t('Default Remark')}</FormLabel>
              <FormControl>
                <Textarea
                  rows={3}
                  dir="auto"
                  placeholder={t('Enter default remark for this contract...')}
                  {...field}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={control}
          name="msCloud"
          render={({ field }) => (
            <FormItem className={FULL_ROW}>
              <FormLabel>{t('MS Cloud Link')}</FormLabel>
              <FormControl>
                <Input dir="ltr" placeholder="https://portal.azure.com/contract-id" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </FormSection>
    </FormPanelForm>
  );
}

type FormControlOf = Control<ContractFormValues>;

function ClientSection({ control }: { control: FormControlOf }): ReactElement {
  const { selectableClients, fetching } = useGetAllClients();
  return (
    <FormSection title={t('Client')}>
      <FormField
        control={control}
        name="clientId"
        render={({ field }) => (
          <FormItem className={FULL_ROW}>
            <FormLabel>{t('Client')}</FormLabel>
            <ComboBox
              {...field}
              onChange={value => field.onChange(value ?? '')}
              data={selectableClients}
              disabled={fetching}
              placeholder={t('Select client')}
              formPart
            />
            <FormMessage />
          </FormItem>
        )}
      />
    </FormSection>
  );
}

function DateField({
  control,
  name,
  label,
}: {
  control: FormControlOf;
  name: 'startDate' | 'endDate';
  label: string;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input type="date" {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

function SelectField<T extends string>({
  control,
  name,
  label,
  options,
  nameOf,
}: {
  control: FormControlOf;
  name: 'product' | 'plan' | 'billingCycle' | 'documentType';
  label: string;
  options: readonly T[];
  nameOf: (option: T) => string;
}): ReactElement {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <Select value={field.value ?? ''} onValueChange={field.onChange}>
            <FormControl>
              <SelectTrigger ref={field.ref} className="w-full">
                <SelectValue placeholder={t('Not set')} />
              </SelectTrigger>
            </FormControl>
            <SelectContent>
              {options.map(option => (
                <SelectItem key={option} value={option}>
                  {nameOf(option)}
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

function PurchaseOrdersField({ control }: { control: FormControlOf }): ReactElement {
  const [entered, setEntered] = useState('');
  return (
    <FormField
      control={control}
      name="purchaseOrders"
      render={({ field }) => {
        const add = (): void => {
          const order = entered.trim();
          if (order && !field.value.includes(order)) {
            field.onChange([...field.value, order]);
          }
          setEntered('');
        };
        return (
          <FormItem className={FULL_ROW}>
            <FormLabel>{t('Purchase Orders')}</FormLabel>
            <div className="flex gap-2">
              <FormControl>
                <Input
                  ref={field.ref}
                  placeholder={t('Add PO...')}
                  value={entered}
                  onChange={event => setEntered(event.target.value)}
                  // A number typed and not added would be lost without a word.
                  onBlur={add}
                  onKeyDown={event => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      add();
                    }
                  }}
                />
              </FormControl>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={t('Add')}
                onClick={add}
              >
                <Plus className="size-4" />
              </Button>
            </div>
            <FormDescription>{t('Documents print the last one')}</FormDescription>
            <div className="flex flex-wrap gap-2">
              {field.value.map(order => (
                <Badge key={order} variant="secondary" className="max-w-full">
                  <bdi className="truncate">{order}</bdi>
                  <button
                    type="button"
                    className="rounded-sm"
                    aria-label={t('Remove {name}', { name: order })}
                    onClick={() => field.onChange(field.value.filter(value => value !== order))}
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
            <FormMessage />
          </FormItem>
        );
      }}
    />
  );
}
