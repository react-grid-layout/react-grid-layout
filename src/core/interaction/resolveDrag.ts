import type { CompactType, Layout, LayoutItem } from "../types.js";
import { cloneLayout } from "../layout.js";
import { DragCollisionIndex } from "./dragCollisionIndex.js";

function shallowEqual(a: LayoutItem, b: LayoutItem): boolean {
  const keys = Object.keys(a) as (keyof LayoutItem)[];
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      key =>
        Object.prototype.hasOwnProperty.call(b, key) &&
        Object.is(a[key], b[key])
    )
  );
}

/**
 * Run a drag move without writing `layout` or `l`. Items are copied on first
 * write, so untouched items keep their identity, and a rejected move that
 * changed nothing returns `layout` itself. A detached copy of a layout item
 * stands for that item, matched by id (C-B16).
 */
export function moveWithoutMutation(
  compactType: CompactType,
  layout: Layout,
  l: LayoutItem,
  x: number | undefined,
  y: number | undefined,
  isUserAction: boolean | undefined,
  preventCollision: boolean | undefined,
  allowOverlap?: boolean
): LayoutItem[] {
  const entry = layout.includes(l)
    ? l
    : (layout.find(item => item !== undefined && item.i === l.i) ?? l);

  if (entry.static && entry.isDraggable !== true) return [...layout];
  if (entry.y === y && entry.x === x) return [...layout];

  // slice() keeps holes and repeated references.
  const working = layout.slice();
  const originals = new Map<LayoutItem, LayoutItem>();
  const result = new DragResolver(compactType, originals).move(
    working,
    entry,
    x,
    y,
    isUserAction,
    preventCollision,
    allowOverlap
  ) as LayoutItem[];

  let unchanged = result === working;
  for (let i = 0; i < result.length; i++) {
    const original = originals.get(result[i]!);
    if (original === undefined) continue;
    if (shallowEqual(result[i]!, original)) result[i] = original;
    else unchanged = false;
  }
  return unchanged ? (layout as LayoutItem[]) : result;
}

type Outcome = "moved" | "rejected" | "overlapped";

/**
 * One instance per public movement call. Every recursive step writes into the
 * same layout array. Without `originals` it writes into the caller's items (the
 * 2.x `moveElement` contract); with it, into private copies it records there.
 */
export class DragResolver {
  private collisions: DragCollisionIndex | undefined;
  private readonly copies = new Map<LayoutItem, LayoutItem>();

  constructor(
    private readonly compactType: CompactType,
    private readonly originals?: Map<LayoutItem, LayoutItem>
  ) {}

  /** Returns `layout` itself when `preventCollision` rejects the move. */
  move(
    layout: Layout,
    l: LayoutItem,
    x: number | undefined,
    y: number | undefined,
    isUserAction: boolean | undefined,
    preventCollision: boolean | undefined,
    allowOverlap?: boolean
  ): Layout {
    const outcome = this.step(
      layout,
      l,
      x,
      y,
      isUserAction,
      preventCollision,
      allowOverlap
    );
    if (outcome === "rejected") return layout;
    return outcome === "overlapped" ? cloneLayout(layout) : [...layout];
  }

  moveAway(
    layout: Layout,
    collidesWith: LayoutItem,
    itemToMove: LayoutItem,
    isUserAction: boolean | undefined
  ): Layout {
    const outcome = this.pushAway(
      layout,
      collidesWith,
      itemToMove,
      isUserAction
    );
    return outcome === "rejected" ? layout : [...layout];
  }

  private index(layout: Layout): DragCollisionIndex {
    return (this.collisions ??= new DragCollisionIndex(
      layout,
      this.compactType
    ));
  }

  private latest(item: LayoutItem): LayoutItem {
    return this.copies.get(item) ?? item;
  }

  /** `item`, or the private copy that takes its writes. */
  private writable(layout: Layout, item: LayoutItem): LayoutItem {
    if (this.originals === undefined || this.originals.has(item)) return item;
    let copy = this.copies.get(item);
    if (copy !== undefined) return copy;
    copy = { ...item };
    this.copies.set(item, copy);
    this.originals.set(copy, item);
    const slots = layout as LayoutItem[];
    if (this.collisions) this.collisions.replace(item, copy, slots);
    else
      for (let i = 0; i < slots.length; i++)
        if (slots[i] === item) slots[i] = copy;
    return copy;
  }

