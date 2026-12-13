import type { MouseEvent } from 'react';

// What a click on its own does something: it is left to do that, and the row stays as it is.
const INTERACTIVE = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  'summary',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="combobox"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="switch"]',
  '[role="tab"]',
  '[role="separator"]',
  // Opt-out for anything else in a row that handles clicks itself.
  '[data-row-click-ignore]',
].join(',');

/**
 * Whether a click on a charge row should open or close its details: a plain left click on the row
 * itself, not on a control in it (a button, a link, a checkbox, an editable field).
 *
 * Clicks are also ignored when they
 * - come from a portal rendered by something in the row (a popover, a menu, a dialog): React
 *   bubbles those through the component tree, but they did not land on the row;
 * - end a text selection, so a value can be selected and copied without toggling the row;
 * - carry a modifier key, or were already handled (`preventDefault`).
 */
export function isRowToggleClick(event: MouseEvent<HTMLElement>): boolean {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return false;
  }
  const row = event.currentTarget;
  const { target } = event;
  if (!(target instanceof Element) || !row.contains(target)) {
    return false;
  }
  const control = target.closest(INTERACTIVE);
  if (control && row.contains(control)) {
    return false;
  }
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed && selection.toString().trim() !== '') {
    return false;
  }
  return true;
}
