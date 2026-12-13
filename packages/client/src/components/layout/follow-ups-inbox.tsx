import { useState, type ReactElement, type ReactNode } from 'react';
import { Bell, X } from 'lucide-react';
import { toast, type ToastT } from 'sonner';
import { useFollowUps } from '../../providers/follow-ups.js';
import { Button } from '../ui/button.js';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.js';

// Successes are left out: they confirm what was just done and would bury the errors.
const MESSAGE_TYPES = new Set(['error', 'warning']);
const MAX_MESSAGES = 15;

function asText(value: ToastT['title']): ReactNode {
  return typeof value === 'function' ? value() : value;
}

/**
 * The toasts shown so far, newest first. A toast that was updated in place (loading → success)
 * appears once, as it ended up.
 */
function recentMessages(): ToastT[] {
  const byId = new Map<string | number, ToastT>();
  for (const entry of toast.getHistory()) {
    if ('type' in entry && entry.type && MESSAGE_TYPES.has(entry.type)) {
      byId.delete(entry.id);
      byId.set(entry.id, entry);
    }
  }
  return [...byId.values()].reverse().slice(0, MAX_MESSAGES);
}

function timeAgo(timestamp: number): string {
  const minutes = Math.floor((Date.now() - timestamp) / 60_000);
  if (minutes < 1) {
    return 'just now';
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  return `${Math.floor(minutes / 60)} h ago`;
}

/**
 * The header's bell: follow-ups waiting for a decision (similar charges to apply a change to), and
 * the latest messages, so an error toast that vanished can still be read.
 */
export function FollowUpsInbox(): ReactElement {
  const { followUps, review, dismiss, dismissAll } = useFollowUps();
  const [open, setOpen] = useState(false);
  // Read when the panel opens: the toast history is not observable.
  const [messages, setMessages] = useState<ToastT[]>([]);

  return (
    <Popover
      open={open}
      onOpenChange={next => {
        if (next) {
          setMessages(recentMessages());
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={followUps.length ? `Follow-ups (${followUps.length} waiting)` : 'Follow-ups'}
        >
          <Bell className="size-5" />
          {followUps.length > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-xs leading-none text-white">
              {followUps.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <h2 className="text-sm font-semibold">Follow-ups</h2>
          {followUps.length > 1 && (
            <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={dismissAll}>
              Dismiss all
            </Button>
          )}
        </div>
        <div className="max-h-[70vh] overflow-y-auto">
          {followUps.length === 0 ? (
            <p className="px-3 py-4 text-sm text-gray-500">Nothing waiting for you.</p>
          ) : (
            <ul className="divide-y">
              {followUps.map(item => (
                <li key={item.id} className="flex items-start gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">
                      {item.count} similar charge{item.count === 1 ? '' : 's'} could get the same
                    </p>
                    <p className="truncate text-xs text-gray-500" title={item.summary}>
                      {item.summary} · {timeAgo(item.createdAt)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    className="h-7"
                    onClick={() => {
                      setOpen(false);
                      review(item.id);
                    }}
                  >
                    Review
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    aria-label="Dismiss"
                    onClick={() => dismiss(item.id)}
                  >
                    <X className="size-4 text-gray-500" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {messages.length > 0 && (
            <>
              <h3 className="border-t bg-gray-50 px-3 py-1.5 text-xs font-medium text-gray-500">
                Recent errors and warnings
              </h3>
              <ul className="divide-y">
                {messages.map(message => (
                  <li key={message.id} className="px-3 py-2 text-sm">
                    <p
                      className={
                        message.type === 'error'
                          ? 'text-red-700'
                          : message.type === 'warning'
                            ? 'text-amber-700'
                            : undefined
                      }
                    >
                      {asText(message.title)}
                    </p>
                    {message.description ? (
                      <p className="text-xs break-words text-gray-500">
                        {asText(message.description)}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
