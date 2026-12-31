import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { buildVacationReserveSchedule } from '../helpers/vacation-reserve.helper.js';
import type { LedgerModule } from '../types.js';

export const vacationReserveResolvers: LedgerModule.Resolvers = {
  Query: {
    vacationReserveSchedule: (_, { year }, { injector }) =>
      buildVacationReserveSchedule(injector, year),
  },
  VacationReserveLine: {
    anchorKind: line => line.anchor?.kind ?? null,
    anchorMonth: line => line.anchor?.month ?? null,
    anchorDays: line => line.anchor?.days ?? null,
    employee: (line, _, { injector }) =>
      injector
        .get(BusinessesProvider)
        .getBusinessByIdLoader.load(line.employeeId)
        .then(business => business ?? null),
  },
};
