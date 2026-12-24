import { lazy, Suspense, useContext, useState, type JSX, type ReactElement } from 'react';
import {
  CircleCheckBig,
  CircleUserRound,
  FileDown,
  KeyRound,
  LogOut,
  Shield,
  User2Icon,
} from 'lucide-react';
import { Link } from 'react-router';
import { roleLabel } from '../../helpers/role-labels.js';
import { useLogout } from '../../hooks/use-logout.js';
import { useSession } from '../../hooks/use-session.js';
import { useSessionViewer } from '../../hooks/use-viewer.js';
import { t } from '../../i18n/index.js';
import { authMode } from '../../lib/auth-mode.js';
import { UserContext } from '../../providers/index.js';
import { ROUTES } from '../../router/routes.js';
import { Tooltip } from '../common/tooltip.js';
import { canRunManualAutomations } from '../manual-automations/manual-automations-access.js';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar.js';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';

// Loaded when first opened: they bring the form and date-picker stack, which would otherwise be in
// the first bundle every screen loads.
const SyncDocumentsModal = lazy(() =>
  import('../common/modals/sync-green-invoice-documents-modal.js').then(m => ({
    default: m.SyncDocumentsModal,
  })),
);
const BalanceChargeModal = lazy(() =>
  import('../common/modals/balance-charge-modal.js').then(m => ({ default: m.BalanceChargeModal })),
);

type UserNavModal = 'balance-charge' | 'pull-documents';

export function UserNav(): JSX.Element | null {
  const { userContext } = useContext(UserContext);
  const { status, person } = useSession();
  const { viewer } = useSessionViewer();
  const [openModal, setOpenModal] = useState<UserNavModal | null>(null);

  if (status !== 'signed-in') {
    return null;
  }

  const userEmail = person?.email ?? viewer?.email;
  const userName = person?.name ?? userEmail ?? userContext?.username ?? t('User');
  const initials = userName
    .split(' ')
    .map(namePart => namePart[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const membership = userContext?.context.memberships.find(
    ({ businessId }) => businessId === userContext.context.adminBusinessId,
  );
  const role = roleLabel(person?.role ?? membership?.role ?? 'member');

  function showModal(modal: UserNavModal): void {
    setOpenModal(modal);
  }

  function closeModal(): void {
    setOpenModal(null);
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="relative h-8 w-8 rounded-full"
            aria-label={t('User menu')}
          >
            <Avatar className="h-8 w-8 items-center flex flex-row justify-center">
              <AvatarImage src={person?.picture} alt={userName} />
              <AvatarFallback>{initials || <User2Icon size={20} />}</AvatarFallback>
            </Avatar>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56" align="end" forceMount>
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col space-y-1">
              <p className="text-sm font-medium leading-none">{userName}</p>
              {/* Someone who signs in by email has no other name. */}
              {userEmail === userName ? null : (
                <p className="text-xs leading-none text-muted-foreground">
                  {userEmail ?? t('No email')}
                </p>
              )}
              <p className="text-xs leading-none text-muted-foreground">
                {t('Role: {role}', { role })}
              </p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {authMode === 'auth0' ? null : (
            <DropdownMenuItem asChild>
              <Link to={ROUTES.ACCOUNT}>
                <CircleUserRound className="size-4" />
                {t('Your account')}
              </Link>
            </DropdownMenuItem>
          )}
          {userContext?.context.adminBusinessId && (
            <>
              <DropdownMenuItem asChild>
                <Link
                  to={{
                    pathname: ROUTES.BUSINESSES.DETAIL(userContext.context.adminBusinessId),
                    search: '?tab=admin',
                  }}
                >
                  <Shield className="size-4" />
                  {t('Admin Configurations')}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to={ROUTES.BUSINESSES.AUTH_MANAGEMENT(userContext.context.adminBusinessId)}>
                  <KeyRound className="size-4" />
                  {t('Access Management')}
                </Link>
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem asChild>
            <Button variant="ghost" onClick={() => showModal('balance-charge')}>
              {t('Add Balance Charge')}
            </Button>
          </DropdownMenuItem>
          <DropdownMenuItem>
            <Tooltip content={t('Pull Green Invoice Documents')}>
              <Button
                variant="ghost"
                size="icon"
                className="size-7.5"
                onClick={() => showModal('pull-documents')}
              >
                <FileDown className="size-5" />
              </Button>
            </Tooltip>
          </DropdownMenuItem>
          {canRunManualAutomations(userContext?.context) && (
            <Tooltip
              content={t(
                'Run data fix-ups on demand: flag fees, merge charges, fill debit dates, pull Deel documents',
              )}
            >
              <DropdownMenuItem asChild>
                <Link to={ROUTES.CHARGES.MANUAL_AUTOMATIONS}>
                  <CircleCheckBig className="size-4" />
                  {t('Manual Automations')}
                </Link>
              </DropdownMenuItem>
            </Tooltip>
          )}
          {authMode === 'dev' ? null : <LogOutItem />}
        </DropdownMenuContent>
      </DropdownMenu>
      <Suspense fallback={null}>
        {openModal === 'pull-documents' && <SyncDocumentsModal close={closeModal} opened />}
        {openModal === 'balance-charge' && (
          <BalanceChargeModal
            open
            onOpenChange={open => (open ? setOpenModal('balance-charge') : closeModal())}
          />
        )}
      </Suspense>
    </>
  );
}

function LogOutItem(): ReactElement {
  const logOut = useLogout();
  return (
    <DropdownMenuItem onSelect={() => void logOut()}>
      <LogOut className="size-4" />
      {t('Log out')}
    </DropdownMenuItem>
  );
}
