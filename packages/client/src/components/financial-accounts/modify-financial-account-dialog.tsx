'use client';

import { forwardRef, useImperativeHandle, useState, type JSX } from 'react';
import { Plus, X } from 'lucide-react';
import { useFieldArray, useForm, type Resolver } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.js';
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
import { Switch } from '@/components/ui/switch.js';
import { Currency, FinancialAccountType, PrivateOrBusinessType } from '@/gql/graphql.js';
import { useCreateFinancialAccount } from '@/hooks/use-create-financial-account.js';
import { useUpdateFinancialAccount } from '@/hooks/use-update-financial-account.js';
import { TaxCategorySelect } from '../common/index.js';
import type { AccountPrefill } from './account-prefill-params.js';
import { SettlementAccountSuggestion } from './settlement-account-suggestion.js';
import type { FinancialAccount } from './types.js';
import { getAccountTypeLabel } from './utils.js';

const currencyTaxCategorySchema = z.object({
  currency: z.enum(Object.values(Currency), 'Currency is required'),
  taxCategoryId: z.uuid('Tax category ID is required'),
  // securities accounts only: the tax category of non-tradable (לא סחיר) holdings
  nonTradableTaxCategoryId: z.uuid().nullable().optional(),
});

// Helper to coerce empty strings to undefined for optional numeric fields
const optionalInt = z.preprocess<
  number | undefined,
  z.ZodOptional<z.ZodNumber>,
  number | undefined
>((val: string | number | undefined | null) => {
  if (val === '' || val === undefined || val === null) return undefined;
  const num = typeof val === 'string' ? parseInt(val, 10) : val;
  return Number.isNaN(num) ? undefined : num;
}, z.number().int().optional());

const financialAccountSchema = z
  .object({
    name: z.string().min(1, 'Name is required'),
    number: z.string().min(1, 'Account number is required'),
    isBusiness: z.boolean().default(false).optional(),
    type: z.enum(Object.values(FinancialAccountType), 'Account type is required'),
    currencies: z.array(currencyTaxCategorySchema),
    bankNumber: optionalInt,
    branchNumber: optionalInt,
    iban: z.preprocess(val => (val === '' ? undefined : val), z.string().optional()),
    swiftCode: z.preprocess(val => (val === '' ? undefined : val), z.string().optional()),
    extendedBankNumber: optionalInt,
    partyPreferredIndication: optionalInt,
    partyAccountInvolvementCode: optionalInt,
    accountDealDate: optionalInt,
    accountUpdateDate: optionalInt,
    metegDoarNet: optionalInt,
    kodHarshaatPeilut: optionalInt,
    accountClosingReasonCode: optionalInt,
    accountAgreementOpeningDate: optionalInt,
    serviceAuthorizationDesc: z.string().optional(),
    branchTypeCode: optionalInt,
    mymailEntitlementSwitch: optionalInt,
    productLabel: z.string().optional(),
    settlementAccountId: z.string().optional(),
  })
  // The server reads a bank account together with its bank details, so both numbers are
  // needed for one; asking here puts the message next to the field.
  .superRefine((values, context) => {
    // An account has one tax category per currency: the server refuses a second row for it.
    const seen = new Set<string>();
    for (const [index, { currency }] of values.currencies.entries()) {
      if (seen.has(currency)) {
        context.addIssue({
          code: 'custom',
          path: ['currencies', index, 'currency'],
          message: `${currency} is already listed`,
        });
      }
      seen.add(currency);
    }

    if (values.type !== FinancialAccountType.BankAccount) return;
    for (const [field, label] of [
      ['bankNumber', 'Bank number'],
      ['branchNumber', 'Branch number'],
    ] as const) {
      if (values[field] === undefined) {
        context.addIssue({
          code: 'custom',
          path: [field],
          message: `${label} is required for a bank account`,
        });
      }
    }
  });

/** Select value for "no settlement account" (a Select item cannot have an empty value) */
const NO_SETTLEMENT_ACCOUNT = 'none';

