import type { ReactElement } from 'react';
import { AlertTriangle } from 'lucide-react';
import { requestErrorMessage } from '../../helpers/response-error.js';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert.js';

type Props = {
  error: Error | undefined;
  /** What could not be shown, as a sentence of its own, such as "Could not load the expenses" */
  title: string;
};

/** Why a section has nothing to show, in the words of the server. */
export function LoadErrorAlert({ error, title }: Props): ReactElement | null {
  if (!error) {
    return null;
  }
  return (
    <Alert variant="destructive">
      <AlertTriangle className="size-4" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{requestErrorMessage(error)}</AlertDescription>
    </Alert>
  );
}
