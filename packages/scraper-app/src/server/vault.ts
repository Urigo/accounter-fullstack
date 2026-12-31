import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto';
import { z, ZodError } from 'zod';

const ALGORITHM = 'aes-256-gcm';
const KEY_LEN = 32;
const SALT_LEN = 32;
const IV_LEN = 12;
const TAG_LEN = 16;

// Scrypt cost parameters stored in the blob header so decryption is independent
// of whatever the current code constant says (enables future param upgrades).
const SCRYPT_N = 65_536;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
// Node default maxmem is 32 MB; N=65536 r=8 requires ~64 MB. Compute with 2× headroom.
const SCRYPT_MAXMEM = 128 * SCRYPT_N * SCRYPT_R * 2;
// Blob header: N as uint32BE (4 bytes) + r as uint8 (1 byte) + p as uint8 (1 byte)
const HEADER_LEN = 6;

export const PoalimAccountSchema = z.object({
  id: z.string(),
  nickname: z.string().optional(),
  userCode: z.string(),
  password: z.string(),
  options: z
    .object({
      isBusinessAccount: z.boolean().optional(),
      fetchSecurities: z.boolean().optional(),
      fetchDepositsTaxEvents: z.boolean().optional(),
      /** @deprecated Moved into `accountRecords` when the vault opens (`legacy-account-filters.ts`). */
      acceptedAccountNumbers: z.array(z.string()).optional(),
      /** @deprecated Moved into `accountRecords` when the vault opens (`legacy-account-filters.ts`). */
      acceptedBranchNumbers: z.array(z.string()).optional(),
      /**
       * @deprecated Moved into `accountRecords` when the vault opens (`legacy-account-filters.ts`).
       * An entry no known account matches stays until Poalim lists that account.
       */
      ignoredAccountNumbers: z.array(z.string()).optional(),
      /**
       * @deprecated Moved into `accountRecords` when the vault opens (`legacy-account-filters.ts`).
       * An entry no known account matches stays until Poalim lists that account.
       */
      ignoredBranchNumbers: z.array(z.string()).optional(),
    })
    .optional(),
});

export const DiscountAccountSchema = z.object({
  id: z.string(),
  ID: z.string(),
  password: z.string(),
  code: z.string().optional(),
  nickname: z.string().optional(),
});

export const IsracardAmexAccountSchema = z.object({
  id: z.string(),
  nickname: z.string().optional(),
  ownerId: z.string(),
  password: z.string(),
  last6Digits: z.string(),
  options: z
    .object({
      /** @deprecated Moved into `accountRecords` when the vault opens (`legacy-account-filters.ts`). */
      acceptedCardNumbers: z.array(z.string()).optional(),
      /** @deprecated Moved into `accountRecords` when the vault opens (`legacy-account-filters.ts`). */
      ignoredCardNumbers: z.array(z.string()).optional(),
      /** @deprecated Ported from the CLI scraper that came before this app, and kept so saving a source keeps it; nothing reads it. */
      cardNumberMapping: z.record(z.string(), z.string()).optional(),
    })
    .optional(),
});

export const CalAccountSchema = z.object({
  id: z.string(),
  nickname: z.string().optional(),
  username: z.string(),
  password: z.string(),
  last4Digits: z.string(),
  options: z
    .object({
      /** @deprecated Moved into `accountRecords` when the vault opens (`legacy-account-filters.ts`). */
      acceptedCardNumbers: z.array(z.string()).optional(),
      /** @deprecated Moved into `accountRecords` when the vault opens (`legacy-account-filters.ts`). */
      ignoredCardNumbers: z.array(z.string()).optional(),
    })
    .optional(),
});

export const MaxAccountSchema = z.object({
  id: z.string(),
  nickname: z.string().optional(),
  username: z.string(),
  password: z.string(),
  options: z
    .object({
      /** @deprecated Moved into `accountRecords` when the vault opens (`legacy-account-filters.ts`). */
      acceptedCardNumbers: z.array(z.string()).optional(),
      /** @deprecated Moved into `accountRecords` when the vault opens (`legacy-account-filters.ts`). */
      ignoredCardNumbers: z.array(z.string()).optional(),
    })
    .optional(),
});

export const OtsarHahayalAccountSchema = z.object({
  id: z.string(),
  nickname: z.string().optional(),
  userCode: z.string(),
  password: z.string(),
});

export const LeumiAccountSchema = z.object({
  id: z.string(),
  nickname: z.string().optional(),
  username: z.string(),
  password: z.string(),
});

/**
 * Payoneer sign-in. The email and password are filled in for the person, who completes the
 * verification Payoneer asks for in the browser window the run opens.
 *
 * `profileDir`, when set, is a folder the run keeps its browser profile in, so Payoneer can
 * recognise the device next time instead of asking for every check again. Unlike the vault it
 * is not encrypted: it holds the Payoneer session's cookies. Saving a source stores it as an
 * absolute path outside this checkout (`checkProfileDir`); the schema itself accepts any string,
 * so a vault saved before that check still opens, and the run refuses such a folder instead.
 */
export const PayoneerAccountSchema = z.object({
  id: z.string(),
  nickname: z.string().optional(),
  username: z.string(),
  password: z.string(),
  profileDir: z.string().optional(),
});

