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
}: {
  signIn?: { publicUrl: string; frontendUrl?: string } | null;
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
    { ...env, signIn } as Environment,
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

describe('where the storage has a file', () => {
  const storage_key = 'https://res.cloudinary.com/demo/image/upload/v1/abc.pdf';
  const storedAt = async (options: Parameters<typeof provider>[0], owner_id = FILE.ownerId) => {
    const query = vi.fn(async () => ({ rows: [{ owner_id, storage_key }], rowCount: 1 }));
    return await provider({ ...options, db: { query } as never }).storedAt(FILE.fileId);
  };

  it.each(['business_owner', 'accountant'])('is told to whoever reads the books: %s', async roleId => {
    expect(await storedAt({ roleId })).toBe(storage_key);
  });

  it('is told to nobody else', async () => {
    expect(await storedAt({ roleId: 'employee' })).toBeNull();
    expect(await storedAt({ userId: null })).toBeNull();
    expect(await storedAt({}, '0197f0a0-2222-7000-8000-000000000002')).toBeNull();
  });

  it('is nowhere for a file that the database does not show', async () => {
    const db = { query: async () => ({ rows: [], rowCount: 0 }) } as never;
    expect(await provider({ db }).storedAt(FILE.fileId)).toBeNull();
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

describe('adding a file to the list', () => {
  const ADDRESS = 'https://res.cloudinary.com/demo/image/upload/v1/abc.pdf';

  async function rowFor(file?: File | Blob) {
    const query = vi.fn(async (_text: string, _values: unknown[]) => ({
      rows: [{ id: FILE.fileId }],
      rowCount: 1,
    }));
    const id = await addFile({ ownerId: FILE.ownerId, address: ADDRESS, file }, { query });
    expect(id).toBe(FILE.fileId);
    const [ownerId, address, name, contentType, size, sha256] = query.mock.calls[0]![1];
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
