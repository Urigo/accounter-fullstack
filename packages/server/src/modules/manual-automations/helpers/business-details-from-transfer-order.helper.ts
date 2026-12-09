/**
 * The country a business gets when nobody chose one. It stands for "no value", so the bank's country
 * may replace it without asking.
 */
export const PLACEHOLDER_COUNTRY = 'GAB';

export type BusinessAddressDetails = {
  address: string | null;
  city: string | null;
  zipCode: string | null;
  country: string | null;
};

export type TransferOrderAddress = {
  street: string | null;
  buildingNumber: string | null;
  city: string | null;
  zipCode: string | null;
  /** The bank's country, already resolved to a country code; null when it did not resolve */
  countryCode: string | null;
};

export type BusinessDetailsPlan = {
  /**
   * The address line as an earlier run of this step wrote it, with the bank's zero padding, when the
   * business still has exactly that: it is replaced by the clean line without asking.
   */
  paddedAddress: string | null;
  /**
   * The fields to write without asking: the bank's address, when the business has none, and the
   * bank's country, when the business has the placeholder. Null when there is nothing to write.
   */
  fill: Partial<BusinessAddressDetails> | null;
  /**
   * The business's details after `fill`, and the bank's in their place, when the two still differ:
   * an address someone typed, or a real country, is only replaced once a person confirms it.
   */
  override: { current: BusinessAddressDetails; proposed: BusinessAddressDetails } | null;
};

function clean(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

/** The bank pads building numbers with zeros ("00355"), and sends "00000" when there is none. */
function cleanBuildingNumber(value: string | null | undefined): string | null {
  return clean(clean(value)?.replace(/^0+/, ''));
}

/** Street and building number, the way an address line is written. */
export function transferOrderAddressLine(order: TransferOrderAddress): string | null {
  return (
    [clean(order.street), cleanBuildingNumber(order.buildingNumber)].filter(Boolean).join(' ') ||
    null
  );
}

/**
 * The form two addresses are compared in: case, punctuation, spacing and the zeros the bank pads
 * numbers with make no difference.
 */
export function normalizeAddressPart(value: string | null | undefined): string {
  return (
    (value ?? '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\b0+(\d)/g, '$1')
      .split(/\s+/)
      // a building number of only zeros is the bank saying there is none
      .filter(word => word !== '' && word !== '0')
      .join(' ')
  );
}

/** Words in any order: "Bryant St 355" is the same line as "355 Bryant St". */
function sameAddressPart(a: string | null, b: string | null): boolean {
  const words = (value: string | null) => normalizeAddressPart(value).split(' ').sort().join(' ');
  return words(a) === words(b);
}

/**
 * Decides what a transfer order may change in the business it paid. An empty address is filled and
 * a placeholder country replaced on the spot; anything else that differs is only proposed.
 */
export function planBusinessDetailsFromTransferOrder(
  business: BusinessAddressDetails,
  order: TransferOrderAddress,
): BusinessDetailsPlan {
  const bank: BusinessAddressDetails = {
    address: transferOrderAddressLine(order),
    city: clean(order.city),
    zipCode: clean(order.zipCode),
    country: clean(order.countryCode),
  };
  const current: BusinessAddressDetails = {
    address: clean(business.address),
    city: clean(business.city),
    zipCode: clean(business.zipCode),
    country: clean(business.country),
  };

  const fill: Partial<BusinessAddressDetails> = {};
  // Earlier runs wrote the line with the bank's padding ("MAIN ST 00042"): that is ours to clean
  const paddedLine =
    [clean(order.street), clean(order.buildingNumber)].filter(Boolean).join(' ') || null;
  const paddedAddress =
    paddedLine && bank.address && current.address === paddedLine && paddedLine !== bank.address
      ? paddedLine
      : null;
  if (paddedAddress) {
    fill.address = bank.address;
  }
  if (!current.address && !current.city && !current.zipCode) {
    if (bank.address) fill.address = bank.address;
    if (bank.city) fill.city = bank.city;
    if (bank.zipCode) fill.zipCode = bank.zipCode;
  }
  if (bank.country && (!current.country || current.country === PLACEHOLDER_COUNTRY)) {
    fill.country = bank.country;
  }
  const after: BusinessAddressDetails = { ...current, ...fill };

  // Only the parts the bank has are compared: a zip code it left out is no reason to ask
  const addressDiffers = (['address', 'city', 'zipCode'] as const).some(
    part => bank[part] !== null && !sameAddressPart(after[part], bank[part]),
  );
  const countryDiffers = bank.country !== null && after.country !== bank.country;

  return {
    paddedAddress,
    fill: Object.keys(fill).length > 0 ? fill : null,
    override:
      addressDiffers || countryDiffers
        ? {
            current: after,
            proposed: {
              address: bank.address ?? after.address,
              city: bank.city ?? after.city,
              zipCode: bank.zipCode ?? after.zipCode,
              country: bank.country ?? after.country,
            },
          }
        : null,
  };
}

/**
 * The form a proposed address is remembered in once a person ignores it: each part normalized as
 * the comparison does, words in order, so the bank writing the same address differently later is
 * still recognized.
 */
export function addressFingerprint(details: BusinessAddressDetails): string {
  const part = (value: string | null) => normalizeAddressPart(value).split(' ').sort().join(' ');
  return [
    part(details.address),
    part(details.city),
    part(details.zipCode),
    (details.country ?? '').trim().toUpperCase(),
  ].join('|');
}
