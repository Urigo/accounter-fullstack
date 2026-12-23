import { describe, expect, it } from 'vitest';
import {
  createIncrementalReader,
  errorsOf,
  type ResponsePart,
} from '../incremental-delivery.js';

/** Feeds a reader the parts in order and returns what it handed over for each. */
function read(parts: ResponsePart[]): unknown[][] {
  const reader = createIncrementalReader();
  return parts.map(part => reader(part));
}

describe('the 2022 format (GraphQL Yoga 5)', () => {
  it('passes a response that arrives whole through as it is', () => {
    expect(read([{ data: { charges: { totalCount: 3 } } }])).toEqual([
      [{ data: { charges: { totalCount: 3 } }, errors: undefined, extensions: undefined }],
    ]);
  });

  it('does not call the first part of a deferred response final', () => {
    const [[first]] = read([{ data: { charges: {} }, hasNext: true }]) as [[{ extensions?: unknown }]];
    expect(first.extensions).toBeUndefined();
  });

  it('hands over each deferred fragment with its path and label, the last one as final', () => {
    const [responses] = read([
      {
        hasNext: false,
        incremental: [
          { data: { a: 1 }, path: ['charges', 'edges', 0, 'node'], label: 'Q$defer$F' },
          { data: { a: 2 }, path: ['charges', 'edges', 1, 'node'], label: 'Q$defer$F' },
        ],
      },
    ]);
    expect(responses).toEqual([
      { data: { a: 1 }, path: ['charges', 'edges', 0, 'node'], label: 'Q$defer$F', errors: undefined },
      {
        data: { a: 2 },
        path: ['charges', 'edges', 1, 'node'],
        label: 'Q$defer$F',
        errors: undefined,
        extensions: { is_final: true },
      },
    ]);
  });

  it('leaves out a deferred fragment that failed, and an empty closing part', () => {
    expect(
      read([
        { hasNext: true, incremental: [{ data: null, path: ['a'], errors: [{ message: 'boom' }] }] },
        { hasNext: false },
      ]),
    ).toEqual([[], []]);
  });

  it('hands over streamed items one by one, each at its index', () => {
    const [, responses] = read([
      { data: { numbers: [1] }, hasNext: true },
      { hasNext: true, incremental: [{ items: [2, 3], path: ['numbers', 1], label: 'S' }] },
    ]);
    expect(responses).toEqual([
      { data: 2, path: ['numbers', 1], label: 'S', errors: undefined },
      { data: 3, path: ['numbers', 2], label: 'S', errors: undefined },
    ]);
  });
});

