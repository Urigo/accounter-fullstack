import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Environment } from '../../../shared/types/index.js';

const { destroyMock, uploadMock } = vi.hoisted(() => ({
  destroyMock: vi.fn(),
  uploadMock: vi.fn(),
}));

vi.mock('cloudinary', () => ({
  v2: { config: vi.fn(), uploader: { destroy: destroyMock, upload: uploadMock } },
}));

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
