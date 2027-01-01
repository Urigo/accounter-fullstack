'use client';

import { Plus, Receipt, Trash2 } from 'lucide-react';
import { DocumentVatType, type Currency } from '../../../../gql/schema-types.js';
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
import { Textarea } from '../../../ui/textarea.js';
import { CurrencyInput } from '../../inputs/currency-input.js';
import type { Income } from './types/document.js';
import { getCurrencyOptions, getVatTypeOptions } from './utils/enum-helpers.js';

interface IncomeFormProps {
  income: Income[];
  currency: Currency;
  onChange: (income: Income[]) => void;
}

const vatTypes = getVatTypeOptions();
const currencyCodes = getCurrencyOptions().map(option => option.value);

export function IncomeForm({ income, currency, onChange }: IncomeFormProps) {
  const addIncomeItem = () => {
    const newItem: Income = {
      description: '',
      price: 0,
      quantity: 1,
      currency,
      vatType: DocumentVatType.Exempt,
    };
    onChange([...income, newItem]);
  };

  const updateIncomeItem = <T extends keyof Income>(
    index: number,
    field: T,
    value: Income[T],
  ): void => {
    const updatedIncome = [...income];
    updatedIncome[index] = { ...updatedIncome[index], [field]: value };
    onChange(updatedIncome);
  };

  const removeIncomeItem = (index: number) => {
    onChange(income.filter((_, i) => i !== index));
  };

  const calculateItemTotal = (item: Income) => {
    const subtotal = item.price * item.quantity;
    const vatRate = item.vatRate || 0;
    const vatAmount = subtotal * (vatRate / 100);
    return subtotal + vatAmount;
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Receipt className="w-5 h-5" />
          {t('Income Items')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {income.map((item, index) => (
          <div key={index} className="border rounded-lg p-4 space-y-4">
            <div className="flex justify-between items-center">
              <h4 className="font-medium">
                {t('Item')} {index + 1}
              </h4>
              <Button
                variant="outline"
                size="sm"
                onClick={() => removeIncomeItem(index)}
                className="text-red-600 hover:text-red-700"
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>

            <div className="space-y-2">
              <Label>{t('Description')}</Label>
              <Textarea
                value={item.description}
                onChange={e => updateIncomeItem(index, 'description', e.target.value)}
                placeholder={t('Item description')}
                className="min-h-[60px]"
              />
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="col-span-2 space-y-2">
                <Label htmlFor={`income-${index}-price`}>{t('Price')}</Label>
                <CurrencyInput
                  id={`income-${index}-price`}
                  value={item.price}
                  onChange={value => updateIncomeItem(index, 'price', value ?? 0)}
                  placeholder="0.00"
                  currencyCodeProps={{
                    value: item.currency,
                    onChange: value => {
                      if (value) updateIncomeItem(index, 'currency', value);
                    },
                    currencies: currencyCodes,
                  }}
                />
              </div>
              <div className="space-y-2">
                <Label>{t('Quantity')}</Label>
                <Input
                  type="number"
                  step="1"
                  value={item.quantity}
                  onChange={e =>
                    updateIncomeItem(index, 'quantity', Number.parseInt(e.target.value) || 1)
                  }
                  placeholder="1"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {/* <div className="space-y-2">
                <Label>Catalog Number</Label>
                <Input
                  value={item.catalogNum || ''}
                  onChange={e => updateIncomeItem(index, 'catalogNum', e.target.value)}
                  placeholder="SKU/Catalog #"
                />
              </div> */}
              <div className="space-y-2">
                <Label>{t('VAT Type')}</Label>
                <Select
                  value={item.vatType}
                  onValueChange={(value: DocumentVatType) =>
                    updateIncomeItem(index, 'vatType', value)
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {vatTypes.map(vat => (
                      <SelectItem key={vat.value} value={vat.value}>
                        {vat.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t('VAT Rate (%)')}</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={item.vatRate || 0}
                  onChange={e =>
                    updateIncomeItem(index, 'vatRate', Number.parseFloat(e.target.value) || 0)
                  }
                  placeholder="0.00"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>{t('Total')}</Label>
                <div className="px-3 py-2 bg-gray-50 rounded-md text-sm font-medium">
                  {calculateItemTotal(item).toFixed(2)} {currency}
                </div>
              </div>
            </div>
          </div>
        ))}

        <Button onClick={addIncomeItem} variant="outline" className="w-full bg-transparent">
          <Plus className="w-4 h-4 me-2" />
          {t('Add Income Item')}
        </Button>

        {income.length > 0 && (
          <div className="border-t pt-4">
            <div className="flex justify-between items-center font-medium">
              <span>{t('Total Amount:')}</span>
              <span>
                {income.reduce((total, item) => total + calculateItemTotal(item), 0).toFixed(2)}{' '}
                {currency}
              </span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
