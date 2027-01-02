import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactElement,
  type ReactNode
} from "react";
import type { Compactor, Layout, LayoutItem } from "../core/types.js";
import { bottom, cloneLayoutItem, correctBounds } from "../core/layout.js";
import { boundLayoutInput } from "../core/validation.js";

/** Join the truthy class names. */
export const cx = (...names: unknown[]): string =>
  names.filter(Boolean).join(" ");

const useCommitEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/** A stable callback that runs the latest committed closure. */
export function useEvent<A extends unknown[], R>(
  fn: (...args: A) => R
): (...args: A) => R {
  const ref = useRef(fn);
  useCommitEffect(() => {
    ref.current = fn;
  }, [fn]);
  return useCallback((...args: A) => ref.current(...args), []);
}

/** A stable per-instance scope for devWarn. */
export const useWarningScope = (): object => useRef({}).current;

const hasOwn = (o: object, key: string) =>
  Object.prototype.hasOwnProperty.call(o, key);

/**
 * Whether swapping one compactor for the other needs no re-sync (RX-8b). A
 * class compactor's `compact` may read instance state: compare those by identity.
 */
export function sameCompactor(a: Compactor, b: Compactor): boolean {
  return (
    a === b ||
    (a.type === b.type &&
      a.allowOverlap === b.allowOverlap &&
      a.preventCollision === b.preventCollision &&
      a.compact === b.compact &&
      hasOwn(a, "compact") &&
      hasOwn(b, "compact"))
  );
}

/** Structural equality for layouts, breakpoint maps and config objects. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b || (a !== a && b !== b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const tag = Object.prototype.toString.call(a);
  if (tag !== Object.prototype.toString.call(b)) return false;
  if (a instanceof Date) return Object.is(a.getTime(), (b as Date).getTime());
  if (a instanceof RegExp)
    return a.source === (b as RegExp).source && a.flags === (b as RegExp).flags;
  if (tag === "[object Map]" || tag === "[object Set]") return false;
  if (
    tag === "[object Number]" ||
    tag === "[object String]" ||
    tag === "[object Boolean]"
  ) {
    return a.valueOf() === b.valueOf();
  }
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(
    key =>
      hasOwn(b, key) &&
      deepEqual(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key]
      )
  );
}

/** First item per id, so lookups agree with getLayoutItem on duplicate ids. */
export function indexById(layout: Layout): Map<string, LayoutItem> {
  const map = new Map<string, LayoutItem>();
  for (const item of layout) {
    if (item !== undefined && !map.has(item.i)) map.set(item.i, item);
  }
  return map;
}

type DataGrid = Partial<LayoutItem>;

export const dataGridOf = (child: ReactElement): DataGrid | undefined =>
  (child.props as { "data-grid"?: DataGrid })["data-grid"];

/** Keys of the valid children, in order, with their `data-grid`. */
export function eachChild(
  children: ReactNode,
  visit: (key: string, child: ReactElement) => void
): void {
  React.Children.forEach(children, child => {
    if (React.isValidElement(child) && child.key !== null) {
      visit(String(child.key), child);
    }
  });
}

export interface PendingTransferSync {
  readonly add?: LayoutItem | null;
  readonly removeId?: string | null;
}

/**
 * One layout item per child: an item already in `initial` is kept, a new one
 * comes from its `data-grid` or lands at the bottom. Then bounds are corrected
 * and the compactor runs (#2213).
 *
 * With `reseed`, kept items take the child's authored size, so an item does not
 * shrink when a generated breakpoint layout grows (#2110). Positions are kept.
 *
 * Optional `pendingTransfer` adjusts the item set BEFORE compaction so an
 * unbatched or 1-tick deferred child addition/removal after a cross-grid
 * transfer preserves placement and avoids phantom 1x1 resurrections.
 */
export function synchronizeLayoutWithChildren(
  initial: Layout,
  children: ReactNode,
  cols: number,
  compactor: Compactor,
  maxRows: number,
  warnScope: object | null,
  reseed = false,
  pendingTransfer?: PendingTransferSync
): Layout {
  const existing = indexById(initial);
  const layout: LayoutItem[] = [];
  const removeId = pendingTransfer?.removeId ?? null;
  const pendingAdd = pendingTransfer?.add ?? null;
  let sawPendingAdd = false;

  eachChild(children, (i, child) => {
    if (removeId !== null && i === removeId) return;
    if (pendingAdd !== null && i === pendingAdd.i) sawPendingAdd = true;

    const found =
      existing.get(i) ??
      (pendingAdd !== null && i === pendingAdd.i ? pendingAdd : undefined);
    const raw = found && !reseed ? undefined : dataGridOf(child);
    const authored =
      raw &&
      boundLayoutInput(
        [{ x: 0, y: 0, w: 1, h: 1, ...raw, i }],
        { cols, maxRows },
        warnScope
      )[0]!;

    if (found) {
      const item = { ...cloneLayoutItem(found), i };
      layout.push(
        authored && raw
          ? {
              ...item,
              w: raw.w === undefined ? found.w : authored.w,
              h: raw.h === undefined ? found.h : authored.h,
              minW: authored.minW ?? found.minW,
              maxW: authored.maxW ?? found.maxW,
              minH: authored.minH ?? found.minH,
              maxH: authored.maxH ?? found.maxH
            }
          : item
      );
    } else if (authored) {
      layout.push({
        i,
        x: authored.x ?? 0,
        y: authored.y ?? 0,
        w: authored.w ?? 1,
        h: authored.h ?? 1,
        minW: authored.minW,
        maxW: authored.maxW,
        minH: authored.minH,
        maxH: authored.maxH,
        static: authored.static,
        isDraggable: authored.isDraggable,
        isResizable: authored.isResizable,
        resizeHandles: authored.resizeHandles,
        isBounded: authored.isBounded
      });
    } else {
      layout.push({ i, x: 0, y: bottom(layout), w: 1, h: 1 });
    }
  });

  if (pendingAdd !== null && !sawPendingAdd) {
    layout.push(cloneLayoutItem(existing.get(pendingAdd.i) ?? pendingAdd));
  }

  return compactor.compact(correctBounds(layout, { cols }), cols);
}
