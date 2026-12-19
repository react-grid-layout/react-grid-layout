/**
 * Turns a viewport point (HTML5 drag-over or touch) into the dropping
 * placeholder's pixel and grid position. Geometry only: the caller decides
 * whether to create or update the placeholder.
 */

import type { DroppingPosition } from "../../core/types.js";
import {
  calcXY,
  calcGridColWidth,
  calcGridItemWHPx,
  type PositionParams
} from "../../core/calculate.js";

export interface DropPositionInput extends PositionParams {
  clientX: number;
  clientY: number;
  /** Source of getBoundingClientRect and the scroll offset. */
  gridElement: HTMLElement;
  droppingItem: { w: number; h: number };
  /** The native drag or touch event carried on the DroppingPosition. */
  event: Event;
  /** Cursor offset from onDragOver; the item is centered under the cursor. */
  dragOffsetX?: number;
  dragOffsetY?: number;
  transformScale: number;
}

export interface DropPositionResult {
  newDroppingPosition: DroppingPosition;
  calculatedXY: { x: number; y: number };
}

/** The rect starts at the outer border. Grid items start just inside it. */
export function viewportToGrid(
  grid: HTMLElement,
  clientX: number,
  clientY: number,
  scale: number
) {
  const rect = grid.getBoundingClientRect();
  // Both scroll offsets (#2143) and borders are in unscaled pixels.
  return {
    left:
      (clientX - rect.left) / scale + (grid.scrollLeft ?? 0) - grid.clientLeft,
    top: (clientY - rect.top) / scale + (grid.scrollTop ?? 0) - grid.clientTop
  };
}

export function computeDropPosition(
  input: DropPositionInput
): DropPositionResult {
  const { clientX, clientY, gridElement, droppingItem, event, transformScale } =
    input;
  const { dragOffsetX = 0, dragOffsetY = 0, ...positionParams } = input;
  const { margin, rowHeight } = positionParams;

  const point = viewportToGrid(gridElement, clientX, clientY, transformScale);
  const colWidth = calcGridColWidth(positionParams);
  const itemWidth = calcGridItemWHPx(droppingItem.w, colWidth, margin[0]);
  const itemHeight = calcGridItemWHPx(droppingItem.h, rowHeight, margin[1]);

  const left = Math.max(0, point.left + dragOffsetX - itemWidth / 2);
  const top = Math.max(0, point.top + dragOffsetY - itemHeight / 2);

  return {
    newDroppingPosition: { left, top, e: event },
    calculatedXY: calcXY(
      positionParams,
      top,
      left,
      droppingItem.w,
      droppingItem.h
    )
  };
}
