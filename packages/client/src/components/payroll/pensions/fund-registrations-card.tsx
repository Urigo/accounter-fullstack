import { useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { Pencil } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { useUpdateFundRegistration } from '../../../hooks/use-update-fund-registration.js';
import { t } from '../../../i18n/index.js';
import type {
  FundRegistrationsCard_funds$data,
  FundRegistrationsCard_funds$key,
} from '../../../relay/__generated__/FundRegistrationsCard_funds.graphql.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';

const fundsFragment = graphql`
  fragment FundRegistrationsCard_funds on Fund @relay(plural: true) {
    __typename
    id
    name
    authorityCode
    managingCompanyNumber
  }
`;

type Fund = FundRegistrationsCard_funds$data[number];

type Props = {
  funds: FundRegistrationsCard_funds$key;
  canEdit: boolean;
};

/**
 * The numbers the uniform pension file (Hebrew: ממשק אחיד) names each fund by. A fund without them
 * gets no file when the files of a month are generated.
 */
export function FundRegistrationsCard({ funds, canEdit }: Props): ReactElement {
  const data = useFragment(fundsFragment, funds);
  const sorted = useMemo(
    () =>
      data.toSorted(
        (a, b) => a.__typename.localeCompare(b.__typename) || a.name.localeCompare(b.name),
      ),
    [data],
  );
  const [editing, setEditing] = useState<Fund | null>(null);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('Fund numbers')}</CardTitle>
        <CardDescription>
          {t(
            'The monthly pension file names each fund by these numbers, and a fund without them gets no file. A payroll provider’s pension report lists them, and so do the fund’s own reports.',
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Fund')}</TableHead>
              <TableHead>{t('Kind')}</TableHead>
              <TableHead>{t('Approval number (מספר אישור)')}</TableHead>
              <TableHead>{t('Managing company number (ח.פ.)')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-gray-500">
                  {t('No funds yet')}
                </TableCell>
              </TableRow>
            ) : (
              sorted.map(fund => (
                <TableRow key={fund.id} data-testid="fund-registration">
                  <TableCell>{fund.name}</TableCell>
                  <TableCell>
                    {fund.__typename === 'TrainingFund' ? t('Training fund') : t('Pension')}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    <FundNumber value={fund.authorityCode} />
                  </TableCell>
                  <TableCell className="tabular-nums">
                    <FundNumber value={fund.managingCompanyNumber} />
                  </TableCell>
                  <TableCell>
                    {canEdit && (
                      <div className="flex justify-end">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t('Edit {name}', { name: fund.name })}
                          onClick={() => setEditing(fund)}
                        >
                          <Pencil className="size-4" />
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
      {editing && <FundRegistrationDialog fund={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function FundNumber({ value }: { value: string | null | undefined }): ReactElement {
  return value ? (
    <bdi dir="ltr">{value}</bdi>
  ) : (
    <span className="text-amber-700">{t('Missing')}</span>
  );
}

/** A number as the server keeps it: reports print it with spaces and dashes. */
const digits = (value: string): string => value.replaceAll(/[\s-]/g, '');

function FundRegistrationDialog({
  fund,
  onClose,
}: {
  fund: Fund;
  onClose: () => void;
}): ReactElement {
  const [authorityCode, setAuthorityCode] = useState(fund.authorityCode ?? '');
  const [companyNumber, setCompanyNumber] = useState(fund.managingCompanyNumber ?? '');
  const { fetching, execute } = useUpdateFundRegistration();
  const codeIsValid = /^\d{1,15}$/.test(digits(authorityCode));
  const companyIsValid = /^\d{9}$/.test(digits(companyNumber));

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!codeIsValid || !companyIsValid) {
      return;
    }
    const saved = await execute({
      fundId: fund.id,
      input: {
        authorityCode: digits(authorityCode),
        managingCompanyNumber: digits(companyNumber),
      },
    });
    if (saved) {
      onClose();
    }
  };

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('Numbers of {fund}', { fund: fund.name })}</DialogTitle>
          <DialogDescription>
            {t(
              'Enter them as the fund’s report or the payroll provider’s pension report has them.',
            )}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="fund-authority-code">{t('Approval number (מספר אישור)')}</Label>
            <Input
              id="fund-authority-code"
              inputMode="numeric"
              dir="ltr"
              value={authorityCode}
              onChange={event => setAuthorityCode(event.target.value)}
              aria-invalid={authorityCode !== '' && !codeIsValid ? true : undefined}
            />
            {authorityCode !== '' && !codeIsValid && (
              <span className="text-xs text-red-700">{t('up to 15 digits')}</span>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="fund-company-number">{t('Managing company number (ח.פ.)')}</Label>
            <Input
              id="fund-company-number"
              inputMode="numeric"
              dir="ltr"
              value={companyNumber}
              onChange={event => setCompanyNumber(event.target.value)}
              aria-invalid={companyNumber !== '' && !companyIsValid ? true : undefined}
            />
            {companyNumber !== '' && !companyIsValid && (
              <span className="text-xs text-red-700">{t('9 digits')}</span>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={fetching || !codeIsValid || !companyIsValid}>
              {t('Save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
