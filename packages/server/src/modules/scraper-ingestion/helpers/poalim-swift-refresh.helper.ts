/**
 * What a re-scraped Poalim SWIFT transfer may change in the row already stored for it.
 *
 * The bank keeps describing old transfers with its current data: a transfer stored as pending is
 * now executed, codes it added later are filled in, and the beneficiary address is the one it holds
 * today. The status and the codes describe the transfer's state at the bank, so they follow the bank.
 * The address the transfer was sent to stays as it was stored; the latest one the bank reports is
 * saved next to it.
 */

type Scalar = string | number | null | undefined | void;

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
};

/** The transfer as the bank sends it now, as far as the refresh reads it. */
export type IncomingPoalimSwift = {
  swiftStatusCode?: Scalar;
  swiftStatusDesc?: Scalar;
  documentTypeCode?: Scalar;
  dataOriginCode?: Scalar;
  beneficiaryEnglishStreetName?: Scalar;
  beneficiaryEnglishCityName?: Scalar;
  beneficiaryEnglishCountryName?: Scalar;
};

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

  if (
    swiftStatusCode === null &&
    swiftStatusDesc === null &&
    documentTypeCode === null &&
    dataOriginCode === null &&
    latestAddress === null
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
  };
}
