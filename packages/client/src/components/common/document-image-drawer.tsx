import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, FileX, Maximize2, Minus, Plus, X } from 'lucide-react';
import { t } from '../../i18n/index.js';
import { keptFileOf, keptFilePage } from '../../lib/kept-files.js';
import { Button } from '../ui/button.js';
import { FilePicture } from './file-picture.js';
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

/** Pages past this are not looked for: the panel is for reading a document, not for archives. */
export const MAX_PAGES = 30;

const CLOUDINARY_IMAGE_UPLOAD = /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.*)$/;

/**
 * The URL of one page of the document. A document's image is a picture of the first page of its
 * file, and the server has one of every other page too; past the last page it answers with an
 * error. So does Cloudinary, when asked with `pg_<n>`, for a document that has only an address
 * there. Null when the image is from anywhere else, and only its own single page can be shown.
 */
export function documentPageUrl(src: string, page: number): string | null {
  if (page === 1) {
    return src;
  }
  const match = CLOUDINARY_IMAGE_UPLOAD.exec(src);
  return match ? `${match[1]}pg_${page}/${match[2]}` : keptFilePage(src, page);
}

/**
 * The pages of the document found so far, and the page being looked for next (null once there is
 * none). Pages are looked for one at a time, as the previous one loads: nothing says how many a
 * document has, and the first page past the end fails to load, which ends the search.
 */
function useDocumentPages(src: string): {
  pages: string[];
  probe: { url: string; onLoad: () => void; onError: () => void } | null;
} {
  const [found, setFound] = useState(1);
  const [ended, setEnded] = useState(false);
  const next = found + 1;
  const nextUrl = !ended && next <= MAX_PAGES ? documentPageUrl(src, next) : null;
  const pages = Array.from({ length: found }, (_, index) => documentPageUrl(src, index + 1)!);
  return {
    pages,
    probe: nextUrl
      ? {
          url: nextUrl,
          onLoad: () => setFound(next),
          onError: () => setEnded(true),
        }
      : null,
  };
}

/** A point of the document to keep under the pointer (or the panel's centre) through a zoom. */
type ZoomAnchor = {
  /** Where the point is across the document's width and height, from 0 to 1. */
  fractionX: number;
  fractionY: number;
  /** Where it is on screen, and should stay. */
  clientX: number;
  clientY: number;
};

/** Safari reports a trackpad pinch as gesture events, with no wheel events. */
type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

/**
 * Right-side preview panel for a document image, shared by the documents table, the document
 * actions menu and the edit-document form.
 *
 * Every page of the document is shown, one under the other (see `documentPageUrl`). The pages fit
 * the panel's width; the panel is resized by dragging its left edge (the width is remembered).
 * Zooming (a trackpad pinch, Ctrl/⌘ + wheel, a double click or the buttons) keeps the point under
 * the pointer where it is, so moving the pointer while pinching steers the zoom across the page.
 * The pages are panned by dragging them or scrolling.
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
  // Keyed by the image, so another document starts with its own pages and zoom.
  return createPortal(
    <DocumentImageViewer key={src.toString()} src={src.toString()} onClose={onClose} />,
    document.body,
  );
};

/**
 * Closes the panel on Escape unless something else on the page is the thing the user is working
 * with. After a press outside the panel, Escape goes to the page instead when focus is in a text
 * field outside the panel, or an open dialog or drawer outside it holds focus: there, Escape
 * belongs to what the user is typing in or to that dialog. A press anywhere else on the page (a
 * report, a table) keeps Escape for the panel, so it closes as the user expects.
 *
 * The listener is on `window` in the capture phase, so it runs before Radix's own Escape handling
 * (on `document`, also capturing): when the panel was opened from a dialog or drawer, the first
 * Escape closes only the panel, and the next one the dialog.
 */
