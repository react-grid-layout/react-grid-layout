import type { Compactor, Layout, LayoutItem } from "../types.js";
import { normalizeLayoutGeometry } from "../geometry/normalize.js";
import { HORIZONTAL, type Axis } from "../geometry/axis.js";
import { collides, getFirstCollision } from "../collision.js";
import { advanceRows, bottom, cloneLayoutItem, getStatics } from "../layout.js";
import { LaneIndex, indexable } from "./cellIndex.js";

interface CollisionContext {
  readonly layout: Layout;
  readonly firstIndices: ReadonlyMap<string, number>;
  readonly hasStatics: boolean;
  /** Set for integer layouts with statics, whose scans have no early break. */
  readonly pending?: LaneIndex;
}

function firstPositions<Key>(
  layout: Layout,
  key: (item: LayoutItem) => Key
): Map<Key, number> {
  const positions = new Map<Key, number>();
  for (let i = 0; i < layout.length; i++) {
    const item = layout[i];
    if (item === undefined) continue;
    const itemKey = key(item);
    if (!positions.has(itemKey)) positions.set(itemKey, i);
  }
  return positions;
}

function collisionContext(
  layout: Layout,
  hasStatics = getStatics(layout).length > 0,
  pending?: LaneIndex
): CollisionContext {
  const firstIndices = firstPositions(layout, item => item.i);
  return { layout, firstIndices, hasStatics, pending };
}

export function resolveClassicCollision(
  layout: Layout,
  item: LayoutItem,
  moveToCoord: number,
  axis: Axis,
  hasStatics?: boolean
): void {
  const context = collisionContext(layout, hasStatics);
  const index = context.firstIndices.get(item.i) ?? -1;
  resolveCollision(context, item, moveToCoord, axis, index);
}

/** Push the later items that collide one step ahead, then place `item`. */
function resolveCollision(
  context: CollisionContext,
  item: LayoutItem,
  moveToCoord: number,
  axis: Axis,
  itemIndex: number
): void {
  const { layout } = context;
  const pending = context.pending; // does not track the clone being compacted
  const tracked = pending !== undefined && layout[itemIndex] === item;
  if (tracked) pending.remove(itemIndex);
  item[axis.pos] += 1;

  const indexed = pending?.collisionsAfter(item, itemIndex);
  const count = indexed ? indexed.length : layout.length - itemIndex - 1;
  for (let k = 0; k < count; k++) {
    const other = layout[indexed ? indexed[k]! : itemIndex + 1 + k];
    if (other === undefined || other.static) continue;
    // Both axes keep the y-based break because it affects classic output.
    if (!indexed && !context.hasStatics && other.y > item.y + item.h) break;
    if (!collides(item, other)) continue;
    resolveCollision(
      context,
      other,
      moveToCoord + item[axis.size],
      axis,
      context.firstIndices.get(other.i) ?? -1
    );
  }

  item[axis.pos] = moveToCoord;
  if (tracked) pending.add(itemIndex);
}

function firstCollision(
  compareWith: Layout,
  item: LayoutItem,
  placed: LaneIndex | undefined
): LayoutItem | undefined {
  return placed
    ? placed.firstCollision(item)
    : getFirstCollision(compareWith, item);
}

function moveTowardOrigin(
  compareWith: Layout,
  item: LayoutItem,
  axis: Axis,
  placed?: LaneIndex
): void {
  const start = item[axis.pos];
  if (!(start > 0) || firstCollision(compareWith, item, placed)) return;
  if (placed) {
    item[axis.pos] = placed.stopPosition(item);
    return;
  }
  let steps = Math.ceil(start);
  for (let i = 0; i < compareWith.length; i++) {
    const other = compareWith[i];
    if (other !== undefined)
      steps = reachSteps(item, other, axis, start, steps);
  }
  item[axis.pos] = start - steps;
}

/** Steps toward the origin `item` may take, given one more blocker. */
function reachSteps(
  item: LayoutItem,
  other: LayoutItem,
  axis: Axis,
  start: number,
  steps: number
): number {
  if (other.i === item.i) return steps;
  if (item[axis.cross] + item[axis.crossSize] <= other[axis.cross])
    return steps;
  if (item[axis.cross] >= other[axis.cross] + other[axis.crossSize])
    return steps;

  // Positions are sampled at start, start - 1, ... A fractional blocker between
  // samples must not stop an item that would step over it.
  const distance = Math.max(
    1,
    Math.floor(start - (other[axis.pos] + other[axis.size])) + 1
  );
  if (distance >= steps) return steps;
  const position = start - distance;
  if (position + item[axis.size] <= other[axis.pos]) return steps;
  if (position >= other[axis.pos] + other[axis.size]) return steps;
  return distance;
}

/** The first y++ sample at or below the bottom of `blocker`. */
function rowPast(y: number, blocker: LayoutItem): number {
  const end = blocker.y + blocker.h;
  let steps = Math.max(1, Math.ceil(end - y));
  // ceil subtracts in floating point and can land a sample late (2.7 - 1.7 > 1).
  while (steps > 1 && steps - 1 < steps && advanceRows(y, steps - 1) >= end)
    steps--;
  const next = advanceRows(y, steps);
  return next > y ? next : end;
}

/**
 * The first row from `item.y` down where resolveCollision, probing one column
 * past a wrapped item, could push a later item. May answer early, never late.
 */
