/**
 * "Rising tide" vertical compaction: a single O(n log n) pass after sorting,
 * without recursive collision resolution. For large layouts (200+ items).
 * Based on PR #2152 by Morris Brodersen (@morris).
 */

import { normalizeLayoutGeometry } from "../core/geometry/normalize.js";
import type { Compactor, Layout, LayoutItem, Mutable } from "../core/types.js";
import { cloneLayout } from "../core/layout.js";

// Unlike core's collides, a NaN coordinate here never collides.
function collides(l1: LayoutItem, l2: LayoutItem): boolean {
  if (l1.i === l2.i) return false;
  return (
    l1.x < l2.x + l2.w &&
    l1.x + l1.w > l2.x &&
    l1.y < l2.y + l2.h &&
    l1.y + l1.h > l2.y
  );
}

/** Compact in place (sorting `layout`), keeping the highest used row per column. */
function compactVerticalFast(
  layout: LayoutItem[],
  cols: number,
  allowOverlap: boolean
): void {
  // Top to bottom, left to right, statics first at each position.
  layout.sort((a, b) => {
    if (a.y < b.y) return -1;
    if (a.y > b.y) return 1;
    if (a.x < b.x) return -1;
    if (a.x > b.x) return 1;
    if (a.static && !b.static) return -1;
    if (!a.static && b.static) return 1;
    return 0;
  });

  const tide: number[] = new Array(cols).fill(0);
  const statics = layout.filter(item => item.static);
  let staticOffset = 0;

  for (let i = 0; i < layout.length; i++) {
    const item = layout[i] as Mutable<LayoutItem>;

    // Every column below 0 shares one tide slot at -1, so items that overlap
    // off-grid still stack, and a large negative x costs one iteration
    // instead of |x|. Sharing the slot can only add stacking, never overlap.
    const offGrid = item.x < 0;
    const x1 = offGrid ? -1 : item.x;
    let x2 = item.x + item.w;
    if (offGrid && x2 < 0) x2 = 0;
    if (x2 > cols) x2 = cols;

    if (item.static) {
      ++staticOffset;
    } else {
      let minGap = Infinity;
      for (let x = x1; x < x2; ++x) {
        const gap = item.y - (tide[x] ?? 0);
        if (gap < minGap) minGap = gap;
      }
      if (!allowOverlap || minGap > 0) {
        item.y = minGap === Infinity ? 0 : item.y - minGap;
      }

      for (let j = staticOffset; !allowOverlap && j < statics.length; ++j) {
        const other = statics[j]!;
        if (other.y >= item.y + item.h) break;
        if (collides(item, other)) {
          item.y = other.y + other.h;
          // The item moved: recheck the earlier statics.
          if (j > staticOffset) j = staticOffset;
        }
      }
      item.moved = false;
    }

    const t = item.y + item.h;
    for (let x = x1; x < x2; ++x) {
      if ((tide[x] ?? 0) < t) tide[x] = t;
    }
  }
}

function compactor(allowOverlap: boolean): Compactor {
  return {
    type: "vertical",
    allowOverlap,
    compact(layout: Layout, cols: number): Layout {
      const out = cloneLayout(normalizeLayoutGeometry(layout));
      compactVerticalFast(out, cols, allowOverlap);
      return out;
    }
  };
}

export const fastVerticalCompactor: Compactor = compactor(false);

/**
 * @deprecated Removed in 3.0 (RGL_W016, docs/warnings.md). No replacement
 * keeps this compaction.
 */
export const fastVerticalOverlapCompactor: Compactor = compactor(true);
