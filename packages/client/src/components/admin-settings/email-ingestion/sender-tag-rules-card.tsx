import { useState, type FormEvent, type ReactElement } from 'react';
import { Trash2 } from 'lucide-react';
import { graphql } from 'react-relay';
import { ComboBox } from '@/components/common/index.js';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Input } from '@/components/ui/input.js';
import { Switch } from '@/components/ui/switch.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { useCreateEmailIngestionSenderTagRule } from '@/hooks/use-create-email-ingestion-sender-tag-rule.js';
import { useDeleteEmailIngestionSenderTagRule } from '@/hooks/use-delete-email-ingestion-sender-tag-rule.js';
import { useGetTags } from '@/hooks/use-get-tags.js';
import { useQueryErrorToast } from '@/hooks/use-query-error-toast.js';
import { useSetEmailIngestionSenderTagRuleActive } from '@/hooks/use-set-email-ingestion-sender-tag-rule-active.js';
import { prefetchSectionQuery, useSectionQuery } from '@/relay/section-query.js';
import { t } from '../../../i18n/index.js';
import type { SenderTagRulesCardQuery } from '../../../relay/__generated__/SenderTagRulesCardQuery.graphql.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';

const senderTagRulesCardQuery = graphql`
  query SenderTagRulesCardQuery($businessId: UUID) {
    emailIngestionSenderTagRules(businessId: $businessId) {
      id
      senderEmail
      isActive
      tag {
        id
        name
      }
    }
  }
`;

/**
 * Rules that tag every charge created from incoming mail by who sent it: the From address of the
 * email, i.e. whoever sent or forwarded it to the business's ingest address.
 */
/** Fetches the card's rules before it is shown (see `prefetchSectionQuery`). */
export function prefetchSenderTagRulesCard(businessId: string): Promise<void> | null {
  return prefetchSectionQuery<SenderTagRulesCardQuery>(senderTagRulesCardQuery, { businessId });
}

export function SenderTagRulesCard({ businessId }: { businessId: string }): ReactElement {
  const [{ data, fetching, error }, refetch] = useSectionQuery<SenderTagRulesCardQuery>(
    senderTagRulesCardQuery,
    { businessId },
    { quiet: true },
  );
  useQueryErrorToast(error, 'sender tag rules');
  const reload = () => refetch();

  const { selectableTags, fetching: fetchingTags } = useGetTags();
  const { createSenderTagRule, fetching: creating } = useCreateEmailIngestionSenderTagRule();
  const { setSenderTagRuleActive } = useSetEmailIngestionSenderTagRuleActive();
  const { deleteSenderTagRule } = useDeleteEmailIngestionSenderTagRule();

  const [senderEmail, setSenderEmail] = useState('');
  const [tagId, setTagId] = useState<string | null>(null);

  const rules = data?.emailIngestionSenderTagRules ?? [];

  const onAdd = async (event: FormEvent) => {
    event.preventDefault();
    if (!senderEmail.trim() || !tagId) {
      return;
    }
    const created = await createSenderTagRule({
      input: { senderEmail: senderEmail.trim(), tagId, businessId },
    });
    if (created) {
      setSenderEmail('');
      setTagId(null);
      reload();
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Email sender tags')}</CardTitle>
        <CardDescription>
          {t(
            "Tag the charge created from an incoming email by who sent it. A rule matches the email's From address (the person who sent or forwarded it to your ingest address), ignoring case and any +suffix. It applies to newly received mail only.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {fetching && !data ? (
          <div className="flex justify-center p-4">
            <AccounterBarSpinner />
          </div>
        ) : rules.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('No sender tag rules yet.')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Sender')}</TableHead>
                <TableHead>{t('Tag')}</TableHead>
                <TableHead>{t('Active')}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map(rule => (
                <TableRow key={rule.id}>
                  <TableCell className="font-mono text-sm">{rule.senderEmail}</TableCell>
                  <TableCell>{rule.tag.name}</TableCell>
                  <TableCell>
                    <Switch
                      checked={rule.isActive}
                      aria-label={t('Rule for {email} is active', { email: rule.senderEmail })}
                      onCheckedChange={async isActive => {
                        await setSenderTagRuleActive({ id: rule.id, isActive });
                        reload();
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t('Delete the rule tagging {email} with {tag}', {
                        email: rule.senderEmail,
                        tag: rule.tag.name,
                      })}
                      onClick={async () => {
                        await deleteSenderTagRule({ id: rule.id });
                        reload();
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <form className="flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={onAdd}>
          <Input
            type="email"
            placeholder="sender@example.com"
            aria-label={t('Sender email')}
            value={senderEmail}
            onChange={event => setSenderEmail(event.target.value)}
            className="sm:flex-1"
          />
          <div className="sm:w-56">
            <ComboBox
              data={selectableTags}
              value={tagId}
              onChange={setTagId}
              placeholder={t('Select a tag')}
              disabled={fetchingTags && selectableTags.length === 0}
            />
          </div>
          <Button type="submit" disabled={creating || !senderEmail.trim() || !tagId}>
            {t('Add rule')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
