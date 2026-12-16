import type { Compactor, CompactType, Layout, LayoutItem } from "../types.js";
import { cloneLayout, cloneLayoutItem } from "../layout.js";
import { DragCollisionIndex } from "./dragCollisionIndex.js";

export interface HorizontalDragBase {
  readonly oldLayout: Layout;
  readonly oldItem: LayoutItem;
  readonly index: number;
  readonly cols: number;
  readonly compactor: Compactor;
  readonly restCompacted: Layout;
  /** Layouts produced by this drag; any external edit disengages the base. */
  readonly owned: WeakSet<Layout>;
}

/**
 * Snapshot a horizontal-compaction layout before a drag starts (#2156).
 *
 * Horizontal compaction wraps overflowing items to a lower row and never pulls
 * them back up, so mutating the layout incrementally across hovered cells leaves
 * displaced tiles stranded on later rows even when the dragged item returns to
 * its start position. Resolving each frame from the compacted drag-start base
 * keeps hover previews reversible.
 */
export function createHorizontalDragBase(
  layout: Layout,
  item: LayoutItem,
  compactor: Compactor,
  cols: number,
  preventCollision: boolean
): HorizontalDragBase | null {
  if (
    compactor.type !== "horizontal" ||
    compactor.allowOverlap ||
    preventCollision ||
    compactor.preventCollision ||
    (item.static && item.isDraggable !== true)
  ) {
    return null;
  }
  const index = layout.indexOf(item);
  if (index === -1) return null;
  const rest = layout.filter((_, n) => n !== index);
  return {
    oldLayout: layout,
    oldItem: cloneLayoutItem(item),
    index,
    cols,
    compactor,
    restCompacted: compactor.compact(cloneLayout(rest), cols),
    owned: new WeakSet([layout])
  };
}

/** Resolve one horizontal drag step against a drag-start snapshot. */
export function resolveHorizontalDrag(
  base: HorizontalDragBase,
  x: number,
  y: number,
  compactor: Compactor,
  cols: number
): { newLayout: Layout; compacted: Layout; moved: LayoutItem } {
  if (x === base.oldItem.x && y === base.oldItem.y) {
    const original = base.oldLayout[base.index] ?? base.oldItem;
    return {
      newLayout: base.oldLayout,
      compacted: base.oldLayout,
      moved: original
    };
  }
  const placed: LayoutItem = {
    ...base.oldItem,
    x: Math.max(cols, x) + 100,
    y
  };
  const working = [
    ...base.restCompacted.slice(0, base.index),
    placed,
    ...base.restCompacted.slice(base.index)
  ];
  const newLayout = moveWithoutMutation(
    compactor.type,
    working,
    placed,
    x,
    y,
    true,
    false,
    false
  );
  // Clone before compacting: classicCompactor mutates later items in place
  // during resolveCollision, which would otherwise corrupt base.restCompacted.
  const compacted = compactor.compact(cloneLayout(newLayout), cols);
  base.owned.add(compacted);
  const moved = newLayout[base.index] ?? placed;
  return { newLayout, compacted, moved };
}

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
 * Drag move that copies items on first write instead of writing `layout` or
 * `l`. A detached copy of a layout item stands for it, matched by id (C-B16).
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
