import { lazy, Suspense, useContext, useState, type JSX } from 'react';
import { CircleCheckBig, FileDown, KeyRound, Shield, User2Icon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth0 } from '@auth0/auth0-react';
import { t } from '../../i18n/index.js';
import { UserContext } from '../../providers/index.js';
import { ROUTES } from '../../router/routes.js';
import { LogoutButton } from '../common/buttons/logout-button.js';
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
  const { isAuthenticated, user } = useAuth0();
  const [openModal, setOpenModal] = useState<UserNavModal | null>(null);

  if (!isAuthenticated || !user) {
    return null;
  }

  const userName = user.name ?? user.email ?? userContext?.username ?? t('User');
  const userEmail = user.email ?? t('No email');
  const initials = userName
    .split(' ')
    .map(namePart => namePart[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const rawUser = user as Record<string, unknown>;
  const roleFromClaim = ((): string | null => {
    if (typeof rawUser['https://accounter.app/role'] === 'string') {
      return rawUser['https://accounter.app/role'];
    }
    if (typeof rawUser.role === 'string') {
      return rawUser.role;
    }
    if (
      Array.isArray(rawUser['https://accounter.app/roles']) &&
      rawUser['https://accounter.app/roles'].length > 0
    ) {
      return String(rawUser['https://accounter.app/roles'][0]);
    }
    if (Array.isArray(rawUser.roles) && rawUser.roles.length > 0) {
      return String(rawUser.roles[0]);
    }
    return null;
  })();

  const roleLabel = (roleFromClaim ?? (userContext?.context.adminBusinessId ? 'admin' : 'member'))
    .split(/[_-]/g)
    .map(part => part[0]?.toUpperCase() + part.slice(1))
    .join(' ');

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
          <Button variant="ghost" className="relative h-8 w-8 rounded-full">
            <Avatar className="h-8 w-8 items-center flex flex-row justify-center">
              <AvatarImage src={user.picture} alt={userName} />
              <AvatarFallback>{initials || <User2Icon size={20} />}</AvatarFallback>
            </Avatar>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56" align="end" forceMount>
          <DropdownMenuLabel className="font-normal">
            <div className="flex flex-col space-y-1">
              <p className="text-sm font-medium leading-none">{userName}</p>
              <p className="text-xs leading-none text-muted-foreground">{userEmail}</p>
              <p className="text-xs leading-none text-muted-foreground">
                {t('Role: {role}', { role: roleLabel })}
              </p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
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
                  <span className="hidden sm:inline">{t('Admin Configurations')}</span>
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to={ROUTES.BUSINESSES.AUTH_MANAGEMENT(userContext.context.adminBusinessId)}>
                  <KeyRound className="size-4" />
                  <span className="hidden sm:inline">{t('Access Management')}</span>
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
                  <span className="hidden sm:inline">{t('Manual Automations')}</span>
                </Link>
              </DropdownMenuItem>
            </Tooltip>
          )}
          <DropdownMenuItem>
            <LogoutButton />
          </DropdownMenuItem>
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
