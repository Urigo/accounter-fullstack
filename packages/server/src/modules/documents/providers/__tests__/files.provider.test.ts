import { createHash } from 'node:crypto';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { env } from '../../../../environment.js';
import { FileLinks } from '../../../../files/file-address.js';
import { setLogWriter } from '../../../../observability/log.js';
import type { RawAuth } from '../../../../plugins/auth-plugin.js';
import type { Environment } from '../../../../shared/types/index.js';
import type { TenantAwareDBClient } from '../../../app-providers/tenant-db-client.js';
import type { AuthContextProvider } from '../../../auth/providers/auth-context.provider.js';
import { addFile, FilesProvider } from '../files.provider.js';

const FILE = {
  fileId: '0197f0a0-1111-7000-8000-000000000001',
  ownerId: '0197f0a0-2222-7000-8000-000000000001',
};
const USER_ID = '0197f0a0-3333-7000-8000-000000000001';

function provider({
  signIn = null,
  rawAuth = { authType: 'session', token: 'secret' },
  userId = USER_ID,
  roleId = 'accountant',
  url = 'http://localhost:4000/graphql',
  db = {},
  settings = {},
}: {
  signIn?: { publicUrl: string; frontendUrl?: string } | null;
  settings?: Partial<Environment>;
  rawAuth?: RawAuth;
  userId?: string | null;
  roleId?: string;
  url?: string | null;
  db?: Partial<TenantAwareDBClient>;
} = {}) {
  const memberships = [{ businessId: FILE.ownerId, roleId }];
  const auth = { getAuthContext: async () => userId && { user: { userId }, memberships } };
  const headers = { 'cf-connecting-ip': '192.0.2.7' };
  return new FilesProvider(
    db as TenantAwareDBClient,
    { ...env, signIn, ...settings } as Environment,
    rawAuth,
    auth as unknown as AuthContextProvider,
    (url ? { request: new Request(url, { headers }) } : undefined) as never,
  );
}

describe('the address of a file', () => {
  const recorded = 'http://res.cloudinary.com/demo/image/upload/v1/abc.pdf';

  it('is at the address of the API that is set for signing in', () => {
    const files = provider({ signIn: { publicUrl: 'https://api.example.com' } });
    const address = `https://api.example.com/files/${FILE.fileId}`;
    expect(files.addressOf({ ...FILE, recorded })).toBe(address);
    expect(files.addressOf({ ...FILE, recorded }, 1)).toBe(`${address}/pages/1`);
  });

  it('is where the request found the server when none is set', () => {
    expect(provider().addressOf({ ...FILE, recorded: null })).toBe(
      `http://localhost:4000/files/${FILE.fileId}`,
    );
    expect(() => provider({ url: null }).addressOf({ ...FILE, recorded })).toThrow(
      'The address of this server is not known',
    );
  });

  it('is the recorded one, with encryption, when the file is not on the list', () => {
    const unknown = { fileId: null, ownerId: FILE.ownerId };
    expect(provider().addressOf({ ...unknown, recorded }, 1)).toBe(recorded.replace('http:', 'https:'));
    expect(provider().addressOf({ ...unknown, recorded: null })).toBeNull();
  });

  it('opens by itself with the local dev login, which a browser cannot send with a picture', () => {
    const files = provider({ rawAuth: { authType: 'devBypass', token: USER_ID } });
    const address = new URL(files.addressOf({ ...FILE, recorded }, 1)!);
    expect(address.pathname).toBe(`/files/${FILE.fileId}/pages/1`);
    const link = new FileLinks(env.credentialsEncryptionKey).read(
      address.searchParams.get('link')!,
      FILE.fileId,
    );
    expect(link).toMatchObject({ businessId: FILE.ownerId, userId: USER_ID });
  });
});

describe('an address that somebody copied from Accounter', () => {
  const signIn = { publicUrl: 'https://api.example.com', frontendUrl: 'https://app.example.com' };

  it.each([
    `https://api.example.com/files/${FILE.fileId}`,
    `https://api.example.com/files/${FILE.fileId}/pages/1`,
    `https://api.example.com/files/${FILE.fileId}?link=abc`,
    `https://app.example.com/files/${FILE.fileId}`,
  ])('names the file: %s', address => {
    expect(provider({ signIn }).fileIdIn(address)).toBe(FILE.fileId);
  });

  it.each([
    `https://elsewhere.example.com/files/${FILE.fileId}`,
    'https://api.example.com/graphql',
    'https://files.example.com/invoice.pdf',
    'not an address',
  ])('is no other address: %s', address => {
    expect(provider({ signIn }).fileIdIn(address)).toBeNull();
  });
});

