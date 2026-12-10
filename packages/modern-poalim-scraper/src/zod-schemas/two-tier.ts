import type { z } from 'zod';

/**
 * Two-tier validation for "mytrade" responses: callers get every change in the bank's API as a
 * readable warning, and still get the data whenever the fields they use are intact.
 *
 * - The **strict** schema models every field the bank sends, with its exact type, and allows no
 *   other. Any difference from it (a new field, a missing one, a changed type) is a change in the
 *   API, and every one of them is reported.
 * - The **core** schema checks only the fields callers use and passes everything else through as
 *   sent. A response that passes it is still usable, so its data is returned even when the strict
 *   schema failed; only a core failure makes the response unusable.
 */

/** A path into a response as a reader would write it, e.g. `History.Entry[3].OrgLockRate`. */
function formatPath(path: readonly PropertyKey[]): string {
  let formatted = '';
  for (const segment of path) {
    if (typeof segment === 'number') {
      formatted += `[${segment}]`;
    } else {
      const name = String(segment);
      formatted += formatted === '' ? name : `.${name}`;
    }
  }
  return formatted === '' ? '(response)' : formatted;
}

/** How many lines a list of issues is cut to, so a warning stays readable and bounded. */
export const MAX_ISSUE_LINES = 50;

/**
 * One readable line per issue, `path: message`. An unknown key is named in the path itself
 * (`Entry[3].NewField: unrecognized key`), one line per key. `prefix` is put in front of every
 * path, for issues of a part parsed on its own.
 */
export function issueLines(
  issues: readonly z.core.$ZodIssue[],
  prefix: readonly PropertyKey[] = [],
): string[] {
  return issues.flatMap(issue => {
    const path = [...prefix, ...issue.path];
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map(key => `${formatPath([...path, key])}: unrecognized key`);
    }
    return [`${formatPath(path)}: ${issue.message}`];
  });
}

/** How many distinct indices a collapsed line keeps at one position before it says `[*]`. */
const MAX_SHOWN_INDICES = 5;

/**
 * Makes a list of lines short enough to show: repeated lines are dropped, and lines that differ
 * only in their indices become one (`Entry[0,7].NewField: unrecognized key (×2)`; see `collapse`
 * for when it says `[*]` instead). The list is
 * then cut at `limit` lines, with a last line saying how many more there were and how many issues
 * they held.
 */
export function summariseLines(
  lines: readonly string[],
  limit: number = MAX_ISSUE_LINES,
): string[] {
  const groups = new Map<string, string[]>();
  for (const line of new Set(lines)) {
    const pattern = line.replace(/\[\d+\]/g, '[*]');
    const group = groups.get(pattern);
    if (group) {
      group.push(line);
    } else {
      groups.set(pattern, [line]);
    }
  }
  const summarised = [...groups.values()].map(group => ({
    line: group.length === 1 ? group[0]! : `${collapse(group)} (×${group.length})`,
    issues: group.length,
  }));
  if (summarised.length <= limit) {
    return summarised.map(({ line }) => line);
  }
  const hidden = summarised.slice(limit);
  const hiddenIssues = hidden.reduce((sum, { issues }) => sum + issues, 0);
  return [
    ...summarised.slice(0, limit).map(({ line }) => line),
    `…and ${hidden.length} more ${hidden.length === 1 ? 'line' : 'lines'} (${hiddenIssues} ${hiddenIssues === 1 ? 'issue' : 'issues'})`,
  ];
}

/**
 * The first line of `group` with each index replaced by what the lines of `group` have there: the
 * one index they share, or, at a position where they differ, the list of indices, but only when no other position
 * differs and there are at most five. When two positions differ, lists per position would pair
 * indices that never went together (`A[0].B[1]` and `A[1].B[0]` are not `A[0,1].B[1,0]`), so every
 * position that differs says `[*]`.
 */
function collapse(group: readonly string[]): string {
  const indices = group.map(line => [...line.matchAll(/\[(\d+)\]/g)].map(match => match[1]!));
  const atPosition = (indices[0] ?? []).map((_, position) => [
    ...new Set(indices.map(found => found[position]!)),
  ]);
  const varying = atPosition.filter(values => values.length > 1).length;
  let position = 0;
  // Rebuilt from a line of the group, not from its grouping pattern: the line's indices are
  // exactly the ones `atPosition` was built from, whereas the pattern also has any `[*]` the text
  // already held.
  return group[0]!.replace(/\[\d+\]/g, () => {
    const values = atPosition[position]!;
    position += 1;
    if (values.length === 1) return `[${values[0]}]`;
    return varying === 1 && values.length <= MAX_SHOWN_INDICES ? `[${values.join(',')}]` : '[*]';
  });
}

export type TwoTierResult<TCore> = {
  /** The core-parsed response, or null when the core schema failed. */
  data: TCore | null;
  /** Whether both the strict and the core schema passed. */
  isValid: boolean;
  /** Readable issue lines, null when valid. */
  errors: string[] | null;
};

/** `TwoTierResult` before its lines are summarised: for callers that add lines of their own. */
export type TwoTierParse<TCore> = {
  data: TCore | null;
  isValid: boolean;
  /** One line per issue, unsummarised; empty when valid. */
  lines: string[];
};

/**
 * Parses `raw` with both schemas. `isValid` is true only when both pass, and `lines` lists every
 * strict issue; `data` is the core parse whenever the core schema passes. The strict schema covers
 * every core field it can, so a core failure normally shows up among the strict issues too; a core
 * issue the strict schema did not report is added, so no line appears twice.
 */
export function parseTwoTier<TCore>(
  raw: unknown,
  strict: z.ZodType,
  core: z.ZodType<TCore>,
): TwoTierParse<TCore> {
  const strictResult = strict.safeParse(raw);
  const coreResult = core.safeParse(raw);
  const strictLines = strictResult.success ? [] : issueLines(strictResult.error.issues);
  const coreLines = coreResult.success ? [] : issueLines(coreResult.error.issues);
  return {
    data: coreResult.success ? coreResult.data : null,
    isValid: strictResult.success && coreResult.success,
    lines: [...strictLines, ...coreLines.filter(line => !strictLines.includes(line))],
  };
}

/** `parseTwoTier`, with its lines summarised into `errors`. */
export function validateTwoTier<TCore>(
  raw: unknown,
  strict: z.ZodType,
  core: z.ZodType<TCore>,
): TwoTierResult<TCore> {
  const { data, isValid, lines } = parseTwoTier(raw, strict, core);
  return { data, isValid, errors: lines.length > 0 ? summariseLines(lines) : null };
}
