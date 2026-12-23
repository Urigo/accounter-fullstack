import type { GraphQLSingularResponse } from 'relay-runtime';

/**
 * Turns the parts of a `@defer` / `@stream` response into what Relay's executor takes.
 *
 * Relay 21 reads the incremental delivery format of 2022: every deferred fragment arrives whole, as
 * one entry with the `path` of the object it fills and the `label` Relay gave the spread. Relay
 * places an entry by that label and path, and nothing else (it does not support the newer format:
 * https://github.com/meta/relay/issues/5081).
 *
 * GraphQL Yoga 6 sends no field twice. When a deferred fragment reaches into an object the
 * response already sent, the fragment's fields in that object arrive on their own, at the deeper
 * path, under the same label. In the 2022 format (Yoga's default, `deferSpec=20220824`) Relay finds
 * no fragment at that path and drops them, and nothing says when a fragment is complete. So the
 * client asks for the newer format (`incrementalSpec=v0.2`). There every deferred fragment, and
 * every piece of one, is announced as `pending` with an id, filled by `incremental` entries that
 * carry the id, and closed by `completed`. This reader keeps the response as merged so far and,
 * once a fragment and all its pieces are complete, hands Relay the whole object at the fragment's
 * path: the fields the fragment asked for are all in it, whichever entry brought them.
 *
 * Parts in the 2022 format still pass through as they are: GraphQL Yoga 5 answers that way even
 * when asked for the newer one, so the client works with either server.
 */

type Path = readonly (string | number)[];

export type GraphQLError = {
  message: string;
  path?: Path;
  extensions?: Record<string, unknown> | null;
};

type IncrementalEntry = {
  data?: Record<string, unknown> | null;
  /** The next items of a `@stream`ed list. */
  items?: unknown[] | null;
  errors?: GraphQLError[];
  /** 2022 format: where the entry goes, and the spread it belongs to. */
  path?: Path;
  label?: string;
  /** Newer format: the `pending` entry this belongs to, and where under its path it goes. */
  id?: string;
  subPath?: Path;
};

/** One part of a response, in either incremental delivery format. */
export type ResponsePart = {
  data?: Record<string, unknown> | null;
  errors?: GraphQLError[];
  extensions?: Record<string, unknown>;
  hasNext?: boolean;
  /** Newer format: the deferred fragments and streamed lists this part announces. */
  pending?: { id: string; path: Path; label?: string }[];
  incremental?: IncrementalEntry[];
  /** Newer format: the announced ones that are done; one with `errors` failed. */
  completed?: { id: string; errors?: GraphQLError[] }[];
};

/** The `Accept` header that asks GraphQL Yoga 6 for the newer format, and Yoga 5 for multipart. */
export const INCREMENTAL_ACCEPT = 'multipart/mixed; incrementalSpec=v0.2, application/json';

/** Every error a part carries: the operation's, its entries', and those of failed fragments. */
export function errorsOf(part: ResponsePart): GraphQLError[] {
  return [
    ...(part.errors ?? []),
    ...(part.incremental ?? []).flatMap(entry => entry.errors ?? []),
    ...(part.completed ?? []).flatMap(done => done.errors ?? []),
  ];
}

/** The part with `change` applied to every list of errors in it. */
export function mapErrors(
  part: ResponsePart,
  change: (errors: GraphQLError[]) => GraphQLError[],
): ResponsePart {
  const changed = <T extends { errors?: GraphQLError[] }>(entry: T): T =>
    entry.errors ? { ...entry, errors: change(entry.errors) } : entry;
  return errorsOf(part).length === 0
    ? part
    : {
        ...changed(part),
        ...(part.incremental && { incremental: part.incremental.map(changed) }),
        ...(part.completed && { completed: part.completed.map(changed) }),
      };
}

type Announced = {
  path: Path;
  key: string;
  label: string;
  done: boolean;
  failed: boolean;
  errors: GraphQLError[];
  handedOver: boolean;
};

type Plain = Record<string, unknown>;

const isPlain = (value: unknown): value is Plain =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const keyOf = (path: Path): string => path.join('.');

function valueAt(tree: unknown, path: Path): unknown {
  let node = tree;
  for (const segment of path) {
    if (node === null || typeof node !== 'object') {
      return undefined;
    }
    node = (node as Record<string | number, unknown>)[segment];
  }
  return node;
}

/** Writes `source` into `target`, object into object and list item into list item. */
function mergeInto(target: Plain | unknown[], source: Plain | unknown[]): void {
  for (const [key, value] of Object.entries(source)) {
    const existing = (target as Record<string, unknown>)[key];
    if (
      (isPlain(existing) && isPlain(value)) ||
      (Array.isArray(existing) && Array.isArray(value))
    ) {
      mergeInto(existing, value);
    } else {
      (target as Record<string, unknown>)[key] = value;
    }
  }
}

/**
 * A reader for one response. Call it with each part in order; it returns what to hand Relay for
 * that part, possibly nothing. The last response of the final part is marked `is_final`.
 */
