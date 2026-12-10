import { z } from 'zod';

/**
 * One outgoing foreign-currency transfer order in full, from
 * `foreign-trade/v3/orders/{orderNumber}`: who was paid (name, address, country), where (bank,
 * SWIFT, IBAN or account number), what for (the free-text payment details, often invoice numbers),
 * and how (debit account and currency, fee arrangement, transfer purpose).
 *
 * `orderDetailsData.foreignTradeEventSerialId` ties the order to its account statement row: the
 * row's 5-digit `referenceNumber` is the serial's last 5 digits.
 */

const HiddenAttributeSchema = z.object({ hidden: z.string() }).strict();

const FieldMetadataSchema = z
  .object({
    attributes: z.record(z.string(), HiddenAttributeSchema),
    links: z.object({}).strict(),
  })
  .strict();

const CurrencyCatenatedKeySchema = z
  .object({
    code: z.string(),
    value: z
      .object({
        systemCode: z.number().int(),
        bankNumber: z.number().int(),
        currencyCode: z.number().int(),
        currencyShortedDescription: z.string(),
        currencySwiftCode: z.string().length(3),
        currencyLongDescription: z.string(),
        compKey: z.string().nullable(),
        currencyUnitsQuantity: z.number().int(),
      })
      .strict(),
  })
  .strict();

/** The `orders/{orderNumber}` response: the strict schema (see `two-tier.ts`). */
export const HapoalimForeignTransferOrderStrictSchema = z
  .object({
    metadata: z
      .object({
        messages: z.array(
          z
            .object({
              messageDescription: z.string(),
              messageCode: z.number().int(),
              severity: z.string(),
            })
            .strict(),
        ),
        links: z.object({}).strict(),
      })
      .strict(),
    beneficiaryIdentifierData: z
      .object({
        /** The beneficiary's id in the account's saved-beneficiaries list */
        foreignTradeBeneficiaryId: z.string(),
        foreignTradeBeneficiaryExtensionId: z.string(),
        foreignTradeBankId: z.string(),
        foreignTradeBranchId: z.string(),
      })
      .strict(),
    beneficiaryDetailsData: z
      .object({
        beneficiaryTypeCode: z.string().nullable(),
        beneficiaryEnglishName: z.string().nullable(),
        beneficiaryEnglishStreetName: z.string().nullable(),
        buildingNumber: z.number().nullable(),
        cityName: z.string().nullable(),
        beneficiaryZipCode: z.string().nullable(),
        beneficiaryCountryId: z.number().int().nullable(),
        beneficiaryEnglishCountryDescription: z.string().nullable(),
        isoBeneficiaryStateCode: z.string().nullable(),
        beneficiaryEnglishStateDescription: z.string().nullable(),
      })
      .strict(),
    oldBeneficiaryData: z
      .object({
        beneficiaryEnglishName1: z.string().nullable(),
        beneficiaryEnglishStreetName1: z.string().nullable(),
        beneficiaryEnglishCityName1: z.string().nullable(),
        beneficiaryEnglishCountryName: z.string().nullable(),
      })
      .strict(),
    /** The beneficiary's bank, and the beneficiary's account (IBAN or local number) in it */
    bankExtraData: z
      .object({
        englishBankName: z.string().nullable(),
        bankEnglishStreetName: z.string().nullable(),
        bankEnglishCityName: z.string().nullable(),
        bankEnglishStateDescription: z.string().nullable(),
        bankEnglishCountryDescription: z.string().nullable(),
        cityName: z.string().nullable(),
        bankCountryCode: z.number().int().nullable(),
        catenatedSwiftBankCode: z.string().nullable(),
        clearingId: z.string().nullable(),
        isoBankStateCode: z.string().nullable(),
        foreignTradeBankId: z.string().nullable(),
        foreignTradeBranchId: z.string().nullable(),
        useDpt: z.boolean(),
        bankEnglishCountryName: z.string().nullable(),
        accountNumber: z.string().nullable(),
        metadata: FieldMetadataSchema.optional(),
      })
      .strict(),
    orderDetailsData: z
      .object({
        metadata: FieldMetadataSchema,
        orderNumber: z.number().int(),
        /** The amount sent, in the transfer currency */
        deliveryAmount: z.number(),
        eventCurrencyCatenatedKey: CurrencyCatenatedKeySchema,
        debitCurrencyCatenatedKey: CurrencyCatenatedKeySchema,
        eventCurrencyDescription: z.string(),
        englishEventCurrencyDescription: z.string(),
        currencySwiftCode: z.string().length(3),
        debitCurrencyLongDescription: z.string(),
        englishDebitCurrencyDescription: z.string(),
        debitCurrencySwiftDescription: z.string(),
        debitDetailedAccountTypeCode: z.number().int(),
        accountTypeCatenatedKey: z.string(),
        debitDetailedAccountTypeDescription: z.string(),
        transferExecutingMethodCode: z.string(),
        transferMethodDescription: z.string(),
        /** yyyyMMdd */
        debitDate: z.number().int(),
        formattedDebitDate: z.string(),
        /** Who pays the Israeli bank's fee */
        bankCommissionCode: z.string(),
        bankCommissionDescription: z.string(),
        /** Who pays the foreign banks' fees (SHA/OUR/BEN) */
        foreignBankCommissionCode: z.string(),
        foreignBankCommissionDescription: z.string(),
        /** The Bank of Israel transfer purpose */
        foreignTradeTransferEssenceCode: z.string(),
        foreignTradeTransferEssenceDescription: z.string(),
        vatDebitSwitch: z.number().int(),
        taxDebitSwitch: z.number().int(),
        taxPercentCalculatingMethodCode: z.number().int(),
        taxCalculationMethodDescription: z.string().nullable(),
        eventsTaxPercent: z.number(),
        eventTaxAmount: z.number(),
        vatPaymentDateCode: z.number().int(),
        vatPaymentDateDescription: z.string().nullable(),
        referenceNumber: z.string(),
        /** The free-text payment details sent to the beneficiary (e.g. invoice numbers) */
        paymentDetailsText1: z.string().nullable(),
        paymentDetailsText2: z.string().nullable(),
        paymentDetailsText3: z.string().nullable(),
        paymentDetailsText4: z.string().nullable(),
        eventOrderText1: z.string().nullable(),
        eventOrderText2: z.string().nullable(),
        eventOrderText3: z.string().nullable(),
        eventOrderText4: z.string().nullable(),
        eventOrderText5: z.string().nullable(),
        foreignTradeEventStatusCode: z.string(),
        foreignTradeEventStatusDesc: z.string(),
        /**
         * 12 digits; its last 5 are the statement row's `referenceNumber`. Null for an order that
         * never executed (e.g. cancelled at the branch, status `08`)
         */
        foreignTradeEventSerialId: z.string().nullable(),
        beneficiaryTypeDescription: z.string(),
        collectionNumber: z.number().int(),
        signatureRoundCommentText: z.string().nullable(),
        partyIdTypeCode: z.number().int(),
        partyName: z.string().nullable(),
        partyId: z.string().nullable(),
        ultimateCreditorName: z.string().nullable(),
        ultimateCreditorId: z.string().nullable(),
        eventId: z.number().int(),
      })
      .strict(),
    actionSwitchesData: z
      .object({
        eventDisplaySwitch: z.number().int(),
        updateIndication: z.number().int(),
        eventCopySwitch: z.number().int(),
        eventDeleteSwitch: z.number().int(),
        msgLinkDisplaySwitch: z.number().int(),
        draftStatusChangeEnablingSwitch: z.number().int(),
      })
      .strict(),
    invoiceData: z.array(z.unknown()),
    beneficiaryData: z
      .object({
        beneficiaryEnglishName1: z.string().nullable(),
        beneficiaryEnglishStreetName1: z.string().nullable(),
        beneficiaryEnglishCityName1: z.string().nullable(),
        beneficiaryEnglishCountryName: z.string().nullable(),
        beneficiaryCountryId: z.number().int().nullable(),
        beneficiaryEnglishCountryDescription: z.string().nullable(),
        isoBeneficiaryStateCode: z.number().int().nullable(),
        beneficiaryEnglishStateDescription: z.string().nullable(),
        beneficiaryName: z.string().nullable(),
        streetName: z.string().nullable(),
        cityName: z.string().nullable(),
        districtName: z.string().nullable(),
        subDistrictName: z.string().nullable(),
        regionName: z.string().nullable(),
        buildingNumber: z.string().nullable(),
        buildingName: z.string().nullable(),
        zipCode: z.string().nullable(),
        postOfficeBox: z.string().nullable(),
        subDepartmentName: z.string().nullable(),
        departmentName: z.string().nullable(),
        floorNumber: z.string().nullable(),
        roomNumber: z.string().nullable(),
        oldBeneAddress: z.string().nullable(),
        metadata: FieldMetadataSchema.optional(),
      })
      .strict(),
  })
  .strict();

