import { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { BookCopy, Edit, Plus, X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { graphql } from 'react-relay';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { CurrencyInput } from '@/components/common/inputs/currency-input.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { Label } from '@/components/ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import { Switch } from '@/components/ui/switch.js';
import { Textarea } from '@/components/ui/textarea.js';
import { BillingCycle, Currency, DocumentType, Product, SubscriptionPlan } from '@/gql/graphql.js';
import {
  getDocumentNameFromType,
  standardBillingCycle,
  standardPlan,
  type TimelessDateString,
} from '@/helpers/index.js';
import { formatCompactNumber } from '@/helpers/numbers.js';
import { useCreateContract } from '@/hooks/use-create-contract.js';
import { useUpdateContract } from '@/hooks/use-update-contract.js';
import { t } from '../../../i18n/index.js';
import type { ModifyContractDialogQuery } from '../../../relay/__generated__/ModifyContractDialogQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';

const modifyContractDialogQuery = graphql`
  query ModifyContractDialogQuery($contractId: UUID!) {
    contractsById(id: $contractId) {
      id
      startDate
      endDate
      purchaseOrders
      amount {
        raw
        currency
      }
      product
      msCloud
      billingCycle
      plan
      isActive
      remarks
      documentType
      operationsLimit
    }
  }
`;

/**
 * A limit below this is almost certainly a value typed in millions (a 500M plan
 * entered as `500`): no real plan has under a million operations a month, so
 * the dialog shows a hint — not a validation error, since the server accepts
 * any non-negative value and a tiny limit is still a legal contract.
 */
const LOOKS_LIKE_MILLIONS_BELOW = 1_000_000n;

const contractFormSchema = z.object({
  id: z.uuid().optional(),
  startDate: z.iso.date(t('Start date is required')),
  endDate: z.iso.date(t('End date is required')),
  pos: z.array(z.string()),
  paymentAmount: z.number().min(0, t('Payment amount must be non-negative')),
  paymentCurrency: z.enum(Object.values(Currency), t('Currency is required')),
  productType: z.enum(Object.values(Product)).optional(),
  msCloudLink: z.url().optional().or(z.literal('')),
  billingCycle: z.enum(Object.values(BillingCycle)).optional(),
  subscriptionPlan: z.enum(Object.values(SubscriptionPlan)).optional(),
  isActive: z.boolean(),
  defaultRemark: z.string().optional(),
  defaultDocumentType: z.enum(Object.values(DocumentType)),
  operationsLimit: z.bigint().min(BigInt(0), t('Operations limit must be non-negative')),
});

export type ContractFormValues = z.infer<typeof contractFormSchema>;

const newContractDefaultValues: ContractFormValues = {
  startDate: '',
  endDate: '',
  pos: [],
  paymentAmount: 0,
  paymentCurrency: Currency.Usd,
  productType: Product.Hive,
  msCloudLink: undefined,
  billingCycle: BillingCycle.Monthly,
  subscriptionPlan: undefined,
  isActive: true,
  defaultRemark: undefined,
  defaultDocumentType: DocumentType.Proforma,
  operationsLimit: BigInt(0),
};

interface Props {
  clientId: string;
  contract?: ContractFormValues | null;
  contractId?: string;
  onDone?: () => void;
  duplicate?: boolean;
}

export function ModifyContractDialog({ clientId, contract, contractId, onDone, duplicate }: Props) {
  const { isEditing, isDuplicating } = useMemo(() => {
    const hasSourceContract = !!contract || !!contractId;
    const isDuplicating = duplicate === true && hasSourceContract;
    const isEditing = hasSourceContract && !isDuplicating;
    return { isEditing, isDuplicating };
  }, [contract, contractId, duplicate]);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [deactivateOriginal, setDeactivateOriginal] = useState(false);
  const [contractInfo, setContractInfo] = useState<ContractFormValues>(newContractDefaultValues);
  const [newPO, setNewPO] = useState('');

  const { updateContract, updating } = useUpdateContract();
  const { createContract, creating } = useCreateContract();

  // Only fetch if we don't have loader data
  const { data: fetchedContractData, fetching } = useFormQuery<ModifyContractDialogQuery>(
    modifyContractDialogQuery,
    {
      contractId: contractId ?? '',
    },
    { pause: !contractId || !isDialogOpen },
  );

  const form = useForm<ContractFormValues>({
    resolver: zodResolver(contractFormSchema),
    defaultValues: contractInfo,
  });

  const addPO = () => {
    const trimmedPO = newPO.trim();
    if (trimmedPO) {
      const currentLinks = form.getValues('pos');
      if (!currentLinks.includes(trimmedPO)) {
        form.setValue('pos', [...currentLinks, trimmedPO], { shouldDirty: true });
      }
      setNewPO('');
    }
  };

  const removePO = (index: number) => {
    const currentLinks = form.getValues('pos');
    form.setValue(
      'pos',
      currentLinks.filter((_, i) => i !== index),
      { shouldDirty: true },
    );
  };

  // on contract info input, update state
  useEffect(() => {
    if (contract) {
      setContractInfo(contract);
    }
  }, [contract]);

  // on fetched contract data, update state
  useEffect(() => {
    if (fetchedContractData?.contractsById) {
      const fetchedContract = fetchedContractData.contractsById;
      const formData: ContractFormValues = {
        startDate: fetchedContract.startDate,
        endDate: fetchedContract.endDate,
        pos: [...fetchedContract.purchaseOrders],
        paymentAmount: fetchedContract.amount.raw,
        paymentCurrency: fetchedContract.amount.currency,
        productType: fetchedContract.product ?? undefined,
        msCloudLink: fetchedContract.msCloud?.toString() ?? undefined,
        billingCycle: fetchedContract.billingCycle,
        subscriptionPlan: fetchedContract.plan ?? undefined,
        isActive: fetchedContract.isActive,
        defaultRemark: fetchedContract.remarks ?? undefined,
        defaultDocumentType: fetchedContract.documentType,
        operationsLimit: BigInt(fetchedContract.operationsLimit),
      };
      setContractInfo({
        id: fetchedContract.id,
        ...formData,
      });
    }
  }, [fetchedContractData]);

  // on contractInfo change, reset form
  const contractInfoString = useMemo(() => {
    if (contractInfo) {
      return JSON.stringify(contractInfo);
    }
    return null;
  }, [contractInfo]);
  useEffect(() => {
    if (contractInfo) {
      form.reset({
        startDate: contractInfo.startDate,
        endDate: contractInfo.endDate,
        pos: contractInfo.pos,
        paymentAmount: contractInfo.paymentAmount,
        paymentCurrency: contractInfo.paymentCurrency,
        productType: contractInfo.productType,
        msCloudLink: contractInfo.msCloudLink,
        billingCycle: contractInfo.billingCycle,
        subscriptionPlan: contractInfo.subscriptionPlan,
        isActive: contractInfo.isActive,
        defaultRemark: contractInfo.defaultRemark,
        defaultDocumentType: contractInfo.defaultDocumentType,
        operationsLimit: BigInt(contractInfo.operationsLimit),
      });
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [contractInfoString, form.reset]); // contractInfoString to avoid object reference issues

  const onSubmit = useCallback(
    async (values: ContractFormValues) => {
      if (isDuplicating || isEditing) {
        if (!contractInfo?.id) {
          return;
        }
        if (isDuplicating) {
          // Handle new contract creation
          if (!values.billingCycle) {
            form.setError('billingCycle', { message: t('Billing cycle is required') });
            return;
          }
          await createContract({
            input: {
              clientId,
              amount: { raw: values.paymentAmount, currency: values.paymentCurrency },
              billingCycle: values.billingCycle,
              documentType: values.defaultDocumentType,
              endDate: format(new Date(values.endDate), 'yyyy-MM-dd') as TimelessDateString,
              isActive: values.isActive,
              msCloud: values.msCloudLink || null,
              plan: values.subscriptionPlan,
              product: values.productType,
              purchaseOrders: values.pos,
              remarks: values.defaultRemark,
              startDate: format(new Date(values.startDate), 'yyyy-MM-dd') as TimelessDateString,
              operationsLimit: values.operationsLimit,
              deactivateContracts: deactivateOriginal ? [contractInfo.id] : undefined,
            },
          });
        } else {
          // Handle contract update
          await updateContract({
            contractId: contractInfo.id,
            input: {
              amount: { raw: values.paymentAmount, currency: values.paymentCurrency },
              billingCycle: values.billingCycle,
              documentType: values.defaultDocumentType,
              endDate: format(new Date(values.endDate), 'yyyy-MM-dd') as TimelessDateString,
              isActive: values.isActive,
              msCloud: values.msCloudLink || null,
              plan: values.subscriptionPlan,
              product: values.productType,
              purchaseOrders: values.pos,
              remarks: values.defaultRemark,
              startDate: format(new Date(values.startDate), 'yyyy-MM-dd') as TimelessDateString,
              operationsLimit: values.operationsLimit,
            },
          });
        }
      } else {
        // Handle new contract creation
        if (!values.billingCycle) {
          form.setError('billingCycle', { message: t('Billing cycle is required') });
          return;
        }
        await createContract({
          input: {
            clientId,
            amount: { raw: values.paymentAmount, currency: values.paymentCurrency },
            billingCycle: values.billingCycle,
            documentType: values.defaultDocumentType,
            endDate: format(new Date(values.endDate), 'yyyy-MM-dd') as TimelessDateString,
            isActive: values.isActive,
            msCloud: values.msCloudLink || null,
            plan: values.subscriptionPlan,
            product: values.productType,
            purchaseOrders: values.pos,
            remarks: values.defaultRemark,
            startDate: format(new Date(values.startDate), 'yyyy-MM-dd') as TimelessDateString,
            operationsLimit: values.operationsLimit,
          },
        });
      }
      setIsDialogOpen(false);
      onDone?.();
    },
    [
      contractInfo,
      onDone,
      createContract,
      updateContract,
      clientId,
      form,
      isEditing,
      isDuplicating,
      deactivateOriginal,
    ],
  );

  return (
    <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
      <DialogTrigger asChild>
        {isEditing ? (
          <Button variant="ghost" size="sm" onClick={() => setIsDialogOpen(true)}>
            <Edit className="size-5" />
          </Button>
        ) : isDuplicating ? (
          <Button variant="ghost" size="sm" onClick={() => setIsDialogOpen(true)}>
            <BookCopy className="size-5" />
          </Button>
        ) : (
          <Button size="sm" onClick={() => setIsDialogOpen(true)}>
            <Plus className="size-4 me-2" />
            {t('New Contract')}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditing ? t('Edit Contract') : t('Create New Contract')}</DialogTitle>
          <DialogDescription>
            {isEditing
              ? t('Update contract details')
              : isDuplicating
                ? t('Create a new contract based on an existing one')
                : t('Add a new contract with all required details')}
          </DialogDescription>
        </DialogHeader>
        {fetching ? (
          <>{t('Fetching contract details...')}</>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)}>
              <div className="grid gap-4 py-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="operationsLimit"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Operations limit (operations / month)')}</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="30,000,000,000"
                            {...field}
                            // A new contract starts at 0n; rendering that as "0" would hide
                            // the placeholder, so zero shows as an empty field. onChange still
                            // stores 0n for an emptied input, so the form value never becomes
                            // undefined.
                            value={field.value ? field.value.toLocaleString() : ''}
                            onChange={event => {
                              const rawValue = event.target.value.replace(/[^0-9]/g, '');
                              field.onChange(rawValue ? BigInt(rawValue) : BigInt(0));
                            }}
                          />
                        </FormControl>
                        <FormDescription>
                          {field.value > 0n
                            ? `${t('= {value} operations a month.', { value: formatCompactNumber(field.value) })} `
                            : ''}
                          {t('The full number, not millions.')}
                        </FormDescription>
                        {field.value > 0n && field.value < LOOKS_LIKE_MILLIONS_BELOW && (
                          <p className="text-sm text-amber-600 ">
                            {t(
                              'Looks like millions — enter the full number (30B a month is 30,000,000,000).',
                            )}
                          </p>
                        )}
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="pos"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Purchase Orders')}</FormLabel>
                        <div className="flex gap-2">
                          <Input
                            placeholder={t('Add PO...')}
                            value={newPO}
                            onChange={e => setNewPO(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addPO();
                              }
                            }}
                          />
                          <Button type="button" size="sm" onClick={addPO}>
                            <Plus className="h-4 w-4" />
                          </Button>
                        </div>
                        <div className="flex flex-wrap gap-2 mt-2">
                          {field.value?.map((link, index) => (
                            <Badge
                              key={link}
                              variant="secondary"
                              className="gap-1 max-w-xs truncate"
                            >
                              {link}
                              {index === (field.value?.length ?? 0) - 1 && (
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="p-0 size-3"
                                  onClick={() => removePO(index)}
                                >
                                  <X className="size-3 cursor-pointer flex-shrink-0" />
                                </Button>
                              )}
                            </Badge>
                          ))}
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="startDate"
                    render={({ field: { onChange, ...field } }) => (
                      <FormItem>
                        <FormLabel>{t('Start Date')}</FormLabel>
                        <FormControl>
                          <Input type="date" {...field} onInput={date => onChange(date)} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="endDate"
                    render={({ field: { onChange, ...field } }) => (
                      <FormItem>
                        <FormLabel>{t('End Date')}</FormLabel>
                        <FormControl>
                          <Input type="date" {...field} onInput={date => onChange(date)} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="paymentCurrency"
                  render={({ field: currencyField }) => (
                    <FormField
                      control={form.control}
                      name="paymentAmount"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('Payment Amount')}</FormLabel>
                          <FormControl>
                            <CurrencyInput
                              {...field}
                              placeholder="24000"
                              currencyCodeProps={{ ...currencyField, label: t('Currency') }}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                />

                <div className="grid gap-4 md:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="productType"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Product Type')}</FormLabel>
                        <FormControl>
                          <Input placeholder={t('Cloud Services')} {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="billingCycle"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Billing Cycle')}</FormLabel>
                        <Select onValueChange={field.onChange} defaultValue={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {Object.values(BillingCycle).map(cycle => (
                              <SelectItem key={cycle} value={cycle}>
                                {standardBillingCycle(cycle)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="subscriptionPlan"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Subscription Plan')}</FormLabel>
                        <FormControl>
                          <Select onValueChange={field.onChange} defaultValue={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {Object.values(SubscriptionPlan).map(plan => (
                                <SelectItem key={plan} value={plan}>
                                  {standardPlan(plan)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="isActive"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                        <div className="space-y-0.5">
                          <FormLabel className="text-base">{t('Active Status')}</FormLabel>
                        </div>
                        <FormControl>
                          <Switch checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="msCloudLink"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('MS Cloud Link')}</FormLabel>
                      <FormControl>
                        <Input
                          type="url"
                          placeholder="https://portal.azure.com/contract-id"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="defaultDocumentType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Default Document Type')}</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {Object.values(DocumentType).map(type => (
                            <SelectItem key={type} value={type}>
                              {getDocumentNameFromType(type)}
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
                  name="defaultRemark"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Default Remark')}</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder={t('Enter default remark for this contract...')}
                          rows={3}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {isDuplicating && (
                  <div className="flex flex-row items-center justify-between rounded-lg border p-4">
                    <div className="space-y-0.5">
                      <Label className="text-base">{t('Deactivate Original Contract')}</Label>
                    </div>
                    <Switch checked={deactivateOriginal} onCheckedChange={setDeactivateOriginal} />
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                  {t('Cancel')}
                </Button>
                <Button type="submit" disabled={creating || updating}>
                  {isEditing ? t('Update Contract') : t('Create Contract')}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}
