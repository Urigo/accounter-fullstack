import { toApiKeyError } from '../helpers/api-keys.helper.js';
import { ApiKeysProvider } from '../providers/api-keys.provider.js';
import type { AuthModule } from '../types.js';

export const apiKeysResolvers: AuthModule.Resolvers = {
  Query: {
    listApiKeys: async (_, __, { injector }) => {
      try {
        return await injector.get(ApiKeysProvider).listApiKeys();
      } catch (error) {
        throw toApiKeyError(error, 'list');
      }
    },
  },
  Mutation: {
    generateApiKey: async (_, { name, roleId, expiresInDays }, { injector }) => {
      try {
        return await injector.get(ApiKeysProvider).generateApiKey(name, roleId, expiresInDays);
      } catch (error) {
        throw toApiKeyError(error, 'generate');
      }
    },
    revokeApiKey: async (_, { id }, { injector }) => {
      try {
        return await injector.get(ApiKeysProvider).revokeApiKey(id);
      } catch (error) {
        throw toApiKeyError(error, 'revoke');
      }
    },
  },
};
