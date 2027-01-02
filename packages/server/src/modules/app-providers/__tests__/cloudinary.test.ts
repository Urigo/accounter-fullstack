import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { Environment } from '../../../shared/types/index.js';

const { destroyMock, resourcesMock, uploadMock } = vi.hoisted(() => ({
  destroyMock: vi.fn(),
  resourcesMock: vi.fn(),
  uploadMock: vi.fn(),
}));

vi.mock('cloudinary', async importOriginal => {
  const { v2 } = await importOriginal<typeof import('cloudinary')>();
  return {
    v2: {
      config: v2.config,
      utils: v2.utils,
      api: { resources: resourcesMock },
      uploader: { destroy: destroyMock, upload: uploadMock },
    },
  };
});

const { CloudinaryProvider } = await import('../cloudinary.js');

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

describe('CloudinaryProvider.listUploads', () => {
  const provider = new CloudinaryProvider({} as Environment);
  const resource = (name: string) => ({
    public_id: name,
    format: 'pdf',
    bytes: 17,
    secure_url: `https://res.cloudinary.com/demo/image/upload/v1/${name}.pdf`,
  });

  beforeEach(() => {
    resourcesMock.mockReset();
  });

  it('goes through all pages, of every kind of file', async () => {
    resourcesMock
      .mockResolvedValueOnce({ resources: [resource('a'), resource('b')], next_cursor: 'more' })
      .mockResolvedValueOnce({ resources: [resource('c')] })
      .mockResolvedValueOnce({
        resources: [{ public_id: 'd.xlsx', bytes: 3, secure_url: 'https://example.com/d.xlsx' }],
      })
      .mockResolvedValueOnce({ resources: [] });

    const uploads = await provider.listUploads();

    expect(uploads.map(({ publicId }) => publicId)).toEqual(['a', 'b', 'c', 'd.xlsx']);
    expect(uploads[0]).toEqual({
      resourceType: 'image',
      publicId: 'a',
      format: 'pdf',
      bytes: 17,
      address: 'https://res.cloudinary.com/demo/image/upload/v1/a.pdf',
    });
    expect(uploads[3]).toMatchObject({ resourceType: 'raw', format: undefined });
    const page = { type: 'upload', max_results: 500 };
    expect(resourcesMock.mock.calls.flat()).toEqual([
      { ...page, resource_type: 'image' },
      { ...page, resource_type: 'image', next_cursor: 'more' },
      { ...page, resource_type: 'raw' },
      { ...page, resource_type: 'video' },
    ]);
  });

  it('leaves out what was deleted, which stays on the list as long as there is a backup', async () => {
    const deleted = { ...resource('b'), bytes: 0, placeholder: true };
    resourcesMock.mockResolvedValue({ resources: [] });
    resourcesMock.mockResolvedValueOnce({ resources: [resource('a'), deleted] });

    expect((await provider.listUploads()).map(({ publicId }) => publicId)).toEqual(['a']);
  });

  it('does not wait for ever when Cloudinary does not answer', async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    resourcesMock.mockReturnValue(new Promise(() => {}));

    const listed = provider.listUploads().catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await listed).toBe('Cloudinary did not list its files: no answer');
  });

  it('fails when one page does not come, instead of leaving files out', async () => {
    resourcesMock
      .mockResolvedValueOnce({ resources: [resource('a')], next_cursor: 'more' })
      .mockRejectedValueOnce({ error: { message: 'Rate Limit Exceeded', http_code: 420 } });

    await expect(provider.listUploads()).rejects.toThrow(
      'Cloudinary did not list its files: Rate Limit Exceeded',
    );
  });
});

describe('CloudinaryProvider.originalAddressOf', () => {
  const account = { name: 'demo', apiKey: 'the-key', apiSecret: 'the-secret' };
  let provider: InstanceType<typeof CloudinaryProvider>;
  const upload = { publicId: 'owner-1/abc', bytes: 17, address: 'https://example.com/abc.jpg' };

  beforeEach(() => {
    // The library has one account for the whole process: the one that was set last.
    provider = new CloudinaryProvider({ cloudinary: account } as Environment);
  });

  it('asks for the file as it is kept, signed with the key of the account', () => {
    const address = provider.originalAddressOf({ ...upload, resourceType: 'image', format: 'jpg' });

    const { origin, pathname, searchParams } = new URL(address);
    expect(origin + pathname).toBe('https://api.cloudinary.com/v1_1/demo/image/download');
    expect(Object.fromEntries(searchParams)).toEqual({
      public_id: 'owner-1/abc',
      format: 'jpg',
      type: 'upload',
      api_key: 'the-key',
      timestamp: expect.stringMatching(/^\d+$/),
      signature: expect.stringMatching(/^[0-9a-f]{40}$/),
    });
    expect(address).not.toContain('the-secret');
  });

  it('names no format for a file that Cloudinary did not look into', () => {
    const address = provider.originalAddressOf({ ...upload, resourceType: 'raw' });

    expect(new URL(address).pathname).toBe('/v1_1/demo/raw/download');
    expect(new URL(address).searchParams.has('format')).toBe(false);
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
