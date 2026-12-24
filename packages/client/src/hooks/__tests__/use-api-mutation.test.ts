// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GraphQLError } from 'graphql';
import { CombinedError } from 'urql';
import type { MutationParameters } from 'relay-runtime';
import type { ResponseError } from '../../helpers/response-error.js';
import type { MutationNode } from '../../relay/use-mutation.js';
import {
  useApiMutation,
  type UseApiMutation,
  type UseApiMutationOptions,
} from '../use-api-mutation.js';

const { toastMock, useMutationMock } = vi.hoisted(() => {
  const success = vi.fn();
  const toast = Object.assign(vi.fn(), {
    success,
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  });
  return { toastMock: toast, useMutationMock: vi.fn() };
});

vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('../../relay/use-mutation.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  useMutation: useMutationMock,
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type Data = { addTag: boolean };
type Variables = { tagName: string };

/** Only its identity matters here: `useMutation` is mocked, so it is never parsed. */
const MUTATION = {} as MutationNode<{ response: Data; variables: Variables }>;

/** Resolves the mutation with `data`, as Relay's `useMutation` does. */
const resolveWith = (data: Data) => vi.fn().mockResolvedValue({ data });

async function renderHook<
  TKey extends keyof Data | undefined,
  TResult,
  TVariables extends MutationParameters['variables'] = Variables,
>(
  options: UseApiMutationOptions<{ response: Data; variables: TVariables }, TKey, TResult>,
) {
  const container = document.createElement('div');
  document.body.append(container);

  const renders: UseApiMutation<TVariables, TResult>[] = [];

  function Harness(): null {
    renders.push(useApiMutation(options));
    return null;
  }

  let root: Root | null = null;
  await act(async () => {
    root = createRoot(container);
    root.render(React.createElement(Harness));
  });

  return {
    renders,
    current: () => renders.at(-1)!,
    rerender: async () => {
      await act(async () => {
        root?.render(React.createElement(Harness));
      });
    },
  };
}

const baseOptions = {
  mutation: MUTATION,
  notificationId: 'addTag',
  loadingMessage: 'Adding tag',
  errorMessage: 'Error adding tag',
} satisfies Partial<UseApiMutationOptions<
  { response: Data; variables: Variables },
  undefined,
  unknown
>>;

describe('useApiMutation', () => {
  beforeEach(() => {
    // `reset`, not `clear`: some tests install a `mockImplementation` on the toast spies to record
    // ordering, and that would otherwise leak into every test that runs after them.
    vi.resetAllMocks();
  });

  it('shows a loading toast, then a success toast under the same notification id', async () => {
    useMutationMock.mockReturnValue([{ fetching: false }, resolveWith({ addTag: true })]);

    const { current } = await renderHook({
      ...baseOptions,
      select: (data: Data) => data.addTag,
      successToast: { description: 'Tag added' },
    });

    await act(async () => {
      await current().execute({ tagName: 'travel' });
    });

    expect(toastMock.loading).toHaveBeenCalledWith('Adding tag', { id: 'addTag' });
    expect(toastMock.success).toHaveBeenCalledWith('Success', {
      description: 'Tag added',
      id: 'addTag',
    });
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it('resolves to the selected result', async () => {
    useMutationMock.mockReturnValue([{ fetching: false }, resolveWith({ addTag: true })]);

    const { current } = await renderHook({
      ...baseOptions,
      select: (data: Data) => data.addTag,
    });

    let result: boolean | void = undefined;
    await act(async () => {
      result = await current().execute({ tagName: 'travel' });
    });

    expect(result).toBe(true);
  });

  it('derives the notification id and messages from the variables', async () => {
    useMutationMock.mockReturnValue([{ fetching: false }, resolveWith({ addTag: true })]);

    const { current } = await renderHook({
      ...baseOptions,
      notificationId: (variables: Variables) => `addTag-${variables.tagName}`,
      loadingMessage: (variables: Variables) => `Adding ${variables.tagName}`,
      successToast: (_result: unknown, variables: Variables) => ({
        description: `"${variables.tagName}" added`,
      }),
    });

    await act(async () => {
      await current().execute({ tagName: 'travel' });
    });

    expect(toastMock.loading).toHaveBeenCalledWith('Adding travel', { id: 'addTag-travel' });
    expect(toastMock.success).toHaveBeenCalledWith('Success', {
      description: '"travel" added',
      id: 'addTag-travel',
    });
  });

  it('raises the chosen toast variant', async () => {
    useMutationMock.mockReturnValue([{ fetching: false }, resolveWith({ addTag: true })]);

    const { current } = await renderHook({
      ...baseOptions,
      successToast: { variant: 'warning' as const, title: 'Partial success' },
    });

    await act(async () => {
      await current().execute({ tagName: 'travel' });
    });

    expect(toastMock.warning).toHaveBeenCalledWith('Partial success', { id: 'addTag' });
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it('skips the success toast when `successToast` is false', async () => {
    useMutationMock.mockReturnValue([{ fetching: false }, resolveWith({ addTag: true })]);

    const { current } = await renderHook({ ...baseOptions, successToast: false as const });

    await act(async () => {
      await current().execute({ tagName: 'travel' });
    });

    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it('runs `onSuccess` after the success toast, with the raw data', async () => {
    const data = { addTag: true };
    useMutationMock.mockReturnValue([{ fetching: false }, resolveWith(data)]);
    const order: string[] = [];
    toastMock.success.mockImplementation(() => void order.push('toast'));
    const onSuccess = vi.fn(() => void order.push('onSuccess'));

    const { current } = await renderHook({
      ...baseOptions,
      select: (d: Data) => d.addTag,
      onSuccess,
    });

    await act(async () => {
      await current().execute({ tagName: 'travel' });
    });

    expect(onSuccess).toHaveBeenCalledWith(true, { tagName: 'travel' }, data);
    // The side effect must not pre-empt the notification the user sees.
    expect(order).toEqual(['toast', 'onSuccess']);
  });

  it('reports a `CommonError` under `commonErrorPath` as a failure', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // `handleCommonErrors` is the real one here, so this exercises the whole discriminator path.
    useMutationMock.mockReturnValue([
      { fetching: false },
      vi.fn().mockResolvedValue({
        data: { addTag: { __typename: 'CommonError', message: 'Tag already exists' } },
      }),
    ]);

    const { current } = await renderHook({ ...baseOptions, commonErrorPath: 'addTag' as const });

    let result: unknown = 'unset';
    await act(async () => {
      result = await current().execute({ tagName: 'travel' });
    });

    expect(result).toBeUndefined();
    expect(toastMock.success).not.toHaveBeenCalled();
    // `handleCommonErrors` raises it, carrying the server's own message.
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledWith(
      'Error',
      expect.objectContaining({ description: 'Tag already exists', id: 'addTag' }),
    );
    consoleError.mockRestore();
  });

  it('shows the loading toast before awaiting the mutation', async () => {
    const order: string[] = [];
    toastMock.loading.mockImplementation(() => void order.push('loading'));
    useMutationMock.mockReturnValue([
      { fetching: false },
      vi.fn().mockImplementation(() => {
        order.push('mutate');
        return Promise.resolve({ data: { addTag: true } });
      }),
    ]);

    const { current } = await renderHook({ ...baseOptions, select: (d: Data) => d.addTag });

    await act(async () => {
      await current().execute({ tagName: 'travel' });
    });

    expect(order).toEqual(['loading', 'mutate']);
  });

  describe('failures', () => {
    it('reports a rejected mutation and resolves to undefined', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      useMutationMock.mockReturnValue([
        { fetching: false },
        vi.fn().mockRejectedValue(new Error('offline')),
      ]);

      const { current } = await renderHook({ ...baseOptions, select: (data: Data) => data.addTag });

      let result: boolean | void = true;
      await act(async () => {
        result = await current().execute({ tagName: 'travel' });
      });

      expect(result).toBeUndefined();
      expect(toastMock.success).not.toHaveBeenCalled();
      expect(toastMock.error).toHaveBeenCalledWith('Error', {
        description: 'Error adding tag',
        duration: 100_000,
        closeButton: true,
        id: 'addTag',
      });
      consoleError.mockRestore();
    });

    it('treats a throw from `select` as a failure', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      useMutationMock.mockReturnValue([{ fetching: false }, resolveWith({ addTag: false })]);

      const { current } = await renderHook({
        ...baseOptions,
        select: (data: Data) => {
          if (!data.addTag) {
            throw new Error('Tag was not added');
          }
          return data.addTag;
        },
      });

      await act(async () => {
        await current().execute({ tagName: 'travel' });
      });

      expect(toastMock.success).not.toHaveBeenCalled();
      expect(toastMock.error).toHaveBeenCalled();
      consoleError.mockRestore();
    });

    it('lets `errorDescription` surface the thrown message', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      useMutationMock.mockReturnValue([{ fetching: false }, resolveWith({ addTag: false })]);

      const { current } = await renderHook({
        ...baseOptions,
        select: (): boolean => {
          throw new Error('Tag already exists');
        },
        errorDescription: (e: unknown) => (e instanceof Error ? e.message : 'Error adding tag'),
        errorToast: { duration: 10_000 },
      });

      await act(async () => {
        await current().execute({ tagName: 'travel' });
      });

      expect(toastMock.error).toHaveBeenCalledWith('Error', {
        description: 'Tag already exists',
        duration: 10_000,
        closeButton: true,
        id: 'addTag',
      });
      consoleError.mockRestore();
    });

    it('stays quiet when the response carried an error `handleCommonErrors` already reported', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      useMutationMock.mockReturnValue([
        { fetching: false },
        vi.fn().mockResolvedValue({ error: { graphQLErrors: [] } }),
      ]);

      const { current } = await renderHook({ ...baseOptions, select: (data: Data) => data.addTag });

      let result: boolean | void = true;
      await act(async () => {
        result = await current().execute({ tagName: 'travel' });
      });

      expect(result).toBeUndefined();
      expect(toastMock.success).not.toHaveBeenCalled();
      // `handleCommonErrors` raised the toast; the hook must not add a second one.
      expect(toastMock.error).toHaveBeenCalledTimes(1);
      consoleError.mockRestore();
    });
  });

  describe('refusal', () => {
    const refusalOptions = {
      ...baseOptions,
      select: (data: Data): boolean | { refused: string } => data.addTag,
      refusal: (error: ResponseError) =>
        error.graphQLErrors[0]?.extensions?.code === 'TAKEN' ? { refused: 'taken' } : undefined,
    };

    it('resolves to what `refusal` makes of the error, and reports nothing', async () => {
      useMutationMock.mockReturnValue([
        { fetching: false },
        vi.fn().mockResolvedValue({
          error: new CombinedError({
            graphQLErrors: [new GraphQLError('Taken', { extensions: { code: 'TAKEN' } })],
          }),
        }),
      ]);

      const { current } = await renderHook(refusalOptions);

      let result: boolean | { refused: string } | void = undefined;
      await act(async () => {
        result = await current().execute({ tagName: 'travel' });
      });

      expect(result).toEqual({ refused: 'taken' });
      expect(toastMock.dismiss).toHaveBeenCalledWith('addTag');
      expect(toastMock.error).not.toHaveBeenCalled();
      expect(toastMock.success).not.toHaveBeenCalled();
    });

    it('reports an error `refusal` does not take', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      useMutationMock.mockReturnValue([
        { fetching: false },
        vi.fn().mockResolvedValue({
          error: new CombinedError({ graphQLErrors: [new GraphQLError('Something else')] }),
        }),
      ]);

      const { current } = await renderHook(refusalOptions);

      let result: boolean | { refused: string } | void = true;
      await act(async () => {
        result = await current().execute({ tagName: 'travel' });
      });

      expect(result).toBeUndefined();
      expect(toastMock.error).toHaveBeenCalledTimes(1);
      consoleError.mockRestore();
    });
  });

  describe('dedupe', () => {
    const WINDOW = 20_000;

    /** A fresh mutation per test, so the module-level guard never leaks between tests. */
    const dedupeOptions = () => ({
      ...baseOptions,
      mutation: {} as MutationNode<{ response: Data; variables: Variables }>,
      dedupe: { windowMs: WINDOW },
    });

    type FileVariables = { file: File; chargeId: string };

    /** Like `dedupeOptions`, for an upload-shaped mutation whose variables carry a `File`. */
    const fileOptions = () => ({
      ...baseOptions,
      mutation: {} as MutationNode<{ response: Data; variables: FileVariables }>,
      dedupe: { windowMs: WINDOW },
    });

    /** A mutation that stays in flight until `settle` is called. */
    function deferredMutate() {
      let settle: (value: unknown) => void = () => undefined;
      const mutate = vi.fn(
        () =>
          new Promise(resolve => {
            settle = resolve;
          }),
      );
      return { mutate, settle: (value: unknown) => settle(value) };
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it('sends a single request for concurrent calls with the same variables', async () => {
      const { mutate, settle } = deferredMutate();
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook(dedupeOptions());

      let second: unknown = 'unset';
      await act(async () => {
        const first = current().execute({ tagName: 'travel' });
        second = await current().execute({ tagName: 'travel' });
        settle({ data: { addTag: true } });
        await first;
      });

      expect(mutate).toHaveBeenCalledTimes(1);
      expect(second).toBeUndefined();
      expect(toastMock.warning).toHaveBeenCalledWith(
        'Duplicate request blocked',
        expect.objectContaining({ id: 'addTag-duplicate' }),
      );
    });

    it('blocks a repeat within the window and allows it once the window passes', async () => {
      vi.useFakeTimers();
      const mutate = resolveWith({ addTag: true });
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook(dedupeOptions());

      await act(async () => {
        await current().execute({ tagName: 'travel' });
      });
      vi.advanceTimersByTime(WINDOW - 1);
      await act(async () => {
        await current().execute({ tagName: 'travel' });
      });
      expect(mutate).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(2);
      await act(async () => {
        await current().execute({ tagName: 'travel' });
      });
      expect(mutate).toHaveBeenCalledTimes(2);
    });

    it('does not block calls with different variables', async () => {
      const mutate = resolveWith({ addTag: true });
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook(dedupeOptions());

      await act(async () => {
        await current().execute({ tagName: 'travel' });
        await current().execute({ tagName: 'food' });
      });

      expect(mutate).toHaveBeenCalledTimes(2);
    });

    /** A mutation whose resolver reports a `CommonError` under `addTag`. */
    const commonErrorMutate = () =>
      vi.fn().mockResolvedValue({
        data: { addTag: { __typename: 'CommonError', message: 'Tag already exists' } },
      });

    it('keeps the guard after a `CommonError` by default, since the resolver may have half-run', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const mutate = commonErrorMutate();
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook({
        ...dedupeOptions(),
        commonErrorPath: 'addTag' as const,
      });

      await act(async () => {
        await current().execute({ tagName: 'travel' });
        await current().execute({ tagName: 'travel' });
      });

      expect(mutate).toHaveBeenCalledTimes(1);
      consoleError.mockRestore();
    });

    it('lifts the guard at once on a `CommonError` with `liftOnCommonError`', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const mutate = commonErrorMutate();
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook({
        ...dedupeOptions(),
        dedupe: { windowMs: WINDOW, liftOnCommonError: true },
        commonErrorPath: 'addTag' as const,
      });

      await act(async () => {
        await current().execute({ tagName: 'travel' });
        await current().execute({ tagName: 'travel' });
      });

      expect(mutate).toHaveBeenCalledTimes(2);
      consoleError.mockRestore();
    });

    it('keeps the guard when `select` rejects the result, which may describe a partial batch', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const mutate = resolveWith({ addTag: false });
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook({
        ...dedupeOptions(),
        select: (data: Data) => {
          if (!data.addTag) {
            throw new Error('Tag was not added');
          }
          return data.addTag;
        },
      });

      await act(async () => {
        await current().execute({ tagName: 'travel' });
        await current().execute({ tagName: 'travel' });
      });

      expect(mutate).toHaveBeenCalledTimes(1);
      consoleError.mockRestore();
    });

    it('keeps the guard after a response with neither data nor error', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const mutate = vi.fn().mockResolvedValue({});
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook({
        ...dedupeOptions(),
        commonErrorPath: 'addTag' as const,
      });

      await act(async () => {
        await current().execute({ tagName: 'travel' });
        await current().execute({ tagName: 'travel' });
      });

      expect(mutate).toHaveBeenCalledTimes(1);
      consoleError.mockRestore();
    });

    it('keeps the guard after a network error, since the request may have run', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const mutate = vi.fn().mockResolvedValue({
        error: { graphQLErrors: [], networkError: new Error('offline') },
      });
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook(dedupeOptions());

      await act(async () => {
        await current().execute({ tagName: 'travel' });
        await current().execute({ tagName: 'travel' });
      });

      expect(mutate).toHaveBeenCalledTimes(1);
      consoleError.mockRestore();
    });

    it('is shared between instances of the hook', async () => {
      const mutate = resolveWith({ addTag: true });
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const options = dedupeOptions();
      const first = await renderHook(options);
      const second = await renderHook(options);

      await act(async () => {
        await first.current().execute({ tagName: 'travel' });
        await second.current().execute({ tagName: 'travel' });
      });

      expect(mutate).toHaveBeenCalledTimes(1);
    });

    it('blocks a re-submit of the same `File` object', async () => {
      const mutate = vi.fn().mockResolvedValue({ data: { addTag: true } });
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook<undefined, unknown, FileVariables>(fileOptions());
      const file = new File(['a'], 'invoice.pdf');

      await act(async () => {
        await current().execute({ file, chargeId: 'charge-1' });
        await current().execute({ file, chargeId: 'charge-1' });
      });

      expect(mutate).toHaveBeenCalledTimes(1);
    });

    it('does not block a different `File` with otherwise identical variables', async () => {
      // Without `includeFiles`, urql serializes every file as `null`, so these two would collide.
      const mutate = vi.fn().mockResolvedValue({ data: { addTag: true } });
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook<undefined, unknown, FileVariables>(fileOptions());

      await act(async () => {
        await current().execute({ file: new File(['a'], 'a.pdf'), chargeId: 'charge-1' });
        await current().execute({ file: new File(['b'], 'b.pdf'), chargeId: 'charge-1' });
      });

      expect(mutate).toHaveBeenCalledTimes(2);
    });

    it('does nothing unless enabled', async () => {
      const mutate = resolveWith({ addTag: true });
      useMutationMock.mockReturnValue([{ fetching: false }, mutate]);
      const { current } = await renderHook(baseOptions);

      await act(async () => {
        await current().execute({ tagName: 'travel' });
        await current().execute({ tagName: 'travel' });
      });

      expect(mutate).toHaveBeenCalledTimes(2);
    });
  });

  it('keeps `execute` referentially stable across renders', async () => {
    const mutate = resolveWith({ addTag: true });
    useMutationMock.mockReturnValue([{ fetching: false }, mutate]);

    const { renders, current, rerender } = await renderHook({
      ...baseOptions,
      // A fresh closure on every render — `execute` must not change identity because of it.
      successToast: () => ({ description: 'Tag added' }),
    });

    await rerender();

    expect(renders.length).toBeGreaterThan(1);
    expect(current().execute).toBe(renders[0]!.execute);
  });

  it('runs the latest options even though `execute` is stable', async () => {
    useMutationMock.mockReturnValue([{ fetching: false }, resolveWith({ addTag: true })]);
    const first = vi.fn().mockReturnValue({ description: 'first' });

    const options: UseApiMutationOptions<
  { response: Data; variables: Variables },
  undefined,
  unknown
> = {
      ...baseOptions,
      successToast: first,
    };

    const container = document.createElement('div');
    document.body.append(container);
    let latest: UseApiMutation<Variables, unknown> | null = null;

    function Harness({
      hookOptions,
    }: {
      hookOptions: UseApiMutationOptions<
  { response: Data; variables: Variables },
  undefined,
  unknown
>;
    }): null {
      latest = useApiMutation(hookOptions);
      return null;
    }

    let root: Root | null = null;
    await act(async () => {
      root = createRoot(container);
      root.render(React.createElement(Harness, { hookOptions: options }));
    });

    const second = vi.fn().mockReturnValue({ description: 'second' });
    await act(async () => {
      root?.render(
        React.createElement(Harness, { hookOptions: { ...options, successToast: second } }),
      );
    });

    await act(async () => {
      await latest!.execute({ tagName: 'travel' });
    });

    expect(first).not.toHaveBeenCalled();
    expect(toastMock.success).toHaveBeenCalledWith('Success', {
      description: 'second',
      id: 'addTag',
    });
  });
});
