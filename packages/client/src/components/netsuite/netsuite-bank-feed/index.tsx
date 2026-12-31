import { useContext, useState, type ReactElement } from 'react';
import { subMonths } from 'date-fns';
import { FileDown } from 'lucide-react';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import { formatTimelessDateString, type TimelessDateString } from '../../../helpers/dates.js';
import { graphqlUrlFor } from '../../../helpers/graphql-url.js';
import { useDownloadBankStatement } from '../../../hooks/use-download-bank-statement.js';
import { numericDateLocale, t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-context.js';
import type { NetsuiteBankFeedQuery } from '../../../relay/__generated__/NetsuiteBankFeedQuery.graphql.js';
import { RelayProvider } from '../../../relay/relay-provider.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ROUTES } from '../../../router/routes.js';
import { CopyField } from '../../common/copy-field.js';
import { LoadErrorAlert } from '../../common/load-error-alert.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Spinner } from '../../ui/spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { NetSuitePage } from '../netsuite-page.js';

const netsuiteBankFeedQuery = graphql`
  query NetsuiteBankFeedQuery {
    netSuiteBankFeedAccounts {
      id
      accountMappingKey
      displayName
      accountType
      currency
      groupName
      lastUpdated
      reads {
        netSuiteAccountId
        lastReadAt
      }
    }
  }
`;

const SERVER_URL = graphqlUrlFor(import.meta.env.VITE_GRAPHQL_URL, import.meta.env.MODE);
const PLUGIN_GUIDE =
  'https://github.com/Urigo/accounter-fullstack/tree/main/packages/netsuite-bank-feed#readme';

function NetSuiteBankFeedScreen(): ReactElement {
  const [{ data, fetching, error }] = useSectionQuery<NetsuiteBankFeedQuery>(
    netsuiteBankFeedQuery,
    {},
    { quiet: true },
  );

  return (
    <NetSuitePage
      title={t('Bank feed')}
      description={t(
        'Bank and card lines go from Accounter to the Match Bank Data page of NetSuite, where a person matches them.',
      )}
    >
      <LoadErrorAlert error={error} title={t('Could not load the accounts')} />
      {fetching && !data && (
        <div className="flex justify-center">
          <AccounterBarSpinner />
        </div>
      )}
      {data && (
        <>
          <AccountsCard accounts={data.netSuiteBankFeedAccounts} />
          <EveryDayCard />
        </>
      )}
    </NetSuitePage>
  );
}

function AccountsCard({
  accounts,
}: {
  accounts: NetsuiteBankFeedQuery['response']['netSuiteBankFeedAccounts'];
}): ReactElement {
  const [fromDate, setFromDate] = useState<string>(() =>
    formatTimelessDateString(subMonths(new Date(), 1)),
  );
  const [toDate, setToDate] = useState<string>(() => formatTimelessDateString(new Date()));
  const { downloadingKey, downloadBankStatement } = useDownloadBankStatement();

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Upload a file')}</CardTitle>
        <CardDescription>
          {t(
            'For an account that the plug-in below does not read: download its lines, and upload the file in NetSuite under Transactions › Bank › Banking Import History › Upload File.',
          )}
        </CardDescription>
        <CardDescription>
          {t(
            'Upload every period only once. NetSuite leaves out a line it already has only when every word of it is the same, and Accounter may have learned since who paid.',
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="feed-from">{t('From')}</Label>
            <Input
              id="feed-from"
              type="date"
              className="w-40"
              value={fromDate}
              max={toDate}
              onChange={event => setFromDate(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="feed-to">{t('To')}</Label>
            <Input
              id="feed-to"
              type="date"
              className="w-40"
              value={toDate}
              min={fromDate}
              onChange={event => setToDate(event.target.value)}
            />
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Account')}</TableHead>
              <TableHead>{t('Bank or card issuer')}</TableHead>
              <TableHead>{t('Currency')}</TableHead>
              <TableHead>{t('Key in NetSuite')}</TableHead>
              <TableHead>{t('New lines last came')}</TableHead>
              <TableHead>{t('NetSuite last read them')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {accounts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-gray-500">
                  {t('No bank account or card has lines yet')}
                </TableCell>
              </TableRow>
            ) : (
              accounts.map(account => (
                <TableRow key={account.id}>
                  <TableCell className="font-medium">
                    <span dir="auto">{account.displayName}</span>
                    {account.accountType === 'CREDIT_CARD' && (
                      <p className="text-xs font-normal text-hc-fg-2">{t('Credit card')}</p>
                    )}
                  </TableCell>
                  <TableCell>{account.groupName}</TableCell>
                  <TableCell>
                    <bdi>{account.currency}</bdi>
                  </TableCell>
                  <TableCell>
                    <bdi className="font-mono text-xs">{account.accountMappingKey}</bdi>
                  </TableCell>
                  <TableCell>
                    <bdi>{new Date(account.lastUpdated).toLocaleDateString(numericDateLocale)}</bdi>
                  </TableCell>
                  <TableCell>
                    {account.reads.length === 0
                      ? t('Never')
                      : account.reads.map(({ netSuiteAccountId, lastReadAt }) => (
                          <p key={netSuiteAccountId}>
                            <bdi>
                              {new Date(lastReadAt).toLocaleString(numericDateLocale, {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })}
                            </bdi>{' '}
                            <bdi className="text-xs text-hc-fg-2">{netSuiteAccountId}</bdi>
                          </p>
                        ))}
                  </TableCell>
                  <TableCell className="text-end">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={downloadingKey !== null || !fromDate || !toDate}
                      onClick={() =>
                        void downloadBankStatement({
                          accountMappingKey: account.accountMappingKey,
                          fromDate: fromDate as TimelessDateString,
                          toDate: toDate as TimelessDateString,
                        })
                      }
                    >
                      {downloadingKey === account.accountMappingKey ? (
                        <Spinner />
                      ) : (
                        <FileDown className="size-4" />
                      )}
                      {t('Download CSV')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

/** How to have NetSuite read the lines by itself: a plug-in in NetSuite and a key for it. */
function EveryDayCard(): ReactElement {
  const { userContext } = useContext(UserContext);
  const businessId = userContext?.context.adminBusinessId;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Every day, by itself')}</CardTitle>
        <CardDescription>
          {t('A plug-in in NetSuite reads the new lines from here once a day.')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="list-decimal space-y-3 ps-5 text-sm">
          <li>
            <a
              href={PLUGIN_GUIDE}
              target="_blank"
              rel="noreferrer"
              className="text-blue-700 hover:underline"
            >
              {t('Install the plug-in in NetSuite, by its guide')}
            </a>
          </li>
          <li>
            {businessId && (
              <Link
                to={ROUTES.BUSINESSES.AUTH_MANAGEMENT(businessId)}
                className="text-blue-700 hover:underline"
              >
                {t('Make an API key with the role NetSuite Bank Feed')}
              </Link>
            )}
            <p className="text-hc-fg-2">
              {t('It can only read bank and card lines. Keep it in NetSuite as an API secret.')}
            </p>
          </li>
          <li className="space-y-2">
            <p>{t('Write the address of Accounter in the plug-in.')}</p>
            <div className="max-w-md">
              <CopyField value={SERVER_URL} label={t('Address of Accounter')} />
            </div>
          </li>
          <li>{t('In NetSuite, link each account above to an account of the books.')}</li>
        </ol>
      </CardContent>
    </Card>
  );
}

/** Bank and card lines for NetSuite, for the owner and the bookkeeper. */
export function NetSuiteBankFeed(): ReactElement {
  return (
    <RelayProvider>
      <NetSuiteBankFeedScreen />
    </RelayProvider>
  );
}
