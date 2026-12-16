/**
 * Pure geometry and layout preview helpers for cross-grid item transfers.
 *
 * Every preview is computed purely from the target's clean pre-hover snapshot
 * so moving A -> B -> A inside any compactor (vertical, horizontal, wrap,
 * noCompactor) is 100% reversible and leaving restores the snapshot losslessly.
 */

import type { Compactor, Layout, LayoutItem } from "../../core/types.js";
import { calcXY, type PositionParams } from "../../core/calculate.js";
import { getAllCollisions } from "../../core/collision.js";
import { bottom, cloneLayout } from "../../core/layout.js";
import { moveWithoutMutation } from "../../core/interaction/resolveDrag.js";
import { computeDropPosition } from "../components/dropMath.js";

/** Base internal transient id for a hovering peer-grid ghost placeholder. */
export const TRANSFER_GHOST_ID = "__rgl-transfer-ghost__";

/**
 * Pick a transient ghost id guaranteed not to collide with any item in `layout`
 * or with an optional reserved id (such as the incoming dragged item's id).
 */
export function uniqueGhostId(layout: Layout, reservedId?: string): string {
  let id = TRANSFER_GHOST_ID;
  let suffix = 0;
  while (id === reservedId || layout.some(it => it.i === id)) {
    id = `${TRANSFER_GHOST_ID}:${++suffix}`;
  }
  return id;
}

/**
 * Clamp an incoming item's size and min/max constraints to the target grid's
 * column and row bounds so the committed item never violates target bounds.
 */
export function clampTransferredItem(
  item: LayoutItem,
  cols: number,
  maxRows: number
): LayoutItem {
  const maxW =
    item.maxW !== undefined && Number.isFinite(item.maxW)
      ? Math.min(item.maxW, cols)
      : item.maxW;
  const minW =
    item.minW !== undefined
      ? Math.min(item.minW, maxW ?? cols, cols)
      : undefined;
  let w = Math.min(item.w, maxW ?? cols, cols);
  if (minW !== undefined) w = Math.max(w, minW);

  const finiteMaxRows = Number.isFinite(maxRows);
  const maxH =
    item.maxH !== undefined && Number.isFinite(item.maxH)
      ? finiteMaxRows
        ? Math.min(item.maxH, maxRows)
        : item.maxH
      : item.maxH;
  const minH =
    item.minH !== undefined
      ? Math.min(
          item.minH,
          maxH ?? (finiteMaxRows ? maxRows : item.minH),
          finiteMaxRows ? maxRows : item.minH
        )
      : undefined;
  let h = Math.min(
    item.h,
    maxH ?? (finiteMaxRows ? maxRows : item.h),
    finiteMaxRows ? maxRows : item.h
  );
  if (minH !== undefined) h = Math.max(h, minH);

  return {
    ...item,
    w,
    h,
    ...(minW !== undefined ? { minW } : null),
    ...(maxW !== undefined ? { maxW } : null),
    ...(minH !== undefined ? { minH } : null),
    ...(maxH !== undefined ? { maxH } : null)
  };
}

/**
 * Compute target grid cell `(x, y)` for a dragged peer item.
 *
 * Uses the dragged DOM node's visual top-left rect when non-zero (preserving
 * the user's grab offset instead of recentering on the pointer), and falls
 * back to `computeDropPosition` when the node has a zero rect (e.g. jsdom).
 */
export function computeTransferCell(
  geometry: PositionParams,
  targetEl: HTMLElement,
  draggedNode: HTMLElement | null,
  clientX: number,
  clientY: number,
  w: number,
  h: number,
  transformScale: number,
  event: Event
): { x: number; y: number } {
  const nodeRect = draggedNode?.getBoundingClientRect();
  if (nodeRect && nodeRect.width > 0 && nodeRect.height > 0) {
    const targetRect = targetEl.getBoundingClientRect();
    const left = Math.max(
      0,
      (nodeRect.left - targetRect.left) / transformScale + targetEl.scrollLeft
    );
    const top = Math.max(
      0,
      (nodeRect.top - targetRect.top) / transformScale + targetEl.scrollTop
    );
    return calcXY(geometry, top, left, w, h);
  }
  return computeDropPosition({
    ...geometry,
    clientX,
    clientY,
    gridElement: targetEl,
    droppingItem: { w, h },
    event,
    transformScale
  }).calculatedXY;
}

/**
 * Purely compute a target preview layout from `snapshot` with `item` placed at
 * `(x, y)` under `id`. Returns `null` when the placement is blocked by
 * `preventCollision` or exceeds `maxRows`.
 */
export function computeTransferPlacement(
  snapshot: Layout,
  item: LayoutItem,
  id: string,
  x: number,
  y: number,
  cols: number,
  maxRows: number,
  compactor: Compactor,
  preventCollision: boolean,
  allowOverlap: boolean,
  isGhost: boolean
): { layout: Layout; landed: LayoutItem } | null {
  const clamped = clampTransferredItem(item, cols, maxRows);

  if (preventCollision && !allowOverlap) {
    const probe: LayoutItem = { ...clamped, i: id, x, y };
    if (getAllCollisions(snapshot, probe).length > 0) {
      return null;
    }
  }

  const wasStatic = Boolean(clamped.static);
  const entry: LayoutItem = {
    ...clamped,
    i: id,
    x,
    y: bottom(snapshot),
    static: false,
    ...(isGhost ? { isDraggable: false, isResizable: false } : null)
  };

  const working = [...cloneLayout(snapshot), entry];
  const moved = moveWithoutMutation(
    compactor.type,
    working,
    entry,
    x,
    y,
    true,
    preventCollision,
    allowOverlap
  );
  if (!isGhost && wasStatic) {
    const placedEntry = moved.find(it => it.i === id);
    if (placedEntry) (placedEntry as { static?: boolean }).static = true;
  }
  const compacted = compactor.compact(cloneLayout(moved), cols);
  const landed = compacted.find(it => it.i === id);
  if (!landed) return null;

  if (Number.isFinite(maxRows) && bottom(compacted) > maxRows) {
    return null;
  }

  return { layout: compacted, landed };
}
