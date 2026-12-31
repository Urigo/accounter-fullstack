import type {
  EmailClassificationKind,
  EmailIngestionLogEntryResolvers,
  IngestOutcome as GqlIngestOutcome,
  QueryResolvers,
} from '../../../__generated__/types.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { ChargesProvider } from '../../charges/providers/charges.provider.js';
import { BusinessesProvider } from '../../financial-entities/providers/businesses.provider.js';
import { IngestOutcome } from '../contracts.js';
import { EmailKind } from '../helpers/email-ingestion-classify.helper.js';
import { parseEmailTreatmentSummary } from '../helpers/email-ingestion-log.helper.js';
import { EmailIngestionLogProvider } from '../providers/email-ingestion-log.provider.js';

const OUTCOMES: Record<string, GqlIngestOutcome> = {
  [IngestOutcome.INSERTED]: 'INSERTED',
  [IngestOutcome.DUPLICATE]: 'DUPLICATE',
  [IngestOutcome.QUARANTINED]: 'QUARANTINED',
  [IngestOutcome.REJECTED]: 'REJECTED',
  [IngestOutcome.IGNORED]: 'IGNORED',
};

const CLASSIFICATIONS: ReadonlySet<string> = new Set(Object.values(EmailKind));

const emailIngestionLog: QueryResolvers['emailIngestionLog'] = async (
  _parent,
  { businessId, filter, limit, offset },
  { injector },
) => {
  // Throws when the business is outside the caller's read scope.
  const ownerIds = await injector.get(ScopeProvider).getReadScope([businessId]);
  return injector.get(EmailIngestionLogProvider).list({
    ownerIds,
    problemsOnly: filter?.problemsOnly,
    limit,
    offset,
  });
};

export const EmailIngestionLogEntry: EmailIngestionLogEntryResolvers = {
  id: row => row.id,
  ownerId: row => row.owner_id,
  correlationId: row => row.correlation_id,
  messageId: row => row.message_id,
  receivedAt: row => row.received_at,
  fromAddress: row => row.from_address,
  fromName: row => row.from_name,
  subject: row => row.subject,
  classification: row =>
    row.classification && CLASSIFICATIONS.has(row.classification)
      ? (row.classification as EmailClassificationKind)
      : null,
  business: (row, _args, { injector }) =>
    row.business_id
      ? injector
          .get(BusinessesProvider)
          .getBusinessByIdLoader.load(row.business_id)
          .then(business => business ?? null)
      : null,
  outcome: row => (row.outcome ? (OUTCOMES[row.outcome] ?? null) : null),
  reasonCode: row => row.reason_code,
  documentCount: row => row.document_count,
  chargeId: row => row.charge_id,
  charge: (row, _args, { injector }) =>
    row.charge_id
      ? injector
          .get(ChargesProvider)
          .getChargeByIdLoader.load(row.charge_id)
          .then(charge => charge ?? null)
      : null,
  treatment: row => parseEmailTreatmentSummary(row.treatment),
};

export const emailIngestionLogResolver = {
  Query: {
    emailIngestionLog,
  },
  EmailIngestionLogEntry,
};
