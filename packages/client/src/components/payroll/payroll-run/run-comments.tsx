import { useState, type FormEvent, type ReactElement } from 'react';
import { MessageSquare } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { useCommentOnPayrollRun } from '../../../hooks/use-payroll-run-mutations.js';
import { numericDateLocale, t } from '../../../i18n/index.js';
import type { RunComments_run$key } from '../../../relay/__generated__/RunComments_run.graphql.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Textarea } from '../../ui/textarea.js';

const runFragment = graphql`
  fragment RunComments_run on PayrollRun {
    comments {
      id
      authorRole
      workerId
      text
      createdAt
    }
    payslips {
      worker {
        id
        name
      }
    }
  }
`;

type Props = {
  month: string;
  run: RunComments_run$key;
  onChange: () => void;
};

const ROLE_LABELS: Record<string, string> = {
  business_owner: t('Owner'),
  accountant: t('Accountant'),
};

const GENERAL = 'general';

/** The review conversation of a run, general or about one employee. */
export function RunComments({ month, run, onChange }: Props): ReactElement {
  const { comments, payslips } = useFragment(runFragment, run);
  const workers = payslips.map(payslip => payslip.worker);
  const [text, setText] = useState('');
  const [workerId, setWorkerId] = useState<string>(GENERAL);
  const { fetching, execute } = useCommentOnPayrollRun();
  const names = new Map(workers.map(worker => [worker.id, worker.name]));
  const sorted = [...comments].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!text.trim()) {
      return;
    }
    const saved = await execute({
      month,
      text: text.trim(),
      workerId: workerId === GENERAL ? null : workerId,
    });
    if (saved) {
      setText('');
      onChange();
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <MessageSquare className="size-4" />
          {t('Review comments ({count})', { count: comments.length })}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {sorted.length > 0 && (
          <ul className="flex flex-col gap-3">
            {sorted.map(comment => (
              <li
                key={comment.id}
                className="rounded-md border p-3 text-sm"
                data-testid="run-comment"
              >
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                  <span className="font-medium text-gray-800">
                    {ROLE_LABELS[comment.authorRole ?? ''] ?? comment.authorRole ?? t('Someone')}
                  </span>
                  <span>{new Date(comment.createdAt).toLocaleString(numericDateLocale)}</span>
                  {comment.workerId && (
                    <Badge variant="outline">{names.get(comment.workerId) ?? t('Employee')}</Badge>
                  )}
                </div>
                <p className="whitespace-pre-wrap">{comment.text}</p>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={onSubmit} className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Select value={workerId} onValueChange={setWorkerId}>
              <SelectTrigger className="w-64" aria-label={t('About')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={GENERAL}>{t('The whole month')}</SelectItem>
                {workers.map(worker => (
                  <SelectItem key={worker.id} value={worker.id}>
                    {worker.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Textarea
            aria-label={t('Comment')}
            placeholder={t('A question or a correction for this month')}
            value={text}
            onChange={event => setText(event.target.value)}
          />
          <Button type="submit" className="w-fit" disabled={fetching || !text.trim()}>
            {t('Add comment')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
