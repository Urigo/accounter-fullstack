import { Injectable, Scope } from 'graphql-modules';
import zod from 'zod';
import { TIMELESS_DATE_REGEX } from '../../shared/constants.js';
import { getCacheInstance } from '../../shared/helpers/index.js';
import type { TimelessDateString } from '../../shared/types/index.js';

/**
 * The registries of companies, non-profits and partnerships as the Ministry of Justice publishes
 * them on data.gov.il: public, no key, a snapshot renewed every day, read through CKAN's
 * `datastore_search`. The registry's own website searches live data, but it turns servers away.
 */
const OPEN_DATA_URL = 'https://data.gov.il/api/3/action/datastore_search';
const USER_AGENT = 'accounter-server (+https://github.com/Urigo/accounter-fullstack)';
const REQUEST_TIMEOUT_MS = 15_000;

export type IsraeliCorporationKind = 'COMPANY' | 'NON_PROFIT' | 'PARTNERSHIP';

export type IsraeliCorporationAddress = {
  street: string | null;
  houseNumber: string | null;
  city: string | null;
  zipCode: string | null;
  country: string | null;
};

export type IsraeliCorporation = {
  id: string;
  kind: IsraeliCorporationKind;
  name: string;
  englishName: string | null;
  status: string | null;
  subStatus: string | null;
  corporationType: string | null;
  contactType: string | null;
  limitType: string | null;
  purpose: string | null;
  registrationDate: TimelessDateString | null;
  lastAnnualReport: number | null;
  isGovernmental: boolean;
  violations: string | null;
  address: IsraeliCorporationAddress | null;
};

type RegistryRow = Record<string, unknown>;
type RegistryDetails = Omit<IsraeliCorporation, 'id' | 'kind' | 'name'> & { name: string | null };

const REGISTRIES: Record<
  IsraeliCorporationKind,
  { resourceId: string; numberField: string; parseRow: (row: RegistryRow) => RegistryDetails }
> = {
  // https://data.gov.il/dataset/ica_companies
  COMPANY: {
    resourceId: 'f004176c-b85f-4542-8901-7b3176f9a054',
    numberField: 'מספר חברה',
    parseRow: parseCompany,
  },
  // https://data.gov.il/dataset/moj-amutot
  NON_PROFIT: {
    resourceId: 'be5b7935-3922-45d4-9638-08871b17ec95',
    numberField: 'מספר עמותה',
    parseRow: parseNonProfit,
  },
  // https://data.gov.il/dataset/ica_partnerships
  PARTNERSHIP: {
    resourceId: '139aa193-fabb-4f6b-a71b-0bb40fd73eb2',
    numberField: 'מספר שותפות',
    parseRow: parsePartnership,
  },
};

const OpenDataResponseSchema = zod.object({
  success: zod.boolean(),
  result: zod
    .object({
      records: zod.array(zod.record(zod.string(), zod.unknown())),
    })
    .nullish(),
});

/** Strips the spaces and dashes people type into company numbers (e.g. `51-623267-5`) */
export function normalizeCorporationNumber(raw: string): string {
  return raw.replace(/[\s-]/g, '');
}

/**
 * The registry that lists a number. A corporation's has 9 digits and starts with 5: non-profits are
 * 58…, partnerships 53…, 54… and 55…, and companies the rest. Null for any other number: it may be
 * the ID number of a person, which no registry lists and which must not be sent to one.
 */
export function corporationKindForNumber(corporationNumber: string): IsraeliCorporationKind | null {
  if (!/^5\d{8}$/.test(corporationNumber)) {
    return null;
  }
  if (corporationNumber.startsWith('58')) {
    return 'NON_PROFIT';
  }
  return /^5[345]/.test(corporationNumber) ? 'PARTNERSHIP' : 'COMPANY';
}

/** Some texts carry XML escapes; `&#x0D;` is a line break */
const XML_ESCAPES: Record<string, string> = {
  '&#x0D;': ' ',
  '&amp;': '&',
  '&gt;': '>',
  '&lt;': '<',
};

