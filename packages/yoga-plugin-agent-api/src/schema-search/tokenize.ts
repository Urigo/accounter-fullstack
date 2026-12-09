/**
 * Tokenizer shared by the index and the queries: the same text must produce the same terms on both
 * sides, so everything here is deterministic and has no state.
 */

/** Words that carry no meaning in a capability search ("get all the charges" is about charges). */
const STOPWORDS = new Set(
  (
    'a an the of for to in on by with and or is are be as at from that this it its all any ' +
    'get list find show fetch give me my i we our what which how do does can their each per into ' +
    'than then when where who whose will would should has have had not but if so about using ' +
    'use via please want need there these those them they you your'
  ).split(' '),
);

/**
 * Words that say the same thing as a word the schema uses. Unlike a synonym this is applied on
 * both sides, to what is indexed and to what is asked: "charges with no documents" and
 * `withoutDocuments` must meet, and "no" on its own is too short to mean anything else here.
 */
const ALIASES: Record<string, string> = { no: 'without', lacking: 'without', lacks: 'without' };

/** Splits `camelCase`, `PascalCase`, `snake_case`, `ALL_CAPS` and letter/digit runs into words. */
export function splitIdentifier(identifier: string): string[] {
  return (
    identifier
      // `chargesByIDs` ends in the word "IDs", not in "I" and "Ds".
      .replace(/IDs(?![a-z])/g, 'Ids')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/([A-Za-z])([0-9])/g, '$1 $2')
      .replace(/([0-9])([A-Za-z])/g, '$1 $2')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
  );
}

/**
 * A light English stemmer: plurals, `-ing`, `-ed` and a trailing `e`. It only has to make an
 * intent ("missing invoices") meet a schema name (`missingInfo`, `Invoice`); it does not have to
 * produce real words. Words in other scripts pass through unchanged.
 */
export function stem(word: string): string {
  let w = word;
  if (w.length <= 3 || !/^[a-z]+$/.test(w)) {
    return w;
  }
  if (w.endsWith('ies') && w.length > 4) {
    w = `${w.slice(0, -3)}y`;
  } else if (/(sses|ches|shes|xes|zes)$/.test(w)) {
    w = w.slice(0, -2);
  } else if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) {
    w = w.slice(0, -1);
  }
  if (w.endsWith('ing') && w.length > 5) {
    w = undouble(w.slice(0, -3));
  } else if (w.endsWith('ed') && w.length > 4) {
    w = undouble(w.slice(0, -2));
  }
  if (w.endsWith('e') && w.length > 4) {
    w = w.slice(0, -1);
  }
  return w;
}

function undouble(w: string): string {
  const last = w.at(-1);
  return w.length > 3 && last === w.at(-2) && last !== 'l' && last !== 's' ? w.slice(0, -1) : w;
}

/**
 * Terms of a piece of text. An identifier contributes itself, whole and lower-cased, as well as its
 * words, so a search for an exact field name ranks that field first.
 */
export function tokenize(text: string): string[] {
  const terms: string[] = [];
  // A possessive is the word it hangs on: "a charge's tags" is about charges and tags.
  const plain = text.replace(/(\p{L})['’]s(?![\p{L}\p{N}])/gu, '$1');
  for (const chunk of plain.split(/[^\p{L}\p{N}_]+/u)) {
    if (!chunk) {
      continue;
    }
    const words = splitIdentifier(chunk).map(word => word.toLowerCase());
    if (words.length > 1) {
      terms.push(words.join(''));
    }
    for (const written of words) {
      const word = ALIASES[written] ?? written;
      if (!STOPWORDS.has(word)) {
        terms.push(stem(word));
      }
    }
  }
  return terms;
}
