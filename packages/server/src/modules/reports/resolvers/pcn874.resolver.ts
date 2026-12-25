import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { Repeater } from 'graphql-yoga';
import { validatePcn874 } from '@accounter/pcn874-generator';
import type { ResolversTypes } from '../../../__generated__/types.js';
import {
  addMonthsToTimelessDate,
  endOfTimelessMonth,
  startOfTimelessMonth,
} from '../../../shared/helpers/index.js';
import { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { isReadOnlyAccess } from '../../auth/helpers/read-only-access.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { getPcn874String, isSamePcn874Content } from '../helpers/pcn.helper.js';
import { VatReportProvider } from '../providers/vat-report.provider.js';
import type { ReportsModule } from '../types.js';

/**
 * Keeps the first report of a month, which later ones are compared with. A report with no records
 * is not kept, and nothing is for a caller who may only read.
 */
async function storeFirstReport(
  injector: Injector,
  report: { businessId: string; monthDate: TimelessDateString; content: string },
): Promise<void> {
  if (report.content.split('\n').length <= 2) {
    return;
  }
  if (!validatePcn874(report.content)) {
    throw new GraphQLError('Invalid PCN874 content');
  }
  if (await isReadOnlyAccess(injector.get(AuthContextProvider))) {
    return;
  }
  await injector.get(VatReportProvider).insertReport(report);
}

export const pcn874Resolvers: ReportsModule.Resolvers = {
  Query: {
    pcnFile: async (_, { monthDate: rawMonthDate, financialEntityId }, { injector }) => {
      const { reportContent, monthDate, reportMonth, financialEntity } = await getPcn874String(
        injector,
        financialEntityId,
        rawMonthDate,
      );

      // if not exists, insert the report
      try {
        const existingContent = await injector
          .get(VatReportProvider)
          .getReportByBusinessIdAndMonthDateLoader.load([financialEntityId, monthDate]);
        if (!existingContent) {
          await storeFirstReport(injector, {
            businessId: financialEntityId,
            monthDate,
            content: reportContent,
          });
        }
      } catch (error) {
        console.error('Error inserting report:', error);
        // TODO: let user know about the error
      }

      const fileName = `pcn874_${financialEntity.vat_number}_${reportMonth}.txt`;

      return { reportContent, fileName };
    },
    pcnByDate: async (_, { businessId, fromMonthDate, toMonthDate }, { injector }, __) => {
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const financialEntityId = businessId || ownerId;
      const months: TimelessDateString[] = [];
      const lastDay = endOfTimelessMonth(toMonthDate);
      for (
        let currMonth = startOfTimelessMonth(fromMonthDate);
        currMonth <= lastDay;
        currMonth = addMonthsToTimelessDate(currMonth, 1)
      ) {
        months.push(currMonth);
      }

      return new Repeater<ResolversTypes['Pcn874Records']>(async (push, stop) => {
        await Promise.all(
          months.map(async monthDate => {
            try {
              const [savedReport, { reportContent: generatedReport, financialEntity }] =
                await Promise.all([
                  injector
                    .get(VatReportProvider)
                    .getReportByBusinessIdAndMonthDateLoader.load([financialEntityId, monthDate]),
                  getPcn874String(injector, financialEntityId, monthDate),
                ]);

              if (savedReport) {
                push({
                  id: `${monthDate}-${financialEntityId}`,
                  date: monthDate,
                  business: financialEntity,
                  content: generatedReport,
                  diffContent: isSamePcn874Content(savedReport, generatedReport)
                    ? undefined
                    : savedReport,
                });
              } else {
                await storeFirstReport(injector, {
                  businessId: financialEntityId,
                  monthDate,
                  content: generatedReport,
                });
                push({
                  id: `${monthDate}-${financialEntityId}`,
                  date: monthDate,
                  business: financialEntity,
                  content: generatedReport,
                });
              }
            } catch (error) {
              const message = `Error fetching report for month ${monthDate}`;
              console.error(message, error);
              throw new Error(message, { cause: error });
            }
          }),
        );
        stop();
      }) as unknown as Promise<readonly ResolversTypes['Pcn874Records'][]>;
    },
  },
  Mutation: {
    updatePcn874: async (_, { monthDate, businessId, content }, context, __) => {
      try {
        const normalizedMonthDate = startOfTimelessMonth(monthDate);
        if (!validatePcn874(content)) {
          throw new GraphQLError('Invalid PCN874 content');
        }
        await context.injector.get(VatReportProvider).updateReport({
          businessId,
          monthDate: normalizedMonthDate,
          content,
        });
        return true;
      } catch (error) {
        const message = `Error updating report for month ${monthDate}`;
        console.error(message, error);
        throw new GraphQLError(message);
      }
    },
  },
};
