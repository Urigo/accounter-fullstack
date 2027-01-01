import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { format } from 'date-fns';
import { CircleCheck, Download } from 'lucide-react';
import { downloadFile } from '../../../helpers/files.js';
import { ltr, numericDateLocale, t } from '../../../i18n/index.js';
import { BackupError, downloadBackup } from '../../../lib/backup-api.js';
import { UserContext } from '../../../providers/user-context.js';
import { PageLayout } from '../../layout/page-layout.js';
import { Alert, AlertDescription } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Spinner } from '../../ui/spinner.js';

/** Whoever the server makes a backup for (`packages/server/src/backup/backup-plugin.ts`). */
const ROLES: ReadonlySet<string> = new Set(['business_owner', 'accountant']);

/** What to tell about each reason that there is no backup. See `BackupError`. */
const ERROR_TEXT: Record<string, string> = {
  BROKEN_OFF: t('The download broke off before the end. Try again.'),
  BUSY: t('Another backup is being made. Try again in a minute.'),
  NOT_ALLOWED: t('Only an owner or an accountant of a business can download its backup.'),
  SIGNED_OUT: t('You are not signed in in this browser.'),
  UNREACHABLE: t('The server could not be reached. Check your connection and try again.'),
};
const UNAVAILABLE = t('The backup could not be made. Try again in a minute.');

type Progress =
  | { step: 'none' }
  | { step: 'receiving'; size: string }
  | { step: 'done'; size: string; fileName: string }
  | { step: 'failed'; text: string };

/** In tenths of a megabyte, so that the page is drawn again only when the number changes. */
function showSize(bytes: number): string {
  const megabytes = (bytes / 1_000_000).toLocaleString(numericDateLocale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return ltr(`${megabytes} MB`);
}

/** Downloads a copy of the books of a business. */
export function BackupScreen(): ReactElement {
  const { userContext } = useContext(UserContext);
  const { memberships = [], adminBusinessId } = userContext?.context ?? {};
  const businesses = memberships.filter(({ role }) => ROLES.has(role));
  const [chosenId, setChosenId] = useState<string | null>(null);
  const business =
    businesses.find(({ businessId }) => businessId === (chosenId ?? adminBusinessId)) ??
    businesses[0];

  const [progress, setProgress] = useState<Progress>({ step: 'none' });
  const download = useRef<AbortController | null>(null);
  useEffect(() => () => download.current?.abort(), []);
  const isReceiving = progress.step === 'receiving';
  const selectId = useId();

  const start = async ({ businessId, businessName }: (typeof businesses)[number]) => {
    const controller = new AbortController();
    download.current = controller;
    setProgress({ step: 'receiving', size: showSize(0) });
    try {
      const file = await downloadBackup(businessId, {
        signal: controller.signal,
        onProgress: bytes => {
          const size = showSize(bytes);
          setProgress(last =>
            last.step === 'receiving' && last.size !== size ? { step: 'receiving', size } : last,
          );
        },
      });
      const name = ['Accounter backup', businessName, format(new Date(), 'yyyy-MM-dd')];
      const fileName = `${name.filter(Boolean).join(' ')}.zip`;
      downloadFile(new File([file], fileName, { type: file.type }));
      setProgress({ step: 'done', size: showSize(file.size), fileName });
    } catch (error) {
      if (controller.signal.aborted) {
        setProgress({ step: 'none' });
        return;
      }
      console.error('Error downloading a backup', error);
      const code = error instanceof BackupError ? error.code : '';
      setProgress({ step: 'failed', text: ERROR_TEXT[code] ?? UNAVAILABLE });
    }
  };

  return (
    <PageLayout
      title={t('Backup')}
      description={t('The books of a business, in one file that you keep.')}
    >
      <div className="flex max-w-4xl flex-col gap-5">
        <Card>
          <CardHeader>
            <CardTitle>{t('Download a backup')}</CardTitle>
            <CardDescription>
              {t('The download begins at once. Each one is on record, with who made it and when.')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {business ? (
              <>
                {businesses.length > 1 ? (
                  <div className="max-w-sm space-y-2">
                    <Label htmlFor={selectId}>{t('Business')}</Label>
                    <Select
                      value={business.businessId}
                      onValueChange={id => {
                        setChosenId(id);
                        setProgress({ step: 'none' });
                      }}
                      disabled={isReceiving}
                    >
                      <SelectTrigger id={selectId} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {businesses.map(({ businessId, businessName }) => (
                          <SelectItem key={businessId} value={businessId}>
                            {businessName ?? businessId}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <p className="font-medium">
                    <bdi>{business.businessName ?? business.businessId}</bdi>
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <Button disabled={isReceiving} onClick={() => void start(business)}>
                    {isReceiving ? <Spinner /> : <Download className="size-4" />}
                    {t('Download backup')}
                  </Button>
                  {isReceiving ? (
                    <Button variant="outline" onClick={() => download.current?.abort()}>
                      {t('Cancel')}
                    </Button>
                  ) : null}
                </div>
                <div aria-live="polite">
                  <ProgressText progress={progress} />
                </div>
              </>
            ) : (
              <Alert>
                <AlertDescription>{ERROR_TEXT.NOT_ALLOWED}</AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('What is in it')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Points>
              {t(
                'The books, as tables that open in Excel: ledger, documents, transactions, customers and suppliers, salaries, tax settings and the rest.',
              )}
              {t('The files of salary payments.')}
              {t('A list of all the files, with a checksum of each.')}
              {t(
                'A README that explains the tables, also how to open them in Excel without losing digits.',
              )}
              {t(
                'Not in it: the files of invoices and receipts themselves. The documents table has the links to them.',
              )}
            </Points>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('When to make one, and where to keep it')}</CardTitle>
          </CardHeader>
          <CardContent>
            <Points>
              {t(
                'The Israeli bookkeeping rules ask for a backup in the first week of every quarter: January, April, July and October.',
              )}
              {t(
                'Keep it in Israel, at another place than the books, and tell your assessing officer in writing where that is.',
              )}
              {t(
                'It has salaries and identity numbers in it. Keep it where only those who need it can open it.',
              )}
            </Points>
          </CardContent>
        </Card>
      </div>
    </PageLayout>
  );
}

function ProgressText({ progress }: { progress: Progress }): ReactElement | null {
  switch (progress.step) {
    case 'none':
      return null;
    case 'receiving':
      return (
        <p className="text-sm text-muted-foreground">
          {t('{size} so far. Stay on this page until it is done.', { size: progress.size })}
        </p>
      );
    case 'done':
      return (
        <p className="flex items-start gap-2 text-sm">
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-green-700" />
          <span>
            {t('The backup is complete: {size}, in your downloads as', { size: progress.size })}{' '}
            <bdi className="font-medium wrap-anywhere">{progress.fileName}</bdi>
          </span>
        </p>
      );
    case 'failed':
      return (
        <Alert variant="destructive">
          <AlertDescription>{progress.text}</AlertDescription>
        </Alert>
      );
  }
}

function Points({ children }: { children: ReactNode[] }): ReactElement {
  return (
    <ul className="list-disc space-y-2 ps-5 text-sm">
      {children.map((point, index) => (
        <li key={index}>{point}</li>
      ))}
    </ul>
  );
}