function convertToFinancialAccountForm(account: FinancialAccount): FinancialAccountForm {
  return {
    name: account.name,
    number: account.number,
    isBusiness: account.isBusiness,
    type: account.type,
    currencies:
      account.currencies?.map(curr => ({
        currency: curr.currency,
        taxCategoryId: curr.taxCategory.id,
        nonTradableTaxCategoryId: curr.nonTradableTaxCategory?.id ?? null,
      })) ?? [],
    bankNumber: account.bankNumber,
    branchNumber: account.branchNumber,
    iban: account.iban,
    swiftCode: account.swiftCode,
    extendedBankNumber: account.extendedBankNumber,
    partyPreferredIndication: account.partyPreferredIndication,
    partyAccountInvolvementCode: account.partyAccountInvolvementCode,
    accountDealDate: account.accountDealDate,
    accountUpdateDate: account.accountUpdateDate,
    metegDoarNet: account.metegDoarNet,
    kodHarshaatPeilut: account.kodHarshaatPeilut,
    accountClosingReasonCode: account.accountClosingReasonCode,
    accountAgreementOpeningDate: account.accountAgreementOpeningDate,
    serviceAuthorizationDesc: account.serviceAuthorizationDesc,
    branchTypeCode: account.branchTypeCode,
    mymailEntitlementSwitch: account.mymailEntitlementSwitch,
    productLabel: account.productLabel,
    settlementAccountId: account.settlementAccountId ?? NO_SETTLEMENT_ACCOUNT,
  };
}

type FinancialAccountForm = z.infer<typeof financialAccountSchema>;

const EMPTY_FORM: FinancialAccountForm = {
  name: '',
  number: '',
  isBusiness: false,
  type: FinancialAccountType.BankAccount,
  currencies: [],
  bankNumber: undefined,
  branchNumber: undefined,
  iban: undefined,
  swiftCode: undefined,
  extendedBankNumber: undefined,
  partyPreferredIndication: undefined,
  partyAccountInvolvementCode: undefined,
  accountDealDate: undefined,
  accountUpdateDate: undefined,
  metegDoarNet: undefined,
  kodHarshaatPeilut: undefined,
  accountClosingReasonCode: undefined,
  accountAgreementOpeningDate: undefined,
  serviceAuthorizationDesc: undefined,
  branchTypeCode: undefined,
  mymailEntitlementSwitch: undefined,
  productLabel: undefined,
  settlementAccountId: NO_SETTLEMENT_ACCOUNT,
};

/**
 * A new account's form with what a prefill link knows. Each currency gets a row with no tax
 * category yet, for the user to pick: the ledger needs one per currency.
 */
function prefilledForm(prefill: AccountPrefill): FinancialAccountForm {
  return {
    ...EMPTY_FORM,
    ...(prefill.name !== undefined && { name: prefill.name }),
    ...(prefill.number !== undefined && { number: prefill.number }),
    ...(prefill.type !== undefined && { type: prefill.type }),
    ...(prefill.bankNumber !== undefined && { bankNumber: prefill.bankNumber }),
    ...(prefill.branchNumber !== undefined && { branchNumber: prefill.branchNumber }),
    currencies: (prefill.currencies ?? []).map(currency => ({ currency, taxCategoryId: '' })),
  };
}

interface ModalProps {
  ownerId: string;
  /** Bank accounts of the same owner, offered as a card's settlement account */
  bankAccounts?: { id: string; name: string; number: string }[];
  onDone?: () => void;
}

export interface ModifyFinancialAccountModalRef {
  /**
   * Edits `account`, or creates a new one, starting from `prefill` when given. When editing, only
   * `prefill.currencies` applies: a row is added for each the account has none for.
   */
  open: (account?: FinancialAccount, prefill?: AccountPrefill) => void;
}

