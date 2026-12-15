/**
 * Composable position and size limits for drag/resize, at grid or item level.
 */

import type {
  LayoutItem,
  LayoutConstraint,
  ConstraintContext,
  ResizeHandleAxis
} from "./types.js";
import { clamp } from "./geometry/rect.js";
import { calcGridColWidth } from "./calculate.js";

function clampPosition(
  item: LayoutItem,
  x: number,
  y: number,
  cols: number,
  rows: number
): { x: number; y: number } {
  return {
    x: clamp(x, 0, Math.max(0, cols - item.w)),
    y: clamp(y, 0, Math.max(0, rows - item.h))
  };
}

/** A west or north resize grows toward 0, so the far edge is the limit there. */
function clampSize(
  item: LayoutItem,
  w: number,
  h: number,
  handle: ResizeHandleAxis,
  cols: number,
  rows: number
): { w: number; h: number } {
  const maxW = handle.includes("w") ? item.x + item.w : cols - item.x;
  const maxH = handle.includes("n") ? item.y + item.h : rows - item.y;
  return {
    w: clamp(w, 1, Math.max(1, maxW)),
    h: clamp(h, 1, Math.max(1, maxH))
  };
}

/** Rows that fit the container; maxRows for auto-height grids. */
function visibleRows({
  maxRows,
  containerHeight,
  rowHeight,
  margin
}: ConstraintContext): number {
  return containerHeight > 0
    ? Math.floor((containerHeight + margin[1]) / (rowHeight + margin[1]))
    : maxRows;
}

/** Keep items within the grid. The default position constraint. */
export const gridBounds: LayoutConstraint = {
  name: "gridBounds",
  constrainPosition: (item, x, y, { cols, maxRows }) =>
    clampPosition(item, x, y, cols, maxRows),
  constrainSize: (item, w, h, handle, { cols, maxRows }) =>
    clampSize(item, w, h, handle, cols, maxRows)
};

/** Enforce per-item minW/maxW/minH/maxH. Applied by default. */
export const minMaxSize: LayoutConstraint = {
  name: "minMaxSize",
  constrainSize: (item, w, h) => ({
    w: clamp(w, item.minW ?? 1, item.maxW ?? Infinity),
    h: clamp(h, item.minH ?? 1, item.maxH ?? Infinity)
  })
};

/**
 * Keep items within the visible container (replaces the legacy `isBounded`).
 * Unlike gridBounds, rows come from the container height, not maxRows.
 */
export const containerBounds: LayoutConstraint = {
  name: "containerBounds",
  constrainPosition: (item, x, y, context) =>
    clampPosition(item, x, y, context.cols, visibleRows(context)),
  constrainSize: (item, w, h, handle, context) =>
    clampSize(item, w, h, handle, context.cols, visibleRows(context))
};

/** Constrain x only. */
export const boundedX: LayoutConstraint = {
  name: "boundedX",
  constrainPosition: (item, x, y, { cols }) => ({
    x: clamp(x, 0, Math.max(0, cols - item.w)),
    y
  })
};

/** Constrain y only. */
export const boundedY: LayoutConstraint = {
  name: "boundedY",
  constrainPosition: (item, x, y, { maxRows }) => ({
    x,
    y: clamp(y, 0, Math.max(0, maxRows - item.h))
  })
};

/** Keep a width-to-height ratio in pixels (e.g. 16 / 9) during resize. */
export function aspectRatio(ratio: number): LayoutConstraint {
  return {
    name: `aspectRatio(${ratio})`,
    constrainSize(_item, w, _h, _handle, context) {
      const { cols, containerWidth, rowHeight, margin, maxRows } = context;
      // Preserve the existing omission of container padding (C-B12).
      // RGL-20 will make aspect-ratio sizing account for padding.
      const colWidth = calcGridColWidth({
        cols,
        containerWidth,
        rowHeight,
        margin,
        containerPadding: [0, 0],
        maxRows
      });
      const pixelHeight =
        (colWidth * w + margin[0] * Math.max(0, w - 1)) / ratio;
      const h = Math.max(
        1,
        Math.round((pixelHeight + margin[1]) / (rowHeight + margin[1]))
      );
      return { w, h };
    }
  };
}

/** Snap positions to multiples of `stepX` and `stepY` grid units. */
export function snapToGrid(
  stepX: number,
  stepY: number = stepX
): LayoutConstraint {
  if (stepX <= 0 || stepY <= 0) {
    throw new Error(
      `snapToGrid: step values must be positive (got stepX=${stepX}, stepY=${stepY})`
    );
  }
  return {
    name: `snapToGrid(${stepX}, ${stepY})`,
    constrainPosition: (_item, x, y) => ({
      x: Math.round(x / stepX) * stepX,
      y: Math.round(y / stepY) * stepY
    })
  };
}

/** Grid-wide minimum size. */
export function minSize(minW: number, minH: number): LayoutConstraint {
  return {
    name: `minSize(${minW}, ${minH})`,
    constrainSize: (_item, w, h) => ({
      w: Math.max(minW, w),
      h: Math.max(minH, h)
    })
  };
}

/** Grid-wide maximum size. */
export function maxSize(maxW: number, maxH: number): LayoutConstraint {
  return {
    name: `maxSize(${maxW}, ${maxH})`,
    constrainSize: (_item, w, h) => ({
      w: Math.min(maxW, w),
      h: Math.min(maxH, h)
    })
  };
}

export const defaultConstraints: LayoutConstraint[] = [gridBounds, minMaxSize];

/** Apply grid-level constraints in order, then the item's own. */
export function applyPositionConstraints(
  constraints: LayoutConstraint[],
  item: LayoutItem,
  x: number,
  y: number,
  context: ConstraintContext
): { x: number; y: number } {
  let result = { x, y };
  for (const list of [constraints, item.constraints ?? []]) {
    for (const constraint of list) {
      if (constraint.constrainPosition) {
        result = constraint.constrainPosition(
          item,
          result.x,
          result.y,
          context
        );
      }
    }
  }
  return result;
}

/** Apply grid-level constraints in order, then the item's own. */
export function applySizeConstraints(
  constraints: LayoutConstraint[],
  item: LayoutItem,
  w: number,
  h: number,
  handle: ResizeHandleAxis,
  context: ConstraintContext
): { w: number; h: number } {
  let result = { w, h };
  for (const list of [constraints, item.constraints ?? []]) {
    for (const constraint of list) {
      if (constraint.constrainSize) {
        result = constraint.constrainSize(
          item,
          result.w,
          result.h,
          handle,
          context
        );
      }
    }
  }
  return result;
}
