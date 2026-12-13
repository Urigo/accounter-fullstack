import { CountryCode } from '../enums.js';

/**
 * ISO 3166-1 alpha-3 (how countries are stored: `countries.code`, `businesses.country`,
 * `businesses_admin.locality`) to alpha-2 (how most external sources spell them: ISINs, bank feeds,
 * Green Invoice). Complete over `CountryCode`, so a new country fails to compile until mapped.
 */
export const COUNTRY_CODE_TO_ALPHA2 = {
  [CountryCode.Afghanistan]: 'AF',
  [CountryCode['Åland Islands']]: 'AX',
  [CountryCode.Albania]: 'AL',
  [CountryCode.Algeria]: 'DZ',
  [CountryCode['American Samoa']]: 'AS',
  [CountryCode.Andorra]: 'AD',
  [CountryCode.Angola]: 'AO',
  [CountryCode.Anguilla]: 'AI',
  [CountryCode.Antarctica]: 'AQ',
  [CountryCode['Antigua and Barbuda']]: 'AG',
  [CountryCode.Argentina]: 'AR',
  [CountryCode.Armenia]: 'AM',
  [CountryCode.Aruba]: 'AW',
  [CountryCode.Australia]: 'AU',
  [CountryCode.Austria]: 'AT',
  [CountryCode.Azerbaijan]: 'AZ',
  [CountryCode['Bahamas (the)']]: 'BS',
  [CountryCode.Bahrain]: 'BH',
  [CountryCode.Bangladesh]: 'BD',
  [CountryCode.Barbados]: 'BB',
  [CountryCode.Belarus]: 'BY',
  [CountryCode.Belgium]: 'BE',
  [CountryCode.Belize]: 'BZ',
  [CountryCode.Benin]: 'BJ',
  [CountryCode.Bermuda]: 'BM',
  [CountryCode.Bhutan]: 'BT',
  [CountryCode['Bolivia (Plurinational State of)']]: 'BO',
  [CountryCode['Bonaire, Sint Eustatius and Saba']]: 'BQ',
  [CountryCode['Bosnia and Herzegovina']]: 'BA',
  [CountryCode.Botswana]: 'BW',
  [CountryCode['Bouvet Island']]: 'BV',
  [CountryCode.Brazil]: 'BR',
  [CountryCode['British Indian Ocean Territory (the)']]: 'IO',
  [CountryCode['Brunei Darussalam']]: 'BN',
  [CountryCode.Bulgaria]: 'BG',
  [CountryCode['Burkina Faso']]: 'BF',
  [CountryCode.Burundi]: 'BI',
  [CountryCode['Cabo Verde']]: 'CV',
  [CountryCode.Cambodia]: 'KH',
  [CountryCode.Cameroon]: 'CM',
  [CountryCode.Canada]: 'CA',
  [CountryCode['Cayman Islands (the)']]: 'KY',
  [CountryCode['Central African Republic (the)']]: 'CF',
  [CountryCode.Chad]: 'TD',
  [CountryCode.Chile]: 'CL',
  [CountryCode.China]: 'CN',
  [CountryCode['Christmas Island']]: 'CX',
  [CountryCode['Cocos (Keeling) Islands (the)']]: 'CC',
  [CountryCode.Colombia]: 'CO',
  [CountryCode['Comoros (the)']]: 'KM',
  [CountryCode['Congo (the Democratic Republic of the)']]: 'CD',
  [CountryCode['Congo (the)']]: 'CG',
  [CountryCode['Cook Islands (the)']]: 'CK',
  [CountryCode['Costa Rica']]: 'CR',
  [CountryCode.Croatia]: 'HR',
  [CountryCode.Cuba]: 'CU',
  [CountryCode.Curaçao]: 'CW',
  [CountryCode.Cyprus]: 'CY',
  [CountryCode.Czechia]: 'CZ',
  [CountryCode["Côte d'Ivoire"]]: 'CI',
  [CountryCode.Denmark]: 'DK',
  [CountryCode.Djibouti]: 'DJ',
  [CountryCode.Dominica]: 'DM',
  [CountryCode['Dominican Republic (the)']]: 'DO',
  [CountryCode.Ecuador]: 'EC',
  [CountryCode.Egypt]: 'EG',
  [CountryCode['El Salvador']]: 'SV',
  [CountryCode['Equatorial Guinea']]: 'GQ',
  [CountryCode.Eritrea]: 'ER',
  [CountryCode.Estonia]: 'EE',
  [CountryCode.Eswatini]: 'SZ',
  [CountryCode.Ethiopia]: 'ET',
  [CountryCode['Falkland Islands (the) [Malvinas]']]: 'FK',
  [CountryCode['Faroe Islands (the)']]: 'FO',
  [CountryCode.Fiji]: 'FJ',
  [CountryCode.Finland]: 'FI',
  [CountryCode.France]: 'FR',
  [CountryCode['French Guiana']]: 'GF',
  [CountryCode['French Polynesia']]: 'PF',
  [CountryCode['French Southern Territories (the)']]: 'TF',
  [CountryCode.Gabon]: 'GA',
  [CountryCode['Gambia (the)']]: 'GM',
  [CountryCode.Georgia]: 'GE',
  [CountryCode.Germany]: 'DE',
  [CountryCode.Ghana]: 'GH',
  [CountryCode.Gibraltar]: 'GI',
  [CountryCode.Greece]: 'GR',
  [CountryCode.Greenland]: 'GL',
  [CountryCode.Grenada]: 'GD',
  [CountryCode.Guadeloupe]: 'GP',
  [CountryCode.Guam]: 'GU',
  [CountryCode.Guatemala]: 'GT',
  [CountryCode.Guernsey]: 'GG',
  [CountryCode.Guinea]: 'GN',
  [CountryCode['Guinea-Bissau']]: 'GW',
  [CountryCode.Guyana]: 'GY',
  [CountryCode.Haiti]: 'HT',
  [CountryCode['Heard Island and McDonald Islands']]: 'HM',
  [CountryCode['Holy See (the)']]: 'VA',
  [CountryCode.Honduras]: 'HN',
  [CountryCode['Hong Kong']]: 'HK',
  [CountryCode.Hungary]: 'HU',
  [CountryCode.Iceland]: 'IS',
  [CountryCode.India]: 'IN',
  [CountryCode.Indonesia]: 'ID',
  [CountryCode['Iran (Islamic Republic of)']]: 'IR',
  [CountryCode.Iraq]: 'IQ',
  [CountryCode.Ireland]: 'IE',
  [CountryCode['Isle of Man']]: 'IM',
  [CountryCode.Israel]: 'IL',
  [CountryCode.Italy]: 'IT',
  [CountryCode.Jamaica]: 'JM',
  [CountryCode.Japan]: 'JP',
  [CountryCode.Jersey]: 'JE',
  [CountryCode.Jordan]: 'JO',
  [CountryCode.Kazakhstan]: 'KZ',
  [CountryCode.Kenya]: 'KE',
  [CountryCode.Kiribati]: 'KI',
  [CountryCode["Korea (the Democratic People's Republic of)"]]: 'KP',
  [CountryCode['Korea (the Republic of)']]: 'KR',
  [CountryCode.Kuwait]: 'KW',
  [CountryCode.Kyrgyzstan]: 'KG',
  [CountryCode["Lao People's Democratic Republic (the)"]]: 'LA',
  [CountryCode.Latvia]: 'LV',
  [CountryCode.Lebanon]: 'LB',
  [CountryCode.Lesotho]: 'LS',
  [CountryCode.Liberia]: 'LR',
  [CountryCode.Libya]: 'LY',
  [CountryCode.Liechtenstein]: 'LI',
  [CountryCode.Lithuania]: 'LT',
  [CountryCode.Luxembourg]: 'LU',
  [CountryCode.Macao]: 'MO',
  [CountryCode.Madagascar]: 'MG',
  [CountryCode.Malawi]: 'MW',
  [CountryCode.Malaysia]: 'MY',
  [CountryCode.Maldives]: 'MV',
  [CountryCode.Mali]: 'ML',
  [CountryCode.Malta]: 'MT',
  [CountryCode['Marshall Islands (the)']]: 'MH',
  [CountryCode.Martinique]: 'MQ',
  [CountryCode.Mauritania]: 'MR',
  [CountryCode.Mauritius]: 'MU',
  [CountryCode.Mayotte]: 'YT',
  [CountryCode.Mexico]: 'MX',
  [CountryCode['Micronesia (Federated States of)']]: 'FM',
  [CountryCode['Moldova (the Republic of)']]: 'MD',
  [CountryCode.Monaco]: 'MC',
  [CountryCode.Mongolia]: 'MN',
  [CountryCode.Montenegro]: 'ME',
  [CountryCode.Montserrat]: 'MS',
  [CountryCode.Morocco]: 'MA',
  [CountryCode.Mozambique]: 'MZ',
  [CountryCode.Myanmar]: 'MM',
  [CountryCode.Namibia]: 'NA',
  [CountryCode.Nauru]: 'NR',
  [CountryCode.Nepal]: 'NP',
  [CountryCode['Netherlands (the)']]: 'NL',
  [CountryCode['New Caledonia']]: 'NC',
  [CountryCode['New Zealand']]: 'NZ',
  [CountryCode.Nicaragua]: 'NI',
  [CountryCode['Niger (the)']]: 'NE',
  [CountryCode.Nigeria]: 'NG',
  [CountryCode.Niue]: 'NU',
  [CountryCode['Norfolk Island']]: 'NF',
  [CountryCode['Northern Mariana Islands (the)']]: 'MP',
  [CountryCode.Norway]: 'NO',
  [CountryCode.Oman]: 'OM',
  [CountryCode.Pakistan]: 'PK',
  [CountryCode.Palau]: 'PW',
  [CountryCode['Palestine, State of']]: 'PS',
  [CountryCode.Panama]: 'PA',
  [CountryCode['Papua New Guinea']]: 'PG',
  [CountryCode.Paraguay]: 'PY',
  [CountryCode.Peru]: 'PE',
  [CountryCode['Philippines (the)']]: 'PH',
  [CountryCode.Pitcairn]: 'PN',
  [CountryCode.Poland]: 'PL',
  [CountryCode.Portugal]: 'PT',
  [CountryCode['Puerto Rico']]: 'PR',
  [CountryCode.Qatar]: 'QA',
  [CountryCode['Republic of North Macedonia']]: 'MK',
  [CountryCode.Romania]: 'RO',
  [CountryCode['Russian Federation (the)']]: 'RU',
  [CountryCode.Rwanda]: 'RW',
  [CountryCode.Réunion]: 'RE',
  [CountryCode['Saint Barthélemy']]: 'BL',
  [CountryCode['Saint Helena, Ascension and Tristan da Cunha']]: 'SH',
  [CountryCode['Saint Kitts and Nevis']]: 'KN',
  [CountryCode['Saint Lucia']]: 'LC',
  [CountryCode['Saint Martin (French part)']]: 'MF',
  [CountryCode['Saint Pierre and Miquelon']]: 'PM',
  [CountryCode['Saint Vincent and the Grenadines']]: 'VC',
  [CountryCode.Samoa]: 'WS',
  [CountryCode['San Marino']]: 'SM',
  [CountryCode['Sao Tome and Principe']]: 'ST',
  [CountryCode['Saudi Arabia']]: 'SA',
  [CountryCode.Senegal]: 'SN',
  [CountryCode.Serbia]: 'RS',
  [CountryCode.Seychelles]: 'SC',
  [CountryCode['Sierra Leone']]: 'SL',
  [CountryCode.Singapore]: 'SG',
  [CountryCode['Sint Maarten (Dutch part)']]: 'SX',
  [CountryCode.Slovakia]: 'SK',
  [CountryCode.Slovenia]: 'SI',
  [CountryCode['Solomon Islands']]: 'SB',
  [CountryCode.Somalia]: 'SO',
  [CountryCode['South Africa']]: 'ZA',
  [CountryCode['South Georgia and the South Sandwich Islands']]: 'GS',
  [CountryCode['South Sudan']]: 'SS',
  [CountryCode.Spain]: 'ES',
  [CountryCode['Sri Lanka']]: 'LK',
  [CountryCode['Sudan (the)']]: 'SD',
  [CountryCode.Suriname]: 'SR',
  [CountryCode['Svalbard and Jan Mayen']]: 'SJ',
  [CountryCode.Sweden]: 'SE',
  [CountryCode.Switzerland]: 'CH',
  [CountryCode['Syrian Arab Republic']]: 'SY',
  [CountryCode['Taiwan (Province of China)']]: 'TW',
  [CountryCode.Tajikistan]: 'TJ',
  [CountryCode['Tanzania, United Republic of']]: 'TZ',
  [CountryCode.Thailand]: 'TH',
  [CountryCode['Timor-Leste']]: 'TL',
  [CountryCode.Togo]: 'TG',
  [CountryCode.Tokelau]: 'TK',
  [CountryCode.Tonga]: 'TO',
  [CountryCode['Trinidad and Tobago']]: 'TT',
  [CountryCode.Tunisia]: 'TN',
  [CountryCode.Turkey]: 'TR',
  [CountryCode.Turkmenistan]: 'TM',
  [CountryCode['Turks and Caicos Islands (the)']]: 'TC',
  [CountryCode.Tuvalu]: 'TV',
  [CountryCode.Uganda]: 'UG',
  [CountryCode.Ukraine]: 'UA',
  [CountryCode['United Arab Emirates (the)']]: 'AE',
  [CountryCode['United Kingdom of Great Britain and Northern Ireland (the)']]: 'GB',
  [CountryCode['United States Minor Outlying Islands (the)']]: 'UM',
  [CountryCode['United States of America (the)']]: 'US',
  [CountryCode.Uruguay]: 'UY',
  [CountryCode.Uzbekistan]: 'UZ',
  [CountryCode.Vanuatu]: 'VU',
  [CountryCode['Venezuela (Bolivarian Republic of)']]: 'VE',
  [CountryCode['Viet Nam']]: 'VN',
  [CountryCode['Virgin Islands (British)']]: 'VG',
  [CountryCode['Virgin Islands (U.S.)']]: 'VI',
  [CountryCode['Wallis and Futuna']]: 'WF',
  [CountryCode['Western Sahara']]: 'EH',
  [CountryCode.Yemen]: 'YE',
  [CountryCode.Zambia]: 'ZM',
  [CountryCode.Zimbabwe]: 'ZW',
} as const satisfies Record<CountryCode, string>;

