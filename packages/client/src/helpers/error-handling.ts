import { toast } from 'sonner';
import { t } from '../i18n/index.js';
import { serverText } from '../i18n/server-text.js';
import type { MutationResult } from './response-error.js';

export type NonCommonError<T, K extends keyof T | undefined = undefined> = K extends keyof T
  ? Omit<T, K> & {
      // `%other` is Relay's stand-in for a type the selection does not name.
      [K in keyof T]: Exclude<T[K], { __typename: 'CommonError' } | { __typename: '%other' }>;
    }
  : T;

export function handleCommonErrors<T extends object, K extends undefined | keyof T>(
  res: MutationResult<T>,
  baseMessage: string,
  notificationId: string,
  commonErrorPath?: K,
): NonCommonError<T, K> | void {
  try {
    if (res.error) {
      const { error } = res;

      if (error.graphQLErrors[0]?.extensions?.code) {
        const graphqlError = error.graphQLErrors[0];
        const { message, extensions } = graphqlError;
        const code = String(extensions?.code);
        console.error(`Error ${code} - ${baseMessage}: ${message}`);

        // TODO: handle specific known error codes

        throw new Error(message);
      }

      // A resolver's own GraphQLError often carries no code, but its message is the reason the
      // operation was rejected (the server masks unexpected errors, so no internals leak here).
      const graphqlMessage = error.graphQLErrors[0]?.message;
      console.error(error);
      throw new Error(
        graphqlMessage
          ? `${baseMessage}: ${graphqlMessage}`
          : t('{baseMessage}: Error occurred', { baseMessage }),
      );
    }

    if (!res.data) {
      throw new Error(t('{baseMessage}: No data', { baseMessage }));
    }

    // handle common error
    if (commonErrorPath && typeof res.data === 'object') {
      const data = res.data as T;
      if (commonErrorPath in data && typeof data[commonErrorPath] === 'object') {
        const content = data[commonErrorPath] as Record<string, unknown>;
        if ('__typename' in content && content.__typename === 'CommonError') {
          console.error(`${baseMessage}: ${content}`);
          throw new Error(serverText(content.message as string));
        }
      }
    }

    return res.data as NonCommonError<T, K>;
  } catch (e) {
    toast.error(t('Error'), {
      id: notificationId,
      description: (e as Error).message,
      duration: 100_000,
      closeButton: true,
    });
    return void 0;
  }
}
