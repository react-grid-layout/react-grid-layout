import type { CompactType, Layout, LayoutItem } from "../types.js";
import { collides } from "../collision.js";
import { HORIZONTAL, VERTICAL, type Axis } from "../geometry/axis.js";

type Entry = {
  item: LayoutItem;
  /** Input position, which is also the item's slot in the layout. */
  order: number;
  index: number;
  maxEnd: number;
};

/**
 * The layout sorted as `sortLayoutItems` orders it, with prefix maxima of the
 * interval ends, repaired after each position write.
 */
export class DragCollisionIndex {
  private readonly entries: Entry[] = [];
  private readonly byItem = new Map<LayoutItem, Entry[]>();
  private readonly axis: Axis;
  private searchable: boolean;

  constructor(
    layout: Layout,
    private readonly compactType: CompactType
  ) {
    this.axis = compactType === "horizontal" ? HORIZONTAL : VERTICAL;
    this.searchable = compactType !== null;
    for (let order = 0; order < layout.length; order++) {
      const item = layout[order];
      if (item === undefined) continue;
      const entry = { item, order, index: order, maxEnd: 0 };
      this.entries.push(entry);
      const occurrences = this.byItem.get(item);
      if (occurrences === undefined) this.byItem.set(item, [entry]);
      else occurrences.push(entry);
      this.checkCoordinates(item);
    }
    if (compactType !== null)
      this.entries.sort((a, b) => this.axis.compare(a.item, b.item));
    this.refresh(0, this.entries.length);
  }

  /** A NaN coordinate breaks the total order binary search needs. */
  private checkCoordinates(item: LayoutItem): void {
    if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) {
      this.searchable = false;
    }
  }

  /** Recompute from `start`; past `shifted`, stop once the maxima agree. */
  private refresh(start: number, shifted: number): void {
    const { pos, size } = this.axis;
    let maxEnd = this.entries[start - 1]?.maxEnd ?? -Infinity;
    for (let i = start; i < this.entries.length; i++) {
      const entry = this.entries[i]!;
      const end = entry.item[pos] + entry.item[size];
      // Non-finite sizes must retain collides' comparison semantics.
      if (!(end <= maxEnd)) maxEnd = Number.isNaN(end) ? Infinity : end;
      if (i > shifted && entry.maxEnd === maxEnd) return;
      entry.maxEnd = maxEnd;
      entry.index = i;
    }
  }

  replace(item: LayoutItem, copy: LayoutItem, slots: LayoutItem[]): void {
    const occurrences = this.byItem.get(item);
    if (occurrences === undefined) return;
    for (const entry of occurrences) {
      entry.item = copy;
      slots[entry.order] = copy;
    }
    this.byItem.delete(item);
    this.byItem.set(copy, occurrences);
  }

  update(item: LayoutItem): void {
    this.checkCoordinates(item);
    const occurrences = this.byItem.get(item);
    if (this.compactType === null || occurrences === undefined) return;
    const { compare } = this.axis;
    if (!this.searchable) {
      this.entries.sort((a, b) => a.order - b.order);
      this.entries.sort((a, b) => compare(a.item, b.item));
      this.refresh(0, this.entries.length);
      return;
    }

    let start = this.entries.length;
    let end = 0;
    // Remove all occurrences before reinserting: a repeated reference changes
    // every sort key at once. Ties keep input order.
    for (let i = occurrences.length - 1; i >= 0; i--) {
      const { index } = occurrences[i]!;
      start = Math.min(start, index);
      end = Math.max(end, index);
      this.entries.splice(index, 1);
    }
    for (const entry of occurrences) {
      let low = 0;
      let high = this.entries.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        const other = this.entries[mid]!;
        if ((compare(other.item, item) || other.order - entry.order) < 0)
          low = mid + 1;
        else high = mid;
      }
      this.entries.splice(low, 0, entry);
      start = Math.min(start, low);
      end = Math.max(end, low);
    }
    this.refresh(start, end + occurrences.length);
  }

  private scan(item: LayoutItem, visit: (entry: Entry) => void): void {
    const { pos, size } = this.axis;
    let low = 0;
    let high = this.entries.length;
    const start = item[pos];
    const end = start + item[size];
    if (this.searchable && Number.isFinite(start) && !Number.isNaN(end)) {
      // Prefix maxima exclude intervals ending before this item, even when a
      // tall or wide item starts many rows or columns earlier.
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (this.entries[mid]!.maxEnd <= start) low = mid + 1;
        else high = mid;
      }
    }
    for (let i = low; i < this.entries.length; i++) {
      const entry = this.entries[i]!;
      if (this.searchable && entry.item[pos] >= end) break;
      if (collides(entry.item, item)) visit(entry);
    }
  }

  /** A snapshot in sorted order; later moves only repair the index. */
  getCollisions(item: LayoutItem, reverse: boolean): LayoutItem[] {
    const found: LayoutItem[] = [];
    this.scan(item, entry => found.push(entry.item));
    return reverse ? found.reverse() : found;
  }

  /** Same result as `getFirstCollision`: the first collision in input order. */
  firstCollision(item: LayoutItem): LayoutItem | undefined {
    let first: Entry | undefined;
    this.scan(item, entry => {
      if (first === undefined || entry.order < first.order) first = entry;
    });
    return first?.item;
  }
}
