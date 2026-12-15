import type { CompactType, Layout, LayoutItem } from "./types.js";
import { HORIZONTAL, VERTICAL } from "./geometry/axis.js";

/**
 * A sorted copy in the order compaction visits items: by row then column for
 * 'vertical' and 'wrap', by column then row for 'horizontal', unchanged for
 * null.
 */
export function sortLayoutItems(
  layout: Layout,
  compactType: CompactType
): LayoutItem[] {
  if (compactType === "horizontal") return sortLayoutItemsByColRow(layout);
  if (compactType === "vertical" || compactType === "wrap")
    return sortLayoutItemsByRowCol(layout);
  return [...layout];
}

export function sortLayoutItemsByRowCol(layout: Layout): LayoutItem[] {
  return [...layout].sort(VERTICAL.compare);
}

export function sortLayoutItemsByColRow(layout: Layout): LayoutItem[] {
  return [...layout].sort(HORIZONTAL.compare);
}
