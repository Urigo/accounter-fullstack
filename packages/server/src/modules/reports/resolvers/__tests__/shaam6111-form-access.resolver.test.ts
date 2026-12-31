import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shaam6111Resolvers } from '../shaam6111.resolver.js';

const { resolveOwner, loadDetails, fillForm } = vi.hoisted(() => ({
  resolveOwner: vi.fn(),
  loadDetails: vi.fn(),
  fillForm: vi.fn(),
}));

vi.mock('../../../report-1214/helpers/owner.helper.js', () => ({
  resolveReport1214Owner: resolveOwner,
}));
vi.mock('../../helpers/shaam6111-official-form.helper.js', () => ({
  loadShaam6111FormDetails: loadDetails,
  shaam6111OfficialForm: fillForm,
}));

const FILE = { businessId: 'other-business', year: 2025 };
const context = { injector: {} as Injector };

type FormResolver = (file: object, args: object, context: object) => Promise<unknown>;
const formForSignature = (shaam6111Resolvers.Shaam6111File as { formForSignature: FormResolver })
  .formForSignature;

beforeEach(() => {
  vi.resetAllMocks();
});

describe('Shaam6111File.formForSignature', () => {
  it('asks for the role that the form 1214 details ask for, in the business of the file', async () => {
    resolveOwner.mockResolvedValue('other-business');
    loadDetails.mockResolvedValue({ company: {}, preparer: {} });
    fillForm.mockResolvedValue('the form');
    expect(await formForSignature(FILE, {}, context)).toBe('the form');
    expect(resolveOwner).toHaveBeenCalledWith(context.injector, 'other-business', 'read');
  });

  it('reads no details for a caller without that role', async () => {
    resolveOwner.mockRejectedValue(
      new GraphQLError('Not allowed', { extensions: { code: 'FORBIDDEN' } }),
    );
    await expect(formForSignature(FILE, {}, context)).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
    expect(loadDetails).not.toHaveBeenCalled();
    expect(fillForm).not.toHaveBeenCalled();
  });
});
