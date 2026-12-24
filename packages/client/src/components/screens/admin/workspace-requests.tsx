import { useState, type ReactElement } from 'react';
import { useDeclineWorkspaceRequest } from '@/hooks/use-decline-workspace-request.js';
import { t } from '../../../i18n/index.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Label } from '../../ui/label.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { Textarea } from '../../ui/textarea.js';

/** An open workspace request, as the super-admin dashboard reads it. */
export type AdminWorkspaceRequest = {
  readonly id: string;
  /** The verified address of the person who asked: an approval invites it. */
  readonly email: string;
  readonly companyName: string;
  readonly companyNumber: string;
  readonly banks: string;
  readonly accountant?: string | null;
  readonly note?: string | null;
  /** A `DateTime`, as an ISO string or a `Date`. */
  readonly createdAt: unknown;
};

function formatDate(value: unknown): string {
  const date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('en-GB');
}

/** The reason a requester reads may be this long (the server holds the same limit). */
const MAX_REASON_LENGTH = 1000;

type DeclineRequestDialogProps = {
  /** The request being declined; null keeps the dialog closed. */
  request: AdminWorkspaceRequest | null;
  onClose: () => void;
  /** Called once the request was declined. */
  onDeclined: () => void;
};

function DeclineRequestDialog({
  request,
  onClose,
  onDeclined,
}: DeclineRequestDialogProps): ReactElement {
  const { declineWorkspaceRequest, fetching } = useDeclineWorkspaceRequest();
  const [reason, setReason] = useState('');

  const close = (): void => {
    setReason('');
    onClose();
  };

  const decline = async (): Promise<void> => {
    if (!request) {
      return;
    }
    const declined = await declineWorkspaceRequest({
      id: request.id,
      reason: reason.trim() || null,
    });
    // On a failure the dialog stays as it is, reason included, for another try.
    if (declined) {
      setReason('');
      onDeclined();
    }
  };

  return (
    <Dialog open={!!request} onOpenChange={open => !open && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('Decline request')}</DialogTitle>
          <DialogDescription>
            {request
              ? t('{company}, requested by {email}. No tenant is created.', {
                  company: request.companyName,
                  email: request.email,
                })
              : null}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="decline-reason">{t('Reason (optional)')}</Label>
          <Textarea
            id="decline-reason"
            value={reason}
            maxLength={MAX_REASON_LENGTH}
            onChange={event => setReason(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t(
              'The requester reads it on their welcome screen, and can send a new request afterwards. Accounter sends them no email.',
            )}
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close} disabled={fetching}>
            {t('Cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => void decline()}
            disabled={fetching}
          >
            {fetching ? t('Declining…') : t('Decline request')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type WorkspaceRequestsListProps = {
  requests: readonly AdminWorkspaceRequest[];
  fetching: boolean;
  error?: { message: string };
  /** Opens the create-tenant form filled from the request. */
  onApprove: (request: AdminWorkspaceRequest) => void;
  /** Called after a request was declined, to read the list again. */
  onChanged: () => void;
};

/**
 * The open workspace requests: who asked, for which company, and the two answers. Approving opens
 * the create-tenant form filled from the request (the tenant's creation is the approval); declining
 * asks for a reason first.
 */
export function WorkspaceRequestsList({
  requests,
  fetching,
  error,
  onApprove,
  onChanged,
}: WorkspaceRequestsListProps): ReactElement {
  const [declining, setDeclining] = useState<AdminWorkspaceRequest | null>(null);

  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t('Could not load requests')}</AlertTitle>
        <AlertDescription>{error.message}</AlertDescription>
      </Alert>
    );
  }

  if (fetching && requests.length === 0) {
    return (
      <div className="flex justify-center py-10">
        <AccounterBarSpinner />
      </div>
    );
  }

  return (
    <>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Company')}</TableHead>
              <TableHead>{t('Requested by')}</TableHead>
              <TableHead>{t('Banks and cards')}</TableHead>
              <TableHead>{t('Accountant and notes')}</TableHead>
              <TableHead>{t('Sent')}</TableHead>
              <TableHead className="text-end">{t('Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {requests.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                  {t('No open requests.')}
                </TableCell>
              </TableRow>
            ) : (
              requests.map(request => (
                <TableRow key={request.id} data-testid="workspace-request-row">
                  <TableCell>
                    <div className="font-medium">
                      <bdi>{request.companyName}</bdi>
                    </div>
                    <div className="font-mono text-xs text-muted-foreground" dir="ltr">
                      {request.companyNumber}
                    </div>
                  </TableCell>
                  <TableCell>{request.email}</TableCell>
                  <TableCell className="max-w-xs whitespace-pre-wrap break-words">
                    <bdi>{request.banks}</bdi>
                  </TableCell>
                  <TableCell className="max-w-xs whitespace-pre-wrap break-words">
                    {request.accountant || request.note ? (
                      <div className="flex flex-col gap-1">
                        {request.accountant ? <bdi>{request.accountant}</bdi> : null}
                        {request.note ? (
                          <bdi className="text-muted-foreground">{request.note}</bdi>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell>{formatDate(request.createdAt)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" onClick={() => onApprove(request)}>
                        {t('Approve')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDeclining(request)}
                      >
                        {t('Decline')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <DeclineRequestDialog
        request={declining}
        onClose={() => setDeclining(null)}
        onDeclined={() => {
          setDeclining(null);
          onChanged();
        }}
      />
    </>
  );
}
