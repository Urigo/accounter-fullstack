'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Settings } from 'lucide-react';
import { graphql } from 'react-relay';
import {
  Currency,
  DocumentLanguage,
  DocumentLinkType,
  DocumentType,
  DocumentVatType,
  type IssueDocumentClientFieldsFragment,
} from '../../../../gql/graphql.js';
import { useGetAllClients } from '../../../../hooks/use-get-all-clients.js';
import { t } from '../../../../i18n/index.js';
import type { IssueDocumentClientQuery } from '../../../../relay/__generated__/IssueDocumentClientQuery.graphql.js';
import { useFormQuery } from '../../../../relay/form-query.js';
import { asUrqlFragment } from '../../../../relay/shared-fragment-data.js';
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
import { Switch } from '../../../ui/switch.js';
import { Textarea } from '../../../ui/textarea.js';
import { normalizeClientInfo } from '../../index.js';
import { ClientForm } from './client-form.js';
import { IncomeForm } from './income-form.js';
import { PaymentForm } from './payment-form.js';
import type { DocumentClient, Income, Payment, PreviewDocumentInput } from './types/document.js';
import {
  getCurrencyOptions,
  getDocumentLangOptions,
  getDocumentTypeOptions,
  getVatTypeOptions,
} from './utils/enum-helpers.js';

export * from './utils/enum-helpers.js';
export * from './utils/link-type.js';
export * from './types/document.js';

const clientQuery = graphql`
  query IssueDocumentClientQuery($businessId: UUID!) {
    client(businessId: $businessId) {
      id
      defaultDocumentVatType
      integrations {
        id
        greenInvoiceInfo {
          greenInvoiceId
          businessId
          name
        }
      }
      ...sharedFragments_IssueDocumentClientFields @relay(mask: false)
    }
  }
`;

interface GenerateDocumentProps {
  formData: PreviewDocumentInput;
  updateFormData: <T extends keyof PreviewDocumentInput>(
    field: T,
    value: PreviewDocumentInput[T],
  ) => void;
}

const currencies = getCurrencyOptions();
const documentTypes = getDocumentTypeOptions();
const documentLanguages = getDocumentLangOptions();
const vatTypes = getVatTypeOptions();
// const discountTypes = getDiscountTypeOptions();

