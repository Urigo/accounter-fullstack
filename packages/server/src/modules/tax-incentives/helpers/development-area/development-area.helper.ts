import { AREA_A_2024_2027 } from './area-a-localities.data.js';
import type { AreaAEntry, AreaAList } from './development-area.types.js';
import { ISRAELI_LOCALITIES } from './israeli-localities.data.js';

/**
 * The published development area A lists, by the tax years they cover. A year no list covers gets
 * no answer from a city: the list changes from time to time, and an older list is not here.
 */
export const AREA_A_LISTS: readonly AreaAList[] = [
  {
    fromYear: 2024,
    toYear: 2027,
    source:
      'the development area A list of the Ministry of Economy and Industry for 2024 to 2027 (Law for the Encouragement of Capital Investments, second schedule)',
    entries: AREA_A_2024_2027,
  },
];

/** Where a subcontractor is, for a condition that leaves out development area A. */
export type SubcontractorArea = 'AREA_A' | 'OUTSIDE_AREA_A' | 'ABROAD' | 'UNKNOWN';

/** How the area was found. */
export type SubcontractorAreaSource = 'OVERRIDE' | 'CITY' | 'COUNTRY' | 'NONE';

export interface SubcontractorAreaResult {
  area: SubcontractorArea;
  source: SubcontractorAreaSource;
  /** The locality of the list or the register the city matched; `null` when none. */
  matchedLocality: string | null;
  /** Why the area is what it is, in a sentence: always set for `UNKNOWN` and for an override. */
  explanation: string | null;
}

/** A development area a person set on a business, with the note that justifies it. */
export interface DevelopmentAreaOverride {
  area: 'AREA_A' | 'OTHER';
  note: string;
  /** Who set it (an email, or a user ID); `null` when no user did. */
  setBy?: string | null;
  setAt?: Date | null;
}

const ISRAEL = 'ISR';

/** Words in parentheses that say what kind of locality it is, not another name of it. */
const LOCALITY_TYPE_WORDS = new Set(['שבט', 'יישוב', 'ישוב', 'מושבה', 'קבוצה', 'איחוד', 'מאוחד']);

/**
 * A locality name reduced to what two spellings of it share: lowercase, no niqqud, no quotes or
 * geresh (`ג'ולס` = `גולס`, `BE'ER SHEVA` = `beer sheva`), hyphens, dots, commas and parentheses
 * read as spaces, spaces collapsed, and the doubled yod and vav of full Hebrew spelling made single
 * (`קריית` = `קרית`, `נווה` = `נוה`).
 */
export function normalizeLocalityName(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/["'`\u05F3\u05F4\u2018\u2019\u201C\u201D]/g, '')
    .replace(/[-\u2013\u2014.,()[\]/]/g, ' ')
    .replace(/יי/g, 'י')
    .replace(/וו/g, 'ו')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The keys a published name is found by: the whole name, the name without what is in parentheses,
 * the other name in parentheses (`נוף הגליל (נצרת עילית)`), and the part before ` - `
 * (`תל אביב - יפו`).
 */
function keysOfName(name: string): string[] {
  const keys = new Set<string>();
  const add = (value: string) => {
    const key = normalizeLocalityName(value);
    if (key) {
      keys.add(key);
    }
  };
  add(name);
  const withoutParentheses = name.replace(/\([^)]*\)/g, ' ');
  add(withoutParentheses);
  for (const match of name.matchAll(/\(([^)]*)\)/g)) {
    const inner = match[1].trim();
    if (inner && !LOCALITY_TYPE_WORDS.has(inner)) {
      add(inner);
    }
  }
  const [beforeDash] = withoutParentheses.split(/\s[-\u2013]\s/);
  add(beforeDash);
  return [...keys];
}

interface ListIndex {
  /** Key → the area A localities (whole localities) it names. */
  areaA: Map<string, Set<string>>;
  /** CBS codes of the whole localities in area A. */
  areaACodes: Set<number>;
  /** Normalized names of the rows that cover only part of a locality. */
  partial: { key: string; entry: AreaAEntry }[];
}

let registerIndex: Map<string, Set<number>> | null = null;
const registerNames = new Map<number, string>();

/** Key → the CBS codes of the localities of the register it names, Hebrew and English. */
function getRegisterIndex(): Map<string, Set<number>> {
  if (!registerIndex) {
    registerIndex = new Map();
    for (const [code, hebrew, english] of ISRAELI_LOCALITIES) {
      registerNames.set(code, hebrew);
      for (const name of [hebrew, english]) {
        if (!name) {
          continue;
        }
        for (const key of keysOfName(name)) {
          const codes = registerIndex.get(key) ?? new Set<number>();
          codes.add(code);
          registerIndex.set(key, codes);
        }
      }
    }
  }
  return registerIndex;
}

const listIndexes = new WeakMap<AreaAList, ListIndex>();

