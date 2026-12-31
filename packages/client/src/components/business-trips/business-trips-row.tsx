import { useMemo, type ReactElement } from 'react';
import { useQuery } from 'urql';
import {
  BusinessTripsRowFieldsFragmentDoc,
  BusinessTripsRowValidationDocument,
  type BusinessTripsRowFieldsFragment,
} from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import { inOneLine } from '../../i18n/index.js';
import { formatDates } from '../employee-expenses/labels.js';
import { AccordionContent, AccordionItem, AccordionTrigger } from '../ui/accordion.js';
import { Indicator } from '../ui/indicator.js';
import { EditableBusinessTrip } from './editable-business-trip.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripsRowFields on BusinessTrip {
    id
    name
    accountantApproval
    destinationCity
    destination {
      id
      name
    }
    dates {
      start
      end
    }
    attendees {
      id
      name
    }
  }
`;

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query BusinessTripsRowValidation($id: UUID!) {
    businessTrip(id: $id) {
      id
      uncategorizedTransactions {
        transaction {
          ... on Transaction @defer {
            id
          }
        }
      }
      summary {
        ... on BusinessTripSummary @defer {
          errors
        }
      }
    }
  }
`;

/** Where the trip went, when, and who went, as far as it is known. */
function describeTrip({
  destination,
  destinationCity,
  dates,
  attendees,
}: BusinessTripsRowFieldsFragment): string {
  return inOneLine([
    [destinationCity, destination?.name].filter(Boolean).join(', '),
    formatDates(dates?.start ?? null, dates?.end ?? null),
    attendees.map(({ name }) => name).join(', '),
  ]);
}

type BusinessTripWrapperProps = {
  data: FragmentType<typeof BusinessTripsRowFieldsFragmentDoc>;
  isOpened: boolean;
  shouldValidate: boolean;
  onChange: () => void;
};

export const BusinessTripsRow = ({
  data: tripData,
  isOpened,
  shouldValidate,
  onChange,
}: BusinessTripWrapperProps): ReactElement => {
  const trip = getFragmentData(BusinessTripsRowFieldsFragmentDoc, tripData);
  const [{ data, fetching }] = useQuery({
    pause: !shouldValidate,
    query: BusinessTripsRowValidationDocument,
    variables: { id: trip.id },
  });
  const isError = useMemo(() => {
    if (!shouldValidate) return false;
    return (
      data?.businessTrip &&
      (data.businessTrip.uncategorizedTransactions?.length ||
        data?.businessTrip.summary?.errors?.length)
    );
  }, [data, shouldValidate]);

  const indicatorUp = isError || trip?.accountantApproval !== 'APPROVED';

  return (
    <AccordionItem value={trip.id}>
      <AccordionTrigger>
        <Indicator
          inline
          size={12}
          processing={fetching}
          disabled={!indicatorUp}
          color={isError ? 'red' : 'yellow'}
        >
          <span className="flex flex-wrap items-baseline gap-x-3 text-start">
            <bdi>{trip.name}</bdi>
            <span className="text-sm font-normal text-gray-500">{describeTrip(trip)}</span>
          </span>
        </Indicator>
      </AccordionTrigger>
      <AccordionContent>
        {isOpened && (
          <EditableBusinessTrip tripId={trip.id} isExtended key={trip.id} onChange={onChange} />
        )}
      </AccordionContent>
    </AccordionItem>
  );
};
