import { useContext, useEffect, type ReactElement } from 'react';
import { useParams } from 'react-router';
import { useQuery } from 'urql';
import { BusinessTripScreenDocument } from '../../gql/graphql.js';
import { useLastAnswer } from '../../hooks/use-last-answer.js';
import { t } from '../../i18n/index.js';
import { FiltersContext } from '../../providers/filters-context.js';
import { AccounterLoader, PrintToPdfButton } from '../common/index.js';
import { LoadErrorAlert } from '../common/load-error-alert.js';
import { PageLayout } from '../layout/page-layout.js';
import { EditableBusinessTrip } from './editable-business-trip.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query BusinessTripScreen($businessTripId: UUID!) {
    businessTrip(id: $businessTripId) {
      id
      name
      dates {
        start
      }
    }
  }
`;

type Props = {
  businessTripId?: string;
};

export const BusinessTrip = ({ businessTripId }: Props): ReactElement => {
  const { businessTripId: businessTripIdFromUrl } = useParams<{ businessTripId: string }>();
  const { setFiltersContext } = useContext(FiltersContext);
  const id = businessTripId ?? businessTripIdFromUrl ?? '';
  const [{ data, fetching, error }, readAgain] = useQuery({
    query: BusinessTripScreenDocument,
    variables: {
      businessTripId: id,
    },
  });

  useEffect(() => {
    setFiltersContext(
      <div className="flex flex-row gap-x-5">
        <PrintToPdfButton filename="business_trip_report" />
      </div>,
    );
  }, [data, fetching, setFiltersContext]);

  // a trip that is read again after a change stays on the screen, also when that fails
  const trip = useLastAnswer(data, error)?.businessTrip;
  if (trip?.id !== id) {
    if (fetching) {
      return <AccounterLoader />;
    }
    return (
      <PageLayout title={t('Business Trip')}>
        <LoadErrorAlert error={error} title={t('Could not load the trip')} />
        {!error && (
          <p className="text-muted-foreground">
            {t('There is no such trip. It may have been deleted, or belong to another business.')}
          </p>
        )}
      </PageLayout>
    );
  }
  return (
    <PageLayout
      title={t('Business Trip: {name}', { name: trip.name })}
      description={t('Manage business trip')}
    >
      <div>{id && <EditableBusinessTrip tripId={id} isExtended onChange={readAgain} />}</div>
    </PageLayout>
  );
};
