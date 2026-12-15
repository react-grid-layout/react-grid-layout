/**
 * Wrap compaction: items flow like words in a paragraph, left to right and
 * then down, skipping statics. Dragging an item reorders the sequence. Based on
 * PR #1773 by John Thomson (@JohnThomson).
 *
 * A "position" is y * cols + x. Statics occupy the positions of the cells they
 * cover, sampled at integer offsets from their own x and y.
 */

import { normalizeLayoutGeometry } from "../core/geometry/normalize.js";
import type { Compactor, Layout, LayoutItem, Mutable } from "../core/types.js";
import { advanceRows, cloneLayout, cloneLayoutItem } from "../core/layout.js";

type Interval = { start: number; end: number };
/** Rows start..end by columns left..right. */
type Rectangle = Interval & { left: number; right: number };
/** Rows start..end that share the same occupied columns. */
type Band = Interval & { columns: Interval[] };

function hasExactSampleLattice(item: LayoutItem, cols: number): boolean {
  const magnitude =
    (Math.abs(item.y) + Math.ceil(item.h)) * cols +
    Math.abs(item.x) +
    Math.ceil(item.w);
  const unit = 2 ** (Math.floor(Math.log2(magnitude)) - 52);
  // At this precision every intermediate row/cell expression is exact.
  // Decimal fractions may lose bits as rows grow, so use exact lookup for them.
  return (
    Number.isSafeInteger(item.x / unit) && Number.isSafeInteger(item.y / unit)
  );
}

function insertInterval(
  intervals: Interval[],
  start: number,
  end: number
): void {
  let index = 0;
  while (index < intervals.length && intervals[index]!.end < start) index++;
  while (index < intervals.length && intervals[index]!.start <= end) {
    const previous = intervals[index]!;
    start = Math.min(start, previous.start);
    end = Math.max(end, previous.end);
    intervals.splice(index, 1);
  }
  intervals.splice(index, 0, { start, end });
}

/**
 * Add `height` rows of `width` positions from `start` to the rectangles of its
 * fractional lattice.
 */
function addRectangle(
  lattices: Map<number, Rectangle[]>,
  start: number,
  width: number,
  height: number,
  cols: number
): void {
  const fraction = start - Math.floor(start);
  let rectangles = lattices.get(fraction);
  if (!rectangles) lattices.set(fraction, (rectangles = []));
  const integerStart = start - fraction;
  const row = Math.floor(integerStart / cols);
  const left = integerStart - row * cols;
  const add = (from: number, to: number, l: number, r: number) =>
    rectangles.push({ start: from, end: to, left: l, right: r });
  if (width < cols) {
    add(row, row + height, left, Math.min(cols, left + width));
    if (left + width > cols)
      add(row + 1, row + height + 1, 0, left + width - cols);
    return;
  }
  const end = integerStart + (height - 1) * cols + width;
  const lastRow = Math.floor(end / cols);
  add(row, row + 1, left, cols);
  if (lastRow > row + 1) add(row + 1, lastRow, 0, cols);
  if (end > lastRow * cols) add(lastRow, lastRow + 1, 0, end - lastRow * cols);
}

function exponent(value: number): number {
  return value === 0 ? -Infinity : Math.floor(Math.log2(Math.abs(value)));
}

/**
 * Within fixed IEEE-754 binades, adding integer row/cell offsets translates
 * the same fractional sample. Split only where intermediate precision changes,
 * preserving (y + dy) * cols + (x + dx), including decimal rounding.
 */
function addSampleRectangle(
  lattices: Map<number, Rectangle[]>,
  item: LayoutItem,
  cols: number,
  dx: number,
  dy: number,
  width: number,
  height: number
): void {
  const left = item.x + dx;
  const right = item.x + (dx + width - 1);
  const top = item.y + dy;
  const bottom = item.y + (dy + height - 1);
  const base = top * cols;
  const lastBase = bottom * cols;
  const start = base + left;
  const end = lastBase + right;
  const uniform =
    hasExactSampleLattice(item, cols) ||
    (exponent(left) === exponent(right) &&
      exponent(top) === exponent(bottom) &&
      exponent(base) === exponent(lastBase) &&
      exponent(start) === exponent(end) &&
      exponent(end) < 52 &&
      end === start + (height - 1) * cols + (width - 1));
  if (uniform || (width === 1 && height === 1)) {
    addRectangle(lattices, start, width, height, cols);
    return;
  }
  const add = (ox: number, oy: number, w: number, h: number) =>
    addSampleRectangle(lattices, item, cols, ox, oy, w, h);
  if (height > 1 && (height * cols >= width || width === 1)) {
    const first = Math.floor(height / 2);
    add(dx, dy, width, first);
    add(dx, dy + first, width, height - first);
  } else {
    const first = Math.floor(width / 2);
    add(dx, dy, first, height);
    add(dx + first, dy, width - first, height);
  }
}