export const ModifyFinancialAccountModal = forwardRef<ModifyFinancialAccountModalRef, ModalProps>(
  function ModifyFinancialAccountModal({ ownerId, bankAccounts = [], onDone }, ref): JSX.Element {
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingAccount, setEditingAccount] = useState<FinancialAccount | null>(null);
    const { createFinancialAccount, creating } = useCreateFinancialAccount();
    const { updateFinancialAccount, updating } = useUpdateFinancialAccount();
    const form = useForm<FinancialAccountForm>({
      resolver: zodResolver(financialAccountSchema) as Resolver<FinancialAccountForm>,
      defaultValues: EMPTY_FORM,
      mode: 'onBlur',
    });

    const { control, handleSubmit: rhfHandleSubmit, watch, reset, setValue } = form;

    const handleOpenModal = (account?: FinancialAccount, prefill?: AccountPrefill): void => {
      if (account) {
        setEditingAccount(account);
        const values = convertToFinancialAccountForm(account);
        const missingCurrencies = (prefill?.currencies ?? []).filter(
          currency => !values.currencies.some(row => row.currency === currency),
        );
        values.currencies = [
          ...values.currencies,
          ...missingCurrencies.map(currency => ({ currency, taxCategoryId: '' })),
        ];
        reset(values);
      } else {
        setEditingAccount(null);
        // An explicit value: `reset(values)` also replaces the form's defaults, so a bare
        // `reset()` would bring back the last account edited or prefilled.
        reset(prefill ? prefilledForm(prefill) : EMPTY_FORM);
      }
      setIsModalOpen(true);
    };

    useImperativeHandle(ref, () => ({
      open: handleOpenModal,
    }));

    const currenciesFieldArray = useFieldArray({ control, name: 'currencies' });
    const isSecuritiesAccount = watch('type') === FinancialAccountType.ForeignSecurities;

    const handleCloseModal = (): void => {
      setIsModalOpen(false);
      setEditingAccount(null);
      reset(EMPTY_FORM);
    };

    const onSubmit = async (values: FinancialAccountForm): Promise<void> => {
      console.log('Submitting form with values:', values);
      try {
        const privateOrBusiness = values.isBusiness
          ? PrivateOrBusinessType.Business
          : PrivateOrBusinessType.Private;

        // Build bank account details for BANK_ACCOUNT type
        // Note: bankNumber and branchNumber are required in BankAccountInsertInput
        const bankAccountDetails =
          values.type === FinancialAccountType.BankAccount &&
          values.bankNumber !== undefined &&
          values.branchNumber !== undefined
            ? {
                bankNumber: values.bankNumber,
                branchNumber: values.branchNumber,
                ...(values.iban !== undefined && {
                  iban: values.iban,
                }),
                ...(values.swiftCode !== undefined && {
                  swiftCode: values.swiftCode,
                }),
                ...(values.extendedBankNumber !== undefined && {
                  extendedBankNumber: values.extendedBankNumber,
                }),
                ...(values.partyPreferredIndication !== undefined && {
                  partyPreferredIndication: values.partyPreferredIndication,
                }),
                ...(values.partyAccountInvolvementCode !== undefined && {
                  partyAccountInvolvementCode: values.partyAccountInvolvementCode,
                }),
                ...(values.accountDealDate !== undefined && {
                  accountDealDate: values.accountDealDate,
                }),
                ...(values.accountUpdateDate !== undefined && {
                  accountUpdateDate: values.accountUpdateDate,
                }),
                ...(values.metegDoarNet !== undefined && { metegDoarNet: values.metegDoarNet }),
                ...(values.kodHarshaatPeilut !== undefined && {
                  kodHarshaatPeilut: values.kodHarshaatPeilut,
                }),
                ...(values.accountClosingReasonCode !== undefined && {
                  accountClosingReasonCode: values.accountClosingReasonCode,
                }),
                ...(values.accountAgreementOpeningDate !== undefined && {
                  accountAgreementOpeningDate: values.accountAgreementOpeningDate,
                }),
                ...(values.serviceAuthorizationDesc !== undefined && {
                  serviceAuthorizationDesc: values.serviceAuthorizationDesc,
                }),
                ...(values.branchTypeCode !== undefined && {
                  branchTypeCode: values.branchTypeCode,
                }),
                ...(values.mymailEntitlementSwitch !== undefined && {
                  mymailEntitlementSwitch: values.mymailEntitlementSwitch,
                }),
                ...(values.productLabel !== undefined && { productLabel: values.productLabel }),
              }
            : undefined;

        const isCard = values.type === FinancialAccountType.CreditCard;
        const settlementAccountId =
          values.settlementAccountId && values.settlementAccountId !== NO_SETTLEMENT_ACCOUNT
            ? values.settlementAccountId
            : null;

        if (editingAccount) {
          await updateFinancialAccount({
            financialAccountId: editingAccount.id,
            fields: {
              name: values.name,
              number: values.number,
              type: values.type,
              privateOrBusiness,
              bankAccountDetails,
              currencies: values.currencies.map(c => ({
                currency: c.currency,
                taxCategoryId: c.taxCategoryId,
                // only securities accounts edit it; other accounts leave it as it is
                ...(values.type === FinancialAccountType.ForeignSecurities && {
                  nonTradableTaxCategoryId: c.nonTradableTaxCategoryId ?? null,
                }),
              })),
              ...(isCard && { settlementAccountId }),
            },
          });
        } else {
          await createFinancialAccount({
            input: {
              name: values.name,
              number: values.number,
              ownerId,
              type: values.type,
              privateOrBusiness,
              bankAccountDetails,
              currencies: values.currencies,
              ...(isCard && settlementAccountId && { settlementAccountId }),
            },
          });
        }
        handleCloseModal();
        onDone?.();
      } catch {
        // errors are handled via hooks' toasts
      }
    };

    const addCurrency = (): void => {
      // Start the new row on a currency the account doesn't list yet.
      const listed = new Set((watch('currencies') ?? []).map(row => row.currency));
      const currency =
        [Currency.Usd, ...Object.values(Currency)].find(c => !listed.has(c)) ?? Currency.Usd;
      currenciesFieldArray.append({ currency, taxCategoryId: '', nonTradableTaxCategoryId: null });
    };

    const removeCurrency = (index: number): void => {
      currenciesFieldArray.remove(index);
    };

    return (
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto grid-cols-1">
          <DialogHeader>
            <DialogTitle>{editingAccount ? 'Edit Account' : 'New Account'}</DialogTitle>
            <DialogDescription>
              {editingAccount
                ? 'Update account details and settings'
                : 'Add a new financial account'}
            </DialogDescription>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={rhfHandleSubmit(onSubmit)} className="space-y-6">
              {/* Basic Information */}
              <div className="space-y-4">
                <h3 className="text-sm font-semibold">Basic Information</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField
                    control={control}
                    name="name"
                    render={({ field }) => (
                      <FormItem className="space-y-2">
                        <FormLabel>Name *</FormLabel>
                        <FormControl>
                          <Input {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={control}
                    name="number"
                    render={({ field }) => (
                      <FormItem className="space-y-2">
                        <FormLabel>Account Number *</FormLabel>
                        <FormControl>
                          <Input {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={control}
                    name="type"
                    render={({ field }) => (
                      <FormItem className="space-y-2">
                        <FormLabel>Account Type *</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger id="type">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.values(FinancialAccountType).map(type => (
                              <SelectItem key={type} value={type}>
                                {getAccountTypeLabel(type)}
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
                    name="isBusiness"
                    render={({ field }) => (
                      <FormItem className="flex items-center space-x-2">
                        <FormControl>
                          <Switch
                            id="isBusiness"
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                        <FormLabel>Business Account</FormLabel>
                      </FormItem>
                    )}
                  />
                </div>
              </div>

              {watch('type') === FinancialAccountType.CreditCard && (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold">Card Settlement</h3>
                  <FormField
                    control={control}
                    name="settlementAccountId"
                    render={({ field }) => (
                      <FormItem className="space-y-2">
                        <FormLabel>Debited from bank account</FormLabel>
                        <Select
                          value={field.value ?? NO_SETTLEMENT_ACCOUNT}
                          onValueChange={field.onChange}
                        >
                          <SelectTrigger id="settlementAccountId">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NO_SETTLEMENT_ACCOUNT}>Not set</SelectItem>
                            {bankAccounts.map(account => (
                              <SelectItem key={account.id} value={account.id}>
                                {account.name === account.number
                                  ? account.number
                                  : `${account.name} (${account.number})`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {editingAccount?.suggestedSettlementAccount &&
                    watch('settlementAccountId') === NO_SETTLEMENT_ACCOUNT &&
                    // only an account the picker offers, so "Use" always shows in it
                    bankAccounts.some(
                      account => account.id === editingAccount.suggestedSettlementAccount?.id,
                    ) && (
                      <SettlementAccountSuggestion
                        suggestion={editingAccount.suggestedSettlementAccount}
                        onUse={bankAccountId =>
                          setValue('settlementAccountId', bankAccountId, { shouldDirty: true })
                        }
                      />
                    )}
                </div>
              )}

              {/* Currencies & Tax Categories */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Currencies & Tax Categories</h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addCurrency}
                    aria-label="Add currency row"
                  >
                    <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
                    Add Currency
                  </Button>
                </div>
                {!editingAccount && (
                  <p className="text-sm text-muted-foreground">
                    The ledger needs a tax category for each currency the account uses.
                  </p>
                )}
                {isSecuritiesAccount && currenciesFieldArray.fields.length > 0 && (
                  // column labels, lined up with the row below (pr-11 clears the remove button)
                  <div className="hidden sm:flex gap-2 pr-11 text-xs font-medium text-muted-foreground">
                    <span className="w-24 shrink-0">Currency</span>
                    <span className="flex-1 min-w-0">Marketable</span>
                    <span className="flex-1 min-w-0">Long-Term Investments</span>
                  </div>
                )}
                <div className="space-y-3">
                  {currenciesFieldArray.fields.map((field, index) => (
                    <div key={field.id} className="flex gap-2 items-start">
                      {/* The currency keeps a fixed width; the tax categories share the rest and
                          may shrink below their label's width, so a long name truncates. On a
                          narrow screen they stack. */}
                      <div className="flex-1 min-w-0 flex flex-col sm:flex-row gap-2">
                        <FormField
                          control={control}
                          name={`currencies.${index}.currency`}
                          render={({ field }) => (
                            <FormItem className="w-24 shrink-0 space-y-2">
                              <Select value={field.value} onValueChange={field.onChange}>
                                <SelectTrigger
                                  id={`currencies.${index}.currency`}
                                  className="w-full"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {Object.entries(Currency).map(([key, value]) => (
                                    <SelectItem key={key} value={value}>
                                      {value}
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
                          name={`currencies.${index}.taxCategoryId`}
                          render={({ field }) => (
                            <FormItem className="flex-1 min-w-0 grid-cols-1">
                              <FormControl>
                                <TaxCategorySelect
                                  value={field.value}
                                  onChange={field.onChange}
                                  formPart
                                />
                              </FormControl>
                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        {isSecuritiesAccount && (
                          <FormField
                            control={form.control}
                            name={`currencies.${index}.nonTradableTaxCategoryId`}
                            render={({ field }) => (
                              <FormItem className="flex-1 min-w-0 grid-cols-1">
                                <FormControl>
                                  <TaxCategorySelect
                                    value={field.value ?? null}
                                    onChange={field.onChange}
                                    placeholder="Not set"
                                    clearable
                                    formPart
                                  />
                                </FormControl>
                                <FormMessage />
                              </FormItem>
                            )}
                          />
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeCurrency(index)}
                        aria-label={`Remove currency ${watch(`currencies.${index}.currency`) || ''}`}
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Bank-specific fields */}
              {watch('type') === FinancialAccountType.BankAccount && (
                <div className="space-y-4 border-t pt-4">
                  <h3 className="text-sm font-semibold">Bank-Specific Details</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <FormField
                      control={control}
                      name="bankNumber"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Bank Number *</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="branchNumber"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Branch Number *</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="iban"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>IBAN</FormLabel>
                          <FormControl>
                            <Input value={field.value ?? ''} onChange={field.onChange} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="swiftCode"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Swift Code</FormLabel>
                          <FormControl>
                            <Input value={field.value ?? ''} onChange={field.onChange} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="extendedBankNumber"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Extended Bank Number</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="partyPreferredIndication"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Party Preferred Indication</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="partyAccountInvolvementCode"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Party Account Involvement Code</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="accountDealDate"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Account Deal Date</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              placeholder="YYYYMMDD"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="accountUpdateDate"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Account Update Date</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              placeholder="YYYYMMDD"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="metegDoarNet"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Meteg Dora Net</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="kodHarshaatPeilut"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Kod Harshaot Peilut</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="accountClosingReasonCode"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Account Closing Reason Code</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="accountAgreementOpeningDate"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Account Agreement Opening Date</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              placeholder="YYYYMMDD"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="branchTypeCode"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Branch Type Code</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="mymailEntitlementSwitch"
                      render={({ field }) => (
                        <FormItem className="space-y-2">
                          <FormLabel>Mymail Entitlement Switch</FormLabel>
                          <FormControl>
                            <Input
                              inputMode="numeric"
                              value={field.value ?? ''}
                              onChange={field.onChange}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="serviceAuthorizationDesc"
                      render={({ field }) => (
                        <FormItem className="space-y-2 md:col-span-2">
                          <FormLabel>Service Authorization Description</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={control}
                      name="productLabel"
                      render={({ field }) => (
                        <FormItem className="space-y-2 md:col-span-2 lg:col-span-3">
                          <FormLabel>Product Label</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </div>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={handleCloseModal}>
                  Cancel
                </Button>
                <Button type="submit" disabled={creating || updating}>
                  {editingAccount
                    ? updating
                      ? 'Updating…'
                      : 'Update Account'
                    : creating
                      ? 'Creating…'
                      : 'Create Account'}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    );
  },
);