/** Elements where Escape means something to what the user is typing. */
const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Whether Escape belongs to the page: focus is in a text field, or inside an open dialog. */
function pageWantsEscape(): boolean {
  const active = document.activeElement;
  if (!active || active === document.body) {
    return false;
  }
  return !!active.closest(EDITABLE) || !!active.closest('[role="dialog"], [role="alertdialog"]');
}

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
      if (!engaged && !isInside(document.activeElement) && pageWantsEscape()) {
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
  // Relative to the panel's width: 1 fits the pages to it.
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<ZoomAnchor | null>(null);
  const { pages, probe } = useDocumentPages(src);
  // The file itself, when it is known: it has all the pages, and opens also when they have no picture.
  const file = keptFileOf(src) ?? src;

  /**
   * Zooms to `next(current)`, keeping the document's point at (`clientX`, `clientY`) there; with
   * no point given, the centre of the visible part stays.
   */
  const zoomTo = useCallback(
    (next: (current: number) => number, clientX?: number, clientY?: number) => {
      const scroller = scrollRef.current;
      const content = contentRef.current;
      const target = clampZoom(next(zoomRef.current));
      if (target === zoomRef.current) {
        return;
      }
      if (scroller && content) {
        const view = scroller.getBoundingClientRect();
        const box = content.getBoundingClientRect();
        const x = clientX ?? view.left + view.width / 2;
        const y = clientY ?? view.top + view.height / 2;
        anchorRef.current = {
          fractionX: box.width ? (x - box.left) / box.width : 0.5,
          fractionY: box.height ? (y - box.top) / box.height : 0.5,
          clientX: x,
          clientY: y,
        };
      }
      zoomRef.current = target;
      setZoom(target);
    },
    [],
  );

  // After a zoom is laid out, scroll so the anchored point is back under the pointer.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const scroller = scrollRef.current;
    const content = contentRef.current;
    anchorRef.current = null;
    if (!anchor || !scroller || !content) {
      return;
    }
    const box = content.getBoundingClientRect();
    scroller.scrollLeft += box.left + anchor.fractionX * box.width - anchor.clientX;
    scroller.scrollTop += box.top + anchor.fractionY * box.height - anchor.clientY;
  }, [zoom]);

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

  // Ctrl/⌘ + wheel, and a trackpad pinch, which Chrome, Firefox and Edge report the same way,
  // zoom at the pointer; a plain wheel or two-finger swipe scrolls. React's wheel listener is
  // passive, so it could not stop the page from zooming instead. Safari reports a pinch as gesture
  // events, with the scale since the pinch began.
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
      // A mouse wheel moves in lines, a trackpad in pixels.
      const delta =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 16 : event.deltaY;
      zoomTo(current => current * Math.exp(-delta / 200), event.clientX, event.clientY);
    };
    let gestureStart = 1;
    const onGestureStart = (event: Event): void => {
      event.preventDefault();
      gestureStart = zoomRef.current;
    };
    const onGestureChange = (event: Event): void => {
      event.preventDefault();
      const gesture = event as GestureEvent;
      zoomTo(() => gestureStart * gesture.scale, gesture.clientX, gesture.clientY);
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('gesturestart', onGestureStart);
    element.addEventListener('gesturechange', onGestureChange);
    return () => {
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('gesturestart', onGestureStart);
      element.removeEventListener('gesturechange', onGestureChange);
    };
  }, [zoomTo]);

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
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- only stops propagation; the panel's own controls are buttons
    <div
      ref={panelRef}
      role="complementary"
      aria-label={t('Document preview')}
      style={{ width }}
      className="pointer-events-auto fixed inset-y-0 end-0 z-1001 flex flex-col border-s bg-white shadow-xl"
      // Keep clicks from reaching the row or form it was opened from (React bubbles portal events
      // through the component tree).
      onClick={event => event.stopPropagation()}
    >
      {/* Resize handle along the panel's left edge. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('Resize the preview')}
        title={t('Drag to resize')}
        onPointerDown={startResize}
        className="absolute inset-y-0 -start-1 z-10 w-2 cursor-col-resize hover:bg-blue-500/30"
      />
      <div className="flex items-center gap-1 border-b px-2 py-1.5">
        <h2 className="me-auto text-sm font-semibold">
          {t('Document preview')}
          {pages.length > 1 && (
            <span className="ms-2 font-normal text-gray-500">
              {pages.length}
              {probe ? '+' : ''} {t('pages')}
            </span>
          )}
        </h2>
        <Tooltip content={t('Zoom out')} asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => zoomTo(current => current / ZOOM_STEP)}
          >
            <Minus className="size-4" />
          </Button>
        </Tooltip>
        <span className="w-12 text-center text-xs tabular-nums text-gray-600">
          {Math.round(zoom * 100)}%
        </span>
        <Tooltip content={t('Zoom in')} asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => zoomTo(current => current * ZOOM_STEP)}
          >
            <Plus className="size-4" />
          </Button>
        </Tooltip>
        <Tooltip content={t('Fit to width')} asChild>
          <Button variant="ghost" size="icon" className="size-7" onClick={() => zoomTo(() => 1)}>
            <Maximize2 className="size-4" />
          </Button>
        </Tooltip>
        <Tooltip content={t('Open in a new tab')} asChild>
          <Button variant="ghost" size="icon" className="size-7" asChild>
            <a href={file} target="_blank" rel="noreferrer">
              <ExternalLink className="size-4" />
            </a>
          </Button>
        </Tooltip>
        <Tooltip content={t('Close')} asChild>
          <Button variant="ghost" size="icon" className="size-7" onClick={onClose}>
            <X className="size-4 text-gray-500" />
          </Button>
        </Tooltip>
      </div>
      <div
        ref={scrollRef}
        onPointerDown={startPan}
        onDoubleClick={event =>
          zoomTo(current => (current === 1 ? 2 : 1), event.clientX, event.clientY)
        }
        className="min-h-0 flex-1 cursor-grab overflow-auto bg-gray-100 p-2 select-none"
      >
        <div
          ref={contentRef}
          style={{ width: `${zoom * 100}%` }}
          className="mx-auto flex flex-col gap-2"
        >
          {pages.map((page, index) => (
            <FilePicture
              key={page}
              src={page}
              alt={
                pages.length > 1
                  ? t('Document page {page}', { page: index + 1 })
                  : t('Document scan')
              }
              draggable={false}
              className="block h-auto w-full max-w-none bg-white shadow"
              fallback={
                <div className="flex flex-col items-center gap-3 px-4 py-16 text-sm text-gray-600">
                  <FileX className="size-8" />
                  {t('This file has no preview')}
                  <Button variant="outline" size="sm" asChild>
                    <a href={file} target="_blank" rel="noreferrer">
                      <ExternalLink className="size-4" />
                      {t('Open File')}
                    </a>
                  </Button>
                </div>
              }
            />
          ))}
          {/* The next page, if there is one: shown once it has loaded. */}
          {probe && (
            <img
              key={probe.url}
              src={probe.url}
              alt=""
              aria-hidden
              onLoad={probe.onLoad}
              onError={probe.onError}
              className="hidden"
            />
          )}
        </div>
      </div>
    </div>
  );
}
