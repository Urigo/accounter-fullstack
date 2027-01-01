import { MyAccountProvider } from '../providers/my-account.provider.js';
import type { AuthModule } from '../types.js';

export const accountResolvers: AuthModule.Resolvers = {
  Query: {
    myAccount: (_, __, { injector }) => injector.get(MyAccountProvider).get(),
  },
  Mutation: {
    removeSignInMethod: async (_, { id }, { injector }) => {
      const provider = injector.get(MyAccountProvider);
      await provider.removeSignInMethod(id);
      return provider.get();
    },
    renamePasskey: async (_, { id, name }, { injector }) => {
      const provider = injector.get(MyAccountProvider);
      await provider.renamePasskey(id, name);
      return provider.get();
    },
    removeAuthenticatorApp: async (_, __, { injector }) => {
      const provider = injector.get(MyAccountProvider);
      await provider.removeAuthenticatorApp();
      return provider.get();
    },
    createRecoveryCodes: async (_, __, { injector }) => {
      const provider = injector.get(MyAccountProvider);
      // First, because nothing may fail after the codes were made: they cannot be read again.
      const account = await provider.get();
      return { codes: await provider.createRecoveryCodes(), account };
    },
    endSession: async (_, { id }, { injector }) => {
      const provider = injector.get(MyAccountProvider);
      await provider.endSession(id);
      return provider.get();
    },
    endOtherSessions: async (_, __, { injector }) => {
      const provider = injector.get(MyAccountProvider);
      await provider.endOtherSessions();
      return provider.get();
    },
    createAccessToken: async (_, { input }, { injector }) => {
      const provider = injector.get(MyAccountProvider);
      const token = await provider.createAccessToken(input);
      return { token, account: await provider.get() };
    },
    revokeAccessToken: async (_, { id }, { injector }) => {
      const provider = injector.get(MyAccountProvider);
      await provider.revokeAccessToken(id);
      return provider.get();
    },
    disconnectApp: async (_, { id }, { injector }) => {
      const provider = injector.get(MyAccountProvider);
      await provider.disconnectApp(id);
      return provider.get();
    },
  },
  MyAccount: {
    id: ({ userId }) => `account:${userId}`,
    signInMethods: (account, _, { injector }) =>
      injector.get(MyAccountProvider).listSignInMethods(account),
    secondStepRequiredFrom: (_, __, { injector }) =>
      injector.get(MyAccountProvider).secondStepRequiredFrom,
    authenticatorApp: (account, _, { injector }) =>
      injector.get(MyAccountProvider).getAuthenticatorApp(account),
    recoveryCodesLeft: (account, _, { injector }) =>
      injector.get(MyAccountProvider).countRecoveryCodes(account),
    sessions: (account, _, { injector }) => injector.get(MyAccountProvider).listSessions(account),
    recentSignIns: (account, _, { injector }) =>
      injector.get(MyAccountProvider).listRecentSignIns(account),
    accessTokens: (account, _, { injector }) =>
      injector.get(MyAccountProvider).listAccessTokens(account),
    connectedApps: (account, _, { injector }) =>
      injector.get(MyAccountProvider).listConnectedApps(account),
  },
};
