import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { TaxForm } from '../../../__generated__/types.js';
import { errorSimplifier } from '../../../shared/errors.js';
import { todayTimelessDate } from '../../../shared/helpers/tenant-timezone.js';
import { endOfTimelessYear } from '../../../shared/helpers/timeless-date.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { AuditLogsProvider } from '../../common/providers/audit-logs.provider.js';
import { report1214TaxForm } from '../../report-1214/helpers/report-1214-tax-form.helper.js';
import {
  fileContentHash,
  getTaxFormSignatories,
} from '../../reports/helpers/tax-form-signature.helper.js';
import { cellsToStore } from '../helpers/tax-form-cells.helper.js';
import { taxFormDraftToGql, taxFormFinalToGql } from '../helpers/tax-form-to-gql.helper.js';
import { taxFormIsFinal, TaxFormsProvider } from '../providers/tax-forms.provider.js';
import type { TaxFormAdapter, TaxFormFileStamp, TaxFormKey, TaxFormsModule } from '../types.js';

const ADAPTERS: Record<TaxForm, TaxFormAdapter> = {
  FORM_1214: report1214TaxForm,
};

const badInput = (message: string) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

/** The form as it is computed now, with what tells whether its typed values changed since */
async function takeSnapshot(
  injector: Injector,
  adapter: TaxFormAdapter,
  key: TaxFormKey,
  reviewedFile?: TaxFormFileStamp,
) {
  const provider = injector.get(TaxFormsProvider);
  if (await provider.getFinal(key)) {
    throw taxFormIsFinal(key);
  }
  // before the form is computed: a value saved in between then shows
  const typedState = await adapter.typedState(injector, key.ownerId, key.year);
  const earlierFile = reviewedFile ?? (await provider.getDraft(key))?.file ?? null;
  const snapshot = await adapter.snapshot(injector, {
    ownerId: key.ownerId,
    year: key.year,
    earlierFile,
  });
  return { snapshot, typedState };
}

export const taxFormsResolvers: TaxFormsModule.Resolvers = {
  Mutation: {
    saveTaxFormDraft: async (_, { form, year, ownerId: requestedOwnerId }, { injector }) => {
      const adapter = ADAPTERS[form];
      try {
        const ownerId = await adapter.resolveOwner(injector, requestedOwnerId, 'write');
        adapter.assertYear(year);
        const key: TaxFormKey = { ownerId, form: adapter.form, year };
        const provider = injector.get(TaxFormsProvider);
        const { snapshot, typedState } = await takeSnapshot(injector, adapter, key);
        const savedBy = await getActingUserId(injector);
        const { savedAt } = await injector.get(TenantAwareDBClient).transaction(async client => {
          await provider.lockForChange(key, client);
          if ((await adapter.typedState(injector, ownerId, year, client)) !== typedState) {
            throw new GraphQLError(
              `The form ${adapter.form} of ${year} was changed by someone else meanwhile. Look at it again, then save`,
            );
          }
          return provider.saveDraft(
            {
              ...key,
              cells: cellsToStore(snapshot.cells),
              file: snapshot.final?.file.stamp ?? null,
              savedBy,
            },
            client,
          );
        });
        return taxFormDraftToGql(key, { savedAt });
      } catch (error) {
        throw errorSimplifier(`Failed to save the draft of form ${adapter.form} of ${year}`, error);
      }
    },
    finalizeTaxForm: async (
      _,
      { form, year, ownerId: requestedOwnerId, fileDate, fileHash, reason },
      { injector },
    ) => {
      const adapter = ADAPTERS[form];
      try {
        const ownerId = await adapter.resolveOwner(injector, requestedOwnerId, 'write');
        adapter.assertYear(year);
        const key: TaxFormKey = { ownerId, form: adapter.form, year };
        const provider = injector.get(TaxFormsProvider);
        if (fileDate > todayTimelessDate()) {
          throw badInput(`The file's day, ${fileDate}, has not come yet`);
        }
        const { snapshot, typedState } = await takeSnapshot(injector, adapter, key, {
          date: fileDate,
          hash: fileHash,
        });
        if (!snapshot.final) {
          throw new GraphQLError(
            `The form ${adapter.form} of ${year} has validation errors (${snapshot.errorCount}). Fix them, then finalize`,
            { extensions: { code: 'TAX_FORM_HAS_ERRORS' } },
          );
        }
        if (snapshot.incompleteCount > 0) {
          throw new GraphQLError(
            `The file of form ${adapter.form} of ${year} is incomplete: ${snapshot.incompleteCount} of the report's warnings name what was left out of it. Resolve them, then finalize`,
            { extensions: { code: 'TAX_FORM_INCOMPLETE' } },
          );
        }
        const { file, model: modelOf } = snapshot.final;
        const typedReason = reason?.trim() || null;
        const beforeYearEnd = todayTimelessDate() <= endOfTimelessYear(year);
        if (beforeYearEnd && !typedReason) {
          throw badInput(
            `The year ${year} has not ended. Finalize its form ${adapter.form} after it ends, or give a reason to finalize it now`,
          );
        }
        if (file.stamp.hash !== fileHash) {
          throw new GraphQLError(
            `The file of form ${adapter.form} of ${year} is no longer the one you reviewed: the form has changed. Look at it again, then finalize`,
            { extensions: { code: 'TAX_FORM_FILE_CHANGED' } },
          );
        }

        // a reason nobody needed is not kept: it would say that the year had not ended
        const keptReason = beforeYearEnd ? typedReason : null;
        const finalizedAt = new Date();
        const signatories = await getTaxFormSignatories(injector, ownerId, year);
        const [filledForm, model, finalizedBy] = await Promise.all([
          adapter.fillOfficialForm({ file, year, signatories, at: finalizedAt }),
          modelOf(),
          getActingUserId(injector),
        ]);
        await injector.get(TenantAwareDBClient).transaction(async client => {
          await provider.lockForChange(key, client);
          if ((await adapter.typedState(injector, ownerId, year, client)) !== typedState) {
            throw new GraphQLError(
              `The form ${adapter.form} of ${year} was changed by someone else meanwhile. Look at it again, then finalize`,
            );
          }
          const { id } = await provider.storeFinal(
            {
              ...key,
              model,
              file,
              filledForm,
              filledFormHash: fileContentHash(filledForm.pdf),
              signatories,
              finalizedAt,
              finalizedBy,
              reason: keptReason,
            },
            client,
          );
          await injector.get(AuditLogsProvider).log(
            {
              ownerId,
              userId: finalizedBy ?? undefined,
              action: 'TAX_FORM_FINALIZED',
              entity: 'TaxForm',
              entityId: `${ownerId}:${adapter.form}:${year}`,
              details: {
                form: adapter.form,
                year,
                finalId: id,
                fileHash,
                ...(beforeYearEnd ? { beforeYearEnd: true, reason: typedReason } : {}),
              },
            },
            client,
          );
        });
        return taxFormFinalToGql(key, { finalizedAt, reason: keptReason, fileHash });
      } catch (error) {
        throw errorSimplifier(`Failed to finalize form ${adapter.form} of ${year}`, error);
      }
    },
  },
};
