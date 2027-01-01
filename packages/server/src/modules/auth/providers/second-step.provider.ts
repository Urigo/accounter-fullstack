import { Inject, Injectable, Scope } from 'graphql-modules';
import type { PoolClient } from 'pg';
import { sql } from '@pgtyped/runtime';
import { isSecondStepRequired } from '../../../auth/config.js';
import { hashSecret, newRecoveryCode, readRecoveryCode } from '../../../auth/secrets.js';
import { SignInError } from '../../../auth/sign-in-error.js';
import { findTotpStep, newTotpSecret, toBase32, totpAddress } from '../../../auth/totp.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { DBProvider } from '../../app-providers/db.provider.js';
import {
  decryptCredential,
  encryptCredential,
} from '../../provider-credentials/helpers/encryption.js';
import type {
  ICountRecoveryCodesQuery,
  IDeleteAuthenticatorAppQuery,
  IDeleteRecoveryCodesQuery,
  IGetAuthenticatorAppQuery,
  IGetSecondStepsQuery,
  IInsertRecoveryCodesQuery,
  ISaveAuthenticatorAppQuery,
  IUseAuthenticatorCodeQuery,
  IUseRecoveryCodeQuery,
} from '../types.js';
import { AuthFlowsProvider } from './auth-flows.provider.js';
import { AuthRateLimitsProvider } from './auth-rate-limits.provider.js';

const SET_UP_TTL_SECONDS = 15 * 60;
const RECOVERY_CODES = 10;
/** Three of a million codes are right at any time, so guessing at this rate takes years. */
const CODES_PER_DAY = 30;

const getAuthenticatorApp = sql<IGetAuthenticatorAppQuery>`
  SELECT secret_encrypted, created_at, last_used_at
  FROM accounter_schema.user_authenticator_apps
  WHERE user_id = $userId!;
`;

const getSecondSteps = sql<IGetSecondStepsQuery>`
  SELECT
    EXISTS (
      SELECT FROM accounter_schema.user_authenticator_apps WHERE user_id = $userId!
    ) AS "app!",
    EXISTS (
      SELECT FROM accounter_schema.user_passkeys WHERE user_id = $userId!
    ) AS "passkey!";
`;

const saveAuthenticatorApp = sql<ISaveAuthenticatorAppQuery>`
  INSERT INTO accounter_schema.user_authenticator_apps (user_id, secret_encrypted, last_used_step)
  VALUES ($userId!, $secretEncrypted!, $step!)
  ON CONFLICT (user_id) DO UPDATE
  SET secret_encrypted = EXCLUDED.secret_encrypted,
      last_used_step = EXCLUDED.last_used_step,
      created_at = NOW(),
      last_used_at = NULL;
`;

// What makes a code work once: of two requests with the same one, the second finds its step used.
const useAuthenticatorCode = sql<IUseAuthenticatorCodeQuery>`
  UPDATE accounter_schema.user_authenticator_apps
  SET last_used_step = $step!, last_used_at = NOW()
  WHERE user_id = $userId!
    AND last_used_step < $step!
  RETURNING user_id;
`;

const deleteAuthenticatorApp = sql<IDeleteAuthenticatorAppQuery>`
  DELETE FROM accounter_schema.user_authenticator_apps
  WHERE user_id = $userId!
  RETURNING user_id;
`;

const insertRecoveryCodes = sql<IInsertRecoveryCodesQuery>`
  INSERT INTO accounter_schema.user_recovery_codes (user_id, code_hash)
  SELECT $userId!::uuid, code_hash
  FROM UNNEST($codeHashes!::text[]) AS code_hash;
`;

const useRecoveryCode = sql<IUseRecoveryCodeQuery>`
  UPDATE accounter_schema.user_recovery_codes
  SET used_at = NOW()
  WHERE user_id = $userId!
    AND code_hash = $codeHash!
    AND used_at IS NULL
  RETURNING user_id;
`;

