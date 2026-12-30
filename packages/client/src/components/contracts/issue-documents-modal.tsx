import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { format, subMonths } from 'date-fns';
import { X } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import {
  AccounterLoader,
  convertNewDocumentDraftFragmentIntoPreviewDocumentInput,
  type PreviewDocumentInput,
} from '@/components/common/index.js';
import { NewDocumentDraftFragmentDoc } from '@/gql/graphql.js';
import { getFragmentData } from '@/gql/index.js';
import type { TimelessDateString } from '@/helpers/dates.js';
import { getDocumentNameFromType } from '@/helpers/documents.js';
import { useIssueMonthlyDocuments } from '@/hooks/use-issue-monthly-documents.js';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../i18n/index.js';
import type { IssueDocumentsModalQuery } from '../../relay/__generated__/IssueDocumentsModalQuery.graphql.js';
import { useSectionQuery } from '../../relay/section-query.js';
import { asUrqlFragment } from '../../relay/shared-fragment-data.js';
import { ConfirmationModal } from '../common/index.js';
import { MonthPickerInput } from '../common/inputs/month-picker-input.js';
import { EditIssueDocumentModal } from '../screens/documents/issue-documents/edit-issue-document-modal.js';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';
import { Button } from '../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog.js';
import { Form } from '../ui/form.js';
import { Label } from '../ui/label.js';
import { Spinner } from '../ui/spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.js';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip.js';

const issueDocumentsModalQuery = graphql`
  query IssueDocumentsModalQuery($issueMonth: TimelessDate!, $contractIds: [UUID!]!) {
    periodicalDocumentDraftsByContracts(issueMonth: $issueMonth, contractIds: $contractIds) {
      ...sharedFragments_NewDocumentDraft @relay(mask: false)
    }
  }
`;

type Props = {
  contractIds: readonly string[];
  onClose: () => void;
};

/** Drafts a month's document of each contract, to review and issue. Mounted is open. */
export const IssueDocumentsModal = ({ contractIds, onClose }: Props): ReactElement => {
  const [issueMonth, setIssueMonth] = useState<TimelessDateString>(
    format(subMonths(new Date(), 1), 'yyyy-MM-dd') as TimelessDateString,
  );
  const [documentDrafts, setDocumentDrafts] = useState<PreviewDocumentInput[]>([]);
  const { issueDocuments, fetching: issuing } = useIssueMonthlyDocuments();

  const [{ data, fetching, error }] = useSectionQuery<IssueDocumentsModalQuery>(
    issueDocumentsModalQuery,
    { issueMonth, contractIds },
  );
  useEffect(() => {
    if (data?.periodicalDocumentDraftsByContracts) {
      setDocumentDrafts(
        data.periodicalDocumentDraftsByContracts.map(draft =>
          convertNewDocumentDraftFragmentIntoPreviewDocumentInput(
            getFragmentData(NewDocumentDraftFragmentDoc, asUrqlFragment(draft)),
          ),
        ),
      );
    }
  }, [data, setDocumentDrafts]);

  const form = useForm<{ drafts: PreviewDocumentInput[] }>({
    values: {
      drafts: documentDrafts,
    },
  });

  const onSubmit = useCallback(
    async (data: { drafts: PreviewDocumentInput[] }) => {
      await issueDocuments({
        generateDocumentsInfo: data.drafts,
      });
      onClose();
    },
    [issueDocuments, onClose],
  );

  const { fields, remove, update } = useFieldArray({
    control: form.control,
    name: 'drafts',
  });

  const watchFieldArray = form.watch('drafts');

  const controlledFields = useMemo(() => {
    return fields.map((field, index) => {
      return {
        ...field,
        ...watchFieldArray[index],
        id: field.id,
      };
    });
  }, [fields, watchFieldArray]);

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent className="min-w-[90vw] w-full max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('Issue Documents for Contracts')}</DialogTitle>
          <DialogDescription>
            {t('Review and issue monthly documents for the selected contracts')}
          </DialogDescription>
        </DialogHeader>
        {fetching ? (
          <AccounterLoader />
        ) : error ? (
          <Alert variant="destructive">
            <AlertTitle>{t("Couldn't prepare the documents")}</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        ) : (
          <Form {...form}>
            {/* Issuing runs only from the confirmation dialog; a native submit (e.g. Enter in a
                field) must not bypass it. */}
            <form onSubmit={event => event.preventDefault()} className="min-w-5xl w-full">
              {/* date input for issueMonth */}
              <div className="flex gap-2 items-center mb-4">
                <Label>{t('Issue Month:')}</Label>
                <MonthPickerInput
                  value={new Date(issueMonth)}
                  onChange={date => {
                    if (!date) {
                      return;
                    }
                    const month = new Date(date.getFullYear(), date.getMonth(), 15);
                    setIssueMonth(format(month, 'yyyy-MM-dd') as TimelessDateString);
                  }}
                />
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('Name')}</TableHead>
                    <TableHead>{t('Document')}</TableHead>
                    <TableHead>{t('Amount')}</TableHead>
                    <TableHead>{t('Remark')}</TableHead>
                    <TableHead>{t('Recipients')}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {controlledFields.map(({ id, ...row }, index) => {
                    return (
                      <TableRow key={id}>
                        <TableCell>
                          <Link
                            to={
                              row.client?.id
                                ? ROUTES.BUSINESSES.DETAIL(row.client?.id)
                                : ROUTES.BUSINESSES.ALL
                            }
                            target="_blank"
                            rel="noreferrer"
                            onClick={event => event.stopPropagation()}
                            className="inline-flex items-center font-semibold"
                          >
                            {row.client?.name}
                          </Link>
                        </TableCell>
                        <TableCell>{getDocumentNameFromType(row.type)}</TableCell>
                        <TableCell>
                          {row.income?.[0]?.price} {row.income?.[0]?.currency}
                        </TableCell>
                        <TableCell>
                          <span className="text-sm text-gray-500 whitespace-normal max-w-50">
                            {row.remarks}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            {row.client?.emails?.map(email => (
                              <span key={email} className="text-sm text-gray-500">
                                {email}
                              </span>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-2">
                            <Tooltip>
                              <TooltipTrigger asChild type="button">
                                <Button
                                  className="size-7.5"
                                  variant="secondary"
                                  aria-label={t('Remove document')}
                                  onClick={() => remove(index)}
                                >
                                  <X size={16} />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p>{t('Remove document')}</p>
                              </TooltipContent>
                            </Tooltip>
                            <EditIssueDocumentModal
                              draft={row}
                              onApprove={document => {
                                form.setValue(`drafts.${index}`, document, {
                                  shouldDirty: true,
                                  shouldTouch: true,
                                  shouldValidate: true,
                                });
                                update(index, {
                                  ...document,
                                });
                              }}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <div className="flex justify-between items-center mt-4">
                <ConfirmationModal
                  onConfirm={form.handleSubmit(onSubmit)}
                  title={t('Are you sure you want to issue {count} documents?', {
                    count: controlledFields.length,
                  })}
                >
                  <Button disabled={issuing || controlledFields.length === 0}>
                    {issuing && <Spinner />}
                    {t('Issue')}
                  </Button>
                </ConfirmationModal>
              </div>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
};