/** The alpha-2 code of a stored (alpha-3) country code; null when it is not a known country. */
export function countryCodeToAlpha2(countryCode: string): string | null {
  return Object.hasOwn(COUNTRY_CODE_TO_ALPHA2, countryCode)
    ? COUNTRY_CODE_TO_ALPHA2[countryCode as CountryCode]
    : null;
}

/** Upper case, without "(the)", accents and punctuation, single-spaced. */
function normalizeCountryName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/\(THE\)/g, ' ')
    .replace(/[^\p{L}\p{N}()]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Names banks and people write that the ISO names in `CountryCode` don't cover. */
const COUNTRY_NAME_ALIASES: Record<string, CountryCode> = {
  US: CountryCode['United States of America (the)'],
  USA: CountryCode['United States of America (the)'],
  'U S A': CountryCode['United States of America (the)'],
  'UNITED STATES': CountryCode['United States of America (the)'],
  'UNITED STATES OF AMERICA': CountryCode['United States of America (the)'],
  AMERICA: CountryCode['United States of America (the)'],
  UK: CountryCode['United Kingdom of Great Britain and Northern Ireland (the)'],
  'U K': CountryCode['United Kingdom of Great Britain and Northern Ireland (the)'],
  'UNITED KINGDOM': CountryCode['United Kingdom of Great Britain and Northern Ireland (the)'],
  'GREAT BRITAIN': CountryCode['United Kingdom of Great Britain and Northern Ireland (the)'],
  BRITAIN: CountryCode['United Kingdom of Great Britain and Northern Ireland (the)'],
  ENGLAND: CountryCode['United Kingdom of Great Britain and Northern Ireland (the)'],
  SCOTLAND: CountryCode['United Kingdom of Great Britain and Northern Ireland (the)'],
  WALES: CountryCode['United Kingdom of Great Britain and Northern Ireland (the)'],
  'NORTHERN IRELAND': CountryCode['United Kingdom of Great Britain and Northern Ireland (the)'],
  KOREA: CountryCode['Korea (the Republic of)'],
  'SOUTH KOREA': CountryCode['Korea (the Republic of)'],
  'REPUBLIC OF KOREA': CountryCode['Korea (the Republic of)'],
  RUSSIA: CountryCode['Russian Federation (the)'],
  'CZECH REPUBLIC': CountryCode.Czechia,
  VIETNAM: CountryCode['Viet Nam'],
  HOLLAND: CountryCode['Netherlands (the)'],
  UAE: CountryCode['United Arab Emirates (the)'],
  MACEDONIA: CountryCode['Republic of North Macedonia'],
  'NORTH MACEDONIA': CountryCode['Republic of North Macedonia'],
  TURKIYE: CountryCode.Turkey,
  'IVORY COAST': CountryCode["Côte d'Ivoire"],
  SWAZILAND: CountryCode.Eswatini,
  PALESTINE: CountryCode['Palestine, State of'],
};

let countryNameIndex: Map<string, CountryCode> | null = null;

/**
 * Every name a country is looked up by: its ISO name, the ISO name without what is in brackets
 * when only one country has that short name ("Netherlands", "Iran"), its alpha-3 code, and the
 * aliases above, which win over the others.
 */
function getCountryNameIndex(): Map<string, CountryCode> {
  if (countryNameIndex) return countryNameIndex;
  const index = new Map<string, CountryCode>();
  const shortNames = new Map<string, CountryCode | null>();
  for (const [name, code] of Object.entries(CountryCode)) {
    index.set(normalizeCountryName(name), code);
    index.set(code, code);
    const short = normalizeCountryName(name.replace(/\(.*?\)/g, ' ').split(',')[0] ?? name);
    if (short) {
      shortNames.set(short, shortNames.has(short) && shortNames.get(short) !== code ? null : code);
    }
  }
  for (const [short, code] of shortNames) {
    if (code && !index.has(short)) index.set(short, code);
  }
  for (const [alias, code] of Object.entries(COUNTRY_NAME_ALIASES)) {
    index.set(alias, code);
  }
  countryNameIndex = index;
  return index;
}

/**
 * The alpha-3 code of a country named in free text, as banks write it ("UNITED STATES", "U.S.A.",
 * "Netherlands", "MADRID, SPAIN"); null when it names no known country. Text with commas is also
 * tried by its last and first parts.
 */
export function countryCodeFromName(name: string | null | undefined): CountryCode | null {
  if (!name?.trim()) return null;
  const index = getCountryNameIndex();
  const parts = name.split(',');
  // "MADRID, SPAIN" ends with the country; "KOREA, REPUBLIC OF" starts with it
  const candidates = [name, parts.at(-1) ?? '', parts[0] ?? ''];
  for (const candidate of candidates) {
    const code = index.get(normalizeCountryName(candidate));
    if (code) return code;
  }
  return null;
}
