import type {
  Breakpoint,
  Breakpoints,
  Layout,
  LayoutItem,
  ResponsiveLayouts
} from "./types.js";
import { devWarn, isDevelopment } from "./dev.js";

/** Absolute bound for rows and vertical dimensions supplied by a layout. */
export const MAX_GRID_ROWS = 10_000;

/** +Infinity is `upper`, other non-numbers are `lower`. */
function bounded(value: number, lower: number, upper: number): number {
  if (value === Infinity) return upper;
  if (typeof value !== "number" || !Number.isFinite(value)) return lower;
  return Math.max(lower, Math.min(value, upper));
}

/**
 * Zero, negative and non-finite sizes use 1 (they break layout math); a
 * positive fraction such as 0.5 is kept, as in 2.x before intake bounds.
 */
function size(value: number, upper: number): number {
  if (value === Infinity) return upper;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
    return 1;
  return Math.min(value, upper);
}

/** Any finite value up to `upper`, so `minW: 0` (no minimum) is kept. */
function minimum(value: number, upper: number): number {
  if (value === Infinity) return upper;
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  return Math.min(value, upper);
}

/**
 * Raise a maximum to its minimum, and keep it positive so a resize clamped to
 * it never reaches a zero or negative size. A maximum above the grid is kept,
 * so `maxW: Infinity` survives and a later, larger `cols` is not capped.
 */
function maximum(value: number, min: number | undefined): number {
  const lower = min ?? 0;
  const raised =
    typeof value !== "number" || Number.isNaN(value) || value < lower
      ? lower
      : value;
  return raised > 0 ? raised : Math.max(1, min ?? 1);
}

/**
 * Bound untrusted layout geometry without mutating the input; an unchanged
 * layout is returned as-is. w is in (0, cols], x in [0, cols-w], h in
 * (0, rows] and finite y in [0, rows], where rows is MAX_GRID_ROWS or a smaller
 * maxRows. Positive fractions are kept, other bad sizes become 1, and
 * `y: Infinity` stays as "place at bottom". Without `cols`, only y, h, minH and
 * maxH are bounded. Clamped x/y/w/h warns RGL_W002 and duplicate ids RGL_W007,
 * in development; bounding min/max alone is silent. Intake bounds only:
 * collision resolution can stack items below them.
 */
export function validateLayoutInput(
  layout: Layout,
  bounds: { cols: number | undefined; maxRows?: number }
): Layout {
  return boundLayoutInput(layout, bounds, null);
}

/**
 * validateLayoutInput with warnings deduplicated per `warnScope` (a grid or
 * hook instance); `false` bounds silently, for state the grid produced itself.
 * Internal.
 */
export function boundLayoutInput(
  layout: Layout,
  { cols, maxRows = Infinity }: { cols: number | undefined; maxRows?: number },
  warnScope: object | null | false
): Layout {
  const hasCols = cols !== undefined;
  const widthLimit = hasCols && Number.isFinite(cols) ? Math.max(1, cols) : 1;
  const rowLimit = Number.isFinite(maxRows)
    ? Math.max(1, Math.min(MAX_GRID_ROWS, maxRows))
    : MAX_GRID_ROWS;
  let output: LayoutItem[] | undefined;
  let geometryClamped = false;
  // Duplicate ids collide as one item (C-B14). Checked in development only.
  const seen = isDevelopment() ? new Set<string>() : undefined;
  let duplicate: string | undefined;
  for (let index = 0; index < layout.length; index++) {
    const item = layout[index];
    if (item === undefined) continue;
    if (seen) {
      if (duplicate === undefined && seen.has(item.i)) duplicate = item.i;
      seen.add(item.i);
    }
    const w = hasCols ? size(item.w, widthLimit) : item.w;
    const h = size(item.h, rowLimit);
    const x = hasCols ? bounded(item.x, 0, widthLimit - w) : item.x;
    const y = item.y === Infinity ? Infinity : bounded(item.y, 0, rowLimit);
    const minW =
      item.minW === undefined || !hasCols
        ? item.minW
        : minimum(item.minW, widthLimit);
    const maxW =
      item.maxW === undefined || !hasCols
        ? item.maxW
        : maximum(item.maxW, minW);
    const minH =
      item.minH === undefined ? undefined : minimum(item.minH, rowLimit);
    const maxH = item.maxH === undefined ? undefined : maximum(item.maxH, minH);
    const moved = x !== item.x || y !== item.y || w !== item.w || h !== item.h;
    if (
      !moved &&
      minW === item.minW &&
      maxW === item.maxW &&
      minH === item.minH &&
      maxH === item.maxH
    )
      continue;
    geometryClamped ||= moved;
    output ??= Array.from(layout);
    const normalized: LayoutItem = { ...item, x, y, w, h };
    if (minW !== undefined) normalized.minW = minW;
    if (maxW !== undefined) normalized.maxW = maxW;
    if (minH !== undefined) normalized.minH = minH;
    if (maxH !== undefined) normalized.maxH = maxH;
    output[index] = normalized;
  }
  if (warnScope === false) return output ?? layout;
  if (geometryClamped) {
    devWarn(
      warnScope,
      "RGL_W002",
      "ReactGridLayout: layout input was clamped to grid bounds."
    );
  }
  if (duplicate !== undefined) {
    devWarn(
      warnScope,
      "RGL_W007",
      `ReactGridLayout: layout contains more than one item with i ${JSON.stringify(duplicate)}. ` +
        "Items that share an id collide as one item; give each a unique i."
    );
  }
  return output ?? layout;
}

/** Validate stored breakpoint layouts before any responsive generation/compaction. */
export function validateResponsiveLayoutsInput<B extends Breakpoint>(
  layouts: ResponsiveLayouts<B>,
  cols: Breakpoints<B>,
  maxRows = Infinity,
  warnScope: object | null = null
): ResponsiveLayouts<B> {
  let output: ResponsiveLayouts<B> | undefined;
  for (const bp in layouts) {
    const layout = layouts[bp];
    // Saved keys can outlive their column configuration. Their rows are
    // bounded now; their columns are bounded when the breakpoint renders.
    if (!layout) continue;
    const validated = boundLayoutInput(
      layout,
      { cols: cols[bp], maxRows },
      warnScope
    );
    if (validated !== layout) {
      output ??= { ...layouts };
      output[bp] = validated;
    }
  }
  return output ?? layouts;
}
