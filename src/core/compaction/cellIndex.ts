import type { Layout, LayoutItem } from "../types.js";
import type { Axis } from "../geometry/axis.js";

/** Largest `cols` and starting column extent the index accepts. */
const MAX_COLUMNS = 48;

/**
 * Fewest items worth indexing. Building the index costs more than the scans it
 * replaces below this: a 10-item vertical compaction takes 8 us scanning and
 * 12 us indexed; the two tie from about 30 to 60 items.
 */
export const MIN_INDEXED_ITEMS = 32;

/** Lanes per movable item above which the index costs more than the scans. */
const MAX_LANES_PER_ITEM = 32;

/**
 * True when ids are unique and every item has non-negative integer geometry of
 * at least one cell. Compaction keeps such geometry integer. Duplicate ids make
 * resolveCollision restart scans at the first item with that id, which the
 * index does not model.
 */
export function indexable(layout: Layout, cols: number): boolean {
  if (layout.length < MIN_INDEXED_ITEMS) return false;
  if (!Number.isInteger(cols) || cols < 1 || cols > MAX_COLUMNS) return false;
  const ids = new Set<string>();
  let maxBottom = 0;
  let totalH = 0;
  for (let i = 0; i < layout.length; i++) {
    const item = layout[i];
    if (item === undefined || ids.has(item.i)) return false;
    ids.add(item.i);
    const { x, y, w, h } = item;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
    if (!Number.isInteger(w) || !Number.isInteger(h)) return false;
    if (x < 0 || y < 0 || w < 1 || h < 1) return false;
    // Horizontal wrap places items at cols - w, so w > cols goes negative.
    if (w > cols || x + w > MAX_COLUMNS) return false;
    const itemBottom = y + h;
    if (!Number.isSafeInteger(itemBottom)) return false;
    if (itemBottom > maxBottom) maxBottom = itemBottom;
    totalH += h;
    // Compaction can push items down by up to their stacked heights; stay
    // inside safe integers so lane loops (`unit++`) always advance.
    if (!Number.isSafeInteger(maxBottom + 2 * totalH)) return false;
  }
  return true;
}

/**
 * Items of an `indexable` layout by lane: a column when compacting vertically,
 * a row when horizontally. Each lane holds indices into `items`, sorted by
 * position along the compaction axis, so an item must be removed before it
 * moves and added again after. Queries return exactly what `collides()` would.
 */
export class LaneIndex {
  private readonly lanes = new Map<number, number[]>();
  /** Longest item added: how far before a query an overlap can start. */
  private longest = 0;
  private readonly stamps: Int32Array;
  private stamp = 0;

  constructor(
    private readonly items: Layout,
    private readonly axis: Axis,
    capacity: number
  ) {
    this.stamps = new Int32Array(capacity);
  }

  static worthwhile(layout: Layout, axis: Axis): boolean {
    let lanes = 0;
    let movable = 0;
    for (let i = 0; i < layout.length; i++) {
      const item = layout[i]!;
      if (!item.static) movable++;
      lanes += item[axis.crossSize];
    }
    return lanes <= MAX_LANES_PER_ITEM * movable;
  }

  add(index: number): void {
    const item = this.items[index]!;
    const { pos, size, cross, crossSize } = this.axis;
    this.longest = Math.max(this.longest, item[size]);
    for (let unit = item[cross]; unit < item[cross] + item[crossSize]; unit++) {
      let lane = this.lanes.get(unit);
      if (lane === undefined) this.lanes.set(unit, (lane = []));
      lane.splice(this.lowerBound(lane, item[pos] + 1), 0, index);
    }
  }

  remove(index: number): void {
    const item = this.items[index]!;
    const { pos, cross, crossSize } = this.axis;
    for (let unit = item[cross]; unit < item[cross] + item[crossSize]; unit++) {
      const lane = this.lanes.get(unit);
      if (lane === undefined) continue;
      let k = this.lowerBound(lane, item[pos]);
      while (k < lane.length && lane[k] !== index) k++;
      if (k < lane.length) lane.splice(k, 1);
    }
  }

  /** First slot in `lane` whose item starts at or after `from`. */
  private lowerBound(lane: number[], from: number): number {
    let low = 0;
    let high = lane.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.items[lane[mid]!]![this.axis.pos] < from) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  private overlapping(item: LayoutItem, visit: (index: number) => void): void {
    const { pos, size, cross, crossSize } = this.axis;
    const from = item[pos];
    const to = from + item[size];
    for (let unit = item[cross]; unit < item[cross] + item[crossSize]; unit++) {
      const lane = this.lanes.get(unit);
      if (lane === undefined) continue;
      let k = this.lowerBound(lane, from - this.longest + 1);
      for (; k < lane.length; k++) {
        const other = this.items[lane[k]!]!;
        if (other[pos] >= to) break;
        if (other[pos] + other[size] > from) visit(lane[k]!);
      }
    }
  }

  /** The colliding item with the lowest index, as `getFirstCollision`. */
  firstCollision(item: LayoutItem): LayoutItem | undefined {
    let first = Infinity;
    this.overlapping(item, index => {
      if (index < first) first = index;
    });
    return this.items[first];
  }

  /** Ascending indices after `after` of the items colliding with `item`. */
  collisionsAfter(item: LayoutItem, after: number): number[] {
    const stamp = ++this.stamp;
    const found: number[] = [];
    this.overlapping(item, index => {
      if (index <= after || this.stamps[index] === stamp) return;
      this.stamps[index] = stamp;
      found.push(index);
    });
    return found.sort((a, b) => a - b);
  }

  /**
   * Where `item`, colliding with nothing, stops on its way to 0: the first
   * position that collides, so the caller resolves it and pushes later items.
   */
  stopPosition(item: LayoutItem): number {
    const { pos, size, cross, crossSize } = this.axis;
    let best = 0;
    for (let unit = item[cross]; unit < item[cross] + item[crossSize]; unit++) {
      const lane = this.lanes.get(unit);
      if (lane === undefined) continue;
      for (let k = this.lowerBound(lane, item[pos]) - 1; k >= 0; k--) {
        const other = this.items[lane[k]!]!;
        if (other[pos] + this.longest <= best) break;
        best = Math.max(best, other[pos] + other[size]);
      }
    }
    return best > 0 ? best - 1 : 0;
  }
}