function getListIndex(list: AreaAList): ListIndex {
  const cached = listIndexes.get(list);
  if (cached) {
    return cached;
  }
  getRegisterIndex();
  const index: ListIndex = { areaA: new Map(), areaACodes: new Set(), partial: [] };
  const addKey = (key: string, name: string) => {
    const names = index.areaA.get(key) ?? new Set<string>();
    names.add(name);
    index.areaA.set(key, names);
  };
  for (const entry of list.entries) {
    if (entry.scope !== 'LOCALITY') {
      index.partial.push({ key: normalizeLocalityName(entry.name), entry });
      continue;
    }
    for (const key of keysOfName(entry.name)) {
      addKey(key, entry.name);
    }
    // a row the publication gives no code: the register's locality of the same name, when only one
    const sameName = getRegisterIndex().get(normalizeLocalityName(entry.name));
    const code = entry.code ?? (sameName?.size === 1 ? [...sameName][0] : null);
    if (code !== null) {
      index.areaACodes.add(code);
      // the register's spelling and English name of the same locality
      for (const [registerCode, hebrew, english] of ISRAELI_LOCALITIES) {
        if (registerCode !== code) {
          continue;
        }
        for (const name of [hebrew, english]) {
          for (const key of name ? keysOfName(name) : []) {
            addKey(key, entry.name);
          }
        }
      }
    }
  }
  listIndexes.set(list, index);
  return index;
}

/** The published area A list that covers a tax year; `null` when none does. */
export function areaAListForYear(
  year: number,
  lists: readonly AreaAList[] = AREA_A_LISTS,
): AreaAList | null {
  return lists.find(list => list.fromYear <= year && year <= list.toYear) ?? null;
}

const unknown = (explanation: string, matchedLocality: string | null = null) =>
  ({ area: 'UNKNOWN', source: 'NONE', matchedLocality, explanation }) as const;

/**
 * Where a subcontractor is, for one tax year: in development area A, in Israel outside it, abroad,
 * or unknown. Never a guess: a city the published list and the locality register do not settle is
 * `UNKNOWN`, with the reason.
 *
 * 1. A development area a person set on the business wins, with its note.
 * 2. A country other than Israel is `ABROAD`.
 * 3. Otherwise the city is looked up in the list of the year, after normalising it (Hebrew or
 *    English): a whole locality of the list is `AREA_A`; a locality of the register that the list
 *    names only in part (an industrial zone, or high-technology enterprises only) is `UNKNOWN`; any
 *    other locality of the register is `OUTSIDE_AREA_A`. No city, a city in neither, a name that
 *    fits an area A locality and another locality at once, or a year no list covers, is `UNKNOWN`.
 */
export function deriveSubcontractorArea(
  business: { country: string | null; city: string | null },
  year: number,
  override: DevelopmentAreaOverride | null = null,
  lists: readonly AreaAList[] = AREA_A_LISTS,
): SubcontractorAreaResult {
  if (override) {
    return {
      area: override.area === 'AREA_A' ? 'AREA_A' : 'OUTSIDE_AREA_A',
      source: 'OVERRIDE',
      matchedLocality: null,
      explanation: override.note,
    };
  }
  if (business.country && business.country !== ISRAEL) {
    return { area: 'ABROAD', source: 'COUNTRY', matchedLocality: null, explanation: null };
  }
  const city = business.city?.trim();
  if (!city) {
    return unknown('No city is recorded for the business.');
  }
  const list = areaAListForYear(year, lists);
  if (!list) {
    return unknown(`No published development area A list covers ${year}.`);
  }

  const key = normalizeLocalityName(city);
  const index = getListIndex(list);
  const register = getRegisterIndex();
  const registerCodes = register.get(key) ?? new Set<number>();

  const areaANames = index.areaA.get(key);
  if (areaANames) {
    const [matched] = [...areaANames];
    const otherLocalities = [...registerCodes].filter(code => !index.areaACodes.has(code));
    if (otherLocalities.length > 0) {
      const names = [
        ...areaANames,
        ...otherLocalities.map(code => registerNames.get(code) ?? String(code)),
      ];
      return unknown(
        `The city "${city}" fits more than one locality (${[...new Set(names)].join(', ')}); set the area of the business.`,
      );
    }
    return { area: 'AREA_A', source: 'CITY', matchedLocality: matched, explanation: null };
  }

  // the city as typed, and the Hebrew names of the register's localities it names (an English city)
  const cityKeys = new Set([
    key,
    ...[...registerCodes].flatMap(code => {
      const hebrew = registerNames.get(code);
      return hebrew ? keysOfName(hebrew) : [];
    }),
  ]);
  const partial = index.partial.filter(({ key: entryKey }) =>
    [...cityKeys].some(cityKey => entryKey === cityKey || entryKey.startsWith(`${cityKey} `)),
  );
  if (partial.length > 0) {
    const highTech = partial.find(({ entry }) => entry.scope === 'HIGH_TECH_ONLY');
    const { entry } = highTech ?? partial[0];
    return unknown(
      highTech
        ? `"${city}" is in development area A only for high-technology enterprises (${entry.name}); set the area of the business.`
        : `Only an industrial zone of "${city}" is in development area A (${entry.name}); if the business is located in it, set its area.`,
      entry.name,
    );
  }

  if (registerCodes.size > 0) {
    const [code] = [...registerCodes];
    return {
      area: 'OUTSIDE_AREA_A',
      source: 'CITY',
      matchedLocality: registerNames.get(code) ?? null,
      explanation: null,
    };
  }

  return unknown(
    `The city "${city}" is not in the locality register; correct the city (in Hebrew, or in English as the register spells it) or set the area of the business.`,
  );
}
