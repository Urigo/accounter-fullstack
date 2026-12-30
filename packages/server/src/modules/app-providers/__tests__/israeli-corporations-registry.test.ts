import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  corporationKindForNumber,
  IsraeliCorporationsRegistryClient,
  normalizeCorporationNumber,
  parseOpenDataResponse,
} from '../israeli-corporations-registry.js';

type OpenDataResponse = {
  success: boolean;
  result: { resource_id: string; records: Array<Record<string, unknown>> };
};

/** Rows as data.gov.il answers them, all columns included: a public company, a national non-profit
 * and a public partnership */
const FIXTURES = {
  COMPANY: { file: 'israeli-registry-company.json', number: '513881177' },
  NON_PROFIT: { file: 'israeli-registry-non-profit.json', number: '580030104' },
  PARTNERSHIP: { file: 'israeli-registry-partnership.json', number: '550012777' },
} as const;
type Kind = keyof typeof FIXTURES;

/** The registry's answer, with some columns of its row replaced */
const answer = (kind: Kind, columns: Record<string, unknown> = {}): OpenDataResponse => {
  const response = JSON.parse(
    readFileSync(new URL(`./fixtures/${FIXTURES[kind].file}`, import.meta.url), 'utf8'),
  ) as OpenDataResponse;
  Object.assign(response.result.records[0]!, columns);
  return response;
};

const parse = (kind: Kind, columns: Record<string, unknown> = {}) =>
  parseOpenDataResponse(answer(kind, columns), kind, FIXTURES[kind].number);

