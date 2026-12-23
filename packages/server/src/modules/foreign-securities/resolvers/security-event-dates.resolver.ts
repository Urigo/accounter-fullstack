import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { isInLockedPeriod } from '../../scraper-ingestion/providers/bank-value-date-restatements.provider.js';
import { securityExecutionEventDate } from '../helpers/security-event-date.helper.js';
import { SecurityEventDatesProvider } from '../providers/security-event-dates.provider.js';
import type { ForeignSecuritiesModule, SecurityEventDateProto } from '../types.js';

/**
 * The execution, after checking it is one of the active business's and that its event date may
 * change: not while the execution, by its trade date or its current event date, is in the locked
 * period, nor to a date in it. A locked charge cannot be regenerated, while the capital gain and the
 * revaluation of a later sale read the date live, so a change there would move a filed figure and
 * leave the securities account with a difference no entry explains.
 */
async function requireEditableExecution(
  injector: Injector,
  executionId: string,
  newEventDate?: TimelessDateString,
) {
  const provider = injector.get(SecurityEventDatesProvider);
  const [{ ownerId, ledgerLock }, execution] = await Promise.all([
    injector.get(AdminContextProvider).getVerifiedAdminContext(),
    provider.getExecutionDates(executionId),
  ]);
  if (!execution || execution.owner_id !== ownerId) {
    throw new GraphQLError(
      `Execution ID="${executionId}" is not a securities execution of this business`,
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
  }
  const current = await provider.getEventDate({ ...execution, id: executionId });
  if (isInLockedPeriod([execution.trade_date, current.date], ledgerLock)) {
    throw new GraphQLError(
      `The execution is dated ${execution.trade_date} with event date ${current.date}, in the locked period (up to ${ledgerLock}), so its event date can't be changed`,
      { extensions: { code: 'BAD_USER_INPUT' } },
    );
  }
  if (newEventDate && isInLockedPeriod([newEventDate], ledgerLock)) {
    throw new GraphQLError(
      `${newEventDate} is in the locked period (up to ${ledgerLock}); pick a later event date`,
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
      const execution = await requireEditableExecution(injector, executionId, eventDate);
      const override = await injector
        .get(SecurityEventDatesProvider)
        .setOverride({ executionId, eventDate, note: trimmed });
      return {
        ...securityExecutionEventDate(execution, override),
        executionId,
        tradeDate: execution.trade_date,
      };
    },
    clearSecurityExecutionEventDate: async (
      _,
      { executionId },
      { injector },
    ): Promise<SecurityEventDateProto> => {
      const execution = await requireEditableExecution(injector, executionId);
      await injector.get(SecurityEventDatesProvider).clearOverride(executionId);
      return {
        ...securityExecutionEventDate(execution),
        executionId,
        tradeDate: execution.trade_date,
      };
    },
  },
  SecurityExecution: {
    eventDate: async (execution, _, { injector }) => ({
      ...(await injector.get(SecurityEventDatesProvider).getEventDate(execution)),
      executionId: execution.id,
      tradeDate: execution.trade_date,
    }),
  },
  SecurityEventDate: {
    id: eventDate => eventDate.executionId,
    date: eventDate => eventDate.date,
    source: eventDate => eventDate.source,
    note: eventDate => eventDate.note ?? null,
    isLocked: async (eventDate, _, { injector }) => {
      const { ledgerLock } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      return isInLockedPeriod([eventDate.tradeDate, eventDate.date], ledgerLock);
    },
  },
};
