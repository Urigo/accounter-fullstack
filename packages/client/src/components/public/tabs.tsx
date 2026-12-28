import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/utils.js';

export type ProductTab = {
  id: string;
  label: ReactNode;
  panel: ReactNode;
};

function directionOf(element: HTMLElement | null): 'ltr' | 'rtl' {
  const host = element?.closest('[dir]');
  const dir =
    host?.getAttribute('dir') ??
    (typeof document === 'undefined' ? '' : document.documentElement.dir);
  return dir === 'rtl' ? 'rtl' : 'ltr';
}

/**
 * Accessible tabs for the product walkthrough. Arrow keys follow the reading direction, Home and
 * End jump to the ends, and nothing changes on its own.
 */
export function ProductTabs({
  tabs,
  ariaLabel,
  initialId,
  className,
  tabListClassName,
  panelClassName,
  tabClassName,
  idPrefix,
}: {
  tabs: ProductTab[];
  ariaLabel: string;
  initialId?: string;
  className?: string;
  tabListClassName?: string;
  panelClassName?: string;
  tabClassName?: string;
  idPrefix?: string;
}): ReactElement {
  const generatedId = useId();
  const baseId = (idPrefix ?? generatedId).replace(/[^a-zA-Z0-9_-]/g, '');
  const [activeId, setActiveId] = useState<string>(() => initialId ?? tabs[0]?.id ?? '');
  const tabRefs = useRef(new Map<string, HTMLButtonElement | null>());

  const active = tabs.find(tab => tab.id === activeId) ?? tabs[0];

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    if (tabs.length === 0) {
      return;
    }
    const rtl = directionOf(event.currentTarget) === 'rtl';
    let nextIndex: number | null = null;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = rtl ? index - 1 : index + 1;
        break;
      case 'ArrowLeft':
        nextIndex = rtl ? index + 1 : index - 1;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = tabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const target = tabs[(nextIndex + tabs.length) % tabs.length];
    if (!target) {
      return;
    }
    setActiveId(target.id);
    tabRefs.current.get(target.id)?.focus();
  };

  return (
    <div className={cn('flex min-w-0 flex-col gap-8', className)}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        aria-orientation="horizontal"
        className={cn('pub-scrollbar-none flex gap-2 overflow-x-auto pb-1', tabListClassName)}
      >
        {tabs.map((tab, index) => {
          const selected = tab.id === active?.id;
          return (
            <button
              key={tab.id}
              ref={node => {
                tabRefs.current.set(tab.id, node);
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              data-state={selected ? 'active' : 'inactive'}
              onClick={() => setActiveId(tab.id)}
              onKeyDown={event => handleKeyDown(event, index)}
              className={cn('pub-tab shrink-0', tabClassName)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {active ? (
        <div
          key={active.id}
          role="tabpanel"
          id={`${baseId}-panel-${active.id}`}
          aria-labelledby={`${baseId}-tab-${active.id}`}
          tabIndex={0}
          className={cn('pub-stage-enter min-w-0', panelClassName)}
        >
          {active.panel}
        </div>
      ) : null}
    </div>
  );
}
