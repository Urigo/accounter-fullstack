import { createHash } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { describe, expect, it } from 'vitest';
import {
  AGENT_UPLOAD_TAG,
  AgentUploadError,
  buildAgentUploadTarget,
  buildOwnUploadTarget,
  checkAgentUploadUrl,
  uploadTypeOf,
  type AgentUploadAccount,
} from './agent-upload.helper.js';

const CLOUD = 'demo-cloud';
const API_KEY = '123456789012345';
const API_SECRET = 'not-a-real-secret';
const BUSINESS = 'bb000000-0000-4000-8000-000000000001';
const OTHER_BUSINESS = 'bb000000-0000-4000-8000-000000000002';
const UPLOAD_ID = 'cc000000-0000-4000-8000-0000000000aa';
const NOW = new Date('2026-12-08T10:00:00.000Z');

const account: AgentUploadAccount = {
  cloudName: CLOUD,
  apiKey: API_KEY,
  // The SDK's own signer, so the test holds the parameters to what Cloudinary verifies.
  sign: params => cloudinary.utils.api_sign_request(params, API_SECRET),
};

const target = (overrides: Partial<Parameters<typeof buildAgentUploadTarget>[0]> = {}) =>
  buildAgentUploadTarget({
    account,
    businessId: BUSINESS,
    contentType: 'application/pdf',
    now: NOW,
    uploadId: UPLOAD_ID,
    ...overrides,
  });

const fieldsOf = (result: ReturnType<typeof target>) =>
  Object.fromEntries(result.fields.map(({ name, value }) => [name, value]));

describe('buildOwnUploadTarget', () => {
  const address = {
    uploadUrl: 'https://api.example.com/files/1?upload=a.b',
    fileUrl: 'https://api.example.com/files/1',
    expiresAt: NOW,
  };

  it('posts the file to the address of this server, which carries the signature', () => {
    const contentType = 'application/pdf';
    expect(buildOwnUploadTarget({ address, contentType, filePath: '/tmp/a "b".pdf' })).toEqual({
      ...address,
      fields: [],
      maxBytes: 25 * 1024 * 1024,
      curlCommand: [
        "curl -sS -X POST 'https://api.example.com/files/1?upload=a.b' \\",
        `  -F 'file=@"/tmp/a \\"b\\".pdf"'`,
      ].join('\n'),
    });
  });

  it('writes a command that only needs the path when it was not given', () => {
    const { curlCommand } = buildOwnUploadTarget({ address, contentType: 'image/JPG' });
    expect(curlCommand).toContain('/path/to/document.jpg');
  });
});

describe('uploadTypeOf', () => {
  it.each([
    ['image/jpg', 'image/jpeg'],
    ['IMAGE/JPEG', 'image/jpeg'],
    ['application/pdf; charset=binary', 'application/pdf'],
    ['image/heic', 'image/heic'],
  ])('is the one name of %s', (contentType, type) => {
    expect(uploadTypeOf(contentType).type).toBe(type);
  });

  it('takes nothing but PDF and pictures', () => {
    expect(() => uploadTypeOf('text/html')).toThrow(AgentUploadError);
  });
});

