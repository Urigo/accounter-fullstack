import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { CheckIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';
import { useQuery } from 'urql';
import {
  TransferBeneficiariesForScreenDocument,
  type TransferBeneficiariesForScreenQuery,
} from '../../../../gql/graphql.js';
import { useGetBusinesses } from '../../../../hooks/use-get-businesses.js';
import { useSetTransferBeneficiaryBusiness } from '../../../../hooks/use-set-transfer-beneficiary-business.js';
import { t } from '../../../../i18n/index.js';
import { FinancialEntityLink, SelectWithSearch, Tooltip } from '../../../common/index.js';
import { PageLayout } from '../../../layout/page-layout.js';
import { AccounterBarSpinner } from '../../../ui/accounter-spinner.js';
import { Button } from '../../../ui/button.js';
import { Label } from '../../../ui/label.js';
import { Switch } from '../../../ui/switch.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query TransferBeneficiariesForScreen {
    bankTransferBeneficiaries {
      id
      name
      account
      bankName
      country
      lastTransferDate
      business {
        id
        name
        __typename
      }
    }
  }
`;

type Beneficiary = TransferBeneficiariesForScreenQuery['bankTransferBeneficiaries'][number];

type BusinessCellProps = {
  beneficiary: Beneficiary;
  options: Array<{ value: string; label: string }>;
  loadingOptions: boolean;
  onSaved: () => void;
};

/** The business a beneficiary is: a link with a clear button, or a picker to set one. */
function BusinessCell({
  beneficiary,
  options,
  loadingOptions,
  onSaved,
}: BusinessCellProps): ReactElement {
  const { setTransferBeneficiaryBusiness, fetching } = useSetTransferBeneficiaryBusiness();
  const [selected, setSelected] = useState<string | null>(null);
  // Start the search from the bank's name for the payee: usually close to the business name
  const [search, setSearch] = useState<string | null>(beneficiary.name);

  const save = async (businessId: string | null) => {
    const updated = await setTransferBeneficiaryBusiness({ id: beneficiary.id, businessId });
    if (updated) {
      setSelected(null);
      onSaved();
    }
  };

  if (beneficiary.business) {
    return (
      <div className="flex items-center gap-2">
        <FinancialEntityLink entity={beneficiary.business} />
        <Tooltip content={t('Clear the business')}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Clear the business of {name}', { name: beneficiary.name })}
            disabled={fetching}
            onClick={() => save(null)}
          >
            <XIcon className="size-4" />
          </Button>
        </Tooltip>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <SelectWithSearch
        options={options}
        value={selected}
        onChange={setSelected}
        search={search}
        onSearchChange={setSearch}
        placeholder={t('Choose a business')}
        empty={<span className="p-2 text-sm text-muted-foreground">{t('No business found')}</span>}
      />
      <Tooltip content={t('Save')}>
        <Button
          variant="outline"
          size="icon"
          aria-label={t('Save the business of {name}', { name: beneficiary.name })}
          disabled={fetching || loadingOptions || !selected}
          onClick={() => selected && save(selected)}
        >
          <CheckIcon className="size-4" />
        </Button>
      </Tooltip>
    </div>
  );
}

/**
 * The saved beneficiaries of the business's foreign bank transfers, and the business each one is.
 * A transfer to a beneficiary whose business is set gets that business as its counterparty first,
 * so setting the missing ones here saves picking the counterparty of every later transfer.
 */
export const TransferBeneficiaries = (): ReactElement => {
  const [{ data, fetching, error }, refetch] = useQuery({
    query: TransferBeneficiariesForScreenDocument,
  });
  const { selectableBusinesses, fetching: businessesLoading } = useGetBusinesses();
  const [onlyWithoutBusiness, setOnlyWithoutBusiness] = useState(false);

  useEffect(() => {
    if (error) {
      console.error('Error fetching transfer beneficiaries', error);
      toast.error(t('Error'), { description: t('Error fetching transfer beneficiaries') });
    }
  }, [error]);

  const all = useMemo(() => data?.bankTransferBeneficiaries ?? [], [data]);
  const withoutBusinessCount = all.filter(beneficiary => !beneficiary.business).length;
  const rows = onlyWithoutBusiness ? all.filter(beneficiary => !beneficiary.business) : all;
  const onSaved = () => refetch({ requestPolicy: 'network-only' });

  return (
    <PageLayout
      title={t('Transfer Beneficiaries ({count})', { count: all.length })}
      description={t(
        'The payees your bank keeps on file for foreign transfers. Set the business each one is, and later transfers to it get that business as their counterparty.',
      )}
      headerActions={
        <div className="flex items-center gap-2">
          <Switch
            id="only-without-business"
            checked={onlyWithoutBusiness}
            onCheckedChange={setOnlyWithoutBusiness}
          />
          <Label htmlFor="only-without-business">
            {t('Without a business only ({count})', { count: withoutBusinessCount })}
          </Label>
        </div>
      }
    >
      {fetching && !data ? (
        <div className="flex flex-row justify-center">
          <AccounterBarSpinner />
        </div>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Beneficiary')}</TableHead>
                <TableHead>{t('Account')}</TableHead>
                <TableHead>{t('Bank')}</TableHead>
                <TableHead>{t('Country')}</TableHead>
                <TableHead>{t('Last transfer')}</TableHead>
                <TableHead>{t('Business')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center">
                    {all.length === 0
                      ? t('No saved beneficiaries yet. They come in with the bank scrape.')
                      : t('Every beneficiary has a business.')}
                  </TableCell>
                </TableRow>
              ) : (
                rows.map(beneficiary => (
                  <TableRow key={beneficiary.id}>
                    <TableCell className="font-medium">{beneficiary.name}</TableCell>
                    <TableCell className="font-mono text-xs">{beneficiary.account ?? ''}</TableCell>
                    <TableCell>{beneficiary.bankName ?? ''}</TableCell>
                    <TableCell>{beneficiary.country ?? ''}</TableCell>
                    <TableCell>{beneficiary.lastTransferDate ?? ''}</TableCell>
                    <TableCell>
                      <BusinessCell
                        beneficiary={beneficiary}
                        options={selectableBusinesses}
                        loadingOptions={businessesLoading}
                        onSaved={onSaved}
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </PageLayout>
  );
};
