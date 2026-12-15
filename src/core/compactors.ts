/** The built-in Compactor implementations and helpers for custom ones. */

import type { Compactor, CompactType, Layout, LayoutItem } from "./types.js";
import { devWarn } from "./dev.js";
import {
  normalizeLayoutGeometry,
  normalizeLayoutGeometryInPlace
} from "./geometry/normalize.js";
import { bottom, cloneLayout } from "./layout.js";
import { HORIZONTAL, VERTICAL } from "./geometry/axis.js";
import {
  classicCompactor,
  compactItem,
  resolveClassicCollision
} from "./compaction/classic.js";

function normalizeCompactionInputs(
  compareWith: Layout,
  item: LayoutItem,
  fullLayout: Layout
): void {
  // Shared references must stay shared for recursive collision resolution.
  const items = new Set<LayoutItem>();
  for (const list of [compareWith, fullLayout]) {
    for (let index = 0; index < list.length; index++) {
      const other = list[index];
      if (other !== undefined) items.add(other);
    }
  }
  items.add(item);
  normalizeLayoutGeometryInPlace(Array.from(items));
}

/**
 * For custom compactors: push colliders, then move `item` to `moveToCoord`.
 * @deprecated Removed in 3.0; see the 3.0 migration guide.
 */
export function resolveCompactionCollision(
  layout: Layout,
  item: LayoutItem,
  moveToCoord: number,
  axis: "x" | "y",
  hasStatics?: boolean
): void {
  normalizeCompactionInputs(layout, item, layout);
  if (!Number.isFinite(moveToCoord))
    moveToCoord = axis === "y" && moveToCoord === Infinity ? bottom(layout) : 0;
  resolveClassicCollision(
    layout,
    item,
    moveToCoord,
    axis === "x" ? HORIZONTAL : VERTICAL,
    hasStatics
  );
}

/**
 * For custom compactors: move `l` (mutated) up as far as it goes.
 * @deprecated Removed in 3.0; see the 3.0 migration guide.
 */
export function compactItemVertical(
  compareWith: Layout,
  l: LayoutItem,
  fullLayout: Layout,
  maxY: number
): LayoutItem {
  normalizeCompactionInputs(compareWith, l, fullLayout);
  if (!Number.isFinite(maxY) && maxY !== Infinity) maxY = 0;
  return compactItem(compareWith, l, fullLayout, VERTICAL, Infinity, maxY);
}

/**
 * For custom compactors: move `l` (mutated) left, wrapping past `cols`.
 * @deprecated Removed in 3.0; see the 3.0 migration guide.
 */
export function compactItemHorizontal(
  compareWith: Layout,
  l: LayoutItem,
  cols: number,
  fullLayout: Layout
): LayoutItem {
  normalizeCompactionInputs(compareWith, l, fullLayout);
  return compactItem(compareWith, l, fullLayout, HORIZONTAL, cols, Infinity);
}

/** Items move up to fill gaps, in row-then-column order. The default. */
export const verticalCompactor: Compactor = classicCompactor(VERTICAL);

/** Items move left to fill gaps, in column-then-row order. */
export const horizontalCompactor: Compactor = classicCompactor(HORIZONTAL);

/** Copy the layout without moving anything. */
function compact(layout: Layout, _cols: number): Layout {
  return cloneLayout(normalizeLayoutGeometry(layout));
}

/** No compaction: items stay where placed. */
export const noCompactor: Compactor = {
  type: null,
  allowOverlap: false,
  compact
};

/**
 * @deprecated Removed in 3.0 (RGL_W016, docs/warnings.md). Use
 * `noOverlapCompactor`, which keeps positions as this variant does.
 */
export const verticalOverlapCompactor: Compactor = {
  ...verticalCompactor,
  allowOverlap: true,
  compact
};

/**
 * @deprecated Removed in 3.0 (RGL_W016, docs/warnings.md). Use
 * `noOverlapCompactor`, which keeps positions as this variant does.
 */
export const horizontalOverlapCompactor: Compactor = {
  ...horizontalCompactor,
  allowOverlap: true,
  compact
};

/** No compaction, with overlap allowed. */
export const noOverlapCompactor: Compactor = {
  ...noCompactor,
  allowOverlap: true
};

/**
 * The compactor for a v1 compaction type and flags. Internal: the legacy
 * wrappers and the default compactor use it, so they never warn. 'wrap' maps
 * to noCompactor; wrap mode needs wrapCompactor from extras.
 */
export function compactorFor(
  compactType: CompactType,
  allowOverlap: boolean = false,
  preventCollision: boolean = false
): Compactor {
  let base: Compactor;
  if (compactType === "vertical")
    base = allowOverlap ? verticalOverlapCompactor : verticalCompactor;
  else if (compactType === "horizontal")
    base = allowOverlap ? horizontalOverlapCompactor : horizontalCompactor;
  else base = allowOverlap ? noOverlapCompactor : noCompactor;

  // The spread keeps `compact`, so GridLayout's compactor change check sees no
  // change on re-render.
  return preventCollision ? { ...base, preventCollision } : base;
}

/** Dedupe scope for the getCompactor("wrap") warning. */
const getCompactorScope = {};

/**
 * @deprecated RGL_W008, removed in 3.0: pass a compactor object instead.
 * "wrap" returns `noCompactor`; use `wrapCompactor` from extras.
 */
export function getCompactor(
  compactType: CompactType,
  allowOverlap: boolean = false,
  preventCollision: boolean = false
): Compactor {
  if (compactType === "wrap") {
    devWarn(
      getCompactorScope,
      "RGL_W008",
      'getCompactor("wrap") returns noCompactor, not wrap compaction. Import wrapCompactor from react-grid-layout/extras and pass it as the compactor.'
    );
  }
  return compactorFor(compactType, allowOverlap, preventCollision);
}
