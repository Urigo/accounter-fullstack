import type { ReactElement } from 'react';
import { MonitorSmartphone } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { useEndOtherSessions } from '../../../hooks/use-end-other-sessions.js';
import { useEndSession } from '../../../hooks/use-end-session.js';
import { t } from '../../../i18n/index.js';
import type { SessionsCard_account$key } from '../../../relay/__generated__/SessionsCard_account.graphql.js';
import { ConfirmationModal } from '../../common/modals/confirmation-modal.js';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '../../ui/accordion.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { AccountCard, AccountList, AccountRow, showDay, showTime } from './account-card.js';
import { browserName } from './browser-name.js';
import { SECOND_STEP_NAMES, SIGN_IN_METHOD_NAMES } from './sign-in-method-names.js';

const accountFragment = graphql`
  fragment SessionsCard_account on MyAccount {
    sessions {
      id
      browser
      system
      ipAddress
      signedInAt
      lastSeenAt
      isCurrent
    }
    recentSignIns {
      id
      method
      secondStep
      browser
      system
      ipAddress
      signedInAt
    }
  }
`;

/** Where the person is signed in now, and the last times somebody signed in as them. */
export function SessionsCard({ account }: { account: SessionsCard_account$key }): ReactElement {
  const { sessions, recentSignIns } = useFragment(accountFragment, account);
  const { endSession, fetching: ending } = useEndSession();
  const { endOtherSessions, fetching: endingOthers } = useEndOtherSessions();
  const isBusy = ending || endingOthers;

  return (
    <AccountCard
      title={t('Where you are signed in')}
      description={t('Sign out any browser you do not recognise, and remove the way it signed in.')}
      action={
        sessions.some(({ isCurrent }) => !isCurrent) ? (
          <ConfirmationModal
            title={t('Sign out everywhere else?')}
            description={t('You stay signed in only in this browser.')}
            labels={{ confirm: t('Sign out'), cancel: t('Cancel') }}
            onConfirm={() => void endOtherSessions()}
          >
            <Button variant="outline" size="sm" disabled={isBusy}>
              {t('Sign out everywhere else')}
            </Button>
          </ConfirmationModal>
        ) : null
      }
    >
      <AccountList>
        {sessions.map(session => (
          <AccountRow
            key={session.id}
            icon={<MonitorSmartphone />}
            title={browserName(session)}
            mark={session.isCurrent ? <Badge variant="secondary">{t('This browser')}</Badge> : null}
            facts={[
              t('Signed in {date}', { date: showDay(session.signedInAt) }),
              t('Last seen {date}', { date: showTime(session.lastSeenAt) }),
              showAddress(session.ipAddress),
            ]}
          >
            {session.isCurrent ? null : (
              <Button
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => void endSession(session.id)}
              >
                {t('Sign out')}
              </Button>
            )}
          </AccountRow>
        ))}
      </AccountList>
      {recentSignIns.length ? (
        <Accordion type="single" collapsible>
          <AccordionItem value="recent">
            <AccordionTrigger className="mx-0 my-0">{t('Recent sign-ins')}</AccordionTrigger>
            <AccordionContent className="pb-0">
              <AccountList>
                {recentSignIns.map(signIn => (
                  <AccountRow
                    key={signIn.id}
                    title={showTime(signIn.signedInAt)}
                    facts={[
                      browserName(signIn),
                      SIGN_IN_METHOD_NAMES[signIn.method],
                      signIn.secondStep ? SECOND_STEP_NAMES[signIn.secondStep] : null,
                      showAddress(signIn.ipAddress),
                    ]}
                  />
                ))}
              </AccountList>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      ) : null}
    </AccountCard>
  );
}

/** Left to right in Hebrew too, where the colons of an IPv6 address would change sides. */
const showAddress = (ip: string | null | undefined): ReactElement | null =>
  ip ? <bdi dir="ltr">{ip}</bdi> : null;