function occupiedBands(rectangles: Rectangle[]): Band[] {
  // Precision splits can create neighboring rectangles with identical columns.
  // Coalesce them before crossing row boundaries, including across statics.
  rectangles.sort(
    (a, b) => a.left - b.left || a.right - b.right || a.start - b.start
  );
  const merged: Rectangle[] = [];
  for (const rectangle of rectangles) {
    const previous = merged[merged.length - 1];
    if (
      previous &&
      previous.left === rectangle.left &&
      previous.right === rectangle.right &&
      previous.end >= rectangle.start
    ) {
      previous.end = Math.max(previous.end, rectangle.end);
    } else merged.push({ ...rectangle });
  }
  const boundaries = [
    ...new Set(merged.flatMap(rectangle => [rectangle.start, rectangle.end]))
  ].sort((a, b) => a - b);
  const bands: Band[] = [];
  for (let i = 1; i < boundaries.length; i++) {
    const start = boundaries[i - 1]!;
    const end = boundaries[i]!;
    const columns: Interval[] = [];
    for (let j = 0; j < merged.length; j++) {
      const rectangle = merged[j]!;
      if (rectangle.start <= start && rectangle.end >= end)
        insertInterval(columns, rectangle.left, rectangle.right);
    }
    if (columns.length > 0) bands.push({ start, end, columns });
  }
  return bands;
}

/** The first position at or after `position` that no static covers. */
function skipStatics(
  position: number,
  cols: number,
  lattices: Map<number, Band[]>
): number {
  let previous: number;
  do {
    previous = position;
    const fraction = position - Math.floor(position);
    const bands = lattices.get(fraction);
    if (!bands) return position;
    const row = Math.floor((position - fraction) / cols);
    const column = position - fraction - row * cols;
    for (let i = 0; i < bands.length; i++) {
      const band = bands[i]!;
      if (row < band.start) break;
      if (row >= band.end) continue;
      for (let j = 0; j < band.columns.length; j++) {
        const interval = band.columns[j]!;
        if (column < interval.start || column >= interval.end) continue;
        const steps =
          interval.start === 0 && interval.end === cols
            ? (band.end - row) * cols - column
            : interval.end - column;
        position = advanceRows(position, steps);
        break;
      }
      break;
    }
  } while (position !== previous);
  return position;
}

function compactWrap(layout: Layout, cols: number): LayoutItem[] {
  if (layout.length === 0) return [];

  // Reading order: by row, then column.
  const sorted = [...layout].sort((a, b) => a.y - b.y || a.x - b.x);

  const rectangles = new Map<number, Rectangle[]>();
  for (const item of sorted) {
    if (!item.static) continue;
    const width = Math.ceil(item.w);
    const height = Math.ceil(item.h);
    if (width > 0 && height > 0)
      addSampleRectangle(rectangles, item, cols, 0, 0, width, height);
  }
  const lattices = new Map<number, Band[]>();
  for (const [fraction, cells] of rectangles)
    lattices.set(fraction, occupiedBands(cells));

  const out: LayoutItem[] = new Array(layout.length);
  let position = 0;
  for (let i = 0; i < sorted.length; i++) {
    const sortedItem = sorted[i];
    if (sortedItem === undefined) continue;

    const l: Mutable<LayoutItem> = cloneLayoutItem(sortedItem);
    if (!l.static) {
      position = skipStatics(position, cols, lattices);
      // An item that would overflow the row starts the next one.
      if ((position % cols) + l.w > cols) {
        const nextRow = (Math.floor(position / cols) + 1) * cols;
        position = skipStatics(nextRow, cols, lattices);
      }
      l.x = position % cols;
      l.y = Math.floor(position / cols);
      position += l.w;
    }
    out[layout.indexOf(sortedItem)] = l;
    l.moved = false;
  }

  return out;
}

/** Works best with uniformly sized items; larger ones are kept within a row. */
export const wrapCompactor: Compactor = {
  type: "wrap",
  allowOverlap: false,
  compact(layout: Layout, cols: number): Layout {
    return compactWrap(normalizeLayoutGeometry(layout), cols);
  }
};

/**
 * @deprecated Removed in 3.0 (RGL_W016, docs/warnings.md). Use
 * `noOverlapCompactor`, which keeps positions as this variant does.
 */
export const wrapOverlapCompactor: Compactor = {
  ...wrapCompactor,
  allowOverlap: true,
  compact(layout: Layout, _cols: number): Layout {
    return cloneLayout(normalizeLayoutGeometry(layout));
  }
};
