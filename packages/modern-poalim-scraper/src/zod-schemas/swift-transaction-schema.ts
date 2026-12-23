import { z } from 'zod';

// swiftBankDetails object
const SwiftBankDetailsSchema = z
  .object({
    swiftIsnSerialNumber: z.string(),
    swiftBankCode: z.string(),
    orderCustomerName: z.string(),
    beneficiaryEnglishStreetName1: z.string(),
    beneficiaryEnglishCityName1: z.string(),
    beneficiaryEnglishCountryName: z.string(),
  })
  .strict(); // no additional properties

const SwiftTransferDetailsGeneralItemSchema = z
  .object({
    swiftTransferAttributeCode: z.null(),
    swiftTransferAttributeDesc: z.null(),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsSendersRefItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':20:']),
    swiftTransferAttributeDesc: z.literal("SENDER'S REFERENCE"),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsBankOperationCodeItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':23B:']),
    swiftTransferAttributeDesc: z.literal('BANK OPERATION CODE'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsInstructionCodeItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':23E:']),
    swiftTransferAttributeDesc: z.literal('INSTRUCTION CODE'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsValueDateCurrencyAmountItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':32A:']),
    swiftTransferAttributeDesc: z.literal('VALUE DATE,CURRENCY,AMOUNT'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsCurrencyInstructedAmountItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':33B:']),
    swiftTransferAttributeDesc: z.literal('CURRENCY/INSTRUCTED AMOUNT'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsExchangeRateItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':36:']),
    swiftTransferAttributeDesc: z.literal('EXCHANGE RATE'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsOrderingCustomerItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':50F:', ':50K:']),
    swiftTransferAttributeDesc: z.literal('ORDERING CUSTOMER'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsOrderingInstitutionItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':52A:', ':52D:']),
    swiftTransferAttributeDesc: z.literal('ORDERING INSTITUTION'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsSendersCorrespondentItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':53A:', ':53B:']),
    swiftTransferAttributeDesc: z.literal('SENDERS  CORRESPONDENT'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsReceiversCorrespondentItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':54A:']),
    swiftTransferAttributeDesc: z.literal('RECEIVERS  CORRESPONDENT'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsAccountWithInstitutionItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':57A:', ':57D:']),
    swiftTransferAttributeDesc: z.literal('ACCOUNT WITH INSTITUTION'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsBeneficiaryCustomerItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':59:', ':59F:']),
    swiftTransferAttributeDesc: z.literal('BENEFICIARY CUSTOMER'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsRemittanceItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':70:']),
    swiftTransferAttributeDesc: z.literal('REMITTANCE INFORMATION'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsChargesItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':71A:']),
    swiftTransferAttributeDesc: z.literal('DETAILS OF CHARGES'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsSendersChargesItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':71F:']),
    swiftTransferAttributeDesc: z.literal('SENDERS CHARGES'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsSenderToReceiverItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':72:']),
    swiftTransferAttributeDesc: z.literal('SENDER TO RECEIVER INFORMATION'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

const SwiftTransferDetailsRegulatoryReportingItemSchema = z
  .object({
    swiftTransferAttributeCode: z.enum([':77B:']),
    swiftTransferAttributeDesc: z.literal('REGULATORY REPORTING'),
    swiftTransferAttributeValue: z.string(),
  })
  .strict(); // only these properties allowed

// Inner object in swiftTransferDetailsList
const SwiftTransferDetailsItemSchema = z.discriminatedUnion('swiftTransferAttributeCode', [
  SwiftTransferDetailsGeneralItemSchema,
  SwiftTransferDetailsSendersRefItemSchema,
  SwiftTransferDetailsBankOperationCodeItemSchema,
  SwiftTransferDetailsInstructionCodeItemSchema,
  SwiftTransferDetailsValueDateCurrencyAmountItemSchema,
  SwiftTransferDetailsCurrencyInstructedAmountItemSchema,
  SwiftTransferDetailsExchangeRateItemSchema,
  SwiftTransferDetailsOrderingCustomerItemSchema,
  SwiftTransferDetailsOrderingInstitutionItemSchema,
  SwiftTransferDetailsSendersCorrespondentItemSchema,
  SwiftTransferDetailsReceiversCorrespondentItemSchema,
  SwiftTransferDetailsAccountWithInstitutionItemSchema,
  SwiftTransferDetailsBeneficiaryCustomerItemSchema,
  SwiftTransferDetailsRemittanceItemSchema,
  SwiftTransferDetailsChargesItemSchema,
  SwiftTransferDetailsSendersChargesItemSchema,
  SwiftTransferDetailsSenderToReceiverItemSchema,
  SwiftTransferDetailsRegulatoryReportingItemSchema,
]);

/**
 * One SWIFT transfer in full (`foreign-trade/swiftTransactions/{id}`): the strict schema (see
 * `two-tier.ts`). Every message tag the bank sends is modelled, so a new tag is a change to report.
 */
export const SwiftTransactionStrictSchema = z
  .object({
    swiftBankDetails: SwiftBankDetailsSchema,
    swiftTransferDetailsList: z.array(SwiftTransferDetailsItemSchema),
  })
  .strict();

/**
 * The fields of a SWIFT transfer's details that the upload uses, checked; everything else is
 * passed through as sent. Every one of them may be null. The beneficiary's street, city and
 * country keys must be there: they refresh the address stored with a transfer, and a key the bank
 * renamed would overwrite the stored street or city with null. The message lines are read by their
 * tag, whatever tags the bank sends.
 */
export const SwiftTransactionCoreSchema = z.looseObject({
  swiftBankDetails: z.looseObject({
    swiftIsnSerialNumber: z.string().nullish(),
    swiftBankCode: z.string().nullish(),
    orderCustomerName: z.string().nullish(),
    beneficiaryEnglishStreetName1: z.string().nullable(),
    beneficiaryEnglishCityName1: z.string().nullable(),
    beneficiaryEnglishCountryName: z.string().nullable(),
  }),
  swiftTransferDetailsList: z.array(
    z.looseObject({
      swiftTransferAttributeCode: z.string().nullish(),
      swiftTransferAttributeValue: z.string().nullish(),
    }),
  ),
});

/** A SWIFT transfer's details as `getForeignSwiftTransaction` returns them: core fields typed, the rest as sent. */
export type SwiftTransaction = z.infer<typeof SwiftTransactionCoreSchema>;
/** A SWIFT transfer's details when they passed the strict schema (`isValid: true`). */
export type SwiftTransactionStrict = z.infer<typeof SwiftTransactionStrictSchema>;