const countRecoveryCodes = sql<ICountRecoveryCodesQuery>`
  SELECT COUNT(*)::int AS "count!"
  FROM accounter_schema.user_recovery_codes
  WHERE user_id = $userId!
    AND used_at IS NULL;
`;

const deleteRecoveryCodes = sql<IDeleteRecoveryCodesQuery>`
  DELETE FROM accounter_schema.user_recovery_codes
  WHERE user_id = $userId!;
`;

/** What a person showed after their login. */
export type SecondStep = 'AUTHENTICATOR_APP' | 'RECOVERY_CODE';

/** Which second steps an account has. */
export type SecondSteps = { app: boolean; passkey: boolean };

/**
 * The second step of signing in: a code from an authenticator app, or a recovery code when the app is
 * lost. An account that has an app asks for it after every login. A passkey needs no second step: it
 * takes the device and its owner. Where everybody needs a second step (`SECOND_STEP_REQUIRED_FROM`),
 * an account that has only a passkey asks for that after a login, or for a recovery code.
 *
 * On the raw pool: nothing here belongs to a business. The caller must have found out whose account
 * it is.
 */
@Injectable({
  scope: Scope.Singleton,
  global: true,
})
export class SecondStepProvider {
  constructor(
    @Inject(ENVIRONMENT) private env: Environment,
    private db: DBProvider,
    private flows: AuthFlowsProvider,
    private rateLimits: AuthRateLimitsProvider,
  ) {}

  /** From when on everybody needs a second step. Null when that is up to each person. */
  public get requiredFrom(): Date | null {
    return this.env.signIn?.secondStepRequiredFrom ?? null;
  }

  public get isRequired(): boolean {
    return isSecondStepRequired(this.env.signIn);
  }

  public async getSetUp(userId: string, client?: PoolClient): Promise<SecondSteps> {
    const [steps] = await getSecondSteps.run({ userId }, client ?? this.db.pool);
    return steps;
  }

  /** From when on the person cannot sign in with what they have. Null when nothing is missing. */
  public async getDueDate(userId: string): Promise<Date | null> {
    if (!this.requiredFrom) {
      return null;
    }
    const { app, passkey } = await this.getSetUp(userId);
    return app || passkey ? null : this.requiredFrom;
  }

  /** The person's app, or null when they have none. */
  public async getApp(
    userId: string,
    client?: PoolClient,
  ): Promise<{ addedAt: Date; lastUsedAt: Date | null } | null> {
    const [app] = await getAuthenticatorApp.run({ userId }, client ?? this.db.pool);
    return app ? { addedAt: app.created_at, lastUsedAt: app.last_used_at } : null;
  }

  public async countRecoveryCodes(userId: string): Promise<number> {
    const [{ count }] = await countRecoveryCodes.run({ userId }, this.db.pool);
    return count;
  }

  /** What an app needs to make codes. It counts once {@link addApp} was given one of them. */
  public async startApp(
    userId: string,
    account: string,
  ): Promise<{ token: string; secret: string; address: string }> {
    const secret = newTotpSecret();
    const token = await this.flows.start({
      kind: 'AUTHENTICATOR_APP',
      userId,
      data: { secretEncrypted: this.encrypt(secret) },
      ttlSeconds: SET_UP_TTL_SECONDS,
    });
    return { token, secret: toBase32(secret), address: totpAddress(secret, account) };
  }

  /**
   * Adds the app, in place of the one the person had, and makes new recovery codes. To be called in a
   * transaction that locked the account.
   */
  public async addApp(
    params: { userId: string; token: string; code: string },
    client: PoolClient,
  ): Promise<{ isReplacement: boolean; recoveryCodes: string[] }> {
    const { userId, token, code } = params;
    const flow = await this.flows.take('AUTHENTICATOR_APP', token, client);
    if (flow?.userId !== userId) {
      throw new SignInError('STEP_EXPIRED');
    }
    const { secretEncrypted } = flow.data;
    const step = findTotpStep(this.decrypt(secretEncrypted), code);
    if (step === null) {
      throw new SignInError('CODE_WRONG');
    }
    const isReplacement = !!(await this.getApp(userId, client));
    await saveAuthenticatorApp.run({ userId, secretEncrypted, step }, client);
    return { isReplacement, recoveryCodes: await this.createRecoveryCodes(userId, client) };
  }

