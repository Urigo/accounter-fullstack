import type { GraphQLError } from 'graphql';
import { handleStreamOrSingleExecutionResult, maskError, type Plugin } from 'graphql-yoga';

type IncrementalPart = { errors?: readonly GraphQLError[] };

/**
 * Yoga masks only `result.errors`; errors in `@defer` / `@stream` payloads sit in
 * `incremental[].errors` and would reach the client raw.
 */
export function maskIncrementalErrorsPlugin(): Plugin {
  return {
    onExecute() {
      return {
        onExecuteDone(payload) {
          return handleStreamOrSingleExecutionResult(payload, ({ result, setResult }) => {
            const incremental = (result as { incremental?: IncrementalPart[] }).incremental;
            if (!incremental?.some(part => part.errors?.length)) {
              return;
            }
            setResult({
              ...result,
              incremental: incremental.map(part =>
                part.errors
                  ? {
                      ...part,
                      errors: part.errors.map(error => maskError(error, 'Unexpected error.')),
                    }
                  : part,
              ),
            } as typeof result);
          });
        },
      };
    },
  };
}
