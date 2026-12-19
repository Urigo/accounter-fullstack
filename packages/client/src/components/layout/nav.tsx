import { type JSX } from 'react';
import { ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { direction } from '../../i18n/index.js';
import { cn } from '../../lib/utils.js';
import { Button, buttonVariants } from '../ui/button.js';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';
import { ScrollArea } from '../ui/scroll-area.js';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip.js';
import type { SideLink } from './sidelinks.js';

/** Tooltips and menus open away from the sidebar, which sits at the inline start. */
const OUTER_SIDE = direction === 'rtl' ? 'left' : 'right';

interface NavProps extends React.HTMLAttributes<HTMLDivElement> {
  isCollapsed: boolean;
  links: SideLink[];
  /** Called after a link is followed. The mobile sheet closes itself with it; the desktop sidebar
   * passes nothing, so it stays as it is until its own toggle is clicked. */
  closeNav?: () => void;
}

export function Nav({ links, isCollapsed, closeNav }: NavProps): JSX.Element {
  const renderLink = ({ sub, ...rest }: SideLink): JSX.Element => {
    const key = `${rest.title}-${rest.href}`;
    if (isCollapsed && sub)
      return <NavLinkIconDropdown {...rest} sub={sub} key={key} closeNav={closeNav} />;

    if (isCollapsed) return <NavLinkIcon {...rest} key={key} closeNav={closeNav} />;

    if (sub) return <NavLinkDropdown {...rest} sub={sub} key={key} closeNav={closeNav} />;

    return <NavLink {...rest} key={key} closeNav={closeNav} />;
  };
  return (
    <ScrollArea className="h-screen pb-40">
      <TooltipProvider delayDuration={0}>
        <nav className="grid grid-cols-1 items-start gap-2">{links.map(renderLink)}</nav>
      </TooltipProvider>
    </ScrollArea>
  );
}

interface NavLinkProps extends SideLink {
  subLink?: boolean;
  closeNav?: () => void;
}

function NavLink({
  title,
  icon,
  label,
  href,
  action,
  closeNav,
  subLink = false,
}: NavLinkProps): JSX.Element {
  // If there's an action callback, use a button instead of a link
  if (action) {
    return (
      <button
        onClick={() => {
          action();
          closeNav?.();
        }}
        className={cn(
          buttonVariants({
            variant: 'ghost',
            size: 'sm',
          }),
          'h-12 font-semibold tracking-tight justify-start text-wrap rounded-none px-6 w-full',
          subLink && 'h-10 w-full border-s border-s-slate-500 px-2',
        )}
      >
        <div className="me-2">{icon}</div>
        {title}
        {label && (
          <div className="ms-2 rounded-lg bg-primary px-1 text-[0.625rem] text-primary-foreground">
            {label}
          </div>
        )}
      </button>
    );
  }

  // Default behavior - navigation link
  return (
    <Link
      to={href!}
      onClick={closeNav}
      className={cn(
        buttonVariants({
          variant: 'ghost',
          size: 'sm',
        }),
        'h-12 font-semibold tracking-tight justify-start text-wrap rounded-none px-6',
        subLink && 'h-10 w-full border-s border-s-slate-500 px-2',
      )}
      aria-current="page"
    >
      <div className="me-2">{icon}</div>
      {title}
      {label && (
        <div className="ms-2 rounded-lg bg-primary px-1 text-[0.625rem] text-primary-foreground">
          {label}
        </div>
      )}
    </Link>
  );
}

function NavLinkDropdown({ title, icon, label, sub, closeNav }: NavLinkProps): JSX.Element {
  /* Open collapsible by default
   * if one of child element is active */
  const isChildActive = !!sub?.find((s: SideLink) => s.href === window.location.pathname);

  return (
    <Collapsible defaultOpen={isChildActive}>
      <CollapsibleTrigger
        className={cn(
          buttonVariants({ variant: 'ghost', size: 'sm' }),
          'group h-12 w-full justify-start rounded-none px-6',
        )}
      >
        <div className="me-2">{icon}</div>
        <div className="font-semibold tracking-tight">{title}</div>
        {label && (
          <div className="ms-2  rounded-lg bg-primary px-1 text-[0.625rem] text-primary-foreground">
            {label}
          </div>
        )}
        <span className={cn('ms-auto transition-all group-data-[state="open"]:-rotate-180')}>
          <ChevronDown />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="collapsibleDropdown" asChild>
        <ul>
          {sub!.map(sublink => (
            <li key={sublink.title} className="my-1 ms-8">
              <NavLink {...sublink} subLink closeNav={closeNav} />
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** A collapsed link's label (a count), on the icon itself: the tooltip shows it only on hover. */
function IconLabel({ label }: { label?: string }): JSX.Element | null {
  if (!label) {
    return null;
  }
  return (
    <span className="absolute end-1 top-1 rounded-lg bg-primary px-1 text-[0.625rem] leading-4 text-primary-foreground">
      {label}
    </span>
  );
}

function NavLinkIcon({ title, icon, label, href, action }: NavLinkProps): JSX.Element {
  return (
    <Tooltip delayDuration={0}>
      <TooltipTrigger asChild>
        {action ? (
          <Button variant="ghost" size="icon" className="relative h-12 w-12" onClick={action}>
            {icon}
            <IconLabel label={label} />
            <span className="sr-only">{title}</span>
          </Button>
        ) : (
          <Link
            to={href!}
            className={cn(
              buttonVariants({
                variant: 'ghost',
                size: 'icon',
              }),
              'relative h-12 w-12',
            )}
          >
            {icon}
            <IconLabel label={label} />
            <span className="sr-only">{title}</span>
          </Link>
        )}
      </TooltipTrigger>
      <TooltipContent
        side={OUTER_SIDE}
        className="flex font-semibold tracking-tight items-center gap-4"
      >
        {title}
        {label && <span className="ms-auto text-muted-foreground">{label}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

function NavLinkIconDropdown({ title, icon, label, sub }: NavLinkProps): JSX.Element {
  /* Open collapsible by default
   * if one of child element is active */
  const isChildActive = !!sub?.find(s => s.href === window.location.pathname);

  return (
    <DropdownMenu>
      <Tooltip delayDuration={0}>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant={isChildActive ? 'secondary' : 'ghost'}
              size="icon"
              className="h-12 w-12"
            >
              {icon}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent
          side={OUTER_SIDE}
          className="flex font-semibold tracking-tight items-center gap-4"
        >
          {title} {label && <span className="ms-auto text-muted-foreground">{label}</span>}
          <ChevronDown size={18} className="-rotate-90 text-muted-foreground rtl:rotate-90" />
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent side={OUTER_SIDE} align="start" sideOffset={4}>
        <DropdownMenuLabel>
          {title} {label ? `(${label})` : ''}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {sub!.map(({ title, icon, label, href, action }) => (
          <DropdownMenuItem key={`${title}-${href || title}`} asChild={!action}>
            {action ? (
              <button
                onClick={action}
                className={cn(
                  buttonVariants({
                    variant: 'ghost',
                    size: 'sm',
                  }),
                  'flex h-12 cursor-pointer justify-start text-wrap rounded-none px-6 w-full',
                )}
              >
                {icon}{' '}
                <span className="ms-2 max-w-52 text-wrap font-semibold tracking-tight">
                  {title}
                </span>
                {label && <span className="ms-auto text-xs">{label}</span>}
              </button>
            ) : (
              <Link
                to={href!}
                className={cn(
                  buttonVariants({
                    variant: 'ghost',
                    size: 'sm',
                  }),
                  'flex h-12 cursor-pointer justify-start text-wrap rounded-none px-6',
                )}
              >
                {icon}{' '}
                <span className="ms-2 max-w-52 text-wrap font-semibold tracking-tight">
                  {title}
                </span>
                {label && <span className="ms-auto text-xs">{label}</span>}
              </Link>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
