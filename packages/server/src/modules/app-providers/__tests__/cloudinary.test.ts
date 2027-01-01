import { GraphQLError } from 'graphql';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Environment } from '../../../shared/types/index.js';
import { transactionOutcomeUnknown, UnknownCommitOutcomeError } from '../commit-outcome.js';

const { destroyMock, uploadMock } = vi.hoisted(() => ({
  destroyMock: vi.fn(),
  uploadMock: vi.fn(),
}));

vi.mock('cloudinary', () => ({
  v2: { config: vi.fn(), uploader: { destroy: destroyMock, upload: uploadMock } },
}));

const { CloudinaryProvider, discardUploadsOnFailure, settleWithUpload } = await import(
  '../cloudinary.js'
);

describe('CloudinaryProvider.uploadInvoiceToCloudinary', () => {
  const provider = new CloudinaryProvider({} as Environment);

  beforeEach(() => {
    uploadMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it("uploads under the owner's folder, and returns encrypted addresses", async () => {
    uploadMock.mockResolvedValue({
      url: 'http://res.cloudinary.com/demo/image/upload/v1/owner-1/abc.pdf',
      secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/owner-1/abc.pdf',
      public_id: 'owner-1/abc',
      resource_type: 'image',
    });

    const result = await provider.uploadInvoiceToCloudinary('data:application/pdf;base64,AAA', 'owner-1');

    expect(uploadMock).toHaveBeenCalledWith('data:application/pdf;base64,AAA', {
      resource_type: 'auto',
      quality: 100,
      folder: 'owner-1',
    });
    expect(result).toEqual({
      fileUrl: 'https://res.cloudinary.com/demo/image/upload/v1/owner-1/abc.pdf',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/owner-1/abc.jpg',
      publicId: 'owner-1/abc',
      resourceType: 'image',
    });
  });

  it('refuses to upload without an owner ID, rather than into the root folder', async () => {
    await expect(
      provider.uploadInvoiceToCloudinary('data:application/pdf;base64,AAA', ''),
    ).rejects.toThrow('Cannot upload a file to cloudinary without its owner ID');
    expect(uploadMock).not.toHaveBeenCalled();
  });
});

describe('CloudinaryProvider.deleteUpload', () => {
  const provider = new CloudinaryProvider({} as Environment);

  beforeEach(() => {
    destroyMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('deletes under the given resource type', async () => {
    destroyMock.mockResolvedValue({ result: 'ok' });

    await provider.deleteUpload('invoices/abc', 'raw');

    expect(destroyMock).toHaveBeenCalledWith('invoices/abc', { resource_type: 'raw' });
  });

  it('fails when Cloudinary deleted nothing', async () => {
    destroyMock.mockResolvedValue({ result: 'not found' });

    const error = (await provider.deleteUpload('invoices/abc', 'image').catch(e => e)) as Error;

    expect(error.message).toBe('Error on deleting file [invoices/abc] from cloudinary');
    expect((error.cause as Error).message).toBe('Cloudinary responded "not found"');
  });

  it('wraps the plain-object rejection of the SDK in an Error', async () => {
    destroyMock.mockRejectedValue({ message: 'Invalid signature', http_code: 401 });

    const error = await provider.deleteUpload('invoices/abc', 'image').catch(e => e);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).cause).toEqual({ message: 'Invalid signature', http_code: 401 });
  });
});

describe('CloudinaryProvider.discardUploads', () => {
  const provider = new CloudinaryProvider({} as Environment);

  beforeEach(() => {
    destroyMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('deletes every upload, skipping missing ones', async () => {
    destroyMock.mockResolvedValue({ result: 'ok' });

    await provider.discardUploads([
      { publicId: 'owner-1/a', resourceType: 'image' },
      null,
      { publicId: 'owner-1/b', resourceType: 'raw' },
    ]);

    expect(destroyMock).toHaveBeenCalledTimes(2);
    expect(destroyMock).toHaveBeenCalledWith('owner-1/a', { resource_type: 'image' });
    expect(destroyMock).toHaveBeenCalledWith('owner-1/b', { resource_type: 'raw' });
  });

  it('never throws, and logs the file it could not delete', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    destroyMock.mockRejectedValueOnce({ message: 'Invalid signature' });
    destroyMock.mockResolvedValueOnce({ result: 'ok' });

    await expect(
      provider.discardUploads([
        { publicId: 'owner-1/a', resourceType: 'image' },
        { publicId: 'owner-1/b', resourceType: 'image' },
      ]),
    ).resolves.toBeUndefined();

    expect(destroyMock).toHaveBeenCalledTimes(2);
    expect(consoleError.mock.calls.flat().join('\n')).toContain('Orphaned cloudinary file [owner-1/a]');
  });
});

describe('settleWithUpload', () => {
  const upload = { publicId: 'owner-1/a', resourceType: 'image' as const, fileUrl: 'f' };

  it('returns the upload and the other results', async () => {
    const cloudinary = { discardUploads: vi.fn() };

    const result = await settleWithUpload(
      cloudinary,
      Promise.resolve(upload),
      Promise.resolve(1),
      Promise.resolve('two'),
    );

    expect(result).toEqual([upload, 1, 'two']);
    expect(cloudinary.discardUploads).not.toHaveBeenCalled();
  });

  it('deletes the upload when other work fails, even when the upload finishes later', async () => {
    const cloudinary = { discardUploads: vi.fn().mockResolvedValue(undefined) };
    let finishUpload!: (value: typeof upload) => void;
    const pendingUpload = new Promise<typeof upload>(resolve => {
      finishUpload = resolve;
    });

    const result = settleWithUpload(cloudinary, pendingUpload, Promise.reject(new Error('OCR failed')));
    finishUpload(upload);

    await expect(result).rejects.toThrow('OCR failed');
    expect(cloudinary.discardUploads).toHaveBeenCalledWith([upload]);
  });

  it('deletes nothing when the upload itself failed', async () => {
    const cloudinary = { discardUploads: vi.fn() };

    await expect(
      settleWithUpload(cloudinary, Promise.reject(new Error('upload failed')), Promise.resolve(1)),
    ).rejects.toThrow('upload failed');
    expect(cloudinary.discardUploads).not.toHaveBeenCalled();
  });
});

describe('discardUploadsOnFailure', () => {
  const uploads = [{ publicId: 'owner-1/a', resourceType: 'image' as const }];

  it('keeps the uploads when the work succeeds', async () => {
    const cloudinary = { discardUploads: vi.fn() };

    await expect(discardUploadsOnFailure(cloudinary, uploads, async () => 'stored')).resolves.toBe(
      'stored',
    );
    expect(cloudinary.discardUploads).not.toHaveBeenCalled();
  });

  it('deletes the uploads and rethrows when the work fails', async () => {
    const cloudinary = { discardUploads: vi.fn().mockResolvedValue(undefined) };
    const error = new Error('transaction rolled back');

    await expect(
      discardUploadsOnFailure(cloudinary, uploads, () => Promise.reject(error)),
    ).rejects.toBe(error);
    expect(cloudinary.discardUploads).toHaveBeenCalledWith(uploads);
  });

  it('keeps the uploads, logging them as possibly orphaned, when the caller says the failure may have stored them', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const cloudinary = { discardUploads: vi.fn() };
    const error = new Error('connection lost during COMMIT');

    await expect(
      discardUploadsOnFailure(cloudinary, uploads, () => Promise.reject(error), {
        shouldDiscard: failure => failure !== error,
      }),
    ).rejects.toBe(error);

    expect(cloudinary.discardUploads).not.toHaveBeenCalled();
    expect(consoleError.mock.calls.flat().join('\n')).toContain(
      'Possibly orphaned cloudinary files',
    );
    expect(consoleError.mock.calls.flat().join('\n')).toContain('[owner-1/a] (image)');
  });

  it.each([
    ['TenantAwareDBClient', transactionOutcomeUnknown(new Error('Connection terminated unexpectedly'))],
    ['a raw-pool transaction', new UnknownCommitOutcomeError('outcome unknown')],
  ])(
    'keeps the uploads by default when a commit from %s may have stored them',
    async (_from, error) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const cloudinary = { discardUploads: vi.fn() };

      await expect(
        discardUploadsOnFailure(cloudinary, uploads, () => Promise.reject(error)),
      ).rejects.toBe(error);

      expect(cloudinary.discardUploads).not.toHaveBeenCalled();
    },
  );

  it('deletes the uploads by default when the commit saved nothing', async () => {
    const cloudinary = { discardUploads: vi.fn().mockResolvedValue(undefined) };
    const error = new GraphQLError('The transaction could not be committed; nothing was saved.', {
      extensions: { code: 'TRANSACTION_NOT_COMMITTED' },
    });

    await expect(
      discardUploadsOnFailure(cloudinary, uploads, () => Promise.reject(error)),
    ).rejects.toBe(error);

    expect(cloudinary.discardUploads).toHaveBeenCalledWith(uploads);
  });

  it('still deletes the uploads for a failure the caller lets it discard', async () => {
    const cloudinary = { discardUploads: vi.fn().mockResolvedValue(undefined) };

    await expect(
      discardUploadsOnFailure(cloudinary, uploads, () => Promise.reject(new Error('rollback')), {
        shouldDiscard: () => true,
      }),
    ).rejects.toThrow('rollback');

    expect(cloudinary.discardUploads).toHaveBeenCalledWith(uploads);
  });
});
