import { t } from '../i18n/index.js';

/** What a program or an AI assistant that works for a person may do in their books. */
export const ACCESS_LABELS: Record<'READ' | 'READ_WRITE', string> = {
  READ: t('Only read'),
  READ_WRITE: t('Read and make changes'),
};