const text = z.string().nullish();
const number = z.number().nullish();

/**
 * The fields of an order that the upload uses, checked; everything else is passed through as sent
 * (the whole order is also uploaded as JSON). The details only add to the order's row, which
 * carries what the upload requires, so every field here may be missing or null, and so may each
 * part. An order the core cannot read still uploads its row, without these details.
 */
export const HapoalimForeignTransferOrderCoreSchema = z.looseObject({
  beneficiaryIdentifierData: z.looseObject({ foreignTradeBeneficiaryId: text }).nullish(),
  bankExtraData: z
    .looseObject({
      englishBankName: text,
      bankEnglishStreetName: text,
      bankEnglishCityName: text,
      bankEnglishCountryDescription: text,
      bankEnglishCountryName: text,
      catenatedSwiftBankCode: text,
      clearingId: text,
      accountNumber: text,
    })
    .nullish(),
  orderDetailsData: z
    .looseObject({
      eventId: number,
      debitDate: number,
      debitCurrencySwiftDescription: text,
      debitDetailedAccountTypeDescription: text,
      transferMethodDescription: text,
      bankCommissionDescription: text,
      foreignBankCommissionCode: text,
      foreignBankCommissionDescription: text,
      foreignTradeTransferEssenceCode: text,
      eventTaxAmount: number,
      paymentDetailsText1: text,
      paymentDetailsText2: text,
      paymentDetailsText3: text,
      paymentDetailsText4: text,
      foreignTradeEventStatusCode: text,
      foreignTradeEventStatusDesc: text,
      foreignTradeEventSerialId: text,
      beneficiaryTypeDescription: text,
    })
    .nullish(),
  beneficiaryData: z
    .looseObject({
      beneficiaryEnglishStreetName1: text,
      beneficiaryEnglishCityName1: text,
      beneficiaryEnglishCountryName: text,
      beneficiaryEnglishCountryDescription: text,
      beneficiaryName: text,
      streetName: text,
      cityName: text,
      buildingNumber: text,
      zipCode: text,
    })
    .nullish(),
});

/** An order as `getForeignTransferOrder` returns it: core fields typed, the rest as sent. */
export type HapoalimForeignTransferOrder = z.infer<typeof HapoalimForeignTransferOrderCoreSchema>;
/** An order when it passed the strict schema (`isValid: true`). */
export type HapoalimForeignTransferOrderStrict = z.infer<
  typeof HapoalimForeignTransferOrderStrictSchema
>;