const NOT_LISTED = { success: true, result: { records: [], total: 0 } };

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const stubFetch = (respond: (url: URL) => Response | Promise<Response>) => {
  const fetchMock = vi.fn(async (url: URL) => respond(url));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('normalizeCorporationNumber', () => {
  it('strips spaces and dashes', () => {
    expect(normalizeCorporationNumber(' 51-388117 7 ')).toBe('513881177');
  });
});

describe('corporationKindForNumber', () => {
  it.each([
    ['513881177', 'COMPANY'],
    ['520000118', 'COMPANY'],
    ['560017402', 'COMPANY'],
    ['530000011', 'PARTNERSHIP'],
    ['540000011', 'PARTNERSHIP'],
    ['550012777', 'PARTNERSHIP'],
    ['580030104', 'NON_PROFIT'],
  ])('routes %s to %s', (number, kind) => {
    expect(corporationKindForNumber(number)).toBe(kind);
  });

  it.each(['000000018', '312345678', '51388117', '5138811770', 'abc', ''])(
    'has no registry for "%s"',
    number => {
      expect(corporationKindForNumber(number)).toBeNull();
    },
  );
});

describe('parseOpenDataResponse', () => {
  it('reads a company, splitting its origin from its legal form', () => {
    expect(parse('COMPANY')).toEqual({
      id: '513881177',
      kind: 'COMPANY',
      name: 'וויקס.קום בע"מ',
      englishName: 'WIX.COM LTD',
      status: 'פעילה',
      subStatus: 'הוגשה בקשת מיזוג - מיועדת לקלוט',
      corporationType: 'ישראלית',
      contactType: 'חברה ציבורית',
      limitType: 'מוגבלת',
      purpose: 'לעסוק בכל עיסוק חוקי',
      registrationDate: '2006-10-05',
      lastAnnualReport: 2024,
      isGovernmental: false,
      violations: null,
      address: {
        street: "יוניצ'מן",
        houseNumber: '5',
        city: 'תל אביב - יפו',
        zipCode: null,
        country: 'ישראל',
      },
    });
  });

  it('reads a non-profit, with its own names for the address columns', () => {
    expect(parse('NON_PROFIT')).toEqual({
      id: '580030104',
      kind: 'NON_PROFIT',
      name: 'יד שרה (ע"ר)',
      englishName: null,
      status: 'רשומה',
      subStatus: null,
      corporationType: 'שירותי רווחה',
      contactType: 'עמותה',
      limitType: null,
      purpose: expect.stringContaining('לעודד, להפעיל, להדריך ולהכשיר מתנדבים'),
      registrationDate: '1983-06-24',
      lastAnnualReport: 2025,
      isGovernmental: false,
      violations: null,
      address: {
        street: 'שד הרצל',
        houseNumber: '124',
        city: 'ירושלים',
        zipCode: '9618722',
        country: null,
      },
    });
  });

  it('reads a partnership', () => {
    expect(parse('PARTNERSHIP')).toEqual({
      id: '550012777',
      kind: 'PARTNERSHIP',
      name: 'רציו אנרגיות - שותפות מוגבלת',
      englishName: 'RATIO ENERGIES - LIMITED PARTNERSHIP',
      status: 'פעילה',
      subStatus: null,
      corporationType: 'ישראלית מוגבלת',
      contactType: 'שותפות',
      limitType: null,
      purpose: null,
      registrationDate: '1993-01-21',
      lastAnnualReport: null,
      isGovernmental: false,
      violations: null,
      address: {
        street: 'יהודה הלוי',
        houseNumber: '85',
        city: 'תל אביב - יפו',
        zipCode: '65796',
        country: 'ישראל',
      },
    });
  });

  it("reads a company's markings", () => {
    expect(
      parse('COMPANY', { 'חברה ממשלתית': 'כן', מפרה: 'מפרה', 'סוג תאגיד': 'חוץ חברה פרטית' }),
    ).toMatchObject({
      isGovernmental: true,
      violations: 'מפרה',
      corporationType: 'חוץ',
      contactType: 'חברה פרטית',
    });
  });

  it.each([
    ['שרותי רדיו ~ביטרא~ בעמ', 'שרותי רדיו "ביטרא" בעמ'],
    ['פלונטר הפקות בע~~מ', 'פלונטר הפקות בע"מ'],
    ['שרות לבטוח דהעוגן~ בעמ', 'שרות לבטוח דהעוגן" בעמ'],
  ])("turns every ~ of a company's name into a quotation mark: %s", (stored, name) => {
    expect(parse('COMPANY', { 'שם חברה': stored })?.name).toBe(name);
  });

  it.each([
    ['an abbreviation', 'יד שרה (ע~ר)', 'יד שרה (ע"ר)'],
    ['a quotation', '~הנני~ ישראל (ע~ר)', '"הנני" ישראל (ע"ר)'],
    [
      'a comma',
      'בית כנסת אהל יצחק לדוברי ספרדית~ אשדוד',
      'בית כנסת אהל יצחק לדוברי ספרדית, אשדוד',
    ],
    [
      'a comma after an abbreviation',
      'בן יהוידע זיע~א~ צפת (ע~ר)',
      'בן יהוידע זיע"א, צפת (ע"ר)',
    ],
    [
      'a quotation, then a comma',
      'בית כנסת ~ענבי הגפן~~ אשקלון (ע~ר)',
      'בית כנסת "ענבי הגפן", אשקלון (ע"ר)',
    ],
    ['a quotation after a prefix', 'חינוך ב~היי טק~ (ע~ר)', 'חינוך ב"היי טק" (ע"ר)'],
    ['a name that was cut off', 'ארגון יוצאי אתיופיה (ע~', 'ארגון יוצאי אתיופיה (ע"'],
  ])("tells what a ~ of a non-profit's name stands for: %s", (_, stored, name) => {
    expect(parse('NON_PROFIT', { 'שם עמותה בעברית': stored })?.name).toBe(name);
  });

  it('undoes the XML escapes and the padding', () => {
    expect(
      parse('NON_PROFIT', { 'מטרות עמותה': 'א. חינוך.&#x0D;  ב. רווחה &amp; תרבות   ' })?.purpose,
    ).toBe('א. חינוך. ב. רווחה & תרבות');
  });

  it("has no house number or postcode where the non-profits' registry has 0", () => {
    expect(
      parse('NON_PROFIT', { 'כתובת - מספר דירה': '0', 'כתובת - מיקוד': 0 })?.address,
    ).toMatchObject({ street: 'שד הרצל', houseNumber: null, zipCode: null });
  });

  it('has no address when the registry has none', () => {
    expect(
      parse('NON_PROFIT', {
        'כתובת - ישוב': '',
        'כתובת - רחוב': '',
        'כתובת - מספר דירה': '',
        'כתובת - מיקוד': 0,
      })?.address,
    ).toBeNull();
  });

  it('falls back to the English name, then to the number', () => {
    expect(parse('COMPANY', { 'שם חברה': '' })?.name).toBe('WIX.COM LTD');
    expect(parse('COMPANY', { 'שם חברה': '', 'שם באנגלית': '' })?.name).toBe('513881177');
  });

  it('has no date when the registry has none', () => {
    expect(parse('NON_PROFIT', { 'תאריך רישום עמותה': '' })?.registrationDate).toBeNull();
  });

  it('returns null when no row matches the number', () => {
    expect(parseOpenDataResponse(NOT_LISTED, 'COMPANY', '513881177')).toBeNull();
    expect(parseOpenDataResponse(answer('COMPANY'), 'COMPANY', '513881178')).toBeNull();
  });

  it('throws when the request failed or the resource is missing', () => {
    for (const success of [false, true]) {
      expect(() =>
        parseOpenDataResponse({ success, result: null }, 'NON_PROFIT', '580030104'),
      ).toThrow(/request failed or its resource is missing/);
    }
  });

  it('throws on an unexpected shape', () => {
    expect(() =>
      parseOpenDataResponse({ success: true, result: { records: 'nope' } }, 'COMPANY', '513881177'),
    ).toThrow(/Unexpected Israeli open-data registry response/);
  });
});

describe('IsraeliCorporationsRegistryClient', () => {
  it.each([
    ['COMPANY', 'מספר חברה'],
    ['NON_PROFIT', 'מספר עמותה'],
    ['PARTNERSHIP', 'מספר שותפות'],
  ] as const)('asks the %s registry, with the number as an integer', async (kind, numberField) => {
    const fetchMock = stubFetch(() => jsonResponse(answer(kind)));
    const { number } = FIXTURES[kind];

    await expect(
      new IsraeliCorporationsRegistryClient().getCorporationByNumber(
        `${number.slice(0, 2)}-${number.slice(2, 8)}-${number.slice(8)}`,
      ),
    ).resolves.toMatchObject({ id: number, kind });

    expect(fetchMock).toHaveBeenCalledOnce();
    const url = fetchMock.mock.calls[0]![0];
    expect(url.origin + url.pathname).toBe('https://data.gov.il/api/3/action/datastore_search');
    expect(url.searchParams.get('resource_id')).toBe(answer(kind).result.resource_id);
    expect(url.searchParams.get('filters')).toBe(`{"${numberField}":${number}}`);
  });

  it("sends nothing for a number that isn't a corporation's", async () => {
    const fetchMock = stubFetch(() => jsonResponse(NOT_LISTED));
    const client = new IsraeliCorporationsRegistryClient();

    // The first is a well-formed ID number of a person
    for (const number of ['000000018', '51388117', '5138811770', 'abc', '']) {
      await expect(client.getCorporationByNumber(number)).resolves.toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('caches found and not-found results', async () => {
    const fetchMock = stubFetch(url =>
      jsonResponse(
        url.searchParams.get('filters')?.includes('513881177') ? answer('COMPANY') : NOT_LISTED,
      ),
    );
    const client = new IsraeliCorporationsRegistryClient();

    const first = await client.getCorporationByNumber('513881177');
    expect(first?.name).toBe('וויקס.קום בע"מ');
    await expect(client.getCorporationByNumber('513881177')).resolves.toEqual(first);
    await expect(client.getCorporationByNumber('513881178')).resolves.toBeNull();
    await expect(client.getCorporationByNumber('513881178')).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks again after a failure', async () => {
    let failing = true;
    stubFetch(() =>
      failing ? new Response('', { status: 502 }) : jsonResponse(answer('PARTNERSHIP')),
    );
    const client = new IsraeliCorporationsRegistryClient();

    await expect(client.getCorporationByNumber('550012777')).rejects.toThrow(/responded with 502/);
    failing = false;
    await expect(client.getCorporationByNumber('550012777')).resolves.toMatchObject({
      kind: 'PARTNERSHIP',
    });
  });

  it('throws on a non-JSON body', async () => {
    stubFetch(() => new Response('<html>blocked</html>', { status: 200 }));
    await expect(
      new IsraeliCorporationsRegistryClient().getCorporationByNumber('513881177'),
    ).rejects.toThrow(/non-JSON response/);
  });

  it('wraps network failures', async () => {
    const cause = new TypeError('fetch failed');
    stubFetch(() => Promise.reject(cause));
    await expect(
      new IsraeliCorporationsRegistryClient().getCorporationByNumber('580030104'),
    ).rejects.toThrow(
      expect.objectContaining({
        message: expect.stringContaining('Failed searching the Israeli open-data registry'),
        cause,
      }),
    );
  });
});