export function createIncrementalReader(): (part: ResponsePart) => GraphQLSingularResponse[] {
  /** The response as merged so far; kept only for a response in the newer format. */
  let tree: Plain | undefined;
  const announced = new Map<string, Announced>();
  /** The announced entries by label, then by path. */
  const byLabel = new Map<string, Map<string, Announced>>();

  const ancestorOf = (entry: Announced): Announced | undefined => {
    const siblings = byLabel.get(entry.label);
    for (let length = entry.path.length - 1; length >= 0; length--) {
      const ancestor = siblings?.get(keyOf(entry.path.slice(0, length)));
      if (ancestor) {
        return ancestor;
      }
    }
    return undefined;
  };

  /**
   * The fragments under `label` that are complete, with every piece of them, and not handed over
   * yet. A piece is an announced entry with the same label under the path of another.
   */
  const settle = (label: string, responses: GraphQLSingularResponse[]): void => {
    const roots = new Map<Announced, Announced[]>();
    for (const entry of byLabel.get(label)?.values() ?? []) {
      let root = entry;
      for (let up = ancestorOf(root); up; up = ancestorOf(up)) {
        root = up;
      }
      const pieces = roots.get(root) ?? [];
      if (root !== entry) {
        pieces.push(entry);
      }
      roots.set(root, pieces);
    }
    for (const [root, pieces] of roots) {
      if (root.handedOver || !root.done || pieces.some(piece => !piece.done)) {
        continue;
      }
      root.handedOver = true;
      const data = valueAt(tree, root.path);
      // A failed fragment has nothing to write; a streamed list was handed over item by item.
      if (root.failed || !isPlain(data)) {
        continue;
      }
      const errors = [root, ...pieces].flatMap(entry => entry.errors);
      responses.push({
        data: structuredClone(data),
        path: [...root.path],
        label: root.label,
        ...(errors.length > 0 ? { errors } : {}),
      } as GraphQLSingularResponse);
    }
  };

  return part => {
    const responses: GraphQLSingularResponse[] = [];
    if (part.data !== undefined || part.errors?.length) {
      responses.push({
        data: part.data ?? undefined,
        errors: part.errors,
        extensions: part.extensions,
      } as GraphQLSingularResponse);
      // Only the first part of a response announces anything with its data. Relay may keep what
      // it is handed, so the merged copy is a copy of its own.
      if (part.pending?.length && part.data) {
        tree = structuredClone(part.data);
      }
    }

    for (const { id, path, label = '' } of part.pending ?? []) {
      const entry: Announced = {
        path,
        key: keyOf(path),
        label,
        done: false,
        failed: false,
        errors: [],
        handedOver: false,
      };
      announced.set(id, entry);
      const siblings = byLabel.get(label) ?? new Map<string, Announced>();
      siblings.set(entry.key, entry);
      byLabel.set(label, siblings);
    }

    const touched = new Set<string>();
    for (const entry of part.incremental ?? []) {
      if (entry.id === undefined) {
        responses.push(...fromOlderFormat(entry));
        continue;
      }
      const target = announced.get(entry.id);
      if (!target) {
        continue;
      }
      if (entry.items) {
        const list = valueAt(tree, target.path);
        if (!Array.isArray(list)) {
          continue;
        }
        for (const item of entry.items) {
          responses.push({
            data: structuredClone(item),
            path: [...target.path, list.length],
            label: target.label,
            errors: entry.errors,
          } as GraphQLSingularResponse);
          list.push(item);
        }
        continue;
      }
      const into = valueAt(tree, [...target.path, ...(entry.subPath ?? [])]);
      if (entry.data && isPlain(into)) {
        mergeInto(into, entry.data);
      }
      target.errors.push(...(entry.errors ?? []));
    }

    for (const { id, errors } of part.completed ?? []) {
      const entry = announced.get(id);
      if (entry) {
        entry.done = true;
        if (errors?.length) {
          entry.failed = true;
        }
        touched.add(entry.label);
      }
    }
    for (const label of touched) {
      settle(label, responses);
    }

    // `hasNext` is only present on a response that arrives in parts.
    const last = responses.at(-1);
    if (last && part.hasNext === false) {
      (last as { extensions?: Record<string, unknown> }).extensions = {
        ...last.extensions,
        is_final: true,
      };
    }
    return responses;
  };
}

/** An entry in the 2022 format, as Relay takes it: a fragment as it is, a list item by item. */
function fromOlderFormat(entry: IncrementalEntry): GraphQLSingularResponse[] {
  const path = entry.path ?? [];
  if (entry.items) {
    const first = Number(path.at(-1));
    return entry.items.map(
      (item, offset) =>
        ({
          data: item,
          path: [...path.slice(0, -1), first + offset],
          label: entry.label,
          errors: entry.errors,
        }) as GraphQLSingularResponse,
    );
  }
  // An entry without data is a deferred fragment that failed; its errors are reported with the
  // part, and Relay has nothing to write for it.
  if (entry.data == null) {
    return [];
  }
  return [
    {
      data: entry.data,
      path,
      label: entry.label,
      errors: entry.errors,
    } as GraphQLSingularResponse,
  ];
}
