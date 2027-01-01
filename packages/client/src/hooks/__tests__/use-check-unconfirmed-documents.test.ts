import { expect, it, vi } from 'vitest';
import type { SuccessToast } from '../use-api-mutation.js';
import { useCheckUnconfirmedDocuments } from '../use-check-unconfirmed-documents.js';

type Found = { saved: object[]; notIssuedCount: number; unconfirmed: string[] };
type Options = { successToast: (found: Found) => SuccessToast };
const { options } = vi.hoisted(() => ({ options: { current: null as unknown } }));
vi.mock('../use-api-mutation.js', () => ({
  useApiMutation: (given: unknown) => {
    options.current = given;
    return { fetching: false, execute: vi.fn() };
  },
}));

const toastFor = (found: Partial<Found>): SuccessToast => {
  useCheckUnconfirmedDocuments();
  return (options.current as Options).successToast({
    saved: [],
    notIssuedCount: 0,
    unconfirmed: [],
    ...found,
  });
};

it('says what became of each document', () => {
  expect(toastFor({ saved: [{}], notIssuedCount: 2 })).toMatchObject({
    variant: 'success',
    title: 'All confirmed',
    description:
      '1 document was issued, and is saved here now\n2 documents were not issued, and can be issued again',
  });
  // It stays until it is closed: these still need someone
  expect(toastFor({ saved: [{}, {}], unconfirmed: ['Acme: try again later'] })).toMatchObject({
    variant: 'warning',
    title: 'Not everything is confirmed yet',
    description: '2 documents were issued, and are saved here now\nAcme: try again later',
    duration: 100_000,
  });
});
