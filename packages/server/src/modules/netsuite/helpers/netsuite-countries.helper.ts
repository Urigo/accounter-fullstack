import { CountryCode } from '../../../shared/enums.js';
import { countryCodeToAlpha2 } from '../../../shared/helpers/index.js';

/**
 * NetSuite's list of countries, in the order of its internal ids: AD is 1 and XK is 254. The list is
 * the same in every account. A custom field that points at it takes these ids and refuses the ISO
 * codes that an address takes, although the API describes the field with the codes. Only an
 * administrator can read the list (`SELECT id, uniquekey FROM country`), so it is kept here.
 */
const ALPHA2_BY_ID = `
  AD AE AF AG AI AL AM AN AO AQ AR AS AT AU AW AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BR BS BT
  BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR RS CS CU CV CX CY CZ DE DJ DK DM DO DZ EC EE
  EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM
  HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC
  LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA
  NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RU RW SA
  SB SC SD SE SG SH SI SJ SK SL SM SN SO SR ST SV SY SZ TC TD TF TG TH TJ TK TM TN TO TL TR TT TV
  TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW AX EA IC BQ CW SX SS XK
`
  .trim()
  .split(/\s+/);

const IDS = new Map(ALPHA2_BY_ID.map((alpha2, index) => [alpha2, String(index + 1)]));

/** The id of a stored (alpha-3) country code; null when NetSuite does not list the country */
export function netSuiteCountryId(countryCode: string | null): string | null {
  const alpha2 = countryCode && countryCodeToAlpha2(countryCode);
  return (alpha2 && IDS.get(alpha2)) || null;
}

/** The alpha-3 code of NetSuite's id; null when it is not of a country that is known here */
export function countryOfNetSuiteId(id: string | null): CountryCode | null {
  return (
    Object.values(CountryCode).find(countryCode => netSuiteCountryId(countryCode) === id) ?? null
  );
}
