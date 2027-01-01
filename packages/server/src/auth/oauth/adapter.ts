import { errors, type Adapter, type AdapterPayload } from 'oidc-provider';
import type { OAuthRecordsProvider } from '../../modules/auth/providers/oauth-records.provider.js';

const DAY_SECONDS = 24 * 60 * 60;

/** How long an app that registered is remembered without anyone connecting it. */
const UNUSED_CLIENT_SECONDS = 30 * DAY_SECONDS;

/**
 * An app whose connection breaks while it renews its tokens never sees the new ones, and tries again
 * with the old refresh token. Within this time that is taken for what it is. Later, a used token
 * means that someone else has it, and the app is disconnected.
 */
const REFRESH_RETRY_MS = 30_000;

/** Lets `oidc-provider` keep its records of one kind, `model`, in the database. */
export function oauthAdapter(records: OAuthRecordsProvider, model: string): Adapter {
  // The library's own idea of who is signed in in a browser. Only our session says that: with two of
  // them, what a person allows could count for whoever connected an app there before.
  if (model === 'Session') {
    return {
      upsert: nothing,
      find: nothing,
      findByUid: nothing,
      findByUserCode: nothing,
      consume: nothing,
      destroy: nothing,
      revokeByGrantId: nothing,
    };
  }

  return {
    async upsert(id, payload, expiresIn) {
      const { jti: _secret, ...stored } = payload;
      await records.save(model, id, {
        payload: stored,
        grant: model === 'Grant' ? id : (payload.grantId ?? null),
        userId: payload.accountId ?? null,
        ttlSeconds: expiresIn ?? UNUSED_CLIENT_SECONDS,
      });
      if (model === 'Grant' && payload.clientId && expiresIn) {
        // Someone connected the app, so it stays known for as long as they stay connected.
        await records.keep('Client', payload.clientId, expiresIn + UNUSED_CLIENT_SECONDS);
      }
    },

    async find(id) {
      const record = await records.find(model, id);
      if (!record) {
        return undefined;
      }
      const payload = record.payload as AdapterPayload;
      if (model === 'Client') {
        return payload;
      }
      const usedAt = record.consumedAt?.getTime();
      const isRetry = model === 'RefreshToken' && usedAt && Date.now() - usedAt < REFRESH_RETRY_MS;
      return { ...payload, jti: id, ...(usedAt && !isRetry ? { consumed: true } : {}) };
    },

    async consume(id) {
      const isFirst = await records.consume(model, id);
      // The library checked before, but two requests with one code can pass that check together.
      if (!isFirst && model === 'AuthorizationCode') {
        throw new errors.InvalidGrant('authorization code already used');
      }
    },

    async destroy(id) {
      await (model === 'Grant' ? records.deleteGrant(id) : records.delete(model, id));
    },

    async revokeByGrantId(grantId) {
      await records.deleteGrant(grantId);
    },

    // For sessions, and for the device flow, which is off.
    findByUid: nothing,
    findByUserCode: nothing,
  };
}

async function nothing(): Promise<undefined> {
  return undefined;
}
