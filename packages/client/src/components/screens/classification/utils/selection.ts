/**
 * The selection after a click on the row `id`. A plain click toggles the row; a shift-click adds
 * every row between the last clicked one (`anchorId`) and this one, in the order they are shown
 * (`orderedIds`), skipping the rows `canSelect` refuses (read-only ones). Without a usable anchor
 * a shift-click is a plain click.
 */
export function nextSelection(
  selected: ReadonlySet<string>,
  orderedIds: readonly string[],
  anchorId: string | null,
  id: string,
  shift: boolean,
  canSelect: (id: string) => boolean = () => true,
): Set<string> {
  const next = new Set(selected);
  const from = anchorId === null ? -1 : orderedIds.indexOf(anchorId);
  const to = orderedIds.indexOf(id);
  if (shift && from !== -1 && to !== -1) {
    const [start, end] = from < to ? [from, to] : [to, from];
    for (const rangeId of orderedIds.slice(start, end + 1)) {
      if (canSelect(rangeId)) next.add(rangeId);
    }
    return next;
  }
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
