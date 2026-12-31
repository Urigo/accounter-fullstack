import { useState, type ReactElement } from 'react';
import { differenceInDays, setHours } from 'date-fns';
import { Edit } from 'lucide-react';
import { ROUTES } from '@/router/routes.js';
import { BusinessTripReportHeaderFieldsFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../../gql/index.js';
import { BusinessTripKind } from '../../../../gql/schema-types.js';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { t } from '../../../../i18n/index.js';
import { Badge } from '../../../ui/badge.js';
import { Button } from '../../../ui/button.js';
import { CopyToClipboardButton, Tooltip } from '../../index.js';
import { AccountantApproval } from '../buttons/accountant-approval.js';
import { EditTripPanel } from '../buttons/edit-trip-panel.js';
import { BusinessTripToggleMenu } from './business-trip-toggle-menu.js';

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment BusinessTripReportHeaderFields on BusinessTrip {
    id
    name
    dates {
      start
      end
    }
    purpose
    kind
    destination {
      id
      code
      name
    }
    destinationCity
    stops {
      id
      country {
        id
        code
        name
      }
      city
      fromDate
      toDate
      businessDays
    }
    ...BusinessTripAccountantApprovalFields
  }
`;

interface Props {
  data: FragmentType<typeof BusinessTripReportHeaderFieldsFragmentDoc>;
  onChange: () => void;
  /** Whether the trip can be changed from here */
  canEdit?: boolean;
}

export const ReportHeader = ({ data, onChange, canEdit = false }: Props): ReactElement => {
  const businessTrip = getFragmentData(BusinessTripReportHeaderFieldsFragmentDoc, data);
  const [isEditing, setIsEditing] = useState(false);

  const { name, dates, purpose, destination, destinationCity, kind, stops } = businessTrip;

  // Mantine's 12-column `Grid`, with its own breakpoints preserved: `Grid.Col`'s xl/lg/md
  // props are min-width based on Mantine v6's scale (md 992, lg 1200, xl 1408), which does not
  // line up with Tailwind's md/lg/xl (768/1024/1280). Hence the arbitrary `min-[…]` variants —
  // the same call the `SimpleGrid` replacement made, so the migration does not also move the
  // layout. `Grid.Col` defaults to span 12, and `Grid`'s default gutter is 16px.
  return (
    <div className="grid grid-cols-12 gap-4">
      <div className="col-span-12 flex flex-row justify-between items-center">
        <div className="flex items-center gap-3 text-xl">
          {name}
          {kind === BusinessTripKind.Welfare && (
            <Badge variant="outline">{t('An event for the employees')}</Badge>
          )}
        </div>
        <div className="flex flex-row gap-2">
          {canEdit && (
            <Tooltip asChild content={t('Edit the trip')}>
              <Button
                variant="outline"
                size="icon"
                className="size-7.5"
                aria-label={t('Edit the trip')}
                onClick={() => setIsEditing(true)}
              >
                <Edit className="size-5" />
              </Button>
            </Tooltip>
          )}
          {isEditing && (
            <EditTripPanel
              trip={businessTrip}
              onClose={() => setIsEditing(false)}
              onSaved={onChange}
            />
          )}
          <AccountantApproval data={businessTrip} onChange={onChange} />
          <CopyToClipboardButton
            isLink
            content={`${window.location.origin}${ROUTES.BUSINESS_TRIPS.DETAIL(businessTrip.id)}`}
          />
          <BusinessTripToggleMenu businessTripId={businessTrip.id} />
        </div>
      </div>
      <div className="col-span-12 min-[992px]:col-span-6 min-[1200px]:col-span-3 min-[1408px]:col-span-2">
        {t('From Date:')}
        <div className="text-lg">
          {dates?.start ? formatTimelessDate(dates.start) : t('Missing')}
        </div>
      </div>
      <div className="col-span-12 min-[992px]:col-span-6 min-[1200px]:col-span-3 min-[1408px]:col-span-2">
        {t('To Date:')}
        <div className="text-lg">{dates?.end ? formatTimelessDate(dates.end) : t('Missing')}</div>
      </div>
      <div className="col-span-12 min-[992px]:col-span-6 min-[1200px]:col-span-3 min-[1408px]:col-span-2">
        {t('Destination:')}
        <div className="text-lg">
          {[destinationCity, destination?.name].filter(Boolean).join(', ')}
        </div>
        {stops.map(stop => (
          <div key={stop.id} className="text-hc-fg-2 text-sm">
            {[stop.city, stop.country.name].filter(Boolean).join(', ')}{' '}
            <bdi>{`${formatTimelessDate(stop.fromDate)} – ${formatTimelessDate(stop.toDate)}`}</bdi>
          </div>
        ))}
      </div>
      {/* `orderMd={6}` moved this column last from 992px up; every sibling keeps order 0. */}
      <div className="col-span-12 min-[992px]:order-6 min-[1200px]:col-span-6 min-[1408px]:col-span-4">
        {t('Description:')}
        <div className="text-lg">{purpose}</div>
      </div>
      <div className="col-span-12 min-[992px]:col-span-6 min-[1200px]:col-span-3 min-[1408px]:col-span-2">
        {t('Total Days:')}
        <div className="text-lg">{dates ? getDaysDiff(dates.start, dates.end) : t('Missing')}</div>
      </div>
    </div>
  );
};

function getDaysDiff(start: string, end: string): number {
  return differenceInDays(setHours(new Date(end), 22), setHours(new Date(start), 6)) + 1;
}
