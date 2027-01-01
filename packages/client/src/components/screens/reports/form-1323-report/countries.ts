import { language } from '../../../../i18n/index.js';

/**
 * The countries income from abroad can come from, by ISO 3166-1 alpha-2 code: those the server
 * takes in a cell of form 1323 (`COUNTRY_CODE_TO_ALPHA2`, without Israel).
 */
export const COUNTRIES_ABROAD: readonly string[] = `
  AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ
  BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM
  DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS
  GT GU GW GY HK HM HN HR HT HU ID IE IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP
  KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR
  MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN
  PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX
  SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN
  VU WF WS YE YT ZA ZM ZW
`
  .trim()
  .split(/\s+/);

/** The country of a cell id for income whose country the bank does not give */
export const UNKNOWN_COUNTRY = 'UNKNOWN';

const namesIn = (locale: string) => new Intl.DisplayNames([locale], { type: 'region' });
const hebrewNames = namesIn('he');
const interfaceNames = namesIn(language);

/** A country's name as the form prints it. The form is Hebrew in both languages */
export const printedCountryName = (code: string): string => hebrewNames.of(code) ?? code;

/** A country's name in the interface language */
export const countryName = (code: string): string => interfaceNames.of(code) ?? code;
