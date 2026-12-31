/**
 * What a re-scraped Poalim SWIFT transfer may change in the row already stored for it.
 *
 * The bank keeps describing old transfers with its current data: a transfer stored as pending is
 * now executed, codes it added later are filled in, and the beneficiary address is the one it holds
 * today. The status and the codes describe the transfer's state at the bank, so they follow the bank.
 * The address the transfer was sent to stays as it was stored; the latest one the bank reports is
 * saved next to it. A text of the message is filled in where the row has none, and stays as it was
 * stored otherwise.
 */

type Scalar = string | number | null | undefined | void;

/**
 * The column of each message text that got one only after the first transfers were stored, by the
 * field the scraper sends it in. A transfer from before has none of these until it is filled in.
 */
export const SWIFT_TEXT_COLUMNS = {
  swiftInstructionCode23E: 'swift_instruction_code_23e',
  swiftExchangeRate36: 'swift_exchange_rate_36',
  swiftOrderingCustomer50K: 'swift_ordering_customer_50k',
  swiftOrderingInstitution52D: 'swift_ordering_institution_52d',
  swiftAccountWithInstitution57: 'swift_account_with_institution_57',
  swiftBeneficiaryCustomer59: 'swift_beneficiary_customer_59',
  swiftRemittanceInformation70: 'swift_remittance_information_70',
  swiftSendersToReceiverInformation72: 'swift_senders_to_receiver_information_72',
  swiftRegulatoryReporting77B: 'swift_regulatory_reporting_77b',
} as const;

type SwiftTextField = keyof typeof SWIFT_TEXT_COLUMNS;
type SwiftTextColumn = (typeof SWIFT_TEXT_COLUMNS)[SwiftTextField];

export const SWIFT_TEXT_FIELDS = Object.keys(SWIFT_TEXT_COLUMNS) as SwiftTextField[];

/** The stored row, as far as the refresh reads it. */
export type StoredPoalimSwift = {
  id: string;
  swift_status_code: string | null;
  swift_status_desc: string | null;
  document_type_code: number | null;
  data_origin_code: string | null;
  beneficiary_english_street_name: string | null;
  beneficiary_english_city_name: string | null;
  beneficiary_english_country_name: string | null;
  latest_beneficiary_english_street_name: string | null;
  latest_beneficiary_english_city_name: string | null;
  latest_beneficiary_english_country_name: string | null;
  latest_beneficiary_address_seen_at: Date | null;
} & { [Column in SwiftTextColumn]: string | null };

/** The transfer as the bank sends it now, as far as the refresh reads it. */
export type IncomingPoalimSwift = {
  swiftStatusCode?: Scalar;
  swiftStatusDesc?: Scalar;
  documentTypeCode?: Scalar;
  dataOriginCode?: Scalar;
  beneficiaryEnglishStreetName?: Scalar;
  beneficiaryEnglishCityName?: Scalar;
  beneficiaryEnglishCountryName?: Scalar;
} & { [Field in SwiftTextField]?: Scalar };

export type BeneficiaryAddress = {
  street: string | null;
  city: string | null;
  country: string | null;
};

export type PoalimSwiftRefresh = {
  id: string;
  /** Null keeps the stored value */
  swiftStatusCode: string | null;
  swiftStatusDesc: string | null;
  documentTypeCode: number | null;
  dataOriginCode: string | null;
  /** The bank's current beneficiary address, saved next to the original; null when unchanged */
  latestAddress: BeneficiaryAddress | null;
  /** The bank's message texts that the stored row has none of */
  missingTexts: { [Field in SwiftTextField]?: string };
};

/**
 * The scraper sends a blank placeholder (`' '`) for an absent field, where the stored row may hold
 * null: both mean "no value".
 */
function present(value: Scalar): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text === '' ? null : text;
}

/** The beneficiary address the row currently stands for: the latest the bank reported, if any. */
export function currentBeneficiaryAddress(row: StoredPoalimSwift): BeneficiaryAddress {
  return row.latest_beneficiary_address_seen_at
    ? {
        street: present(row.latest_beneficiary_english_street_name),
        city: present(row.latest_beneficiary_english_city_name),
        country: present(row.latest_beneficiary_english_country_name),
      }
    : {
        street: present(row.beneficiary_english_street_name),
        city: present(row.beneficiary_english_city_name),
        country: present(row.beneficiary_english_country_name),
      };
}

/**
 * The update a re-scraped transfer calls for, or null when the stored row already says what the
 * bank says. A value the bank left blank never erases a stored one.
 */
export function planPoalimSwiftRefresh(
  stored: StoredPoalimSwift,
  incoming: IncomingPoalimSwift,
): PoalimSwiftRefresh | null {
  /** The incoming value, when it is there and differs from the stored one */
  const update = (storedValue: Scalar, incomingValue: Scalar): string | null => {
    const next = present(incomingValue);
    return next === null || next === present(storedValue) ? null : next;
  };

  const swiftStatusCode = update(stored.swift_status_code, incoming.swiftStatusCode);
  const swiftStatusDesc = update(stored.swift_status_desc, incoming.swiftStatusDesc);
  const documentTypeCodeText = update(stored.document_type_code, incoming.documentTypeCode);
  const documentTypeCode =
    documentTypeCodeText !== null && Number.isFinite(Number(documentTypeCodeText))
      ? Number(documentTypeCodeText)
      : null;
  const dataOriginCode = update(stored.data_origin_code, incoming.dataOriginCode);

  const current = currentBeneficiaryAddress(stored);
  const reported: BeneficiaryAddress = {
    street: present(incoming.beneficiaryEnglishStreetName),
    city: present(incoming.beneficiaryEnglishCityName),
    country: present(incoming.beneficiaryEnglishCountryName),
  };
  const addressReported = reported.street !== null || reported.city !== null;
  const addressChanged =
    addressReported &&
    (reported.street !== current.street ||
      reported.city !== current.city ||
      (reported.country !== null && reported.country !== current.country));
  const latestAddress = addressChanged
    ? { ...reported, country: reported.country ?? current.country }
    : null;

  const missingTexts: PoalimSwiftRefresh['missingTexts'] = {};
  for (const field of SWIFT_TEXT_FIELDS) {
    const text = incoming[field];
    if (present(stored[SWIFT_TEXT_COLUMNS[field]]) === null && present(text) !== null) {
      // Not trimmed, as a new transfer is stored: else the next scrape would find it different
      missingTexts[field] = String(text);
    }
  }

  if (
    swiftStatusCode === null &&
    swiftStatusDesc === null &&
    documentTypeCode === null &&
    dataOriginCode === null &&
    latestAddress === null &&
    Object.keys(missingTexts).length === 0
  ) {
    return null;
  }
  return {
    id: stored.id,
    swiftStatusCode,
    swiftStatusDesc,
    documentTypeCode,
    dataOriginCode,
    latestAddress,
    missingTexts,
  };
}