describe('a file on the list', () => {
  const storage_key = 'https://res.cloudinary.com/demo/image/upload/v1/abc.pdf';
  const ownedBy = (owner_id: string) => {
    const row = { id: FILE.fileId, owner_id, storage: 'CLOUDINARY', storage_key, name: 'a.pdf' };
    return { query: async () => ({ rows: [row], rowCount: 1 }) } as never;
  };
  const db = ownedBy(FILE.ownerId);
  const nothing = { query: async () => ({ rows: [], rowCount: 0 }) } as never;

  it('is read from where it is', async () => {
    const fetched = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('made up', { headers: { 'content-type': 'application/pdf' } }));
    const found = await provider({ db }).find(FILE.fileId);
    expect(found).toMatchObject({ id: FILE.fileId, ownerId: FILE.ownerId, storageKey: storage_key });
    expect(fetched).not.toHaveBeenCalled();
    const file = await found!.load();
    expect([file.name, file.type, await file.text()]).toEqual(['a.pdf', 'application/pdf', 'made up']);
  });

  it('is no empty file when the storage lost it, and the log says so', async () => {
    const lines: Record<string, unknown>[] = [];
    setLogWriter(line => void lines.push(JSON.parse(line)));
    const fetched = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('no such file', { status: 404 }));
    onTestFinished(() => {
      setLogWriter();
      fetched.mockRestore();
    });
    const found = await provider({ db }).find(FILE.fileId);
    await expect(found!.load()).rejects.toThrow('The file is not in the storage');
    const line = { level: 'error', msg: 'file-missing', businessId: FILE.ownerId };
    expect(lines).toEqual([expect.objectContaining({ ...line, fileId: FILE.fileId })]);
  });

  it('is drawn for reading, which takes a smaller picture than looking at it', async () => {
    const picture = Buffer.from('ffd8ffe0', 'hex');
    const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async address =>
      String(address) === storage_key
        ? new Response('made up')
        : new Response(picture, { headers: { 'x-page-count': '4' } }),
    );
    onTestFinished(() => fetched.mockRestore());
    const settings = { pagePicturesUrl: 'http://pictures.test:4010' };
    const found = await provider({ db, settings }).find(FILE.fileId);
    expect(await found!.draw(3)).toEqual({ picture, pages: 4 });
    expect(fetched.mock.calls.map(([address]) => String(address))).toEqual([
      storage_key,
      'http://pictures.test:4010/pages/3?dpi=150',
    ]);
  });

  it.each(['business_owner', 'accountant'])('is found for who reads the books: %s', async roleId => {
    expect(await provider({ db, roleId }).findForReader(FILE.fileId)).toMatchObject({
      storageKey: storage_key,
    });
  });

  it('is found for nobody else', async () => {
    const found = [
      provider({ db, roleId: 'employee' }),
      provider({ db, userId: null }),
      provider({ db: ownedBy('0197f0a0-2222-7000-8000-000000000002') }),
      provider({ db: nothing }),
    ].map(files => files.findForReader(FILE.fileId));
    expect(await Promise.all(found)).toEqual([null, null, null, null]);
  });
});

describe('a link to a file', () => {
  it('is made for the caller, and leaves a line in the log', async () => {
    const lines: Record<string, unknown>[] = [];
    setLogWriter(line => void lines.push(JSON.parse(line)));
    onTestFinished(() => setLogWriter());

    const { url, expiresAt } = (await provider().makeLink(FILE))!;
    const token = url.searchParams.get('link')!;
    const link = new FileLinks(env.credentialsEncryptionKey).read(token, FILE.fileId);
    expect(link).toEqual({
      fileId: FILE.fileId,
      businessId: FILE.ownerId,
      userId: USER_ID,
      expiresAt: new Date(Math.floor(expiresAt.getTime() / 1000) * 1000),
    });
    expect(lines).toEqual([
      expect.objectContaining({
        msg: 'file-link-made',
        fileId: FILE.fileId,
        businessId: FILE.ownerId,
        userId: USER_ID,
        ipAddress: '192.0.2.7',
      }),
    ]);
    // Whoever reads the log cannot open the file with it.
    expect(JSON.stringify(lines)).not.toContain(token);
  });

  it.each(['employee', 'scraper', 'gmail_listener'])(
    'is made for nobody who does not read the books of its business: %s',
    async roleId => {
      expect(await provider({ roleId }).makeLink(FILE)).toBeNull();
      const elsewhere = { ...FILE, ownerId: '0197f0a0-2222-7000-8000-000000000002' };
      expect(await provider().makeLink(elsewhere)).toBeNull();
    },
  );

  it('is made for nobody who is not signed in', async () => {
    await expect(provider({ userId: null }).makeLink(FILE)).rejects.toMatchObject({
      extensions: { code: 'UNAUTHENTICATED' },
    });
  });
});