describe('buildAgentUploadTarget', () => {
  it('signs an upload of one file to a path under the business folder', () => {
    const result = target();
    const fields = fieldsOf(result);

    expect(result.uploadUrl).toBe(`https://api.cloudinary.com/v1_1/${CLOUD}/image/upload`);
    expect(fields).toMatchObject({
      api_key: API_KEY,
      public_id: `${BUSINESS}/agent-uploads/${UPLOAD_ID}`,
      allowed_formats: 'pdf',
      overwrite: 'false',
      tags: AGENT_UPLOAD_TAG,
      timestamp: String(NOW.getTime() / 1000),
    });
    expect(result.fileUrl).toBe(
      `https://res.cloudinary.com/${CLOUD}/image/upload/${BUSINESS}/agent-uploads/${UPLOAD_ID}.pdf`,
    );
  });

  it('signs every field but the API key, as Cloudinary checks it', () => {
    const fields = fieldsOf(target());
    const signed = Object.entries(fields)
      .filter(([name]) => name !== 'api_key' && name !== 'signature')
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, value]) => `${name}=${value}`)
      .join('&');

    expect(fields.signature).toBe(
      createHash('sha1')
        .update(signed + API_SECRET)
        .digest('hex'),
    );
  });

  it('never hands out the API secret', () => {
    const result = target();

    expect(JSON.stringify(result)).not.toContain(API_SECRET);
  });

  it('expires when Cloudinary stops accepting the signature: an hour after it was made', () => {
    expect(target().expiresAt.toISOString()).toBe('2026-12-08T11:00:00.000Z');
  });

  it('gives each target its own random path', () => {
    const first = buildAgentUploadTarget({
      account,
      businessId: BUSINESS,
      contentType: 'image/png',
    });
    const second = buildAgentUploadTarget({
      account,
      businessId: BUSINESS,
      contentType: 'image/png',
    });

    expect(first.fileUrl).not.toBe(second.fileUrl);
    expect(first.fileUrl).toMatch(new RegExp(`/${BUSINESS}/agent-uploads/[0-9a-f-]{36}\\.png$`));
  });

  it.each([
    ['image/jpeg', 'jpg,jpeg', 'jpg'],
    ['image/JPG', 'jpg,jpeg', 'jpg'],
    ['image/png', 'png', 'png'],
    ['image/webp', 'webp', 'webp'],
    ['image/heic', 'heic', 'heic'],
    ['image/tiff', 'tiff,tif', 'tiff'],
    ['application/pdf; charset=binary', 'pdf', 'pdf'],
  ])('restricts a %s upload to its own format', (contentType, allowed, extension) => {
    const result = target({ contentType });

    expect(fieldsOf(result).allowed_formats).toBe(allowed);
    expect(result.fileUrl.endsWith(`.${extension}`)).toBe(true);
  });

  it.each(['text/html', 'application/zip', 'image/svg+xml', 'application/octet-stream', ''])(
    'refuses a %s upload',
    contentType => {
      expect(() => target({ contentType })).toThrow(AgentUploadError);
      expect(() => target({ contentType })).toThrow(/PDF or an image/);
    },
  );

  it('refuses a business id that is not a uuid, so no path can leave the business folder', () => {
    expect(() => target({ businessId: '../other' })).toThrow('Upload target needs a business id');
  });

  describe('curlCommand', () => {
    it('posts the file and every field', () => {
      const result = target({ filePath: '/tmp/receipt.pdf' });

      expect(result.curlCommand).toContain(`curl -sS -X POST '${result.uploadUrl}'`);
      expect(result.curlCommand).toContain(`-F 'file=@"/tmp/receipt.pdf"'`);
      for (const { name, value } of result.fields) {
        expect(result.curlCommand).toContain(`--form-string '${name}=${value}'`);
      }
    });

    it('keeps a path with quotes and separators one argument', () => {
      const { curlCommand } = target({ filePath: `/tmp/it's "a";b,c.pdf` });

      expect(curlCommand).toContain(`-F 'file=@"/tmp/it'\\''s \\"a\\";b,c.pdf"'`);
    });

    it('shows a placeholder path when none was given', () => {
      expect(target({ contentType: 'image/png' }).curlCommand).toContain(
        `file=@"/path/to/document.png"`,
      );
    });
  });
});

describe('checkAgentUploadUrl', () => {
  const own = `https://res.cloudinary.com/${CLOUD}/image/upload/${BUSINESS}/agent-uploads/${UPLOAD_ID}.pdf`;
  const check = (url: string, cloudName: string | null = CLOUD) =>
    checkAgentUploadUrl(url, { cloudName, businessId: BUSINESS });

  it('reuses an upload of the business, as given', () => {
    expect(check(own)).toEqual({ kind: 'own', fileUrl: own });
  });

  it('reuses it from the address Cloudinary answers the upload with (versioned, http)', () => {
    const answered = `http://res.cloudinary.com/${CLOUD}/image/upload/v1765188000/${BUSINESS}/agent-uploads/${UPLOAD_ID}.pdf?_a=x`;

    expect(check(answered)).toEqual({ kind: 'own', fileUrl: own });
  });

  it("refuses another business's upload", () => {
    const foreign = own.replace(BUSINESS, OTHER_BUSINESS);

    expect(check(foreign)).toEqual({
      kind: 'refused',
      reason: expect.stringContaining('another business'),
    });
  });

  it.each([
    ['a transformation', own.replace('/image/upload/', '/image/upload/w_10/')],
    ['another resource type', own.replace('/image/upload/', '/raw/upload/')],
    ['a nested path', own.replace(`${BUSINESS}/`, `${BUSINESS}/x/`)],
    ['an unknown extension', own.replace('.pdf', '.html')],
    ['no extension', own.replace('.pdf', '')],
    ['an encoded folder name', own.replace('agent-uploads', 'agent%2Duploads')],
    [
      'another business behind a transformation',
      own.replace('/image/upload/', '/image/upload/w_10/').replace(BUSINESS, OTHER_BUSINESS),
    ],
  ])('refuses a path into the upload folder with %s', (_, url) => {
    expect(check(url).kind).toBe('refused');
  });

  it.each([
    ['another host', own.replace('res.cloudinary.com', 'example.com')],
    ['another Cloudinary account', own.replace(`/${CLOUD}/`, '/someone-else/')],
    [
      'an ordinary stored document',
      `https://res.cloudinary.com/${CLOUD}/image/upload/v1/abc123.pdf`,
    ],
    ['a URL that does not parse', 'not a url'],
  ])('leaves %s to the ordinary fetch', (_, url) => {
    expect(check(url)).toEqual({ kind: 'other' });
  });

  it('leaves everything to the ordinary fetch when file storage is not configured', () => {
    expect(check(own, null)).toEqual({ kind: 'other' });
  });
});
