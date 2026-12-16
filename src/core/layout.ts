/**
 * Layout queries and edits. Functions that return a layout leave their input
 * untouched, with three exceptions that keep their 2.x contract until 3.0:
 * `moveElement`, `correctBounds` and `moveElementAwayFromCollision` write into
 * the items they are given.
 */

import type { CompactType, Layout, LayoutItem, Mutable } from "./types.js";
import { normalizeLayoutGeometryInPlace } from "./geometry/normalize.js";
import { DragResolver } from "./interaction/resolveDrag.js";

/** The lowest occupied row edge (y + h), or 0 for an empty layout. */
export function bottom(layout: Layout): number {
  let max = 0;
  for (let i = 0; i < layout.length; i++) {
    const item = layout[i];
    if (item !== undefined && item.y + item.h > max) max = item.y + item.h;
  }
  return max;
}

export function getLayoutItem(
  layout: Layout,
  id: string
): LayoutItem | undefined {
  for (let i = 0; i < layout.length; i++) {
    const item = layout[i];
    if (item !== undefined && item.i === id) return item;
  }
  return undefined;
}

export function getStatics(layout: Layout): LayoutItem[] {
  return layout.filter((l): l is LayoutItem => l.static === true);
}

/** Copy the known layout fields; `moved` and `static` become booleans. */
export function cloneLayoutItem(layoutItem: LayoutItem): LayoutItem {
  return {
    i: layoutItem.i,
    x: layoutItem.x,
    y: layoutItem.y,
    w: layoutItem.w,
    h: layoutItem.h,
    minW: layoutItem.minW,
    maxW: layoutItem.maxW,
    minH: layoutItem.minH,
    maxH: layoutItem.maxH,
    moved: Boolean(layoutItem.moved),
    static: Boolean(layoutItem.static),
    isDraggable: layoutItem.isDraggable,
    isResizable: layoutItem.isResizable,
    resizeHandles: layoutItem.resizeHandles,
    constraints: layoutItem.constraints,
    isBounded: layoutItem.isBounded
  };
}

export function cloneLayout(layout: Layout): LayoutItem[] {
  const newLayout: LayoutItem[] = new Array(layout.length);
  for (let i = 0; i < layout.length; i++) {
    const item = layout[i];
    if (item !== undefined) newLayout[i] = cloneLayoutItem(item);
  }
  return newLayout;
}

/** A new layout with the item sharing `layoutItem.i` replaced by it. */
export function modifyLayout(
  layout: Layout,
  layoutItem: LayoutItem
): LayoutItem[] {
  const newLayout: LayoutItem[] = new Array(layout.length);
  for (let i = 0; i < layout.length; i++) {
    const item = layout[i];
    if (item !== undefined)
      newLayout[i] = layoutItem.i === item.i ? layoutItem : item;
  }
  return newLayout;
}

/**
 * Pass a clone of the item with id `itemKey` to `cb` and put the result in a
 * new layout. The returned item is null if the id is not found.
 */
export function withLayoutItem(
  layout: Layout,
  itemKey: string,
  cb: (item: LayoutItem) => LayoutItem
): [LayoutItem[], LayoutItem | null] {
  const found = getLayoutItem(layout, itemKey);
  if (!found) return [[...layout], null];
  const item = cb(cloneLayoutItem(found));
  return [modifyLayout(layout, item), item];
}

/** Preserve the rounding of repeated y++ while skipping whole unit ranges. */
export function advanceRows(y: number, steps: number): number {
  if (Number.isInteger(y) || !Number.isFinite(steps)) return y + steps;
  if (y < 0) {
    const advance = Math.min(steps, Math.ceil(-y));
    y += advance;
    steps -= advance;
  }
  while (steps > 0) {
    if (Number.isInteger(y)) return y + steps;
    const boundary = y < 1 ? 1 : 2 ** (Math.floor(Math.log2(y)) + 1);
    const withinRange = Math.min(steps, Math.ceil(boundary - y) - 1);
    if (withinRange > 0) {
      y += withinRange;
      steps -= withinRange;
    }
    if (steps > 0) {
      y++;
      steps--;
    }
  }
  return y;
}

type StaticBlocker = { item: LayoutItem; order: number };

/**
 * Move a static item down past every collider, as repeated getFirstCollision
 * jumps would, in one row-ordered sweep.
 */
