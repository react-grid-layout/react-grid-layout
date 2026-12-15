/**
 * "Sweeping tide" horizontal compaction with row wrapping, for large layouts
 * (200+ items). Adapted from PR #2152 by Morris Brodersen (@morris).
 *
 * Ordinary layouts (non-negative integer rows of bounded height) keep the tide
 * in a dense per-row array. Anything else uses sparse row spans, so storage and
 * range queries do not depend on layout height.
 */

import { normalizeLayoutGeometry } from "../core/geometry/normalize.js";
import type { Compactor, Layout, LayoutItem, Mutable } from "../core/types.js";
import { advanceRows, cloneLayout } from "../core/layout.js";

type RowSpan = { start: number; last: number; fraction: number; right: number };

/**
 * Rightmost occupied column per integer row; rows at or past `top` are 0.
 * `edges` flags rows where a static starts or ends.
 */
type DenseTide = { rows: Float64Array; top: number; edges: Uint8Array };

const STATIC_TOP = 1;
const STATIC_BOTTOM = 2;

type Tide = RowSpan[] | DenseTide;

/**
 * Tallest item the dense tide accepts. A dense query reads every row of the
 * item, so a cap keeps a few tall items from costing more than the spans.
 */
const DENSE_MAX_H = 1024;

/** The y++ samples of `h` rows from `y`, as runs with a common fraction. */
function rowSpans(y: number, h: number, right = 0): RowSpan[] {
  const end = y + h;
  const spans: RowSpan[] = [];
  while (y < end) {
    const boundary =
      y < 0 ? 0 : y < 1 ? 1 : 2 ** (Math.floor(Math.log2(y)) + 1);
    const steps = Math.min(
      Math.ceil(end - y),
      Number.isInteger(y) ? Infinity : Math.max(1, Math.ceil(boundary - y))
    );
    spans.push({
      start: y,
      last: advanceRows(y, steps - 1),
      fraction: y - Math.floor(y),
      right
    });
    y = advanceRows(y, steps);
  }
  return spans;
}

function getMaxTide(tide: Tide, y: number, h: number): number {
  let max = 0;
  if (!Array.isArray(tide)) {
    const end = Math.min(y + h, tide.top);
    for (let row = y; row < end; row++) max = Math.max(max, tide.rows[row]!);
    return max;
  }
  for (const query of rowSpans(y, h)) {
    for (const span of tide) {
      if (
        span.fraction === query.fraction &&
        span.last >= query.start &&
        span.start <= query.last
      )
        max = Math.max(max, span.right);
    }
  }
  return max;
}

function addTide(tide: Tide, y: number, h: number, right: number): void {
  if (!(right > 0)) return;
  if (Array.isArray(tide)) {
    // Indexed copy, not a spread: Node 20 and 24 invoke the array iterator
    // differently for spread arguments, which made op counts engine-dependent.
    const spans = rowSpans(y, h, right);
    for (let i = 0; i < spans.length; i++) tide.push(spans[i]!);
    return;
  }
  const end = y + h;
  if (end > tide.rows.length) {
    const rows = new Float64Array(Math.max(end, tide.rows.length * 2));
    rows.set(tide.rows);
    tide.rows = rows;
  }
  for (let row = y; row < end; row++)
    if (tide.rows[row]! < right) tide.rows[row] = right;
  tide.top = Math.max(tide.top, end);
}

function staticEdges(statics: LayoutItem[], maxRow: number): Uint8Array {
  const edges = new Uint8Array(maxRow + 1);
  for (let i = 0; i < statics.length; i++) {
    const item = statics[i]!;
    edges[item.y] = edges[item.y]! | STATIC_TOP;
    edges[item.y + item.h] = edges[item.y + item.h]! | STATIC_BOTTOM;
  }
  return edges;
}

/**
 * The first dense row where rows y'..y'+h-1 gain or lose a distinct tide value,
 * or that is near a static edge. Skipped rows keep the same window maximum and
 * static samples, so placement is unchanged. Undefined once the walk passes the
 * tide top, where only static edges remain.
 */
function nextDenseRow(
  { rows, top, edges }: DenseTide,
  y: number,
  h: number,
  next: number
): number | undefined {
  const end = Math.min(next, top + 1);
  for (let row = y + 1; row < end; row++) {
    if (
      rows[row - 1] !== (rows[row] ?? 0) ||
      (rows[row + h - 2] ?? 0) !== (rows[row + h - 1] ?? 0) ||
      ((edges[row + h - 1] ?? 0) |
        (edges[row + h] ?? 0) |
        (edges[row + h + 1] ?? 0)) &
        STATIC_TOP ||
      ((edges[row - 1] ?? 0) | (edges[row] ?? 0) | (edges[row + 1] ?? 0)) &
        STATIC_BOTTOM
    )
      return row;
  }
  return end === next ? next : undefined;
}

