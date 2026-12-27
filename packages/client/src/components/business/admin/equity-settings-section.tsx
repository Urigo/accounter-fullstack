import { useContext, useMemo, useState, type ReactElement } from 'react';
import { Landmark, Save } from 'lucide-react';
import { graphql } from 'react-relay';
import { AccounterSpinner } from '@/components/ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.js';
import type { AdminContextInput } from '@/gql/schema-types.js';
import { getMembershipRole } from '@/helpers/memberships.js';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard.js';
import { useUpdateEquitySettings } from '@/hooks/use-update-equity-settings.js';
import { cn } from '@/lib/utils.js';
import { UserContext } from '@/providers/index.js';
import { t } from '../../../i18n/index.js';
import type { EquitySettingsSectionQuery } from '../../../relay/__generated__/EquitySettingsSectionQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { TaxCategorySelect } from '../../common/inputs/tax-category-select.js';

const equitySettingsSectionQuery = graphql`
  query EquitySettingsSectionQuery {
    adminContext {
      id
      retainedEarningsTaxCategory {
        id
        name
      }
    }
  }
`;

type AdminContextData = EquitySettingsSectionQuery['response']['adminContext'];

const SETTINGS = [
  {
    input: 'retainedEarningsTaxCategoryId',
    field: 'retainedEarningsTaxCategory',
    label: t('Retained earnings'),
    description: t(
      'A balance sheet tax category in equity, after share capital. Income and expense accounts open each year at zero, and the profit or loss of the earlier years opens on this account in the uniform format export',
    ),
  },
] as const satisfies ReadonlyArray<{
  input: keyof AdminContextInput;
  field: keyof AdminContextData;
  label: string;
  description?: string;
}>;

type SettingInput = (typeof SETTINGS)[number]['input'];

type Props = {
  /** The admin business whose page this is */
  adminBusinessId: string;
};

/**
 * The tenant's equity accounts that reports need to know by role: the retained earnings account.
 * Shown only on the admin page of the single business in the active scope, and only to the business
 * owner (the only role allowed to update the admin context).
 */
export function EquitySettingsSection({ adminBusinessId }: Props): ReactElement | null {
  const { userContext } = useContext(UserContext);
  const activeReadScope = userContext?.context.activeReadScope ?? [];
  const role = getMembershipRole(userContext?.context, adminBusinessId);

  if (
    activeReadScope.length !== 1 ||
    activeReadScope[0] !== adminBusinessId ||
    role !== 'business_owner'
  ) {
    return null;
  }

  return <EquitySettingsCard adminBusinessId={adminBusinessId} />;
}

function EquitySettingsCard({ adminBusinessId }: Props): ReactElement {
  const [{ data, fetching, error }, refetch] = useSectionQuery<EquitySettingsSectionQuery>(
    equitySettingsSectionQuery,
    {},
  );
  const context = data?.adminContext;
  const [edits, setEdits] = useState<Partial<Record<SettingInput, string>>>({});
  const { updateEquitySettings, fetching: saving } = useUpdateEquitySettings();

  // keep the current tax categories selectable (and labelled) even when no longer offered
  const knownTaxCategories = useMemo(
    () => SETTINGS.map(setting => context?.[setting.field]),
    [context],
  );

  const changed = Object.keys(edits).length > 0;
  useUnsavedChangesGuard(
    changed,
    t('You have unsaved changes in the equity settings. Discard them and leave?'),
  );

  const onSave = async () => {
    const result = await updateEquitySettings({
      context: { ownerId: adminBusinessId, ...edits },
    });
    if (result) {
      setEdits({});
      refetch();
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Landmark className="size-5" />
          {t('Equity')}
        </CardTitle>
        <CardDescription>
          {t('The equity accounts that reports need to know by their role.')}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {fetching && <AccounterSpinner className="size-12 self-center" />}
        {error && (
          <Alert variant="destructive">
            <AlertTitle>{t('Failed to load equity settings')}</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}
        {context &&
          SETTINGS.map(setting => {
            const value = edits[setting.input] ?? context[setting.field]?.id ?? null;
            return (
              <div
                key={setting.input}
                className="grid items-center gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
              >
                <div className="flex flex-col">
                  <span className="text-sm font-medium">{setting.label}</span>
                  {'description' in setting && (
                    <span className="text-xs text-muted-foreground">{setting.description}</span>
                  )}
                </div>
                <div
                  className={cn(
                    'rounded-md',
                    edits[setting.input] !== undefined && 'border-1 border-green-500',
                  )}
                >
                  <TaxCategorySelect
                    knownTaxCategories={knownTaxCategories}
                    value={value}
                    onChange={next => {
                      setEdits(current => {
                        const updated = { ...current };
                        if (!next || next === context[setting.field]?.id) {
                          delete updated[setting.input];
                        } else {
                          updated[setting.input] = next;
                        }
                        return updated;
                      });
                    }}
                    placeholder={t('Not set')}
                    disabled={saving}
                  />
                </div>
              </div>
            );
          })}
      </CardContent>
      {context && (
        <CardFooter className="flex justify-end gap-2 border-t pt-6">
          <Button
            type="button"
            variant="outline"
            disabled={saving || !changed}
            onClick={() => setEdits({})}
          >
            {t('Discard')}
          </Button>
          <Button type="button" disabled={saving || !changed} onClick={onSave}>
            <Save className="h-4 w-4" />
            {t('Save Changes')}
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}
