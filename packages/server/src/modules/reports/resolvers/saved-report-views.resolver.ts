import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { errorSimplifier } from '../../../shared/errors.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { SavedReportViewsProvider } from '../providers/saved-report-views.provider.js';
import type { ReportsModule } from '../types.js';

/** As the table's checks have them. */
const MAX_NAME_LENGTH = 60;
const MAX_SETTINGS_LENGTH = 20_000;

/** Whose views these are: the signed-in user's, in the request's business. An API key has none. */
async function viewsOwner(injector: Injector): Promise<{ ownerId: string; userId: string }> {
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const userId = await getActingUserId(injector);
  if (!userId) {
    throw new GraphQLError('Saved views need a signed-in user', {
      extensions: { code: 'FORBIDDEN' },
    });
  }
  return { ownerId, userId };
}

const badInput = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

export const savedReportViewsResolver: ReportsModule.Resolvers = {
  Query: {
    savedReportViews: async (_, { report }, { injector }) => {
      try {
        const owner = await viewsOwner(injector);
        return await injector.get(SavedReportViewsProvider).getViews({ ...owner, report });
      } catch (error) {
        throw errorSimplifier('Failed to read the saved views', error);
      }
    },
  },
  Mutation: {
    saveReportView: async (_, { input: { report, name, settings } }, { injector }) => {
      try {
        const trimmed = name.trim();
        if (!trimmed) {
          throw badInput('A saved view needs a name');
        }
        // Counted as Postgres counts them: an emoji is one character.
        if ([...trimmed].length > MAX_NAME_LENGTH) {
          throw badInput(`The name of a saved view can have up to ${MAX_NAME_LENGTH} characters`);
        }
        if (settings.length > MAX_SETTINGS_LENGTH) {
          throw badInput('These filters are too long to save as a view');
        }
        const owner = await viewsOwner(injector);
        return await injector
          .get(SavedReportViewsProvider)
          .saveView({ ...owner, report, name: trimmed, settings });
      } catch (error) {
        throw errorSimplifier('Failed to save the view', error);
      }
    },
    deleteReportView: async (_, { id }, { injector }) => {
      try {
        const owner = await viewsOwner(injector);
        const deleted = await injector.get(SavedReportViewsProvider).deleteView({ ...owner, id });
        if (!deleted) {
          throw new GraphQLError('This saved view was not found', {
            extensions: { code: 'NOT_FOUND' },
          });
        }
        return true;
      } catch (error) {
        throw errorSimplifier('Failed to delete the view', error);
      }
    },
  },
};
