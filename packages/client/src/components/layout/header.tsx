import type { JSX } from 'react';
import { Link } from 'react-router';
import { usePayrollRole } from '../../hooks/use-payroll-role.js';
import { t } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { ROUTES } from '../../router/routes.js';
import { AttentionBadge } from './attention-badge.js';
import { BusinessScopeSwitcher } from './business-scope-switcher.js';
import { CommandPalette } from './command-palette.js';
import { ContractReminders } from './contract-reminders.js';
import { EnvironmentBadge } from './environment-badge.js';
import { FollowUpsInbox } from './follow-ups-inbox.js';
import { LanguageToggle } from './language-toggle.js';
import { MobileSidebar } from './mobile-sidebar.js';
import { NextDeadline } from './next-deadline.js';
import { OpenIssuesBadge } from './open-issues-badge.js';
import { ReceiptsToIssueBadge } from './receipts-to-issue-badge.js';
import { SyncStatus } from './sync-status.js';
import { ThemeToggle } from './theme-toggle.js';
import { UserNav } from './user-nav.js';

/*
 * The page itself is named by the breadcrumb under the header, so the header's middle names the
 * books being shown instead: the business scope, which also changes it.
 *
 * From `lg` up it all fits. The name of the business gives way first: it is cut short. The rest are
 * icons and counts, with their words where there is room for them: the next deadline from `xl`, the
 * counts and the search from `2xl`, the last sync on a wider screen. `contracts.e2e.ts` holds that
 * nothing covers anything else.
 */
export function Header(): JSX.Element {
  const { isEmployee } = usePayrollRole();
  return (
    <div className="fixed start-0 end-0 top-0 z-20 border-b bg-hc-canvas/95 backdrop-blur-sm print:hidden">
      <nav className="flex h-14 items-center justify-between gap-4 px-4">
        <div className="hidden shrink-0 lg:block">
          <Link to={ROUTES.APP_HOME}>
            <img
              src="../../../icons/logo.svg"
              alt={t('Guild Logo')}
              className="w-[64px] h-[64px] dark:invert"
            />
          </Link>
        </div>
        <div className="hidden min-w-0 md:visible md:flex flex-row items-center justify-start gap-3">
          <img
            src="../../../icons/accounter-logo.svg"
            alt={t('nature')}
            className="w-[25px] h-[25px] shrink-0 object-cover dark:invert"
          />
          <h1 className="text-xl font-semibold">Accounter</h1>
          <span className="text-xl text-muted-foreground">|</span>
          <BusinessScopeSwitcher />
        </div>
        <div className={cn('block lg:hidden!')}>
          <MobileSidebar />
        </div>
        <div className="flex items-center gap-2 whitespace-nowrap max-lg:min-w-0">
          {/* Too wide for a phone, where they scroll: the user's menu must stay in sight, since
              signing out is in it. */}
          <div className="flex items-center gap-2 max-lg:min-w-0 max-lg:overflow-x-auto max-lg:py-1 max-lg:[scrollbar-width:none]">
            <EnvironmentBadge />
            {/* About the books, which an employee of the business does not see. */}
            {!isEmployee && (
              <>
                <CommandPalette />
                <NextDeadline />
                <SyncStatus />
                <AttentionBadge />
                <OpenIssuesBadge />
                <ReceiptsToIssueBadge />
                <ContractReminders />
                <FollowUpsInbox />
              </>
            )}
            <LanguageToggle />
            <ThemeToggle />
          </div>
          <UserNav />
        </div>
      </nav>
    </div>
  );
}
