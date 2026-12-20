import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { securityExecutionEventDate } from '../helpers/security-event-date.helper.js';
import { SecurityEventDatesProvider } from '../providers/security-event-dates.provider.js';
import type { ForeignSecuritiesModule, SecurityEventDateProto } from '../types.js';

/** The execution, after checking it is one of the active business's */
async function requireOwnExecution(injector: Injector, executionId: string) {
  const [{ ownerId }, execution] = await Promise.all([
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
    injector.get(SecurityEventDatesProvider).getExecutionDates(executionId),
  ]);
  if (execution?.owner_id !== ownerId) {
    throw new GraphQLError(
      `Execution ID="${executionId}" is not a securities execution of this business`,
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
  }
  return execution;
}

export const securityEventDatesResolvers: ForeignSecuritiesModule.Resolvers = {
  Mutation: {
    setSecurityExecutionEventDate: async (
      _,
      { executionId, eventDate, note },
      { injector },
    ): Promise<SecurityEventDateProto> => {
      const trimmed = note.trim();
      if (!trimmed) {
        throw new GraphQLError('Say why the event date is corrected', {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      const execution = await requireOwnExecution(injector, executionId);
      const override = await injector
        .get(SecurityEventDatesProvider)
        .setOverride({ executionId, eventDate, note: trimmed });
      return { ...securityExecutionEventDate(execution, override), executionId };
    },
    clearSecurityExecutionEventDate: async (
      _,
      { executionId },
      { injector },
    ): Promise<SecurityEventDateProto> => {
      const execution = await requireOwnExecution(injector, executionId);
      await injector.get(SecurityEventDatesProvider).clearOverride(executionId);
      return { ...securityExecutionEventDate(execution), executionId };
    },
  },
  SecurityExecution: {
    eventDate: async (execution, _, { injector }) => ({
      ...(await injector.get(SecurityEventDatesProvider).getEventDate(execution)),
      executionId: execution.id,
    }),
  },
  SecurityEventDate: {
    id: eventDate => eventDate.executionId,
    date: eventDate => eventDate.date,
    source: eventDate => eventDate.source,
    note: eventDate => eventDate.note ?? null,
  },
};