describe('the newer format (GraphQL Yoga 6, incrementalSpec=v0.2)', () => {
  // What Yoga 6 sent for this query (fields renamed), part by part:
  //   { charges { id metadata { a } tags { name } ...Deferred @defer(label: "D") } }
  //   fragment Deferred on Charge {
  //     id slow metadata { a b } tags { name pos } ... @defer(label: "Inner") { broken }
  //   }
  // The fields of "D" inside `metadata` and each tag come as pieces of their own, at the deeper
  // path, under the same label; the second charge's `broken` fails.
  const charge = (id: string) => ({
    id,
    metadata: { a: 1 },
    tags: [{ name: 'x' }, { name: 'y' }],
  });
  const parts: ResponsePart[] = [
    {
      data: { charges: [charge('1'), charge('2')] },
      hasNext: true,
      pending: [
        { id: '0', path: ['charges', 0, 'metadata'], label: 'D' },
        { id: '1', path: ['charges', 0, 'tags', 0], label: 'D' },
        { id: '2', path: ['charges', 0, 'tags', 1], label: 'D' },
        { id: '3', path: ['charges', 0], label: 'D' },
        { id: '4', path: ['charges', 1, 'metadata'], label: 'D' },
        { id: '5', path: ['charges', 1, 'tags', 0], label: 'D' },
        { id: '6', path: ['charges', 1, 'tags', 1], label: 'D' },
        { id: '7', path: ['charges', 1], label: 'D' },
      ],
    },
    {
      hasNext: true,
      pending: [
        { id: '8', path: ['charges', 0], label: 'Inner' },
        { id: '9', path: ['charges', 1], label: 'Inner' },
      ],
      incremental: [
        { id: '0', data: { b: 2 } },
        { id: '1', data: { pos: 1 } },
        { id: '2', data: { pos: 2 } },
        { id: '4', data: { b: 2 } },
        { id: '5', data: { pos: 1 } },
        { id: '6', data: { pos: 2 } },
      ],
      completed: [{ id: '0' }, { id: '1' }, { id: '2' }, { id: '4' }, { id: '5' }, { id: '6' }],
    },
    { hasNext: true, incremental: [{ id: '3', data: { slow: 'slow1' } }], completed: [{ id: '3' }] },
    { hasNext: true, incremental: [{ id: '8', data: { broken: 'ok' } }], completed: [{ id: '8' }] },
    { hasNext: true, incremental: [{ id: '7', data: { slow: 'slow2' } }], completed: [{ id: '7' }] },
    {
      hasNext: false,
      completed: [{ id: '9', errors: [{ message: 'boom', path: ['charges', 1, 'broken'] }] }],
    },
  ];
  const full = (id: string, extra: Record<string, unknown>) => ({
    id,
    metadata: { a: 1, b: 2 },
    tags: [
      { name: 'x', pos: 1 },
      { name: 'y', pos: 2 },
    ],
    slow: `slow${id}`,
    ...extra,
  });

  it('hands over each fragment once, whole, at its own path, when it and its pieces are complete', () => {
    expect(read(parts)).toEqual([
      [{ data: { charges: [charge('1'), charge('2')] }, errors: undefined, extensions: undefined }],
      [],
      [{ data: full('1', {}), path: ['charges', 0], label: 'D' }],
      [{ data: full('1', { broken: 'ok' }), path: ['charges', 0], label: 'Inner' }],
      [{ data: full('2', {}), path: ['charges', 1], label: 'D' }],
      // The failed fragment has nothing to hand over; its error is the part's (see `errorsOf`).
      [],
    ]);
  });

  it('waits for the pieces of a fragment that completes before them', () => {
    const reader = createIncrementalReader();
    reader({
      data: { charge: { id: '1', metadata: { a: 1 } } },
      hasNext: true,
      pending: [
        { id: '0', path: ['charge'], label: 'D' },
        { id: '1', path: ['charge', 'metadata'], label: 'D' },
      ],
    });
    expect(
      reader({ hasNext: true, incremental: [{ id: '0', data: { slow: 's' } }], completed: [{ id: '0' }] }),
    ).toEqual([]);
    expect(
      reader({ hasNext: false, incremental: [{ id: '1', data: { b: 2 } }], completed: [{ id: '1' }] }),
    ).toEqual([
      {
        data: { id: '1', metadata: { a: 1, b: 2 }, slow: 's' },
        path: ['charge'],
        label: 'D',
        extensions: { is_final: true },
      },
    ]);
  });

  it('places an entry under its sub-path, and keeps the errors of the fragment it belongs to', () => {
    const reader = createIncrementalReader();
    reader({
      data: { user: { id: 'u', owner: { id: 'o' } } },
      hasNext: true,
      pending: [{ id: '0', path: ['user'], label: 'D' }],
    });
    const error = { message: 'partly', path: ['user', 'owner', 'name'] };
    expect(
      reader({
        hasNext: false,
        incremental: [{ id: '0', subPath: ['owner'], data: { name: null }, errors: [error] }],
        completed: [{ id: '0' }],
      }),
    ).toEqual([
      {
        data: { id: 'u', owner: { id: 'o', name: null } },
        path: ['user'],
        label: 'D',
        errors: [error],
        extensions: { is_final: true },
      },
    ]);
  });

  it('never changes what it already handed over', () => {
    const reader = createIncrementalReader();
    const [first] = reader({
      data: { charge: { id: '1' } },
      hasNext: true,
      pending: [
        { id: '0', path: ['charge'], label: 'A' },
        { id: '1', path: ['charge'], label: 'B' },
      ],
    }) as [{ data: unknown }];
    const [a] = reader({
      hasNext: true,
      incremental: [{ id: '0', data: { a: 1 } }],
      completed: [{ id: '0' }],
    }) as [{ data: unknown }];
    reader({ hasNext: false, incremental: [{ id: '1', data: { b: 2 } }], completed: [{ id: '1' }] });
    expect(first.data).toEqual({ charge: { id: '1' } });
    expect(a.data).toEqual({ id: '1', a: 1 });
  });

  it('hands over streamed items one by one, each at its index', () => {
    expect(
      read([
        { data: { numbers: [1] }, hasNext: true, pending: [{ id: '0', path: ['numbers'], label: 'S' }] },
        { hasNext: true, incremental: [{ id: '0', items: [2, 3] }] },
        { hasNext: false, completed: [{ id: '0' }] },
      ]),
    ).toEqual([
      [{ data: { numbers: [1] }, errors: undefined, extensions: undefined }],
      [
        { data: 2, path: ['numbers', 1], label: 'S', errors: undefined },
        { data: 3, path: ['numbers', 2], label: 'S', errors: undefined },
      ],
      [],
    ]);
  });
});

describe('errorsOf', () => {
  it('collects the errors of the part, of its entries and of the fragments that failed', () => {
    expect(
      errorsOf({
        errors: [{ message: 'a' }],
        incremental: [{ id: '0', data: {}, errors: [{ message: 'b' }] }],
        completed: [{ id: '1', errors: [{ message: 'c' }] }],
      }).map(error => error.message),
    ).toEqual(['a', 'b', 'c']);
  });
});