export function EditIssuedDocumentForm({ formData, updateFormData }: GenerateDocumentProps) {
  // Add state for selected client
  const [selectedClientId, setSelectedClientId] = useState<string | undefined>(
    formData.client?.id || undefined,
  );
  const { selectableClients } = useGetAllClients();

  const [clientInfo, setClientInfo] = useState<DocumentClient | null>(formData.client ?? null);

  // Set when the user picks a client here, so the client's VAT type is applied once its info
  // arrives. A draft that comes with its client keeps the VAT type it was deduced with.
  const applyClientVatTypeRef = useRef(false);

  // A new client has a made-up id until it is saved, and nothing to read.
  const isNewClient = selectedClientId === 'new' || !!selectedClientId?.startsWith('temp-');
  const { data: clientInfoData, fetching: clientFetching } = useFormQuery<IssueDocumentClientQuery>(
    clientQuery,
    { businessId: selectedClientId ?? '' },
    { pause: !selectedClientId || isNewClient },
  );

  useEffect(() => {
    if (formData.client?.id) {
      setSelectedClientId(formData.client.id);
    }
  }, [formData.client?.id]);

  const updateClient = useCallback(
    (client: DocumentClient) => {
      setClientInfo(client);
      updateFormData('client', client);
    },
    [updateFormData],
  );

  // on client info data change, update form client
  useEffect(() => {
    if (clientInfoData?.client?.integrations.greenInvoiceInfo) {
      const clientInfo = normalizeClientInfo(
        asUrqlFragment<IssueDocumentClientFieldsFragment>(clientInfoData.client),
      );
      updateClient(clientInfo);
    }
    if (
      applyClientVatTypeRef.current &&
      clientInfoData?.client &&
      clientInfoData.client.id === selectedClientId
    ) {
      applyClientVatTypeRef.current = false;
      updateFormData('vatType', clientInfoData.client.defaultDocumentVatType);
    }
  }, [clientInfoData?.client, updateClient, updateFormData, selectedClientId]);

  // const updateDiscount = <T extends keyof Discount>(field: T, value: Discount[T]) => {
  //   setFormData(prev => ({
  //     ...prev,
  //     discount: {
  //       amount: 0,
  //       type: GreenInvoiceDiscountType.Percentage,
  //       // eslint-disable-next-line unicorn/no-useless-fallback-in-spread
  //       ...(prev.discount ?? {}),
  //       [field]: value,
  //     },
  //   }));
  // };

  const handleClientSelection = (clientId: string) => {
    setSelectedClientId(clientId);
    applyClientVatTypeRef.current = !!clientId && clientId !== 'new';

    if (clientId === 'new') {
      // New client selected - reset client data
      const id = `temp-${crypto.randomUUID()}`;
      updateFormData('client', {
        id,
        name: '',
      });
    } else if (clientId) {
      // Existing client selected - populate with client data
      const selectedClient = selectableClients.find(c => c.value === clientId);
      if (selectedClient) {
        updateFormData('client', {
          id: selectedClient.value,
          name: selectedClient.label,
        });
      }
    }
  };

  const isPaymentRequest =
    formData.type === DocumentType.Proforma || formData.type === DocumentType.Invoice;
  const shouldShowIncome =
    isPaymentRequest ||
    formData.type === DocumentType.InvoiceReceipt ||
    formData.type === DocumentType.CreditInvoice;
  const shouldShowPayment =
    formData.type === DocumentType.Receipt || formData.type === DocumentType.InvoiceReceipt;
  // A credit invoice cancels the documents it links to by default; a partial credit only links them
  const canChooseCancellation =
    formData.type === DocumentType.CreditInvoice && !!formData.linkedDocumentIds?.length;

  return (
    <>
      {/* Document Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Settings className="w-5 h-5" />
            {t('Document Settings')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="documentType">{t('Document Type')}</Label>
              <Select
                value={formData.type}
                onValueChange={(value: DocumentType) => updateFormData('type', value)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {documentTypes.map(type => (
                    <SelectItem key={type.value} value={type.value}>
                      {type.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="language">{t('Language')}</Label>
              <Select
                value={formData.language}
                onValueChange={(value: DocumentLanguage) => updateFormData('language', value)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {documentLanguages.map(language => (
                    <SelectItem key={language.value} value={language.value}>
                      {language.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {canChooseCancellation && (
            <div className="flex flex-row items-center justify-between gap-4 rounded-lg border p-4">
              <div className="space-y-0.5">
                <Label htmlFor="cancelLinkedDocuments">{t('Cancel the original document')}</Label>
                <p className="text-sm text-gray-500">
                  {t(
                    'Turn off for a partial credit - the credit invoice is only linked, and the original stays as it is.',
                  )}
                </p>
              </div>
              <Switch
                id="cancelLinkedDocuments"
                checked={formData.linkType === DocumentLinkType.Cancel}
                onCheckedChange={checked =>
                  updateFormData(
                    'linkType',
                    checked ? DocumentLinkType.Cancel : DocumentLinkType.Link,
                  )
                }
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="currency">{t('Currency')}</Label>
              <Select
                value={formData.currency}
                onValueChange={(value: Currency) => updateFormData('currency', value)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {currencies.map(currency => (
                    <SelectItem key={currency.value} value={currency.value}>
                      {currency.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="vatType">{t('VAT Type')}</Label>
              <Select
                value={formData.vatType}
                onValueChange={(value: DocumentVatType) => updateFormData('vatType', value)}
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
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="clientSelect">{t('Select Client')}</Label>
              <Select value={selectedClientId} onValueChange={handleClientSelection}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t('Choose existing client or create new')} />
                </SelectTrigger>
                <SelectContent>
                  {selectableClients.map(client => (
                    <SelectItem key={client.value} value={client.value}>
                      {client.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="date">{t('Document Date')}</Label>
              <Input
                id="date"
                type="date"
                value={formData.date || ''}
                onChange={e => updateFormData('date', e.target.value)}
              />
            </div>
          </div>

          {isPaymentRequest && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="maxPayments">{t('Max Payments')}</Label>
                <Input
                  id="maxPayments"
                  type="number"
                  min="1"
                  max="36"
                  value={formData.maxPayments || ''}
                  onChange={e =>
                    updateFormData('maxPayments', Number.parseInt(e.target.value) || undefined)
                  }
                  placeholder="1"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dueDate">{t('Due Date')}</Label>
                <Input
                  id="dueDate"
                  type="date"
                  value={formData.dueDate || ''}
                  onChange={e => updateFormData('dueDate', e.target.value)}
                />
              </div>
            </div>
          )}

          {/* <div className="space-y-2">
                  <Label htmlFor="description">Description</Label>
                  <Textarea
                    id="description"
                    value={formData.description || ''}
                    onChange={e => updateFormData('description', e.target.value)}
                    placeholder="Document description"
                    className="min-h-[60px]"
                  />
                </div> */}

          <div className="space-y-2">
            <Label htmlFor="description">{t('Description')}</Label>
            <Textarea
              id="description"
              value={formData.description || ''}
              onChange={e => updateFormData('description', e.target.value)}
              placeholder={t('Main description')}
              className="min-h-[60px]"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="remarks">{t('Remarks')}</Label>
            <Textarea
              id="remarks"
              value={formData.remarks || ''}
              onChange={e => updateFormData('remarks', e.target.value)}
              placeholder={t('Additional remarks')}
              className="min-h-[60px]"
            />
          </div>

          {/* <div className="space-y-2">
                  <Label htmlFor="footer">Footer Text</Label>
                  <Textarea
                    id="footer"
                    value={formData.footer || ''}
                    onChange={e => updateFormData('footer', e.target.value)}
                    placeholder="Footer text"
                    className="min-h-[60px]"
                  />
                </div> */}

          {/* Discount Section */}
          {/* <div className="space-y-4">
                  <Label>Discount</Label>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="discountAmount">Amount</Label>
                      <Input
                        id="discountAmount"
                        type="number"
                        step="0.01"
                        value={formData.discount?.amount || ''}
                        onChange={e =>
                          updateDiscount('amount', Number.parseFloat(e.target.value) || 0)
                        }
                        placeholder="0.00"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="discountType">Type</Label>
                      <Select
                        value={formData.discount?.type || 'percentage'}
                        onValueChange={(value: GreenInvoiceDiscountType) =>
                          updateDiscount('type', value)
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {discountTypes.map(discount => (
                            <SelectItem key={discount.value} value={discount.value}>
                              {discount.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div> */}

          {/* <div className="flex items-center space-x-4">
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="rounding"
                      checked={formData.rounding || false}
                      onCheckedChange={checked => updateFormData('rounding', checked === true)}
                    />
                    <Label htmlFor="rounding">Round amounts</Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="signed"
                      checked={formData.signed || false}
                      onCheckedChange={checked => updateFormData('signed', checked === true)}
                    />
                    <Label htmlFor="signed">Digital signature</Label>
                  </div>
                </div> */}
        </CardContent>
      </Card>

      {/* Client Form - Only show when "New Client" is selected */}
      {clientInfo && (
        <ClientForm
          client={clientInfo}
          fetching={clientFetching}
          onChange={client => updateClient(client)}
        />
      )}

      {/* Income Form */}
      {shouldShowIncome && (
        <IncomeForm
          income={formData.income || []}
          currency={formData.currency}
          onChange={(income: Income[]) => updateFormData('income', income)}
        />
      )}

      {/* Payment Form */}
      {shouldShowPayment && (
        <PaymentForm
          payments={formData.payment || []}
          currency={formData.currency}
          onChange={(payment: Payment[]) => updateFormData('payment', payment)}
        />
      )}
    </>
  );
}
