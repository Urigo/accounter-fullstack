import { useCallback, useState, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import { useMergeBusinesses } from '../../../hooks/use-merge-businesses.js';
import { t } from '../../../i18n/index.js';
import type { MergeBusinessesSelectionFormQuery } from '../../../relay/__generated__/MergeBusinessesSelectionFormQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { Button } from '../../ui/button.js';
import { Checkbox } from '../../ui/checkbox.js';
import { AccounterLoader } from '../index.js';

const mergeBusinessesSelectionFormQuery = graphql`
  query MergeBusinessesSelectionFormQuery($businessIds: [UUID!]!) {
    businesses(ids: $businessIds) {
      id
      name
    }
  }
`;

interface Props {
  businessIds: string[];
  onDone: () => void;
  resetMerge: () => void;
}

export function MergeBusinessesSelectionForm({
  businessIds,
  onDone,
  resetMerge,
}: Props): ReactElement {
  const { mergeBusinesses, fetching: merging } = useMergeBusinesses();
  const distinctBusinessIDs = Array.from(new Set(businessIds));
  const { data, fetching } = useFormQuery<MergeBusinessesSelectionFormQuery>(
    mergeBusinessesSelectionFormQuery,
    { businessIds: distinctBusinessIDs },
  );

  const [mainBusiness, setMainBusiness] = useState<
    MergeBusinessesSelectionFormQuery['response']['businesses'][number] | undefined
  >(data?.businesses[0]);

  const errorMessage =
    (data?.businesses.length !== distinctBusinessIDs.length &&
      t('Some businesses were not Found')) ||
    undefined;

  const businesses = data?.businesses || [];

  const onMergeBusinesses = useCallback(async () => {
    if (!mainBusiness) {
      toast.error(t('Error'), {
        description: t('No main business selected'),
      });
      return;
    }
    if (distinctBusinessIDs.length < 2) {
      toast.error(t('Error'), {
        description: t('At least 2 businesses are required to execute a merge'),
      });
      return;
    }

    await mergeBusinesses({
      targetBusinessId: mainBusiness.id,
      businessIdsToMerge: distinctBusinessIDs.filter(id => id !== mainBusiness.id),
    });
    resetMerge();
    return onDone();
  }, [mainBusiness, distinctBusinessIDs, mergeBusinesses, onDone, resetMerge]);

  return (
    <>
      {fetching && (
        <div className="flex flex-col text-center w-full mb-1">
          <AccounterLoader />
        </div>
      )}
      {!fetching && errorMessage && (
        <div className="flex flex-col text-center w-full mb-1">
          <h3 className="sm:text-2xl text-xl font-medium title-font mb-6 text-gray-900">
            {errorMessage}
          </h3>
        </div>
      )}
      {!fetching && !errorMessage && (
        <>
          <table>
            <tr>
              <th>{t('Main')}</th>
              {businesses.map(business => (
                <td key={business.id}>
                  <div className="flex items-center justify-center mx-2 px-2 py-2 border-2 border-b-0 rounded-t-xl">
                    {/* Radix wants `onCheckedChange` on a controlled checkbox; `checked` with
                        only an onClick logs a "field without an onChange handler" warning.
                        These behave as a radio group, so any activation selects this row —
                        the same as the click handler did. */}
                    <Checkbox
                      className="size-6"
                      checked={business.id === mainBusiness?.id}
                      onCheckedChange={(): void => {
                        setMainBusiness(business);
                      }}
                    />
                  </div>
                </td>
              ))}
            </tr>
            <tr>
              <th>{t('Name')}</th>
              {businesses.map(business => (
                <td key={business.id}>{business.name}</td>
              ))}
            </tr>
          </table>
          <div className="flex justify-center gap-5 mt-5">
            <Button type="button" disabled={fetching || merging} onClick={onMergeBusinesses}>
              {t('Accept')}
            </Button>
            <Button type="button" variant="outline" onClick={onDone}>
              {t('Cancel')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={(): void => {
                resetMerge();
                onDone();
              }}
            >
              {t('Reset Merge')}
            </Button>
          </div>
        </>
      )}
    </>
  );
}