/** Skip rows with unchanged tide and static intersections, retaining the limit. */
function nextRow(
  tide: Tide,
  statics: LayoutItem[],
  y: number,
  h: number,
  limit: number
): number {
  if (!Number.isInteger(y) || !Number.isInteger(h)) return y + 1;
  let next = Math.max(y + 1, limit + 1);
  if (!Array.isArray(tide)) {
    const row = nextDenseRow(tide, y, h, next);
    if (row !== undefined) return row;
  } else {
    for (const span of tide) {
      if (span.fraction !== 0) continue;
      for (const edge of [span.start - h + 1, span.last + 1]) {
        if (edge > y) next = Math.min(next, edge);
      }
    }
  }
  for (const item of statics) {
    // Include neighboring samples because subtraction and addition can round
    // differently at a fractional collision boundary.
    for (const edge of [Math.floor(item.y - h), Math.ceil(item.y + item.h)]) {
      for (const offset of [-1, 0, 1]) {
        const row = edge + offset;
        if (row > y) next = Math.min(next, row);
      }
    }
  }
  return next;
}

/** The rightmost edge of the statics `item` would overlap at (x, y), if any. */
function staticRight(
  item: LayoutItem,
  x: number,
  y: number,
  statics: LayoutItem[]
): number | undefined {
  let right: number | undefined;
  for (const other of statics) {
    if (
      x < other.x + other.w &&
      x + item.w > other.x &&
      y < other.y + other.h &&
      y + item.h > other.y
    )
      right = Math.max(right ?? x, other.x + other.w);
  }
  return right;
}

/** Column `item` takes on row `y`: the tide, or just past the statics there. */
function fitColumn(
  item: LayoutItem,
  x: number,
  y: number,
  cols: number,
  statics: LayoutItem[]
): number | undefined {
  if (!(x + item.w <= cols)) return undefined;
  const right = staticRight(item, x, y, statics);
  if (right === undefined) return x;
  if (!(right + item.w <= cols)) return undefined;
  return staticRight(item, right, y, statics) === undefined ? right : undefined;
}

/** Compact in place (sorting `layout`). */
function compactHorizontalFast(
  layout: LayoutItem[],
  cols: number,
  allowOverlap: boolean
): void {
  const numItems = layout.length;
  if (numItems === 0) return;

  // By column then row, statics first at each position.
  layout.sort((a, b) => {
    if (a.x !== b.x) return a.x - b.x;
    if (a.y !== b.y) return a.y - b.y;
    if (a.static !== b.static) return a.static ? -1 : 1;
    return 0;
  });

  let maxRow = 0;
  let integerRows = true;
  for (let i = 0; i < numItems; i++) {
    const item = layout[i];
    if (item === undefined) continue;
    const bottom = item.y + item.h;
    if (bottom > maxRow) maxRow = bottom;
    integerRows =
      integerRows &&
      Number.isInteger(item.y) &&
      item.y >= 0 &&
      Number.isInteger(item.h) &&
      item.h >= 1 &&
      item.h <= DENSE_MAX_H;
  }

  // Preserve the existing invalid-extent contract without allocating by height.
  if (!Number.isInteger(maxRow)) throw new RangeError("Invalid array length");

  const statics = layout.filter(item => item.static);
  // Bounds row wrapping, so an item that fits nowhere cannot loop forever.
  const maxRowLimit = Math.max(10_000, numItems * 100);

  // Placements end by row maxRowLimit + 1 + DENSE_MAX_H, so dense storage
  // scales with the layout size; huge or fractional rows use sampled spans.
  const tide: Tide =
    integerRows && maxRow <= maxRowLimit
      ? {
          rows: new Float64Array(maxRow),
          top: 0,
          edges: staticEdges(statics, maxRow)
        }
      : [];

  for (let i = 0; i < numItems; i++) {
    const item = layout[i] as Mutable<LayoutItem>;

    if (item.static) {
      addTide(tide, item.y, item.h, item.x + item.w);
      continue;
    }

    const blockers = allowOverlap ? [] : statics;
    let y = item.y;
    let x = 0;
    for (;;) {
      const fit = fitColumn(
        item,
        getMaxTide(tide, y, item.h),
        y,
        cols,
        blockers
      );
      if (fit === undefined) y = nextRow(tide, statics, y, item.h, maxRowLimit);

      // Also applies to an item that fits but starts below the limit.
      if (y > maxRowLimit) {
        if (typeof console !== "undefined" && console.warn) {
          console.warn(
            `Fast horizontal compactor: Item "${item.i}" exceeded max row limit (${y}). ` +
              `This may indicate a layout that cannot be compacted within grid bounds.`
          );
        }
        break;
      }
      if (fit !== undefined) {
        x = fit;
        break;
      }
    }

    item.x = x;
    item.y = y;
    item.moved = false;
    addTide(tide, y, item.h, x + item.w);
  }
}

function compactor(allowOverlap: boolean): Compactor {
  return {
    type: "horizontal",
    allowOverlap,
    compact(layout: Layout, cols: number): Layout {
      const out = cloneLayout(normalizeLayoutGeometry(layout));
      compactHorizontalFast(out, cols, allowOverlap);
      return out;
    }
  };
}

export const fastHorizontalCompactor: Compactor = compactor(false);

/**
 * @deprecated Removed in 3.0 (RGL_W016, docs/warnings.md). No replacement
 * keeps this compaction.
 */
export const fastHorizontalOverlapCompactor: Compactor = compactor(true);
