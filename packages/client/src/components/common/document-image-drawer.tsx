import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Maximize2, Minus, Plus, X } from 'lucide-react';
import { Button } from '../ui/button.js';
import { Tooltip } from './tooltip.js';

type Props = {
  /** The document image to preview. Nothing is rendered when it is absent. */
  src?: string | URL | null;
  opened: boolean;
  onClose: () => void;
};

const WIDTH_STORAGE_KEY = 'documentPreview:width';
const MIN_WIDTH = 320;
const MAX_WIDTH_SHARE = 0.9;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 6;
const ZOOM_STEP = 1.25;

function clampWidth(width: number): number {
  return Math.round(Math.min(Math.max(width, MIN_WIDTH), window.innerWidth * MAX_WIDTH_SHARE));
}

function initialWidth(): number {
  const stored = Number(window.localStorage.getItem(WIDTH_STORAGE_KEY));
  return clampWidth(stored > 0 ? stored : window.innerWidth * 0.45);
}

function clampZoom(zoom: number): number {
  return Math.min(Math.max(zoom, MIN_ZOOM), MAX_ZOOM);
}

/**
 * Right-side preview panel for a document image, shared by the documents table, the document
 * actions menu and the edit-document form.
 *
 * The scan fits the panel's width; the panel is resized by dragging its left edge (the width is
 * remembered), the scan is zoomed with the buttons or Ctrl/⌘ + wheel, and panned by dragging it or
 * scrolling.
 *
 * It is a plain fixed panel, not a dialog, so that the form it is opened from (often the Edit
 * Document drawer) stays usable while the scan is compared against it. A dialog, even one marked
 * non-modal, became the topmost Radix layer and switched off pointer events on everything under it.
 * `pointer-events-auto` keeps the panel itself clickable when it is opened from inside a modal
 * layer, which switches them off on `body`.
 *
 * Escape closes it while focus is inside it, or while nothing outside it has been clicked since it
 * opened (see `useCloseOnEscape`).
 */
export const DocumentImageDrawer = ({ src, opened, onClose }: Props): ReactElement | null => {
  if (!src || !opened) {
    return null;
  }
  return createPortal(
    <DocumentImageViewer src={src.toString()} onClose={onClose} />,
    document.body,
  );
};

/**
 * Closes the panel on Escape while it is the thing the user is working with: focus is inside it,
 * or nothing outside it has been pressed since it opened (the button that opened it keeps focus,
 * so focus alone cannot tell). Pressing anywhere outside hands Escape back to the page; pressing
 * inside the panel takes it again.
 *
 * The listener is on `window` in the capture phase, so it runs before Radix's own Escape handling
 * (on `document`, also capturing): when the panel was opened from a dialog or drawer, the first
 * Escape closes only the panel, and the next one the dialog.
 */
function useCloseOnEscape(panelRef: RefObject<HTMLElement | null>, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    let engaged = true;
    const isInside = (target: EventTarget | null): boolean =>
      target instanceof Node && !!panelRef.current?.contains(target);

    const onPointerDown = (event: PointerEvent): void => {
      engaged = isInside(event.target);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) {
        return;
      }
      if (!engaged && !isInside(document.activeElement)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [panelRef]);
}

function DocumentImageViewer({ src, onClose }: { src: string; onClose: () => void }): ReactElement {
  const panelRef = useRef<HTMLDivElement>(null);
  useCloseOnEscape(panelRef, onClose);
  const [width, setWidth] = useState(initialWidth);
  // Relative to the panel's width: 1 fits the scan to it.
  const [zoom, setZoom] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);

  const zoomBy = useCallback(
    (factor: number) => setZoom(current => clampZoom(current * factor)),
    [],
  );

  const startResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const onMove = (move: PointerEvent): void =>
      setWidth(clampWidth(window.innerWidth - move.clientX));
    const onUp = (up: PointerEvent): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.localStorage.setItem(
        WIDTH_STORAGE_KEY,
        String(clampWidth(window.innerWidth - up.clientX)),
      );
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  // Ctrl/⌘ + wheel (and a trackpad pinch, which browsers report the same way) zooms. React's wheel
  // listener is passive, so it could not stop the page from zooming instead.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      event.preventDefault();
      setZoom(current => clampZoom(current * Math.exp(-event.deltaY / 300)));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  // Drag to pan.
  const startPan = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const element = scrollRef.current;
    if (!element || event.button !== 0) {
      return;
    }
    event.preventDefault();
    const start = {
      x: event.clientX,
      y: event.clientY,
      left: element.scrollLeft,
      top: element.scrollTop,
    };
    element.style.cursor = 'grabbing';
    const onMove = (move: PointerEvent): void => {
      element.scrollLeft = start.left - (move.clientX - start.x);
      element.scrollTop = start.top - (move.clientY - start.y);
    };
    const onUp = (): void => {
      element.style.cursor = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- only stops propagation; the panel's own controls are buttons
    <div
      ref={panelRef}
      role="complementary"
      aria-label="Document preview"
      style={{ width }}
      className="pointer-events-auto fixed inset-y-0 right-0 z-1001 flex flex-col border-l bg-white shadow-xl"
      // Keep clicks from reaching the row or form it was opened from (React bubbles portal events
      // through the component tree).
      onClick={event => event.stopPropagation()}
    >
      {/* Resize handle along the panel's left edge. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the preview"
        title="Drag to resize"
        onPointerDown={startResize}
        className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize hover:bg-blue-500/30"
      />
      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        <h2 className="mr-auto text-sm font-semibold">Document preview</h2>
        <Tooltip content="Zoom out" asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => zoomBy(1 / ZOOM_STEP)}
          >
            <Minus className="size-4" />
          </Button>
        </Tooltip>
        <span className="w-12 text-center text-xs tabular-nums text-gray-600">
          {Math.round(zoom * 100)}%
        </span>
        <Tooltip content="Zoom in" asChild>
          <Button variant="ghost" size="icon" className="size-7" onClick={() => zoomBy(ZOOM_STEP)}>
            <Plus className="size-4" />
          </Button>
        </Tooltip>
        <Tooltip content="Fit to width" asChild>
          <Button variant="ghost" size="icon" className="size-7" onClick={() => setZoom(1)}>
            <Maximize2 className="size-4" />
          </Button>
        </Tooltip>
        <Tooltip content="Open in a new tab" asChild>
          <Button variant="ghost" size="icon" className="size-7" asChild>
            <a href={src} target="_blank" rel="noreferrer">
              <ExternalLink className="size-4" />
            </a>
          </Button>
        </Tooltip>
        <Tooltip content="Close" asChild>
          <Button variant="ghost" size="icon" className="size-7" onClick={onClose}>
            <X className="size-4 text-gray-500" />
          </Button>
        </Tooltip>
      </div>
      <div
        ref={scrollRef}
        onPointerDown={startPan}
        onDoubleClick={() => setZoom(current => (current === 1 ? 2 : 1))}
        className="min-h-0 flex-1 cursor-grab overflow-auto bg-gray-100 p-2 select-none"
      >
        <img
          src={src}
          alt="Document scan"
          draggable={false}
          style={{ width: `${zoom * 100}%` }}
          className="mx-auto block h-auto max-w-none bg-white shadow"
        />
      </div>
    </div>
  );
}
