import { CountryCode } from '@/helpers/countries.js';
import {
  Currency,
  DocumentDiscountType,
  DocumentLanguage,
  DocumentPaymentRecordCardType,
  DocumentType,
  DocumentVatType,
  PaymentType,
} from '../../../../../gql/schema-types.js';
import { currencyCodeToLabel, getDocumentNameFromType } from '../../../../../helpers/index.js';
import { t } from '../../../../../i18n/index.js';

// Helper functions to get enum options with labels
export const getDocumentLangOptions = () => [
  { value: DocumentLanguage.English, label: t('English') },
  { value: DocumentLanguage.Hebrew, label: t('Hebrew') },
];

// Currencies that can be issued on a document (crypto is not supported by the issuing provider)
const DOCUMENT_CURRENCIES = [
  Currency.Ils,
  Currency.Usd,
  Currency.Eur,
  Currency.Gbp,
  Currency.Jpy,
  Currency.Aud,
  Currency.Cad,
  Currency.Sek,
];

export const getCurrencyOptions = () =>
  DOCUMENT_CURRENCIES.map(currency => ({ value: currency, label: currencyCodeToLabel(currency) }));

export const getVatTypeOptions = () => [
  { value: DocumentVatType.Default, label: t('Default (Based on business type)') },
  { value: DocumentVatType.Exempt, label: t('Exempt (VAT free)') },
  { value: DocumentVatType.Mixed, label: t('Mixed (Contains exempt and due VAT income rows)') },
];

export const getDiscountTypeOptions = () => [
  { value: DocumentDiscountType.Percentage, label: t('Percentage') },
  { value: DocumentDiscountType.Sum, label: t('Fixed Amount') },
];

export const getDocumentTypeOptions = () =>
  [
    DocumentType.CreditInvoice,
    DocumentType.Invoice,
    DocumentType.InvoiceReceipt,
    DocumentType.Receipt,
    DocumentType.Proforma,
  ].map(type => ({
    value: type,
    label: getDocumentNameFromType(type),
  }));
// [
//   { value: DocumentType.Other, label: 'OTHER' },
//   { value: DocumentType.Unprocessed, labl: 'UNPROCESSED' },
//   { value: DocumentType.PriceQuote, label: 'Price Quote' },
//   { value: DocumentType.Order, label: 'Order' },
//   { value: DocumentType.DeliveryNote, label: 'Delivery Note' },
//   { value: DocumentType.ReturnNote, label: 'Return Note' },
//   { value: DocumentType.TransactionInvoice, label: 'Transaction Invoice' },
//   { value: DocumentType.DonationReceipt, label: 'Donation Receipt' },
//   { value: DocumentType.PurchaseOrder, label: 'Purchase Order' },
//   { value: DocumentType.DepositReceipt, label: 'Deposit Receipt' },
//   { value: DocumentType.DepositWithdrawal, label: 'Deposit Withdrawal' },
// ];

export const getCountryOptions = () =>
  Object.entries(CountryCode).map(([name, code]) => ({
    value: code,
    label: name,
  }));

export const getPaymentTypeOptions = () => [
  { value: PaymentType.TaxDeduction, label: t('Tax deduction (ניכוי במקור)') },
  { value: PaymentType.Cash, label: t('Cash (מזומן)') },
  { value: PaymentType.Cheque, label: t('Cheque (צ׳ק)') },
  { value: PaymentType.CreditCard, label: t('Credit card (כרטיס אשראי)') },
  { value: PaymentType.WireTransfer, label: t('Wire-transfer (העברה בנקאית)') },
  { value: PaymentType.Paypal, label: t('PayPal (פייפאל)') },
  { value: PaymentType.OtherDeduction, label: t('Other deduction (ניכוי אחר)') },
  { value: PaymentType.PaymentApp, label: t('Payment app (אפליקציית תשלום)') },
  { value: PaymentType.Other, label: t('Other (אחר)') },
];

export const getCardTypeOptions = () => [
  { value: DocumentPaymentRecordCardType.Unknown, label: t('Unknown (לא ידוע)') },
  { value: DocumentPaymentRecordCardType.Isracard, label: t('Isracard (ישראכרט)') },
  { value: DocumentPaymentRecordCardType.Visa, label: t('Visa (ויזה)') },
  { value: DocumentPaymentRecordCardType.Mastercard, label: t('Mastercard (מאסטרקארד)') },
  {
    value: DocumentPaymentRecordCardType.AmericanExpress,
    label: t('American Express (אמריקן אקספרס)'),
  },
  { value: DocumentPaymentRecordCardType.Diners, label: t('Diners (דיינרס)') },
];