export const SettingsSchema = z.object({
  showBrowser: z.boolean().default(false),
  // `fetchBankOfIsraelRates` was dropped when the server took over the BOI exchange-rates sync;
  // old vaults still holding it parse, since `z.object` strips unknown keys.
  // Different banks at the same time; one bank's sources still one after another (see runTasks).
  concurrentScraping: z.boolean().default(true),
  defaultDateRangeMonths: z.number().int().positive().default(3),
  // Run history is kept in memory for the session; writing it to `historyFilePath` is opt-in.
  // (Replaces the old `saveHistory` key, which defaulted to on — old vaults have it stripped.)
  persistHistory: z.boolean().default(false),
  historyFilePath: z.string().default('./history.json'),
  serverUrl: z.string().optional(),
  /** @deprecated The one key of a vault from before `businesses`: moved there when it opens. */
  apiKey: z.string().optional(),
  /**
   * The Accounter web app's address (e.g. `http://localhost:3001`), for links into it, such as
   * creating an account the server doesn't have. An empty string clears it.
   */
  accounterWebUrl: z
    .union([z.literal(''), z.url({ protocol: /^https?$/ })])
    .transform(value => value || undefined)
    .optional(),
});

export type Settings = Omit<z.infer<typeof SettingsSchema>, 'apiKey'>;

/**
 * A business in Accounter that accounts are uploaded to. An Accounter API key belongs to exactly
 * one business, so each has its own, and choosing an account's business is choosing its key.
 */
export const BusinessSchema = z.object({
  /** The vault's own id, which account records refer to. */
  id: z.string(),
  /** Accounter's name for it. Missing until Accounter was asked (see `businesses.ts`). */
  name: z.string().optional(),
  apiKey: z.string(),
  /** Its id in Accounter, learned from the key, so that a key of another business is noticed. */
  accounterId: z.string().optional(),
});

export type Business = z.infer<typeof BusinessSchema>;

export const AccountRecordSchema = z.object({
  id: z.string(),
  sourceId: z.string(),
  sourceType: z.enum([
    'poalim',
    'discount',
    'isracard',
    'amex',
    'cal',
    'max',
    'otsar-hahayal',
    'otsar-hahayal-credit-card',
    'leumi',
    'leumi-credit-card',
    'payoneer',
  ]),
  accountNumber: z.string(),
  branchNumber: z.string().optional(),
  status: z.enum(['accepted', 'ignored', 'pending']).default('pending'),
  /**
   * The vault business (`Business.id`) an accepted account is uploaded to. A run stops and asks
   * for an accepted account without one, so it never picks a business by itself.
   */
  businessId: z.string().optional(),
});

export type AccountRecord = z.infer<typeof AccountRecordSchema>;

export const VaultSchema = z.object({
  poalimAccounts: z.array(PoalimAccountSchema).default([]),
  discountAccounts: z.array(DiscountAccountSchema).default([]),
  isracardAccounts: z.array(IsracardAmexAccountSchema).default([]),
  amexAccounts: z.array(IsracardAmexAccountSchema).default([]),
  calAccounts: z.array(CalAccountSchema).default([]),
  maxAccounts: z.array(MaxAccountSchema).default([]),
  otsarHahayalAccounts: z.array(OtsarHahayalAccountSchema).default([]),
  leumiAccounts: z.array(LeumiAccountSchema).default([]),
  payoneerAccounts: z.array(PayoneerAccountSchema).default([]),
  businesses: z.array(BusinessSchema).default([]),
  accountRecords: z.array(AccountRecordSchema).default([]),
  settings: SettingsSchema.default({
    showBrowser: false,
    concurrentScraping: true,
    defaultDateRangeMonths: 3,
    persistHistory: false,
    historyFilePath: './history.json',
  }),
});

export type Vault = z.infer<typeof VaultSchema>;

function deriveKey(
  password: string,
  salt: Buffer,
  options: { N: number; r: number; p: number; maxmem: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LEN, options, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

export async function encryptVault(vault: Vault, password: string): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const key = await deriveKey(password, salt, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });

  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(vault), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const header = Buffer.alloc(HEADER_LEN);
  header.writeUInt32BE(SCRYPT_N, 0);
  header.writeUInt8(SCRYPT_R, 4);
  header.writeUInt8(SCRYPT_P, 5);

  // Layout: [N(4)] [r(1)] [p(1)] [salt(32)] [iv(12)] [authTag(16)] [ciphertext]
  return Buffer.concat([header, salt, iv, authTag, encrypted]).toString('base64');
}

export async function decryptVault(blob: string, password: string): Promise<Vault | null> {
  try {
    const buf = Buffer.from(blob, 'base64');
    const N = buf.readUInt32BE(0);
    const r = buf.readUInt8(4);
    const p = buf.readUInt8(5);

    const salt = buf.subarray(HEADER_LEN, HEADER_LEN + SALT_LEN);
    const iv = buf.subarray(HEADER_LEN + SALT_LEN, HEADER_LEN + SALT_LEN + IV_LEN);
    const authTag = buf.subarray(
      HEADER_LEN + SALT_LEN + IV_LEN,
      HEADER_LEN + SALT_LEN + IV_LEN + TAG_LEN,
    );
    const body = buf.subarray(HEADER_LEN + SALT_LEN + IV_LEN + TAG_LEN);

    const key = await deriveKey(password, salt, { N, r, p, maxmem: 128 * N * r * 2 });
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);

    const plaintext = Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
    return VaultSchema.parse(JSON.parse(plaintext));
  } catch (err) {
    if (err instanceof ZodError) {
      console.error('[vault] schema validation failed after decryption:', err.issues);
    }
    return null;
  }
}

export function defaultVault(): Vault {
  return VaultSchema.parse({ settings: {} });
}