/** A value without its padding (runs of spaces); null when nothing is left */
function clean(value: unknown): string | null {
  if (value == null) {
    return null;
  }
  const cleaned = String(value)
    .replaceAll(/&(?:#x0D|amp|gt|lt);/g, escape => XML_ESCAPES[escape] ?? escape)
    .replaceAll(/\s+/g, ' ')
    .trim();
  return cleaned === '' ? null : cleaned;
}

/** The registries of companies and partnerships write `"` as `~`: `בע~מ` */
function parseText(value: unknown): string | null {
  return clean(value)?.replaceAll(/~+/g, '"') ?? null;
}

/**
 * The registry of non-profits writes both `"` and `,` as `~`. One that ends a word is a comma
 * (`אהל יצחק~ אשדוד`), unless it closes a quotation (`~אור חדש~`); any other is `"` (`ע~ר`).
 */
function parseNonProfitText(value: unknown): string | null {
  const text = clean(value);
  if (!text) {
    return null;
  }
  let inQuotation = false;
  return text.replaceAll(/~+/g, (tildes, index: number) => {
    const before = text.slice(0, index);
    const after = text.slice(index + tildes.length);
    const endsWord = /^(?:$|[\s).-])/.test(after);
    if (!endsWord) {
      // A quotation opens where a word does, or after its one-letter prefix: `ב~היי טק~`
      const opensQuotation =
        /(?:^|[\s(-])$/.test(before) ||
        (/(?:^|[\s(-])[ובלהמשכ]$/.test(before) && /^[א-ת]{2}/.test(after));
      inQuotation ||= opensQuotation;
      return '"';
    }
    if (inQuotation) {
      inQuotation = false;
      return tildes.length > 1 ? '",' : '"';
    }
    // Nothing follows a comma that ends the text: it is an abbreviation that was cut off
    return after === '' ? '"' : ',';
  });
}

/** `dd/MM/yyyy` → `yyyy-MM-dd` */
function parseDate(value: unknown): TimelessDateString | null {
  const match = clean(value)?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) {
    return null;
  }
  const [, day, month, year] = match;
  const date = `${year}-${month}-${day}`;
  return TIMELESS_DATE_REGEX.test(date) ? (date as TimelessDateString) : null;
}

function parseYear(value: unknown): number | null {
  const year = Number(clean(value));
  return Number.isInteger(year) && year > 0 ? year : null;
}

function parseAddress(address: IsraeliCorporationAddress): IsraeliCorporationAddress | null {
  return Object.values(address).some(Boolean) ? address : null;
}

function parseCompany(row: RegistryRow): RegistryDetails {
  // e.g. `ישראלית חברה פרטית`: where the company is from, then its legal form
  const type = parseText(row['סוג תאגיד']);
  const [, origin, legalForm] = type?.match(/^(\S+) (.+)$/) ?? [];
  return {
    name: parseText(row['שם חברה']),
    englishName: parseText(row['שם באנגלית']),
    status: parseText(row['סטטוס חברה']),
    subStatus: parseText(row['תת סטטוס']),
    corporationType: origin ?? type,
    contactType: legalForm ?? 'חברה',
    limitType: parseText(row['מגבלות']),
    purpose: parseText(row['מטרת החברה']) ?? parseText(row['תאור חברה']),
    registrationDate: parseDate(row['תאריך התאגדות']),
    lastAnnualReport: parseYear(row['שנה אחרונה של דוח שנתי (שהוגש)']),
    isGovernmental: clean(row['חברה ממשלתית']) === 'כן',
    violations: parseText(row['מפרה']),
    address: parseAddress({
      street: parseText(row['שם רחוב']),
      houseNumber: parseText(row['מספר בית']),
      city: parseText(row['שם עיר']),
      zipCode: parseText(row['מיקוד']),
      country: parseText(row['מדינה']),
    }),
  };
}

function parseNonProfit(row: RegistryRow): RegistryDetails {
  // A house number or postcode that is missing is 0
  const parseNumber = (value: unknown) => {
    const number = parseNonProfitText(value);
    return number === '0' ? null : number;
  };
  return {
    name: parseNonProfitText(row['שם עמותה בעברית']),
    englishName: parseNonProfitText(row['שם עמותה באנגלית']),
    status: parseNonProfitText(row['סטטוס עמותה']),
    subStatus: null,
    corporationType: parseNonProfitText(row['סיווג פעילות ענפי']),
    contactType: 'עמותה',
    limitType: null,
    purpose: parseNonProfitText(row['מטרות עמותה']),
    registrationDate: parseDate(row['תאריך רישום עמותה']),
    lastAnnualReport: parseYear(row['שנת דיווח דוח כספי אחרון']),
    isGovernmental: false,
    violations: null,
    address: parseAddress({
      street: parseNonProfitText(row['כתובת - רחוב']),
      // Named "apartment number", but it holds the number of the house
      houseNumber: parseNumber(row['כתובת - מספר דירה']),
      city: parseNonProfitText(row['כתובת - ישוב']),
      zipCode: parseNumber(row['כתובת - מיקוד']),
      country: null,
    }),
  };
}

function parsePartnership(row: RegistryRow): RegistryDetails {
  return {
    name: parseText(row['שם שותפות']),
    englishName: parseText(row['שם באנגלית']),
    status: parseText(row['סטטוס תאגיד']),
    subStatus: null,
    corporationType: parseText(row['סוג תאגיד']),
    contactType: 'שותפות',
    limitType: null,
    purpose: null,
    registrationDate: parseDate(row['תאריך התאגדות']),
    lastAnnualReport: null,
    isGovernmental: false,
    violations: null,
    address: parseAddress({
      street: parseText(row['רחוב']),
      houseNumber: parseText(row['מספר בית']),
      city: parseText(row['ישוב']),
      zipCode: parseText(row['מיקוד']),
      country: parseText(row['מדינה']),
    }),
  };
}

/**
 * Parses a `datastore_search` response of one registry.
 * Returns null when the registry lists nothing under `corporationNumber`, and throws when the
 * payload shape drifts or the resource is gone, so that isn't reported as "not found".
 */
export function parseOpenDataResponse(
  json: unknown,
  kind: IsraeliCorporationKind,
  corporationNumber: string,
): IsraeliCorporation | null {
  const parsed = OpenDataResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Unexpected Israeli open-data registry response: ${parsed.error.message}`);
  }
  if (!parsed.data.success || !parsed.data.result) {
    throw new Error('Israeli open-data registry request failed or its resource is missing');
  }
  const { numberField, parseRow } = REGISTRIES[kind];
  const row = parsed.data.result.records.find(
    record => clean(record[numberField]) === corporationNumber,
  );
  if (!row) {
    return null;
  }
  const details = parseRow(row);
  return {
    ...details,
    id: corporationNumber,
    kind,
    // A few old corporations have no Hebrew name in the registry
    name: details.name ?? details.englishName ?? corporationNumber,
  };
}

@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class IsraeliCorporationsRegistryClient {
  // Misses are cached too (as null), so a form re-checking a number doesn't hit the registry again
  private cache = getCacheInstance({
    stdTTL: 60 * 60, // 1 hour
  });

  /**
   * Looks a company, non-profit or partnership up by its registration number.
   * Returns null when the number isn't a corporation's, or its registry doesn't list it.
   */
  public async getCorporationByNumber(rawNumber: string): Promise<IsraeliCorporation | null> {
    const corporationNumber = normalizeCorporationNumber(rawNumber);
    const kind = corporationKindForNumber(corporationNumber);
    if (!kind) {
      return null;
    }

    const cached = this.cache.get<IsraeliCorporation | null>(corporationNumber);
    if (cached !== undefined) {
      return cached;
    }

    const corporation = parseOpenDataResponse(
      await this.search(kind, corporationNumber),
      kind,
      corporationNumber,
    );
    this.cache.set(corporationNumber, corporation);
    return corporation;
  }

  private async search(kind: IsraeliCorporationKind, corporationNumber: string): Promise<unknown> {
    const { resourceId, numberField } = REGISTRIES[kind];
    const url = new URL(OPEN_DATA_URL);
    url.searchParams.set('resource_id', resourceId);
    // The number columns are integers: a JSON string filter matches nothing.
    url.searchParams.set('filters', JSON.stringify({ [numberField]: Number(corporationNumber) }));

    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new Error(`Failed searching the Israeli open-data registry for ${corporationNumber}`, {
        cause: error,
      });
    }
    if (!res.ok) {
      throw new Error(
        `Israeli open-data registry responded with ${res.status} for ${corporationNumber}`,
      );
    }
    try {
      return await res.json();
    } catch (error) {
      // e.g. a firewall's block page, served as HTML with status 200
      throw new Error(
        `Israeli open-data registry returned a non-JSON response for ${corporationNumber}`,
        { cause: error },
      );
    }
  }
}
