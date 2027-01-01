import type { business_trip_transaction_type, flight_class } from '../types.js';

/**
 * What the words of an expense tell: which part of a trip it is, and what the tax ceilings ask about
 * it. People and other systems describe expenses as they like, so this is a first guess, for a
 * person to correct.
 */

type TripCategory = business_trip_transaction_type;

/** The words of each part of a trip. What none of them is in stays an `OTHER` cost */
const CATEGORY_WORDS: ReadonlyArray<readonly [TripCategory, RegExp]> = [
  ['FLIGHT', /flight|airfare|air ticket|airline|טיס/i],
  ['ACCOMMODATION', /hotel|lodging|accommodation|apartment|airbnb|לינ(?:ה|ות)|מלו[ןנ]|דירה/i],
  ['CAR_RENTAL', /\bcars?\b|fuel|רכב(?!ת)|דלק/i],
  [
    'TRAVEL_AND_SUBSISTENCE',
    /meal|breakfast|lunch|dinner|restaurant|per ?diem|subsistence|\bfood\b|taxi|transport|\btrains?\b|\bbus\b|\bmetro\b|ארוח|מסעדה|אש"ל|אשל|מוני(?:ת|ות)|רכבת|אוטובוס|נסיעות מקומיות/i,
  ],
];

/** Which of these a text mentions first. That is what it is about: a taxi to the hotel is a taxi */
function firstMentioned<T>(
  text: string | null,
  meanings: ReadonlyArray<readonly [T, RegExp]>,
): T | undefined {
  return meanings
    .map(([meaning, words]) => ({ meaning, at: text?.search(words) ?? -1 }))
    .filter(({ at }) => at >= 0)
    .toSorted((a, b) => a.at - b.at)[0]?.meaning;
}

export function guessTripCategory(text: string | null): TripCategory {
  return firstMentioned(text, CATEGORY_WORDS) ?? 'OTHER';
}

/** Words that many names have, whatever they are the name of */
const COMMON_WORDS = new Set(['and', 'its', 'the', 'for', 'with', 'from', 'expense', 'cost']);

/** Whether two texts have a word in common that says something about them */
export function shareWord(text: string | null, other: string | null): boolean {
  return !wordsOf(text).isDisjointFrom(wordsOf(other));
}

function wordsOf(text: string | null): Set<string> {
  const words = text?.toLowerCase().match(/[\p{L}"']{3,}/gu) ?? [];
  // a meal is one of the meals
  const singular = words.map(word => word.replace(/(?<=\p{L}{3})s$/u, ''));
  return new Set(singular.filter(word => !COMMON_WORDS.has(word)));
}

/** What a trip expense keeps for the tax ceilings. What the words do not say stays `null` */
export type DetailsInWords = {
  flightClass: flight_class | null;
  nights: number | null;
  rentalDays: number | null;
  isFuel: boolean;
};

/** In order: the first that matches wins, so "premium economy" is not taken for economy */
const FLIGHT_CLASSES: ReadonlyArray<readonly [RegExp, flight_class]> = [
  [/first class|מחלקה ראשונה/i, 'FIRST_CLASS'],
  [/premium economy|פרימיום/i, 'PREMIUM_ECONOMY'],
  [/business class|מחלקת עסקים|ביזנס/i, 'BUSINESS'],
  [/economy|מחלקת תיירים/i, 'ECONOMY'],
];

const CAR_COSTS: ReadonlyArray<readonly ['CAR' | 'FUEL', RegExp]> = [
  ['CAR', /\bcars?\b|\brent(?:al|ed)?\b|רכב(?!ת)/i],
  ['FUEL', /fuel|דלק/i],
];

const countIn = (text: string, pattern: RegExp): number | null => {
  const count = Number(pattern.exec(text)?.[1] ?? 0);
  return count > 0 ? count : null;
};

/**
 * Reads what the words of an expense tell about a flight, a stay or a rented car. Give its own words
 * first, and the name of its type or account after them.
 */
export function detailsInWords(
  category: TripCategory,
  words: ReadonlyArray<string | null>,
): DetailsInWords {
  const text = words.filter(Boolean).join(', ');
  const isFuel = category === 'CAR_RENTAL' && firstMentioned(text, CAR_COSTS) === 'FUEL';
  return {
    flightClass:
      category === 'FLIGHT'
        ? (FLIGHT_CLASSES.find(([pattern]) => pattern.test(text))?.[1] ?? null)
        : null,
    nights: category === 'ACCOMMODATION' ? countIn(text, /(\d{1,3})\s*(?:nights?\b|לילות)/i) : null,
    rentalDays:
      category === 'CAR_RENTAL' && !isFuel
        ? countIn(text, /(\d{1,3})\s*(?:days?\b|ימים|ימי)/i)
        : null,
    isFuel,
  };
}