function pushRow(context: CollisionContext, item: LayoutItem): number {
  const { layout, hasStatics } = context;
  const left = item.x + 1;
  const right = left + item.w;
  let stop = Infinity;
  // Without statics the scan breaks at the first item below the probe, so later
  // items are out of reach until the probe gets down to it.
  let barrier = -Infinity;
  let i = (context.firstIndices.get(item.i) ?? -1) + 1;
  for (; i < layout.length; i++) {
    const other = layout[i];
    if (other === undefined || other.static) continue;
    const from = Math.max(other.y, barrier) - item.h;
    if (!hasStatics) barrier = Math.max(barrier, other.y);
    if (other.i === item.i || other.x >= right || other.x + other.w <= left)
      continue;
    if (other.y + other.h > Math.max(from, item.y)) stop = Math.min(stop, from);
  }
  if (stop === Infinity) return stop;
  if (!(stop > item.y)) return item.y;
  return advanceRows(item.y, Math.max(0, Math.floor(stop - item.y) - 1));
}

/** Move an item that overflows the grid to the right end of the next row. */
function wrapOverflow(
  compareWith: Layout,
  item: LayoutItem,
  cols: number,
  context: CollisionContext,
  placed: LaneIndex | undefined
): void {
  if (!(item.x + item.w > cols)) return;
  item.x = cols - item.w;
  const prevY = item.y;
  item.y++;

  // A row where the item still collides, and can push nothing, would only wrap
  // again: jump past the blocker. Without this, work grows with row distance.
  let blocker = firstCollision(compareWith, item, placed);
  if (blocker !== undefined) {
    const rawStop = pushRow(context, item);
    // Above 2^53, y++ cannot advance by 1, so stopping short of rowPast stalls.
    const stop = rawStop + 1 > rawStop ? rawStop : Infinity;
    while (
      blocker !== undefined &&
      item.y < stop &&
      blocker.x + blocker.w + item.w > cols
    ) {
      const next = Math.min(stop, rowPast(item.y, blocker));
      if (!(next > item.y)) break;
      item.y = next;
      blocker = firstCollision(compareWith, item, placed);
    }
  }
  if (item.y === prevY && blocker !== undefined) {
    const past = rowPast(item.y, blocker);
    if (past > item.y) item.y = past;
  }
  moveTowardOrigin(compareWith, item, HORIZONTAL, placed);
}

export function compactItem(
  compareWith: Layout,
  item: LayoutItem,
  fullLayout: Layout,
  axis: Axis,
  cols: number,
  maxY: number,
  context?: CollisionContext,
  placed?: LaneIndex
): LayoutItem {
  item.x = Math.max(item.x, 0);
  item.y = Math.max(item.y, 0);
  if (axis.pos === "y") item[axis.pos] = Math.min(maxY, item[axis.pos]);

  moveTowardOrigin(compareWith, item, axis, placed);

  let collision: LayoutItem | undefined;
  while (
    (collision = firstCollision(compareWith, item, placed)) !== undefined
  ) {
    context ??= collisionContext(fullLayout);
    resolveCollision(
      context,
      item,
      collision[axis.pos] + collision[axis.size],
      axis,
      context.firstIndices.get(item.i) ?? -1
    );
    if (axis.pos === "x")
      wrapOverflow(compareWith, item, cols, context, placed);
  }

  item[axis.pos] = Math.max(item[axis.pos], 0);
  return item;
}

export function classicCompactor(axis: Axis): Compactor {
  return {
    type: axis.pos === "y" ? "vertical" : "horizontal",
    allowOverlap: false,

    compact(layout: Layout, cols: number): Layout {
      layout = normalizeLayoutGeometry(layout);
      const compareWith = getStatics(layout);
      const hasStatics = compareWith.length > 0;
      let maxY = axis.pos === "y" ? bottom(compareWith) : 0;
      const sorted = [...layout].sort(axis.compare);
      const originalIndices = firstPositions(layout, item => item);
      const indexed =
        indexable(sorted, cols) && LaneIndex.worthwhile(sorted, axis);
      const placed = indexed
        ? new LaneIndex(compareWith, axis, sorted.length)
        : undefined;
      const pending =
        indexed && hasStatics
          ? new LaneIndex(sorted, axis, sorted.length)
          : undefined;
      for (let i = 0; i < compareWith.length; i++) placed?.add(i);
      for (let i = 0; pending && i < sorted.length; i++)
        if (!sorted[i]!.static) pending.add(i);
      const context = collisionContext(sorted, hasStatics, pending);
      const out: LayoutItem[] = new Array(layout.length);

      for (let i = 0; i < sorted.length; i++) {
        const sortedItem = sorted[i];
        if (sortedItem === undefined) continue;

        const item = cloneLayoutItem(sortedItem);
        if (!item.static) {
          compactItem(
            compareWith,
            item,
            sorted,
            axis,
            cols,
            maxY,
            context,
            placed
          );
          if (axis.pos === "y") maxY = Math.max(maxY, item.y + item.h);
          compareWith.push(item);
          placed?.add(compareWith.length - 1);
        }

        // Repeated references keep the first output slot, matching indexOf.
        out[originalIndices.get(sortedItem) ?? -1] = item;
        item.moved = false;
      }

      return out;
    }
  };
}