function correctStatic(item: Mutable<LayoutItem>, colliders: Layout): void {
  const blockers: StaticBlocker[] = [];
  for (let order = 0; order < colliders.length; order++) {
    const other = colliders[order]!;
    if (other.i === item.i) continue;
    if (other.x + other.w <= item.x || other.x >= item.x + item.w) continue;
    blockers.push({ item: other, order });
  }
  blockers.sort((a, b) => a.item.y - b.item.y);
  // Blockers reached so far, in collider order.
  const active: StaticBlocker[] = [];
  let next = 0;
  for (;;) {
    for (
      ;
      next < blockers.length && !(item.y + item.h <= blockers[next]!.item.y);
      next++
    ) {
      const blocker = blockers[next]!;
      let low = 0;
      let high = active.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (active[mid]!.order < blocker.order) low = mid + 1;
        else high = mid;
      }
      active.splice(low, 0, blocker);
    }
    while (active.length > 0 && item.y >= active[0]!.item.y + active[0]!.item.h)
      active.shift();
    const collision = active[0]?.item;
    if (collision === undefined) return;
    // Keep the original collider priority and subtraction order: decimal
    // rounding can change ceil(end - y), even when interval unions agree.
    item.y = advanceRows(
      item.y,
      Math.max(1, Math.ceil(collision.y + collision.h - item.y))
    );
  }
}

/**
 * Fit items into `cols` and move colliding statics down. **Mutates the items in
 * place** and returns the same array.
 */
export function correctBounds(
  layout: Mutable<LayoutItem>[],
  bounds: { cols: number }
): LayoutItem[] {
  // Bounds correction resolves append sentinels in its existing traversal order.
  normalizeLayoutGeometryInPlace(layout, false);
  const collidesWith = getStatics(layout);

  for (let i = 0; i < layout.length; i++) {
    const l = layout[i];
    if (l === undefined) continue;
    if (l.x + l.w > bounds.cols) l.x = bounds.cols - l.w;
    if (l.x < 0) {
      l.x = 0;
      l.w = bounds.cols;
    }
    // y: Infinity ("append to bottom") must not survive into rendering math,
    // or the item renders at the top-left and overlaps (#2161).
    if (l.y === Infinity) {
      l.y = bottom(collidesWith.filter(item => Number.isFinite(item.y)));
    }
    if (l.static) correctStatic(l, collidesWith);
    else collidesWith.push(l);
  }

  return layout;
}

/**
 * Move an item, pushing whatever it collides with, without compacting.
 * **Mutates `l` and the items it pushes**: pass the item from `layout` itself,
 * and clone the layout first to keep the input intact.
 *
 * @deprecated Removed in 3.0; see the 3.0 migration guide.
 */
export function moveElement(
  layout: Layout,
  l: LayoutItem,
  x: number | undefined,
  y: number | undefined,
  isUserAction: boolean | undefined,
  preventCollision: boolean | undefined,
  compactType: CompactType,
  _cols: number,
  allowOverlap?: boolean
): LayoutItem[] {
  return new DragResolver(compactType).move(
    layout,
    l,
    x,
    y,
    isUserAction,
    preventCollision,
    allowOverlap
  ) as LayoutItem[];
}

/**
 * Move `itemToMove` up/left of `collidesWith` if there is room, else
 * down/right. **Mutates** it and the items it pushes.
 *
 * @deprecated Removed in 3.0; see the 3.0 migration guide.
 */
export function moveElementAwayFromCollision(
  layout: Layout,
  collidesWith: LayoutItem,
  itemToMove: LayoutItem,
  isUserAction: boolean | undefined,
  compactType: CompactType,
  _cols: number
): LayoutItem[] {
  return new DragResolver(compactType).moveAway(
    layout,
    collidesWith,
    itemToMove,
    isUserAction
  ) as LayoutItem[];
}

/**
 * Throw unless every item has numeric, non-NaN `x`, `y`, `w`, `h` and a string
 * `i` when present. Nothing is changed; `validateLayoutInput` repairs instead.
 */
export function assertLayoutStructure(
  layout: Layout,
  contextName: string = "Layout"
): void {
  if (!Array.isArray(layout)) {
    throw new Error(`${contextName} must be an array!`);
  }

  for (let i = 0; i < layout.length; i++) {
    const item = layout[i];
    if (item === undefined) continue;

    for (const key of ["x", "y", "w", "h"] as const) {
      const value = item[key];
      if (typeof value !== "number" || Number.isNaN(value)) {
        throw new Error(
          `ReactGridLayout: ${contextName}[${i}].${key} must be a number! ` +
            `Received: ${String(value)} (${typeof value})`
        );
      }
    }

    if (item.i !== undefined && typeof item.i !== "string") {
      throw new Error(
        `ReactGridLayout: ${contextName}[${i}].i must be a string! ` +
          `Received: ${String(item.i)} (${typeof item.i})`
      );
    }
  }
}

/**
 * @deprecated RGL_W013, removed in 3.0. Use `assertLayoutStructure`, not
 * `validateLayoutInput`, which repairs input instead of throwing.
 */
export function validateLayout(
  layout: Layout,
  contextName: string = "Layout"
): void {
  assertLayoutStructure(layout, contextName);
}