  /** False when there was none. */
  public async removeApp(userId: string, client: PoolClient): Promise<boolean> {
    const removed = await deleteAuthenticatorApp.run({ userId }, client);
    await this.afterRemoval(userId, client);
    return removed.length > 0;
  }

  /**
   * To be called in the transaction that removed the app or a passkey, and that locked the account.
   * Refuses to leave the person without a second step where they need one. The recovery codes stay
   * only as long as there is something that they stand in for.
   */
  public async afterRemoval(userId: string, client: PoolClient): Promise<void> {
    const { app, passkey } = await this.getSetUp(userId, client);
    if (this.isRequired && !app && !passkey) {
      throw new SignInError('LAST_SECOND_STEP');
    }
    if (!this.asksForCodes({ app, passkey })) {
      await deleteRecoveryCodes.run({ userId }, client);
    }
  }

  /** For an account with a passkey alone, a login is enough where nobody needs a second step. */
  private asksForCodes({ app, passkey }: SecondSteps): boolean {
    return app || (passkey && !!this.requiredFrom);
  }

  /** Returns the codes, which cannot be read back later. The earlier ones stop working. */
  public async createRecoveryCodes(userId: string, client: PoolClient): Promise<string[]> {
    if (!this.asksForCodes(await this.getSetUp(userId, client))) {
      throw new SignInError('BAD_REQUEST');
    }
    const codes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
    await deleteRecoveryCodes.run({ userId }, client);
    await insertRecoveryCodes.run({ userId, codeHashes: codes.map(hashSecret) }, client);
    return codes;
  }

  /**
   * Counts a try, before it is known whether the code is right: many at once must not all get one in.
   * A recovery code is too long to guess and is not counted. So somebody who has the person's login
   * and uses up the tries does not lock them out.
   */
  public async countTry(userId: string, code: string): Promise<void> {
    if (readRecoveryCode(code)) {
      return;
    }
    const limit = {
      action: 'second-step',
      key: userId,
      limit: CODES_PER_DAY,
      windowSeconds: 24 * 60 * 60,
    };
    if (!(await this.rateLimits.allow([limit]))) {
      throw new SignInError('TOO_MANY_CODES', { userId });
    }
  }

  /** Uses up a code of the app or a recovery code. Call {@link countTry} first. */
  public async useCode(userId: string, code: string, client: PoolClient): Promise<SecondStep> {
    const recoveryCode = readRecoveryCode(code);
    const used = recoveryCode
      ? await useRecoveryCode.run({ userId, codeHash: hashSecret(recoveryCode) }, client)
      : await this.useAppCode(userId, code, client);
    if (!used.length) {
      throw new SignInError('CODE_WRONG', { userId });
    }
    return recoveryCode ? 'RECOVERY_CODE' : 'AUTHENTICATOR_APP';
  }

  private async useAppCode(userId: string, code: string, client: PoolClient) {
    const [app] = await getAuthenticatorApp.run({ userId }, client);
    if (!app) {
      return [];
    }
    let secret: Buffer;
    try {
      secret = this.decrypt(app.secret_encrypted);
    } catch (cause) {
      // `CREDENTIALS_ENCRYPTION_KEY` was changed. Their recovery codes go on working.
      throw new SignInError('APP_UNREADABLE', { cause, userId });
    }
    const step = findTotpStep(secret, code);
    return step === null ? [] : useAuthenticatorCode.run({ userId, step }, client);
  }

  private encrypt(secret: Buffer): string {
    return encryptCredential(secret.toString('base64'), this.env.credentialsEncryptionKey);
  }

  private decrypt(encrypted: string): Buffer {
    return Buffer.from(decryptCredential(encrypted, this.env.credentialsEncryptionKey), 'base64');
  }
}
