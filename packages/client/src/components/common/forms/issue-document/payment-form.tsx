'use client';

import { useCallback } from 'react';
import { CreditCard, Plus, Trash2 } from 'lucide-react';
import {
  DocumentPaymentRecordCardType,
  PaymentType,
  type Currency,
} from '../../../../gql/schema-types.js';
import { t } from '../../../../i18n/index.js';
import { Button } from '../../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../ui/card.js';
import { Input } from '../../../ui/input.js';
import { Label } from '../../../ui/label.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../ui/select.js';
import { CurrencyInput } from '../../inputs/currency-input.js';
import type { Payment } from './types/document.js';
import {
  getCardTypeOptions,
  getCurrencyOptions,
  getPaymentTypeOptions,
} from './utils/enum-helpers.js';

interface PaymentFormProps {
  payments: Payment[];
  currency: Currency;
  onChange: (payments: Payment[]) => void;
}

const currencyCodes = getCurrencyOptions().map(option => option.value);
const paymentTypes = getPaymentTypeOptions();
const cardTypes = getCardTypeOptions();

export function PaymentForm({ payments, currency, onChange }: PaymentFormProps) {
  const addPayment = () => {
    const newPayment: Payment = {
      currency,
      price: 0,
      type: PaymentType.Cash,
      date: new Date().toISOString().split('T')[0],
    };
    onChange([...payments, newPayment]);
  };

  const updatePayment = useCallback(
    <T extends keyof Payment>(index: number, field: T, value: Payment[T]) => {
      const updatedPayments = [...payments];
      updatedPayments[index] = { ...updatedPayments[index], [field]: value };
      onChange(updatedPayments);
    },
    [payments, onChange],
  );

  const removePayment = (index: number) => {
    onChange(payments.filter((_, i) => i !== index));
  };

  const getPaymentTypeLabel = (type: PaymentType) => {
    return paymentTypes.find(pt => pt.value === type)?.label || type;
  };

  const shouldShowBankFields = (type: PaymentType) => {
    return type === PaymentType.WireTransfer || type === PaymentType.Cheque;
  };

  const shouldShowChequesFields = (type: PaymentType) => {
    return type === PaymentType.Cheque;
  };

  const shouldShowCardFields = (type: PaymentType) => {
    return type === PaymentType.CreditCard;
  };

  const shouldShowPayPalFields = (type: PaymentType) => {
    return type === PaymentType.Paypal;
  };

  const AccountAndTransaction = useCallback(
    (payment: Payment, index: number) => (
      <>
        <div className="space-y-2">
          <Label>{t('Account ID')}</Label>
          <Input
            value={payment.accountId || ''}
            onChange={e => updatePayment(index, 'accountId', e.target.value)}
            placeholder={t('PayPal account ID')}
          />
        </div>
        <div className="space-y-2">
          <Label>{t('Transaction ID')}</Label>
          <Input
            value={payment.transactionId || ''}
            onChange={e => updatePayment(index, 'transactionId', e.target.value)}
            placeholder={t('Transaction ID')}
          />
        </div>
      </>
    ),
    [updatePayment],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CreditCard className="w-5 h-5" />
          {t('Payments')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {payments.map((payment, index) => (
          <div key={index} className="border rounded-lg p-4 space-y-4">
            <div className="flex justify-between items-center">
              <h4 className="font-medium">
                {t('Payment')} {index + 1} - {getPaymentTypeLabel(payment.type)}
              </h4>
              <Button
                variant="outline"
                size="sm"
                onClick={() => removePayment(index)}
                className="text-red-600 hover:text-red-700"
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>

            {/* Basic Payment Info */}
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>{t('Payment Type')}</Label>
                <Select
                  value={payment.type}
                  onValueChange={(value: PaymentType) => updatePayment(index, 'type', value)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {paymentTypes.map(type => (
                      <SelectItem key={type.value} value={type.value}>
                        {type.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2 space-y-2">
                <Label htmlFor={`payment-${index}-amount`}>{t('Amount')}</Label>
                <CurrencyInput
                  id={`payment-${index}-amount`}
                  value={payment.price}
                  onChange={value => updatePayment(index, 'price', value ?? 0)}
                  placeholder="0.00"
                  currencyCodeProps={{
                    value: payment.currency,
                    onChange: value => {
                      if (value) updatePayment(index, 'currency', value);
                    },
                    currencies: currencyCodes,
                  }}
                />
              </div>
            </div>

            {/* Currency and  Rate */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{t('Date')}</Label>
                <Input
                  type="date"
                  value={payment.date || ''}
                  onChange={e => updatePayment(index, 'date', e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>{t('Currency Rate (relative to ILS)')}</Label>
                <Input
                  type="number"
                  step="0.0001"
                  value={payment.currencyRate || ''}
                  onChange={e =>
                    updatePayment(
                      index,
                      'currencyRate',
                      Number.parseFloat(e.target.value) || undefined,
                    )
                  }
                  placeholder="1.0000"
                />
              </div>
            </div>

            {/* Bank Fields for Cheques */}
            {shouldShowBankFields(payment.type) && (
              <div className="space-y-4">
                <h5 className="font-medium text-sm text-gray-700">{t('Bank Details')}</h5>
                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label>{t('Bank Name')}</Label>
                    <Input
                      value={payment.bankName || ''}
                      onChange={e => updatePayment(index, 'bankName', e.target.value)}
                      placeholder={t('Bank name')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t('Bank Branch')}</Label>
                    <Input
                      value={payment.bankBranch || ''}
                      onChange={e => updatePayment(index, 'bankBranch', e.target.value)}
                      placeholder={t('Branch number')}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t('Bank Account')}</Label>
                    <Input
                      value={payment.bankAccount || ''}
                      onChange={e => updatePayment(index, 'bankAccount', e.target.value)}
                      placeholder={t('Account number')}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Cheques Fields */}
            {shouldShowChequesFields(payment.type) && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>{t('Cheque Number')}</Label>
                    <Input
                      value={payment.chequeNum || ''}
                      onChange={e => updatePayment(index, 'chequeNum', e.target.value)}
                      placeholder={t('Cheque number')}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Credit Card Fields */}
            {shouldShowCardFields(payment.type) && (
              <div className="space-y-4">
                <h5 className="font-medium text-sm text-gray-700">{t('Credit Card Details')}</h5>
                <div className="grid grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label>{t('Card Type')}</Label>
                    <Select
                      value={payment.cardType || ''}
                      onValueChange={(value: DocumentPaymentRecordCardType) =>
                        updatePayment(index, 'cardType', value || undefined)
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder={t('Select card type')} />
                      </SelectTrigger>
                      <SelectContent>
                        {cardTypes.map(cardType => (
                          <SelectItem key={cardType.value} value={cardType.value}>
                            {cardType.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>{t('Last 4 Digits')}</Label>
                    <Input
                      value={payment.cardNum || ''}
                      onChange={e => updatePayment(index, 'cardNum', e.target.value)}
                      placeholder="1234"
                      maxLength={4}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>{t('Number of Payments (1-36)')}</Label>
                    <Input
                      type="number"
                      min="1"
                      max="36"
                      value={payment.numPayments || ''}
                      onChange={e =>
                        updatePayment(
                          index,
                          'numPayments',
                          Number.parseInt(e.target.value) || undefined,
                        )
                      }
                      placeholder="1"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>{t('First Payment Amount')}</Label>
                    <Input
                      type="number"
                      step="0.01"
                      value={payment.firstPayment || ''}
                      onChange={e =>
                        updatePayment(
                          index,
                          'firstPayment',
                          Number.parseFloat(e.target.value) || undefined,
                        )
                      }
                      placeholder="0.00"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* PayPal Fields */}
            {shouldShowPayPalFields(payment.type) && (
              <div className="space-y-4">
                <h5 className="font-medium text-sm text-gray-700">{t('PayPal Details')}</h5>
                <div className="grid grid-cols-2 gap-4">
                  {AccountAndTransaction(payment, index)}
                </div>
              </div>
            )}
          </div>
        ))}

        <Button onClick={addPayment} variant="outline" className="w-full bg-transparent">
          <Plus className="w-4 h-4 me-2" />
          {t('Add Payment')}
        </Button>

        {payments.length > 0 && (
          <div className="border-t pt-4">
            <div className="flex justify-between items-center font-medium">
              <span>{t('Total Payments:')}</span>
              <span>
                {payments.reduce((total, payment) => total + payment.price, 0).toFixed(2)}{' '}
                {currency}
              </span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
