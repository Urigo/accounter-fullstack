import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Scope } from 'graphql-modules';
import { exportJWK, generateKeyPair, type JWK } from 'jose';
import { sql } from '@pgtyped/runtime';
import { getLogger, serializeError } from '../../../observability/log.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import {
  decryptCredential,
  encryptCredential,
} from '../../provider-credentials/helpers/encryption.js';
import type {
  IInsertSigningKeyQuery,
  IListSigningKeysQuery,
  ILockSigningKeysQuery,
} from '../types.js';

const { log } = getLogger(import.meta.url);

// Two servers that start together must not each make a first key.
const lockSigningKeys = sql<ILockSigningKeysQuery>`
  SELECT PG_ADVISORY_XACT_LOCK(HASHTEXTEXTENDED('oauth-signing-keys', 0));
`;

const listSigningKeys = sql<IListSigningKeysQuery>`
  SELECT kid, private_key_encrypted
  FROM accounter_schema.oauth_signing_keys
  ORDER BY created_at DESC;
`;

const insertSigningKey = sql<IInsertSigningKeyQuery>`
  INSERT INTO accounter_schema.oauth_signing_keys (kid, private_key_encrypted)
  VALUES ($kid!, $privateKeyEncrypted!);
`;

/** The keys that sign the tokens MCP clients get. Kept encrypted, and made when there is none. */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class OAuthSigningKeysProvider {
  private keys: Promise<JWK[]> | null = null;

  constructor(
    private db: DBProvider,
    @Inject(ENVIRONMENT) private env: Environment,
  ) {}

  /**
   * The private keys, the newest first: that one signs, and what the others signed stays valid.
   * Read once, so a key that is added by hand takes effect when the server starts again.
   */
  public list(): Promise<JWK[]> {
    this.keys ??= this.load().catch(error => {
      this.keys = null;
      throw error;
    });
    return this.keys;
  }

  private load(): Promise<JWK[]> {
    return this.db.transaction(async client => {
      await lockSigningKeys.run(undefined, client);
      const rows = await listSigningKeys.run(undefined, client);
      const keys = rows.flatMap(({ kid, private_key_encrypted }) => {
        try {
          return [
            JSON.parse(
              decryptCredential(private_key_encrypted, this.env.credentialsEncryptionKey),
            ) as JWK,
          ];
        } catch (error) {
          // CREDENTIALS_ENCRYPTION_KEY is another one now. Clients get new tokens by themselves.
          log('error', 'oauth-signing-key-unreadable', { kid, error: serializeError(error) });
          return [];
        }
      });
      if (keys.length) {
        return keys;
      }

      const { privateKey } = await generateKeyPair('RS256', { extractable: true });
      const key = { ...(await exportJWK(privateKey)), kid: randomUUID(), alg: 'RS256', use: 'sig' };
      await insertSigningKey.run(
        {
          kid: key.kid,
          privateKeyEncrypted: encryptCredential(
            JSON.stringify(key),
            this.env.credentialsEncryptionKey,
          ),
        },
        client,
      );
      return [key];
    });
  }
}
