/** Conversions between grid units and pixels. */

import type { GridDirection, Position, ResizeHandleAxis } from "./types.js";
import { clamp } from "./geometry/rect.js";

export { clamp } from "./geometry/rect.js";

export interface PositionParams {
  readonly margin: readonly [number, number];
  readonly containerPadding: readonly [number, number];
  readonly containerWidth: number;
  readonly cols: number;
  readonly rowHeight: number;
  readonly maxRows: number;
  readonly direction?: GridDirection;
}

/** Width of one grid column in pixels. */
export function calcGridColWidth(positionParams: PositionParams): number {
  const { margin, containerPadding, containerWidth, cols } = positionParams;
  return (
    (containerWidth - margin[0] * (cols - 1) - containerPadding[0] * 2) / cols
  );
}

/** Pixel size of `gridUnits` columns or rows, including inner margins. */
export function calcGridItemWHPx(
  gridUnits: number,
  colOrRowSize: number,
  marginPx: number
): number {
  // 0 * Infinity === NaN, which causes problems with resize constraints
  if (!Number.isFinite(gridUnits)) return gridUnits;
  return Math.round(
    colOrRowSize * gridUnits + Math.max(0, gridUnits - 1) * marginPx
  );
}

/**
 * Pixel position of a grid item. Drag and resize positions, when given, are
 * used exactly in place of the grid-unit values.
 */
export function calcGridItemPosition(
  positionParams: PositionParams,
  x: number,
  y: number,
  w: number,
  h: number,
  dragPosition?: { top: number; left: number } | null,
  resizePosition?: {
    top: number;
    left: number;
    height: number;
    width: number;
  } | null
): Position {
  const { margin, containerPadding, rowHeight } = positionParams;
  const colWidth = calcGridColWidth(positionParams);
  const exact = dragPosition || resizePosition;

  let width = resizePosition
    ? Math.round(resizePosition.width)
    : calcGridItemWHPx(w, colWidth, margin[0]);
  let height = resizePosition
    ? Math.round(resizePosition.height)
    : calcGridItemWHPx(h, rowHeight, margin[1]);
  const top = Math.round(
    exact ? exact.top : (rowHeight + margin[1]) * y + containerPadding[1]
  );
  let left = Math.round(
    exact ? exact.left : (colWidth + margin[0]) * x + containerPadding[0]
  );

  // At rest, size the item to where its neighbor starts, so rounding does not
  // make the gap differ from the margin.
  if (!exact) {
    if (Number.isFinite(w)) {
      const next = Math.round(
        (colWidth + margin[0]) * (x + w) + containerPadding[0]
      );
      const gap = next - left - width;
      if (gap !== margin[0]) width += gap - margin[0];
    }
    if (Number.isFinite(h)) {
      const next = Math.round(
        (rowHeight + margin[1]) * (y + h) + containerPadding[1]
      );
      const gap = next - top - height;
      if (gap !== margin[1]) height += gap - margin[1];
    }
    if (positionParams.direction === "rtl") {
      left = Math.round(positionParams.containerWidth) - left - width;
    }
  }

  return { top, left, width, height };
}

/** Grid coordinates of a pixel position, unclamped. */
export function calcXYRaw(
  positionParams: PositionParams,
  top: number,
  left: number,
  w = 1
): { x: number; y: number } {
  const { margin, containerPadding, rowHeight, containerWidth, direction } =
    positionParams;
  const colWidth = calcGridColWidth(positionParams);
  const logicalLeft =
    direction === "rtl"
      ? containerWidth - left - calcGridItemWHPx(w, colWidth, margin[0])
      : left;
  return {
    x: Math.round((logicalLeft - containerPadding[0]) / (colWidth + margin[0])),
    y: Math.round((top - containerPadding[1]) / (rowHeight + margin[1]))
  };
}

/** Grid coordinates of a pixel position, clamped to the grid for a w by h item. */
export function calcXY(
  positionParams: PositionParams,
  top: number,
  left: number,
  w: number,
  h: number
): { x: number; y: number } {
  const { x, y } = calcXYRaw(positionParams, top, left, w);
  return {
    x: clamp(x, 0, positionParams.cols - w),
    y: clamp(y, 0, positionParams.maxRows - h)
  };
}

function rawWH(
  positionParams: PositionParams,
  width: number,
  height: number
): { w: number; h: number } {
  const { margin, rowHeight } = positionParams;
  const colWidth = calcGridColWidth(positionParams);
  return {
    w: Math.round((width + margin[0]) / (colWidth + margin[0])),
    h: Math.round((height + margin[1]) / (rowHeight + margin[1]))
  };
}

/** Grid size of pixel dimensions, clamped for the handle being dragged. */
export function calcWH(
  positionParams: PositionParams,
  width: number,
  height: number,
  x: number,
  y: number,
  handle: ResizeHandleAxis
): { w: number; h: number } {
  const { maxRows, cols } = positionParams;
  const { w, h } = rawWH(positionParams, width, height);
  // West and north handles move x or y, so those do not limit the size.
  return {
    w: clamp(w, 0, handle.includes("w") ? cols : cols - x),
    h: clamp(h, 0, handle.includes("n") ? maxRows : maxRows - y)
  };
}

/** Grid size of pixel dimensions, unclamped apart from a minimum of 1. */
export function calcWHRaw(
  positionParams: PositionParams,
  width: number,
  height: number
): { w: number; h: number } {
  const { w, h } = rawWH(positionParams, width, height);
  return { w: Math.max(1, w), h: Math.max(1, h) };
}

/** Measurements for drawing a grid background. */
export interface GridCellDimensions {
  readonly cellWidth: number;
  readonly cellHeight: number;
  /** From the container edge to the first cell */
  readonly offsetX: number;
  readonly offsetY: number;
  readonly gapX: number;
  readonly gapY: number;
  readonly cols: number;
  readonly containerWidth: number;
}

export interface GridCellConfig {
  /** Container width in pixels */
  width: number;
  cols: number;
  rowHeight: number;
  /** [x, y] between items */
  margin?: readonly [number, number];
  /** Defaults to margin */
  containerPadding?: readonly [number, number] | null;
}

/** Cell dimensions and offsets that align with the grid's items. */
export function calcGridCellDimensions(
  config: GridCellConfig
): GridCellDimensions {
  const {
    width,
    cols,
    rowHeight,
    margin = [10, 10],
    containerPadding
  } = config;
  const padding = containerPadding ?? margin;
  // Not routed through calcGridColWidth: that subtracts margins before padding,
  // and floating-point subtraction is not associative. Unifying the two is a
  // golden diff for the GridBackground rewrite (RFC 0003 RGL-34).
  const cellWidth = (width - padding[0] * 2 - margin[0] * (cols - 1)) / cols;

  return {
    cellWidth,
    cellHeight: rowHeight,
    offsetX: padding[0],
    offsetY: padding[1],
    gapX: margin[0],
    gapY: margin[1],
    cols,
    containerWidth: width
  };
}
