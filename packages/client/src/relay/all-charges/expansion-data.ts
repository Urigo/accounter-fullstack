import type { ChargeExpansionPart } from './charge-expansion.js';

/**
 * Putting the parts of a charge's details back together.
 *
 * Relay reads the details as one fragment plus a number of deferred parts, each from its own
 * fragment. The section components (`ChargeExtendedInfoView`) were written for urql, which hands
 * them one object that grows as the deferred fields arrive, and they show a section once its
 * fields are on that object. The functions here build that object from what Relay has read so far.
 */

type Data = Record<string, unknown>;

/** What has been read so far, by part name. */
export type PartsRead = Readonly<Record<string, object | undefined>>;

function isObject(value: unknown): value is Data {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The fields of `source` that have a value. Relay puts a field it has no data for on the object as
 * `undefined` (a field of another charge type, say), and the sections take a field's presence to
 * mean that it has arrived.
 */
function withoutMissing(source: object): Data {
  const fields: Data = {};
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined) {
      fields[key] = value;
    }
  }
  return fields;
}

function objectAt(data: object | undefined, path: readonly string[]): Data | undefined {
  let current: unknown = data;
  for (const key of path) {
    if (!isObject(current)) {
      return undefined;
    }
    current = current[key];
  }
  return isObject(current) ? current : undefined;
}

/** A copy of `data` with `fields` added to the object at `path`. Relay's own objects are frozen. */
function addAt(data: Data, path: readonly string[], fields: Data): Data {
  const [key, ...rest] = path;
  if (key === undefined) {
    return { ...data, ...fields };
  }
  const child = data[key];
  return isObject(child) ? { ...data, [key]: addAt(child, rest, fields) } : data;
}

/**
 * Where a part's fragment is read from: the object in its parent's data that spreads it. Undefined
 * while the parent has not arrived, and when the object is not there (a charge with no business
 * trip has no business trip summary to wait for).
 */
export function partSource(
  part: ChargeExpansionPart,
  main: object,
  read: PartsRead,
): object | undefined {
  const parent = part.parent === null ? main : read[part.parent];
  return objectAt(parent, part.path);
}

/**
 * One object with the charge's own fields and those of every part read so far, each where urql
 * would have put it. A part appears on it only once it has been read.
 */
export function mergeExpansion(
  main: object,
  parts: readonly ChargeExpansionPart[],
  read: PartsRead,
): Data {
  let merged = withoutMissing(main);
  // In order, so a part is in place before the parts nested in it are added.
  for (const part of parts) {
    const data = read[part.name];
    if (!data) {
      continue;
    }
    const parentPath = pathFromRoot(part, parts);
    if (parentPath) {
      merged = addAt(merged, parentPath, withoutMissing(data));
    }
  }
  return merged;
}

/** A part's path from the charge itself: its parents' paths, then its own. */
function pathFromRoot(
  part: ChargeExpansionPart,
  parts: readonly ChargeExpansionPart[],
): string[] | undefined {
  if (part.parent === null) {
    return [...part.path];
  }
  const parent = parts.find(candidate => candidate.name === part.parent);
  const parentPath = parent && pathFromRoot(parent, parts);
  return parentPath && [...parentPath, ...part.path];
}
