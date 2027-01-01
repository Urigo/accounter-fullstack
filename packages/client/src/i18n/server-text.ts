/**
 * Errors and warnings the server writes, in the interface language.
 *
 * The server writes them in English for every reader: this app, AI agents, its logs. Here each is
 * recognised by its sentence, whatever the names, dates and amounts in it, and shown in Hebrew:
 * `Business "Acme" is unbalanced` is found under `Business "{0}" is unbalanced`. A message with no
 * Hebrew is shown as it came.
 *
 * The sentences are in `server-he/*.json`, loaded beside the app and only in Hebrew. See "Text
 * from the server" in README.md.
 */
import { language } from './index.js';

/** English sentence, with `{0}`, `{1}`, … for the values, to Hebrew with the same numbers. */
export type ServerDictionary = Readonly<Record<string, string>>;

interface Template {
  /** The text around the values: one piece more than there are values. */
  pieces: string[];
  /** How much of the sentence is fixed text; of two that fit, the more specific one is right. */
  length: number;
  hebrew: string;
}

const PLACEHOLDER = /\{(\d+)\}/g;
/** What the server puts between the name of what a message is about, and the message. */
const AFTER_NAME = ': ';
/** A value can be a message, with a value that is a message: "Failed to …: Deposit "…": …". */
const MAX_DEPTH = 4;
/**
 * `Business {0}` names something inside a message. As a whole message it would fit any unknown one
 * that starts with the word, and leave it half translated.
 */
const MIN_SENTENCE_LENGTH = 10;

/** Keeps a date, an amount or a Latin name in its own order inside a right-to-left sentence. */
const isolate = (value: string): string => (value === '' ? '' : `\u2068${value}\u2069`);

/** Makes the function that translates with a dictionary. Exported for the tests. */
export function createServerTranslator(dictionary: ServerDictionary): (message: string) => string {
  const sentences = new Map<string, string>();
  const templates: Template[] = [];
  for (const [english, hebrew] of Object.entries(dictionary)) {
    const pieces = english.split(/\{\d+\}/);
    if (pieces.length === 1) {
      sentences.set(english, hebrew);
    } else {
      templates.push({ pieces, length: pieces.join('').length, hebrew });
    }
  }
  templates.sort((a, b) => b.length - a.length);

  function translate(message: string, depth: number): string | null {
    const text = message.trim();
    const sentence = sentences.get(text);
    if (sentence !== undefined) {
      return sentence;
    }
    if (depth >= MAX_DEPTH) {
      return null;
    }
    for (const { pieces, length, hebrew } of templates) {
      if (depth === 0 && length < MIN_SENTENCE_LENGTH) {
        break;
      }
      const values = valuesIn(text, pieces);
      if (values) {
        return hebrew.replace(PLACEHOLDER, (_placeholder, index: string) => {
          const value = values[Number(index)] ?? '';
          return translate(value, depth + 1) ?? isolate(value);
        });
      }
    }
    return translateJoined(text, depth);
  }

  /** `Acme: The contract was already billed: 60001`: a name, and a message with a colon in it. */
  function translateNamed(text: string, depth: number): string | null {
    const end = text.indexOf(AFTER_NAME);
    const message = end < 0 ? null : translate(text.slice(end + AFTER_NAME.length), depth + 1);
    if (message === null) {
      return null;
    }
    const name = text.slice(0, end);
    return `${translate(name, depth + 1) ?? isolate(name)}${AFTER_NAME}${message}`;
  }

  /** What a separator joins: each part on its own, and only if one of them is known. */
  function translateParts(text: string, separator: string, depth: number): string | null {
    const parts = text.split(separator);
    const translated = parts.map(part => (parts.length > 1 ? translate(part, depth + 1) : null));
    return translated.some(part => part !== null)
      ? translated.map((part, index) => part ?? isolate(parts[index])).join(separator)
      : null;
  }

  /** Several messages in one string, in the ways the server joins them. */
  function translateJoined(text: string, depth: number): string | null {
    return (
      translateParts(text, '\n', depth) ??
      translateNamed(text, depth) ??
      translateParts(text, '; ', depth) ??
      translateParts(text, AFTER_NAME, depth)
    );
  }

  return message => translate(message, 0) ?? message;
}

/** The values of a message that reads as the template, or null when it does not. */
function valuesIn(message: string, pieces: readonly string[]): string[] | null {
  const first = pieces[0];
  const last = pieces[pieces.length - 1];
  if (
    !message.startsWith(first) ||
    !message.endsWith(last) ||
    message.length < first.length + last.length
  ) {
    return null;
  }
  const end = message.length - last.length;
  const values: string[] = [];
  let position = first.length;
  for (const piece of pieces.slice(1, -1)) {
    const next = message.indexOf(piece, position);
    if (next < 0 || next + piece.length > end) {
      return null;
    }
    values.push(message.slice(position, next));
    position = next + piece.length;
  }
  values.push(message.slice(position, end));
  return values;
}

let translator: ((message: string) => string) | null = null;

/**
 * Settles when the Hebrew has arrived, or could not (the messages then stay in English). The
 * network layers wait for it before handing over an answer, so no message is shown before its
 * translation is here. Null in English: there is nothing to wait for.
 */
const loading: Promise<void> | null =
  language === 'he'
    ? import('./server-he/index.js').then(
        ({ serverHebrew }) => {
          translator = createServerTranslator(serverHebrew);
        },
        (error: unknown) => console.error('The Hebrew of server messages did not load', error),
      )
    : null;

/** Hands over the answer to a request once server messages can be translated. */
export async function withServerText<T>(answer: Promise<T>): Promise<T> {
  const result = await answer;
  if (loading) {
    await loading;
  }
  return result;
}

/** A message the server wrote, in the interface language. */
export function serverText(message: string): string {
  return translator ? translator(message) : message;
}

/** GraphQL errors with their messages in the interface language; the same ones in English. */
export function translateErrors<T extends { message: string }>(errors: T[]): T[] {
  return translator
    ? errors.map(error => {
        const message = serverText(error.message);
        // An `Error` stays one, with its code and path; Relay's errors are plain objects.
        return error instanceof Error
          ? (Object.create(error, { message: { value: message, enumerable: true } }) as T)
          : { ...error, message };
      })
    : errors;
}