describe('an address that takes a new file', () => {
  const settings = { fileStorage: { folder: '/nowhere' } };
  const wanted = { ownerId: FILE.ownerId, contentType: 'application/pdf' };

  it('is for one file of the business, and works for an hour', async () => {
    const before = Date.now();
    const files = provider({ signIn: { publicUrl: 'https://api.example.com' }, settings });
    const { uploadUrl, fileUrl, expiresAt } = (await files.addressForUpload(wanted))!;
    expect(Math.round((expiresAt.getTime() - before) / 60_000)).toBe(60);

    const address = new URL(uploadUrl);
    const fileId = address.pathname.replace('/files/', '');
    expect(fileUrl).toBe(`https://api.example.com/files/${fileId}`);
    expect(address.origin + address.pathname).toBe(fileUrl);
    expect([...address.searchParams.keys()]).toEqual(['upload']);

    const token = address.searchParams.get('upload')!;
    const readAfter = (minutes: number) =>
      new FileLinks(env.credentialsEncryptionKey, 'upload').read(
        token,
        fileId,
        before + minutes * 60_000,
      );
    expect(readAfter(59)).toMatchObject({
      businessId: FILE.ownerId,
      userId: USER_ID,
      contentType: 'application/pdf',
    });
    expect(readAfter(61)).toBeNull();
    // It opens nothing.
    expect(new FileLinks(env.credentialsEncryptionKey).read(token, fileId)).toBeNull();
    expect((await files.addressForUpload(wanted))!.fileUrl).not.toBe(fileUrl);
  });

  it('is not one of this server while Cloudinary gets the files', async () => {
    expect(await provider({ settings: { fileStorage: null } }).addressForUpload(wanted)).toBeNull();
  });

  it('is made for nobody who is not signed in', async () => {
    await expect(
      provider({ userId: null, settings }).addressForUpload(wanted),
    ).rejects.toMatchObject({ extensions: { code: 'UNAUTHENTICATED' } });
  });
});

describe('adding a file to the list', () => {
  const ADDRESS = 'https://res.cloudinary.com/demo/image/upload/v1/abc.pdf';

  async function rowFor(file?: File | Blob) {
    const query = vi.fn(async (_text: string, _values: unknown[]) => ({
      rows: [{ id: FILE.fileId }],
      rowCount: 1,
    }));
    const id = await addFile(
      { id: null, storage: 'CLOUDINARY', storageKey: ADDRESS, ownerId: FILE.ownerId, file },
      { query },
    );
    expect(id).toBe(FILE.fileId);
    const [, ownerId, , address, name, contentType, size, sha256] = query.mock.calls[0]![1];
    return { ownerId, address, name, contentType, size, sha256 };
  }

  it('keeps what it was called, its kind, its size and its hash', async () => {
    const file = new File(['שלום'], 'חשבונית 17.pdf', { type: 'application/pdf' });
    expect(await rowFor(file)).toEqual({
      ownerId: FILE.ownerId,
      address: ADDRESS,
      name: 'חשבונית 17.pdf',
      contentType: 'application/pdf',
      size: 8,
      sha256: createHash('sha256').update('שלום').digest('hex'),
    });
  });

  it.each([
    ['a\u0000b\r\nc.pdf', 'abc.pdf'],
    ['דוגמה בע%22מ.pdf', 'דוגמה בע"מ.pdf'],
    ['two%0D%0Alines, 50%.pdf', 'twolines, 50%.pdf'],
    ['\uD800.pdf', '\uFFFD.pdf'],
    ['ש'.repeat(3000), 'ש'.repeat(150)],
    [`${'a'.repeat(149)}📄.pdf`, `${'a'.repeat(149)}\uFFFD`],
    ['  ', null],
    ['', null],
  ])('takes out of a name what cannot be stored or sent: %j', async (name, kept) => {
    expect((await rowFor(new File(['x'], name))).name).toBe(kept);
  });

  it('leaves out what it does not know', async () => {
    const unknown = { ownerId: FILE.ownerId, address: ADDRESS, name: null, contentType: null };
    expect(await rowFor(new Blob(['x']))).toMatchObject({ ...unknown, size: 1 });
    expect(await rowFor()).toEqual({ ...unknown, size: null, sha256: null });
  });
});