  private step(
    layout: Layout,
    item: LayoutItem,
    x: number | undefined,
    y: number | undefined,
    isUserAction: boolean | undefined,
    preventCollision: boolean | undefined,
    allowOverlap?: boolean
  ): Outcome {
    let l = this.latest(item);
    // Static items can't be moved unless explicitly draggable
    if (l.static && l.isDraggable !== true) return "moved";
    if (l.y === y && l.x === x) return "moved";

    l = this.writable(layout, l);
    const oldX = l.x;
    const oldY = l.y;
    if (typeof x === "number") l.x = x;
    if (typeof y === "number") l.y = y;
    l.moved = true;

    const built = this.collisions !== undefined;
    const index = this.index(layout);
    if (built) index.update(l);

    const { compactType } = this;
    const movingUp =
      compactType === "vertical" && typeof y === "number"
        ? oldY >= y
        : compactType === "horizontal" && typeof x === "number"
          ? oldX >= x
          : false;
    const collisions = index.getCollisions(l, movingUp);

    if (collisions.length > 0 && allowOverlap) return "overlapped";
    if (collisions.length > 0 && preventCollision) {
      l.x = oldX;
      l.y = oldY;
      l.moved = false;
      index.update(l);
      return "rejected";
    }

    for (let i = 0; i < collisions.length; i++) {
      const collision = this.latest(collisions[i]!);
      // Skip already-moved items to prevent infinite loops
      if (collision.moved) continue;
      // Static items can't be moved - move the dragged item instead
      if (collision.static) {
        this.pushAway(layout, collision, l, isUserAction);
      } else {
        this.pushAway(layout, l, collision, isUserAction);
      }
    }
    return "moved";
  }

  private pushAway(
    layout: Layout,
    collidesWith: LayoutItem,
    itemToMove: LayoutItem,
    isUserAction: boolean | undefined
  ): Outcome {
    const { compactType } = this;
    // Wrap mode pushes right like horizontal; the wrap compactor then re-flows
    // to strict reading order (#2252).
    const compactH = compactType === "horizontal" || compactType === "wrap";
    const compactV = compactType === "vertical";
    const preventCollision = collidesWith.static;

    // Only a user action tries to move up/left first, and only once.
    if (isUserAction) {
      const fakeItem: LayoutItem = {
        x: compactH ? Math.max(collidesWith.x - itemToMove.w, 0) : itemToMove.x,
        y: compactV ? Math.max(collidesWith.y - itemToMove.h, 0) : itemToMove.y,
        w: itemToMove.w,
        h: itemToMove.h,
        i: "-1"
      };
      const first = this.index(layout).firstCollision(fakeItem);

      if (!first) {
        return this.step(
          layout,
          itemToMove,
          compactH ? fakeItem.x : undefined,
          compactV ? fakeItem.y : undefined,
          false,
          preventCollision
        );
      }
      if (compactV && first.y + first.h > collidesWith.y) {
        return this.step(
          layout,
          itemToMove,
          undefined,
          itemToMove.y + 1,
          false,
          preventCollision
        );
      }
      if (compactType === null && first.y + first.h > collidesWith.y) {
        // Swap in free-form mode (#1982): the collider takes the dragged item's
        // y and the dragged item sits just below it, so a partial overlap
        // resolves tight instead of leaving a gap.
        const above = this.writable(layout, collidesWith);
        const below = this.writable(layout, itemToMove);
        above.y = below.y;
        below.y += above.h;
        return "moved";
      }
      if (compactH && collidesWith.x + collidesWith.w > first.x) {
        return this.step(
          layout,
          collidesWith,
          itemToMove.x,
          undefined,
          false,
          preventCollision
        );
      }
    }

    // Default: move down/right by 1
    const newX = compactH ? itemToMove.x + 1 : undefined;
    const newY = compactV ? itemToMove.y + 1 : undefined;
    if (newX === undefined && newY === undefined) return "moved";
    return this.step(layout, itemToMove, newX, newY, false, preventCollision);
  }
}
