/**
 * GridLayout component
 *
 * A reactive, fluid grid layout with draggable, resizable components.
 */

import React, {
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  type ReactElement,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type MutableRefObject
} from "react";
import { deepEqual } from "fast-equals";
import clsx from "clsx";

import type {
  Layout,
  LayoutItem,
  DroppingPosition,
  GridDragEvent,
  GridResizeEvent,
  Mutable,
  GridConfig,
  DragConfig,
  ResizeConfig,
  DropConfig,
  PositionStrategy,
  Compactor,
  LayoutConstraint,
  EventCallback
} from "../../core/types.js";
import {
  defaultGridConfig,
  defaultDragConfig,
  defaultResizeConfig,
  defaultDropConfig
} from "../../core/types.js";
import {
  bottom,
  cloneLayoutItem,
  getLayoutItem,
  withLayoutItem,
  correctBounds
} from "../../core/layout.js";
import { moveWithoutMutation } from "../../core/interaction/resolveDrag.js";
import { boundLayoutInput } from "../../core/validation.js";
import { getAllCollisions } from "../../core/collision.js";
import { compactorFor } from "../../core/compactors.js";
import { defaultPositionStrategy } from "../../core/position.js";
import { defaultConstraints } from "../../core/constraints.js";

import { GridItem, type ResizeHandle } from "./GridItem.js";
import { computeDropPosition } from "./dropMath.js";
import {
  LegacyEntryContext,
  useDropIdCheck,
  useModernEntryDeprecations,
  useWarningScope
} from "./deprecations.js";

// ============================================================================
// Types
// ============================================================================

export interface GridLayoutProps {
  // ===========================================================================
  // Required Props
  // ===========================================================================

  /** Child elements to render in the grid */
  children: React.ReactNode;

  /** Width of the container in pixels */
  width: number;

  // ===========================================================================
  // Composable Configuration Interfaces (v2 API)
  // ===========================================================================

  /**
   * Grid measurement configuration.
   * @see GridConfig
   */
  gridConfig?: Partial<GridConfig>;

  /**
   * Drag behavior configuration.
   * @see DragConfig
   */
  dragConfig?: Partial<DragConfig>;

  /**
   * Resize behavior configuration.
   * @see ResizeConfig
   */
  resizeConfig?: Partial<ResizeConfig>;

  /**
   * External drop configuration.
   * @see DropConfig
   */
  dropConfig?: Partial<DropConfig>;

  /**
   * CSS positioning strategy.
   * Use transformStrategy (default), absoluteStrategy, or createScaledStrategy(scale).
   * @see PositionStrategy
   */
  positionStrategy?: PositionStrategy;

  /**
   * Layout compaction strategy.
   * Use verticalCompactor (default), horizontalCompactor, or noCompactor.
   * @see Compactor
   */
  compactor?: Compactor;

  /**
   * Layout constraints for position and size limiting.
   * Applied during drag/resize operations.
   * Default: [gridBounds, minMaxSize]
   * @see LayoutConstraint
   */
  constraints?: LayoutConstraint[];

  // ===========================================================================
  // Layout Data
  // ===========================================================================

  /** Layout definition */
  layout?: Layout;

  /**
   * Item to use when dropping from outside.
   * @deprecated Use `dropConfig.defaultItem`, which accepts `i` (RGL_W017).
   * Removed in 3.0, where `dropConfig.defaultItem` is renamed `dropConfig.item`.
   */
  droppingItem?: LayoutItem;

  // ===========================================================================
  // Container Props
  // ===========================================================================

  /** Whether to auto-size the container height */
  autoSize?: boolean;

  /** Additional class name */
  className?: string;

  /** Additional styles */
  style?: CSSProperties;

  /** Ref to the container element */
  innerRef?: React.Ref<HTMLDivElement>;

  // ===========================================================================
  // Callbacks
  // ===========================================================================

  /** Called when layout changes */
  onLayoutChange?: (layout: Layout) => void;

  /** Called when drag starts */
  onDragStart?: EventCallback;

  /** Called during drag */
  onDrag?: EventCallback;

  /** Called when drag stops */
  onDragStop?: EventCallback;

  /** Called when resize starts */
  onResizeStart?: EventCallback;

  /** Called during resize */
  onResize?: EventCallback;

  /** Called when resize stops */
  onResizeStop?: EventCallback;

  /** Called when an item is dropped from outside */
  onDrop?: (layout: Layout, item: LayoutItem | undefined, e: Event) => void;

  /**
   * Called when dragging over the grid.
   * @deprecated Use `dropConfig.onDragOver`, which receives the native
   * DragEvent (RGL_W014). Removed in 3.0.
   */
  onDropDragOver?: (
    e: ReactDragEvent
  ) =>
    | { w?: number; h?: number; dragOffsetX?: number; dragOffsetY?: number }
    | false
    | void;
}

// ============================================================================
// Utility Functions
// ============================================================================

const noop = () => {};

/**
 * moveWithoutMutation leaves its input alone and keeps item order, so the moved item
 * sits at the index `item` had in `before`. Matching by position, not id,
 * keeps duplicate ids from selecting another item.
 */
function movedItem(
  before: Layout,
  after: Layout,
  item: LayoutItem
): LayoutItem {
  return after[before.indexOf(item)] ?? item;
}

/**
 * Whether two compactors behave the same, so swapping one for the other needs
 * no re-sync (RX-8b). A new object with the same four fields, such as an inline
 * `{ ...verticalCompactor, preventCollision: true }` or the legacy wrapper's
 * per-render compactor, is the same compactor. That only holds when `compact`
 * is an own property: a class compactor's `compact` lives on the prototype and
 * may read instance state, so two instances are compared by identity.
 */
function sameCompactor(a: Compactor, b: Compactor): boolean {
  if (a === b) return true;
  return (
    a.type === b.type &&
    a.allowOverlap === b.allowOverlap &&
    a.preventCollision === b.preventCollision &&
    a.compact === b.compact &&
    Object.prototype.hasOwnProperty.call(a, "compact") &&
    Object.prototype.hasOwnProperty.call(b, "compact")
  );
}

/**
 * Layout equality for change notifications. `moved` is interaction bookkeeping
 * that no compactor resets in free-form mode, so a drag that ends where it
 * started would otherwise count as a change.
 */
function sameLayout(a: Layout, b: Layout): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((item, n) =>
    deepEqual({ ...item, moved: false }, { ...b[n], moved: false })
  );
}

const layoutClassName = "react-grid-layout";

// Check for Firefox
let isFirefox = false;
try {
  isFirefox = /firefox/i.test(navigator.userAgent);
} catch {
  /* Ignore */
}

/**
 * Compare children arrays for equality
 */
function childrenEqual(a: React.ReactNode, b: React.ReactNode): boolean {
  const aArr = React.Children.toArray(a);
  const bArr = React.Children.toArray(b);

  if (aArr.length !== bArr.length) return false;

  for (let i = 0; i < aArr.length; i++) {
    const aChild = aArr[i] as ReactElement;
    const bChild = bArr[i] as ReactElement;
    if (aChild?.key !== bChild?.key) return false;
  }

  return true;
}

/**
 * Synchronize layout with children
 */
function synchronizeLayoutWithChildren(
  initialLayout: Layout,
  children: React.ReactNode,
  cols: number,
  compactor: Compactor,
  maxRows: number,
  warnScope: object | null
): Layout {
  const layout: LayoutItem[] = [];
  const childKeys = new Set<string>();

  React.Children.forEach(children, child => {
    if (!React.isValidElement(child) || child.key === null) return;
    const key = String(child.key);
    childKeys.add(key);

    // Find existing layout item
    const existingItem = initialLayout.find(l => l.i === key);

    if (existingItem) {
      layout.push(cloneLayoutItem(existingItem));
    } else {
      // Create new layout item from child data-grid prop
      const childProps = child.props as { "data-grid"?: Partial<LayoutItem> };
      const dataGrid = childProps["data-grid"];

      if (dataGrid) {
        const authored = boundLayoutInput(
          [{ x: 0, y: 0, w: 1, h: 1, ...dataGrid, i: key }],
          { cols, maxRows },
          warnScope
        )[0]!;
        layout.push({
          i: key,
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
        // Create default layout item
        layout.push({
          i: key,
          x: 0,
          y: bottom(layout),
          w: 1,
          h: 1
        });
      }
    }
  });

  // Correct bounds and compact using the compactor's compact method (#2213)
  const corrected = correctBounds(layout, { cols });
  return compactor.compact(corrected, cols);
}

// ============================================================================
// Component
// ============================================================================

/** Internal: a wrapper passes its warning scope so the grid warns once. */
type ResolvedGridLayoutProps = GridLayoutProps & { warnScope?: object };

/**
 * GridLayout - A reactive, fluid grid layout with draggable, resizable components.
 */
function GridLayout(props: ResolvedGridLayoutProps): ReactElement {
  const {
    // Required
    children,
    width,

    // Composable config interfaces
    gridConfig: gridConfigProp,
    dragConfig: dragConfigProp,
    resizeConfig: resizeConfigProp,
    dropConfig: dropConfigProp,
    positionStrategy = defaultPositionStrategy,
    compactor: compactorProp,
    constraints = defaultConstraints,

    // Layout data
    layout: propsLayout = [],
    droppingItem: droppingItemProp,

    // Container props
    autoSize = true,
    className = "",
    style = {},
    innerRef,

    // Callbacks
    onLayoutChange = noop,
    onDragStart: onDragStartProp = noop,
    onDrag: onDragProp = noop,
    onDragStop: onDragStopProp = noop,
    onResizeStart: onResizeStartProp = noop,
    onResize: onResizeProp = noop,
    onResizeStop: onResizeStopProp = noop,
    onDrop: onDropProp = noop,
    onDropDragOver: onDropDragOverProp = noop,
    warnScope: warnScopeProp
  } = props;

  const legacyEntry = useModernEntryDeprecations(props);
  // RGL_W002/W007 warn once per grid, not per render or dragover. A wrapper
  // that bounds the layout prop shares its scope with the drop path here.
  const ownWarnScope = useWarningScope();
  const warnScope = warnScopeProp ?? ownWarnScope;

  // Resolve config interfaces with defaults
  const gridConfig: GridConfig = useMemo(
    () => ({ ...defaultGridConfig, ...gridConfigProp }),
    [gridConfigProp]
  );
  const dragConfig: DragConfig = useMemo(
    () => ({ ...defaultDragConfig, ...dragConfigProp }),
    [dragConfigProp]
  );
  const resizeConfig: ResizeConfig = useMemo(
    () => ({ ...defaultResizeConfig, ...resizeConfigProp }),
    [resizeConfigProp]
  );
  const dropConfig: DropConfig = useMemo(
    () => ({ ...defaultDropConfig, ...dropConfigProp }),
    [dropConfigProp]
  );

  // Destructure resolved configs for convenience
  const { cols, rowHeight, maxRows, margin, containerPadding } = gridConfig;
  const {
    enabled: isDraggable,
    bounded: isBounded,
    handle: draggableHandle,
    cancel: draggableCancel,
    threshold: dragThreshold,
    allowMobileScroll: dragAllowMobileScroll,
    enableUserSelectHack: dragEnableUserSelectHack
  } = dragConfig;
  const {
    enabled: isResizable,
    handles: resizeHandles,
    handleComponent: resizeHandle,
    enableUserSelectHack: resizeEnableUserSelectHack
  } = resizeConfig;
  const {
    enabled: isDroppable,
    defaultItem: defaultDropItem,
    onDragOver: dropConfigOnDragOver,
    touchEnabled = true,
    touchDragSource = "[data-rgl-draggable]"
  } = dropConfig;

  // Get compactor (use provided or get from type)
  const compactor = compactorProp ?? compactorFor("vertical");
  const compactType = compactor.type;
  const allowOverlap = compactor.allowOverlap;
  const preventCollision = compactor.preventCollision ?? false;

  // Resolve dropping item - memoized to avoid unstable reference in useCallback dependencies
  const droppingItem = useMemo(
    () =>
      boundLayoutInput(
        [
          {
            x: 0,
            y: 0,
            ...(droppingItemProp ?? {
              // `dropConfig={{ defaultItem: undefined }}` is a valid Partial.
              ...(defaultDropItem ?? defaultDropConfig.defaultItem),
              // An own `i: undefined` must not replace the default id.
              i: defaultDropItem?.i ?? "__dropping-elem__"
            })
          }
        ],
        { cols, maxRows },
        warnScope
      )[0]!,
    [droppingItemProp, defaultDropItem, cols, maxRows, warnScope]
  );

  useDropIdCheck(isDroppable, droppingItem.i, children);

  // Position strategy values
  const useCSSTransforms = positionStrategy.type === "transform";
  const transformScale = positionStrategy.scale;

  const effectiveContainerPadding = containerPadding ?? margin;

  // State
  const [mounted, setMounted] = useState(false);
  const [layout, setLayout] = useState<Layout>(() =>
    synchronizeLayoutWithChildren(
      propsLayout,
      children,
      cols,
      compactor,
      maxRows,
      warnScope
    )
  );
  const [activeDrag, setActiveDrag] = useState<LayoutItem | null>(null);
  const [resizing, setResizing] = useState(false);
  const [droppingDOMNode, setDroppingDOMNode] = useState<ReactElement | null>(
    null
  );
  const [droppingPosition, setDroppingPosition] = useState<
    DroppingPosition | undefined
  >();
  const droppingPositionRef = useRef<DroppingPosition | undefined>(undefined);
  droppingPositionRef.current = droppingPosition;

  // Refs for tracking previous state
  const oldDragItemRef = useRef<LayoutItem | null>(null);
  const oldResizeItemRef = useRef<LayoutItem | null>(null);
  const dragEnterCounterRef = useRef(0);
  const prevLayoutRef = useRef<Layout>(layout);
  const prevPropsLayoutRef = useRef<Layout>(propsLayout);
  const prevChildrenRef = useRef<React.ReactNode>(children);
  const prevBoundsRef = useRef({ cols, maxRows });
  const prevCompactorRef = useRef<Compactor>(compactor);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const touchDragActiveRef = useRef(false);
  const activeTouchIdRef = useRef<number | null>(null);
  // Mirror of droppingDOMNode for touch handlers — lets them read current
  // placeholder state without re-binding document listeners on every move.
  const droppingDOMNodeRef = useRef<ReactElement | null>(null);
  droppingDOMNodeRef.current = droppingDOMNode;
  // Mirror of onDropProp so the document touch listeners don't rebind when the
  // consumer passes an inline onDrop (new identity every parent render). Synced
  // in a layout effect so a native touchend can't observe an uncommitted prop.
  const onDropPropRef = useRef(onDropProp);
  useLayoutEffect(() => {
    onDropPropRef.current = onDropProp;
  });

  // Ref to current layout - Critical for preventing infinite update loops (#2204).
  // This allows callbacks to access the latest layout without including `layout`
  // in dependency arrays, which would cause callbacks to be recreated on every
  // layout change and trigger infinite re-renders via GridItem's useEffect.
  const layoutRef = useRef<Layout>(layout);
  layoutRef.current = layout;

  // Mount effect - call onLayoutChange with initial layout if it differs from props
  useEffect(() => {
    setMounted(true);
    // Possibly call back with layout on mount. This should be done after correcting the layout width
    // to ensure we don't rerender with the wrong width.
    if (!deepEqual(layout, propsLayout)) {
      onLayoutChange(layout);
    }
    // oxlint-disable-next-line react/exhaustive-deps
  }, []); // Only run on mount

  // Sync layout from props
  useEffect(() => {
    if (activeDrag) return; // Don't update during drag
    if (droppingDOMNode) return; // Don't update during drop from outside

    const layoutChanged = !deepEqual(
      authoredLayout(propsLayout),
      authoredLayout(prevPropsLayoutRef.current)
    );
    const childrenChanged = !childrenEqual(children, prevChildrenRef.current);
    const compactorChanged = !sameCompactor(
      compactor,
      prevCompactorRef.current
    );

    const boundsChanged =
      cols !== prevBoundsRef.current.cols ||
      maxRows !== prevBoundsRef.current.maxRows;
    if (layoutChanged || childrenChanged || compactorChanged || boundsChanged) {
      const baseLayout = layoutChanged
        ? propsLayout
        : boundsChanged
          ? reboundLayout(layout, propsLayout, children, cols, maxRows)
          : layout;
      const newLayout = synchronizeLayoutWithChildren(
        baseLayout,
        children,
        cols,
        compactor,
        maxRows,
        warnScope
      );
      // Only update if the layout actually changed (#2210)
      // This prevents infinite loops when controlled state updates trigger
      // sync effects that produce the same layout
      if (!deepEqual(newLayout, layout)) {
        setLayout(newLayout);
      }
    }

    prevBoundsRef.current = { cols, maxRows };
    prevPropsLayoutRef.current = propsLayout;
    prevChildrenRef.current = children;
    prevCompactorRef.current = compactor;
  }, [
    warnScope,
    propsLayout,
    children,
    cols,
    maxRows,
    compactType,
    compactor,
    activeDrag,
    droppingDOMNode,
    layout
  ]);

  // The one path to onLayoutChange after mount. prevLayoutRef holds the last
  // layout reported, so a gesture stop that reports synchronously and the
  // effect below that sees the same layout a render later notify once (RX-5,
  // #1984), and a drag that ends where it started notifies zero times (C-B2).
  // `hideDropping` drops the transient dropping placeholder from the report.
  const notifyLayoutChange = useCallback(
    (next: Layout, hideDropping = false) => {
      if (sameLayout(next, prevLayoutRef.current)) return;
      prevLayoutRef.current = next;
      onLayoutChange(
        hideDropping ? next.filter(l => l.i !== droppingItem.i) : next
      );
    },
    [onLayoutChange, droppingItem.i]
  );

  // Layout change callback
  useEffect(() => {
    // Suppress while a gesture is mid-flight: activeDrag covers internal
    // drags/resizes, droppingDOMNode covers external drags (the placeholder is
    // added/removed during hover but no real item moves — placeDroppingItem
    // appends without compacting). Firing here would report a layout whose only
    // change is the transient placeholder, which is filtered from the payload
    // anyway (#2210, #2219). The committed drop removes the placeholder, so the
    // post-drop layout change fires normally. Skipping the prevLayoutRef sync
    // here is intentional — the suppressed states must not desync the
    // comparison, or the real change would be compared against the placeholder.
    if (activeDrag || droppingDOMNode) return;
    // Filter out dropping placeholder - it's transient internal state only (#2210)
    // The dropping item should not be exposed to users until the actual drop happens.
    // This prevents infinite loops in controlled state patterns where children derive
    // from layout (e.g., children = layouts.map(...) with onLayoutChange={setLayouts}).
    // The stop handlers report their layout unfiltered, as before, so a real item
    // that happens to use the dropping id is never dropped from their report.
    notifyLayoutChange(layout, true);
  }, [layout, activeDrag, droppingDOMNode, notifyLayoutChange]);

  // ============================================================================
  // Container Height
  // ============================================================================

  const containerHeight = useMemo((): string | undefined => {
    if (!autoSize) return undefined;
    const nbRow = bottom(layout);
    const containerPaddingY = effectiveContainerPadding[1];
    return (
      nbRow * rowHeight + (nbRow - 1) * margin[1] + containerPaddingY * 2 + "px"
    );
  }, [autoSize, layout, rowHeight, margin, effectiveContainerPadding]);

  // ============================================================================
  // Drag Handlers
  // ============================================================================

  const onDragStart = useCallback(
    (i: string, _x: number, _y: number, data: GridDragEvent) => {
      const currentLayout = layoutRef.current;
      const l = getLayoutItem(currentLayout, i);
      if (!l) return;

      const placeholder: LayoutItem = {
        w: l.w,
        h: l.h,
        x: l.x,
        y: l.y,
        i
      };

      oldDragItemRef.current = cloneLayoutItem(l);
      setActiveDrag(placeholder);

      onDragStartProp(currentLayout, l, l, null, data.e, data.node);
    },
    [onDragStartProp]
  );

  const onDrag = useCallback(
    (i: string, x: number, y: number, data: GridDragEvent) => {
      const currentLayout = layoutRef.current;
      const oldDragItem = oldDragItemRef.current;
      const l = getLayoutItem(currentLayout, i);
      if (!l) return;

      // Move the element
      const newLayout = moveWithoutMutation(
        compactType,
        currentLayout,
        l,
        x,
        y,
        true,
        preventCollision,
        allowOverlap
      );
      // Use compactor.compact() - it handles allowOverlap internally (#2213)
      const compacted = compactor.compact(newLayout, cols);
      // The placeholder shows where this event puts the item. Built from the
      // layout before the move, it lagged one event behind (C-B2).
      const landed = getLayoutItem(compacted, i) ?? l;
      const placeholder: LayoutItem = {
        w: landed.w,
        h: landed.h,
        x: landed.x,
        y: landed.y,
        i
      };

      onDragProp(
        newLayout,
        oldDragItem,
        movedItem(currentLayout, newLayout, l),
        placeholder,
        data.e,
        data.node
      );

      setLayout(compacted);
      setActiveDrag(placeholder);
    },
    [preventCollision, compactType, cols, allowOverlap, compactor, onDragProp]
  );

  const onDragStop = useCallback(
    (i: string, x: number, y: number, data: GridDragEvent) => {
      if (!oldDragItemRef.current) return;

      const currentLayout = layoutRef.current;
      const oldDragItem = oldDragItemRef.current;
      const l = getLayoutItem(currentLayout, i);
      if (!l) return;

      const newLayout = moveWithoutMutation(
        compactType,
        currentLayout,
        l,
        x,
        y,
        true,
        preventCollision,
        allowOverlap
      );

      const moved = movedItem(currentLayout, newLayout, l);
      // Use compactor.compact() - it handles allowOverlap internally (#2213)
      const finalLayout = compactor.compact(newLayout, cols);

      onDragStopProp(finalLayout, oldDragItem, moved, null, data.e, data.node);

      oldDragItemRef.current = null;
      setActiveDrag(null);
      setLayout(finalLayout);
      notifyLayoutChange(finalLayout);
    },
    [
      preventCollision,
      compactType,
      cols,
      allowOverlap,
      compactor,
      onDragStopProp,
      notifyLayoutChange
    ]
  );

  // ============================================================================
  // Resize Handlers
  // ============================================================================

  const onResizeStart = useCallback(
    (i: string, _w: number, _h: number, data: GridResizeEvent) => {
      const currentLayout = layoutRef.current;
      const l = getLayoutItem(currentLayout, i);
      if (!l) return;

      oldResizeItemRef.current = cloneLayoutItem(l);
      setResizing(true);

      onResizeStartProp(currentLayout, l, l, null, data.e, data.node);
    },
    [onResizeStartProp]
  );

  const onResize = useCallback(
    (i: string, w: number, h: number, data: GridResizeEvent) => {
      const currentLayout = layoutRef.current;
      const oldResizeItem = oldResizeItemRef.current;
      const { handle } = data;

      let shouldMoveItem = false;
      let newX: number | undefined;
      let newY: number | undefined;

      const [newLayout, l] = withLayoutItem(currentLayout, i, item => {
        newX = item.x;
        newY = item.y;

        // Handle corner/edge resizing that affects position
        if (["sw", "w", "nw", "n", "ne"].includes(handle)) {
          if (["sw", "nw", "w"].includes(handle)) {
            newX = item.x + (item.w - w);
            w = item.x !== newX && newX < 0 ? item.w : w;
            newX = newX < 0 ? 0 : newX;
          }

          if (["ne", "n", "nw"].includes(handle)) {
            newY = item.y + (item.h - h);
            h = item.y !== newY && newY < 0 ? item.h : h;
            newY = newY < 0 ? 0 : newY;
          }

          shouldMoveItem = true;
        }

        // Check for collisions if preventCollision is enabled
        if (preventCollision && !allowOverlap) {
          const collisions = getAllCollisions(currentLayout, {
            ...item,
            w,
            h,
            x: newX ?? item.x,
            y: newY ?? item.y
          }).filter(layoutItem => layoutItem.i !== item.i);

          if (collisions.length > 0) {
            newY = item.y;
            h = item.h;
            newX = item.x;
            w = item.w;
            shouldMoveItem = false;
          }
        }

        (item as Mutable<LayoutItem>).w = w;
        (item as Mutable<LayoutItem>).h = h;
        // North-side resizes anchor the bottom edge: apply the computed y so
        // the item shrinks from the top instead of staying put and sliding up
        // (#2203).
        if (handle === "n" || handle === "nw" || handle === "ne") {
          (item as Mutable<LayoutItem>).y = newY ?? item.y;
        }

        return item;
      });

      if (!l) return;

      let finalLayout = newLayout;
      if (shouldMoveItem && newX !== undefined && newY !== undefined) {
        finalLayout = moveWithoutMutation(
          compactType,
          newLayout,
          l,
          newX,
          newY,
          true,
          preventCollision,
          allowOverlap
        );
      }
      const moved = movedItem(newLayout, finalLayout, l);

      const placeholder: LayoutItem = {
        w: moved.w,
        h: moved.h,
        x: moved.x,
        y: moved.y,
        i,
        static: true
      };

      onResizeProp(
        finalLayout,
        oldResizeItem,
        moved,
        placeholder,
        data.e,
        data.node
      );

      // Use compactor.compact() - it handles allowOverlap internally (#2213)
      const compactedLayout = compactor.compact(finalLayout, cols);
      // A north-handle resize anchors the bottom edge: compaction floats items
      // up, which would slide the resized item past the minH-locked item above.
      // Re-apply the anchored y after compaction so the live resize tracks the
      // pointer (#2203).
      if (handle === "n" || handle === "nw" || handle === "ne") {
        const resized = compactedLayout.find(item => item.i === i);
        if (resized) {
          (resized as Mutable<LayoutItem>).y = moved.y;
        }
      }
      setLayout(compactedLayout);
      setActiveDrag(placeholder);
    },
    [preventCollision, compactType, cols, allowOverlap, compactor, onResizeProp]
  );

  const onResizeStop = useCallback(
    (i: string, _w: number, _h: number, data: GridResizeEvent) => {
      const currentLayout = layoutRef.current;
      const oldResizeItem = oldResizeItemRef.current;
      const l = getLayoutItem(currentLayout, i);

      // Use compactor.compact() - it handles allowOverlap internally (#2213)
      const finalLayout = compactor.compact(currentLayout, cols);

      onResizeStopProp(
        finalLayout,
        oldResizeItem,
        l ?? null,
        null,
        data.e,
        data.node
      );

      oldResizeItemRef.current = null;
      setActiveDrag(null);
      setResizing(false);
      setLayout(finalLayout);
      notifyLayoutChange(finalLayout);
    },
    [cols, compactor, onResizeStopProp, notifyLayoutChange]
  );

  // ============================================================================
  // Shared drop pipeline helpers (used by both the HTML5 drag-over and the
  // touch adapter so the two event sources stay behaviorally identical)
  // ============================================================================

  /**
   * Create or update the dropping placeholder + its layout entry.
   * Both handleDragOver and the touch adapter call this after computing a
   * drop position; they differ only in which dropping item they place.
   */
  const placeDroppingItem = useCallback(
    (
      itemToPlace: { i: string; w: number; h: number },
      newDroppingPosition: DroppingPosition,
      calculatedXY: { x: number; y: number },
      hasPlaceholder: boolean
    ) => {
      // Move the dropping item to the hovered cell the way a drag does, so it
      // pushes the items it lands on (#2313), and keep its layout entry on the
      // latest cell so commitDrop/onDrop reads it (#2284). The compactor still
      // writes into the items it is given, so this works on copies: the layout
      // already sent to onLayoutChange stays untouched.
      const moveToHoveredCell = (current: Layout): Layout => {
        const item = getLayoutItem(current, itemToPlace.i);
        if (!item) return current;
        const target = boundLayoutInput(
          [{ ...item, x: calculatedXY.x, y: calculatedXY.y }],
          { cols, maxRows },
          warnScope
        )[0]!;
        if (item.x === target.x && item.y === target.y) return current;
        const working = current.map(cloneLayoutItem);
        const moved = moveWithoutMutation(
          compactType,
          working,
          getLayoutItem(working, itemToPlace.i)!,
          target.x,
          target.y,
          true,
          preventCollision,
          allowOverlap
        );
        return compactor.compact(moved, cols);
      };

      if (!hasPlaceholder) {
        setDroppingDOMNode(<div key={itemToPlace.i} />);
        setDroppingPosition(newDroppingPosition);
        // Filter out any stale __dropping-elem__ before adding the new one.
        // This prevents duplicate IDs caused by a race condition where
        // handleDragLeave's removeDroppingPlaceholder() checks layoutRef
        // before a batched setLayout from a previous handleDragOver has
        // rendered, leaving __dropping-elem__ in the layout while
        // droppingDOMNode is null.
        const baseLayout = layoutRef.current.filter(l => l.i !== itemToPlace.i);
        // Enter below every item, then move in, so a first hover on an
        // occupied cell pushes like any later one.
        const entry = boundLayoutInput(
          [
            {
              ...itemToPlace,
              x: calculatedXY.x,
              y: bottom(baseLayout),
              static: false,
              isDraggable: true
            }
          ],
          { cols, maxRows },
          warnScope
        )[0]!;
        setLayout(moveToHoveredCell([...baseLayout, entry]));
      } else if (droppingPositionRef.current) {
        const shouldUpdate =
          droppingPositionRef.current.left !== newDroppingPosition.left ||
          droppingPositionRef.current.top !== newDroppingPosition.top;
        if (shouldUpdate) {
          setDroppingPosition(newDroppingPosition);
          setLayout(moveToHoveredCell);
        }
      }
    },
    [
      cols,
      maxRows,
      preventCollision,
      compactType,
      allowOverlap,
      compactor,
      warnScope
    ]
  );

  const applyTouchDropPosition = useCallback(
    (clientX: number, clientY: number, nativeEvent: Event) => {
      const gridEl = gridContainerRef.current;
      if (!gridEl) return;

      const { newDroppingPosition, calculatedXY } = computeDropPosition({
        clientX,
        clientY,
        gridElement: gridEl,
        droppingItem,
        event: nativeEvent,
        transformScale,
        cols,
        margin: margin as [number, number],
        maxRows,
        rowHeight,
        width,
        containerPadding: effectiveContainerPadding as [number, number]
      });

      placeDroppingItem(
        droppingItem,
        newDroppingPosition,
        calculatedXY,
        !!droppingDOMNodeRef.current
      );
    },
    [
      droppingItem,
      transformScale,
      cols,
      margin,
      maxRows,
      rowHeight,
      width,
      effectiveContainerPadding,
      placeDroppingItem
    ]
  );

  // Drop Handlers
  // ============================================================================

  const removeDroppingPlaceholder = useCallback(() => {
    // Guard against being called when there's no dropping item (#2210)
    // This makes the function idempotent and safe to call multiple times
    const currentLayout = layoutRef.current;
    const hasDroppingItem = currentLayout.some(l => l.i === droppingItem.i);
    if (!hasDroppingItem) {
      // Nothing to remove, just ensure state is clean
      setDroppingDOMNode(null);
      setActiveDrag(null);
      setDroppingPosition(undefined);
      return;
    }

    // Use compactor.compact() - it handles allowOverlap internally (#2213)
    const newLayout = compactor.compact(
      currentLayout.filter(l => l.i !== droppingItem.i),
      cols
    );

    // Sync the ref now, not on the next render: an onDrag from the dropping
    // item that runs before that render must find no dropping item and bail,
    // or it re-sets activeDrag after we clear it and a placeholder is left
    // behind (#2248, the same race as #2239).
    layoutRef.current = newLayout;
    setLayout(newLayout);
    setDroppingDOMNode(null);
    setActiveDrag(null);
    setDroppingPosition(undefined);
  }, [droppingItem.i, cols, compactor]);

  const handleDragOver = useCallback(
    (e: ReactDragEvent): void | false => {
      e.preventDefault();
      e.stopPropagation();

      // Firefox hack
      if (
        isFirefox &&
        !(e.nativeEvent.target as HTMLElement)?.classList.contains(
          layoutClassName
        )
      ) {
        return false;
      }

      // Use dropConfig.onDragOver if provided, otherwise fall back to onDropDragOver prop (#2212)
      // dropConfig.onDragOver uses native DragEvent, onDropDragOver uses React's DragEvent
      const rawResult = dropConfigOnDragOver
        ? dropConfigOnDragOver(e.nativeEvent as DragEvent)
        : onDropDragOverProp(e);
      if (rawResult === false) {
        if (droppingDOMNode) {
          removeDroppingPlaceholder();
        }
        return false;
      }
      const {
        dragOffsetX = 0,
        dragOffsetY = 0,
        ...onDragOverResult
      } = rawResult ?? {};

      const finalDroppingItem = boundLayoutInput(
        [{ ...droppingItem, ...onDragOverResult }],
        { cols, maxRows },
        warnScope
      )[0]!;

      const { newDroppingPosition, calculatedXY } = computeDropPosition({
        clientX: e.clientX,
        clientY: e.clientY,
        gridElement: e.currentTarget as HTMLElement,
        droppingItem: finalDroppingItem,
        event: e.nativeEvent,
        dragOffsetX,
        dragOffsetY,
        transformScale,
        cols,
        margin: margin as [number, number],
        maxRows,
        rowHeight,
        width,
        containerPadding: effectiveContainerPadding as [number, number]
      });

      placeDroppingItem(
        finalDroppingItem,
        newDroppingPosition,
        calculatedXY,
        !!droppingDOMNode
      );
    },
    [
      warnScope,
      droppingDOMNode,
      droppingItem,
      dropConfigOnDragOver,
      onDropDragOverProp,
      removeDroppingPlaceholder,
      placeDroppingItem,
      transformScale,
      cols,
      margin,
      maxRows,
      rowHeight,
      width,
      effectiveContainerPadding
    ]
  );

  const handleDragLeave = useCallback(
    (e: ReactDragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragEnterCounterRef.current--;

      // Guard against negative counter (#2210)
      // This can happen in edge cases with event timing or bubbling
      if (dragEnterCounterRef.current < 0) {
        dragEnterCounterRef.current = 0;
      }

      if (dragEnterCounterRef.current === 0) {
        removeDroppingPlaceholder();
      }
    },
    [removeDroppingPlaceholder]
  );

  const handleDragEnter = useCallback((e: ReactDragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragEnterCounterRef.current++;
  }, []);

  /**
   * Commit a drop: find the placed item, clear the placeholder, fire onDrop.
   * Shared by desktop handleDrop and the touch adapter's touchend.
   */
  const commitDrop = useCallback(
    (nativeEvent: Event) => {
      const currentLayout = layoutRef.current;
      const item = currentLayout.find(l => l.i === droppingItem.i);
      removeDroppingPlaceholder();
      onDropPropRef.current(currentLayout, item, nativeEvent);
    },
    [droppingItem.i, removeDroppingPlaceholder]
  );

  const handleDrop = useCallback(
    (e: ReactDragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragEnterCounterRef.current = 0;
      commitDrop(e.nativeEvent);
    },
    [commitDrop]
  );

  // ============================================================================
  // Touch external-drop adapter
  // ============================================================================
  //
  // HTML5 dragover/drop never fires on touch devices, so external drag-and-drop
  // (drop-from-outside) is dead on mobile. This adapter translates touch events
  // on a user-marked source element into the same drop pipeline handleDragOver/
  // handleDrop use: touchmove places the dropping placeholder under the finger,
  // touchend commits it via onDrop, and any touch leaving the grid removes the
  // placeholder.
  //
  // Listeners are attached to the document because the source element is outside
  // the grid: a touch that starts on a sibling element retargets touchmove to the
  // element where touchstart fired, so the grid's own handlers would never see it.
  useEffect(() => {
    if (!isDroppable || !touchEnabled) return;

    const gridEl = gridContainerRef.current;
    if (!gridEl) return;

    const isOverGrid = (clientX: number, clientY: number): boolean => {
      const el = document.elementFromPoint(clientX, clientY);
      return el ? gridEl.contains(el as Node) : false;
    };

    const isSourceElement = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      return target.closest(touchDragSource) !== null;
    };

    const getTouch = (e: TouchEvent): Touch | undefined => {
      const touches = e.changedTouches;
      if (!touches || touches.length === 0) return undefined;
      const id = activeTouchIdRef.current;
      if (id === null) return touches[0];
      for (let i = 0; i < touches.length; i++) {
        const touch = touches[i];
        if (touch && touch.identifier === id) return touch;
      }
      return undefined;
    };

    const handleTouchStart = (e: TouchEvent): void => {
      if (!isSourceElement(e.target)) return;
      if (activeTouchIdRef.current !== null) return;
      e.preventDefault();
      const touch = e.changedTouches?.[0];
      if (!touch) return;
      activeTouchIdRef.current = touch.identifier;
      touchDragActiveRef.current = true;
    };

    const handleTouchMove = (e: TouchEvent): void => {
      if (!touchDragActiveRef.current) return;
      e.preventDefault();
      const touch = getTouch(e);
      if (!touch) return;
      if (!isOverGrid(touch.clientX, touch.clientY)) {
        if (droppingDOMNodeRef.current) removeDroppingPlaceholder();
        return;
      }
      applyTouchDropPosition(touch.clientX, touch.clientY, e);
    };

    const handleTouchEnd = (e: TouchEvent): void => {
      if (!touchDragActiveRef.current) return;
      e.preventDefault();
      const touch = getTouch(e);
      touchDragActiveRef.current = false;
      activeTouchIdRef.current = null;
      if (!touch) return;
      if (!isOverGrid(touch.clientX, touch.clientY)) {
        removeDroppingPlaceholder();
        return;
      }
      // Commit the drop — same path as handleDrop
      commitDrop(e);
    };

    const handleTouchCancel = (): void => {
      if (!touchDragActiveRef.current) return;
      touchDragActiveRef.current = false;
      activeTouchIdRef.current = null;
      removeDroppingPlaceholder();
    };

    const opts: AddEventListenerOptions = { passive: false };
    document.addEventListener("touchstart", handleTouchStart, opts);
    document.addEventListener("touchmove", handleTouchMove, opts);
    document.addEventListener("touchend", handleTouchEnd, opts);
    document.addEventListener("touchcancel", handleTouchCancel, opts);

    return () => {
      document.removeEventListener("touchstart", handleTouchStart, opts);
      document.removeEventListener("touchmove", handleTouchMove, opts);
      document.removeEventListener("touchend", handleTouchEnd, opts);
      document.removeEventListener("touchcancel", handleTouchCancel, opts);
    };
  }, [
    isDroppable,
    touchEnabled,
    touchDragSource,
    applyTouchDropPosition,
    removeDroppingPlaceholder,
    commitDrop,
    droppingItem.i
  ]);

  // ============================================================================
  // Render Helpers
  // ============================================================================

  const layoutById = useMemo(() => {
    const index = new Map<string, LayoutItem>();
    for (const item of layout) {
      if (item && !index.has(item.i)) index.set(item.i, item);
    }
    return index;
  }, [layout]);

  const processGridItem = useCallback(
    (
      child: ReactElement,
      isDroppingItem?: boolean
    ): ReactElement | null | undefined => {
      if (!child || !child.key) return null;

      const l = layoutById.get(String(child.key));
      if (!l) return null;

      const draggable =
        typeof l.isDraggable === "boolean"
          ? l.isDraggable
          : !l.static && isDraggable;
      const resizable =
        typeof l.isResizable === "boolean"
          ? l.isResizable
          : !l.static && isResizable;
      const resizeHandlesOptions = l.resizeHandles || [...resizeHandles];
      const bounded = draggable && isBounded && l.isBounded !== false;

      // Cast resize handle to expected type (function signature is compatible)
      const resizeHandleElement = resizeHandle as ResizeHandle | undefined;

      return (
        <GridItem
          key={l.i}
          containerWidth={width}
          cols={cols}
          margin={margin}
          containerPadding={effectiveContainerPadding}
          maxRows={maxRows}
          rowHeight={rowHeight}
          cancel={draggableCancel}
          handle={draggableHandle}
          onDragStart={onDragStart}
          onDrag={onDrag}
          onDragStop={onDragStop}
          onResizeStart={onResizeStart}
          onResize={onResize}
          onResizeStop={onResizeStop}
          isDraggable={draggable}
          isResizable={resizable}
          isBounded={bounded}
          allowMobileScroll={dragAllowMobileScroll}
          dragEnableUserSelectHack={dragEnableUserSelectHack}
          resizeEnableUserSelectHack={resizeEnableUserSelectHack}
          useCSSTransforms={useCSSTransforms && mounted}
          usePercentages={!mounted}
          transformScale={transformScale}
          positionStrategy={positionStrategy}
          dragThreshold={dragThreshold}
          w={l.w}
          h={l.h}
          x={l.x}
          y={l.y}
          i={l.i}
          minH={l.minH}
          minW={l.minW}
          maxH={l.maxH}
          maxW={l.maxW}
          static={l.static}
          droppingPosition={isDroppingItem ? droppingPosition : undefined}
          resizeHandles={resizeHandlesOptions}
          resizeHandle={resizeHandleElement}
          constraints={constraints}
          layoutItem={l}
          layout={layout}
        >
          {child}
        </GridItem>
      );
    },
    [
      layout,
      layoutById,
      width,
      cols,
      margin,
      effectiveContainerPadding,
      maxRows,
      rowHeight,
      draggableCancel,
      draggableHandle,
      onDragStart,
      onDrag,
      onDragStop,
      onResizeStart,
      onResize,
      onResizeStop,
      isDraggable,
      isResizable,
      isBounded,
      dragAllowMobileScroll,
      dragEnableUserSelectHack,
      resizeEnableUserSelectHack,
      useCSSTransforms,
      mounted,
      transformScale,
      positionStrategy,
      dragThreshold,
      droppingPosition,
      resizeHandles,
      resizeHandle,
      constraints
    ]
  );

  const renderPlaceholder = (): ReactElement | null => {
    if (!activeDrag) return null;

    return (
      <GridItem
        w={activeDrag.w}
        h={activeDrag.h}
        x={activeDrag.x}
        y={activeDrag.y}
        i={activeDrag.i}
        className={`react-grid-placeholder ${resizing ? "placeholder-resizing" : ""}`}
        containerWidth={width}
        cols={cols}
        margin={margin}
        containerPadding={effectiveContainerPadding}
        maxRows={maxRows}
        rowHeight={rowHeight}
        isDraggable={false}
        isResizable={false}
        isBounded={false}
        useCSSTransforms={useCSSTransforms}
        transformScale={transformScale}
        constraints={constraints}
        layout={layout}
      >
        <div />
      </GridItem>
    );
  };

  // ============================================================================
  // Render
  // ============================================================================

  // Stable ref callback: an inline arrow would be re-invoked (null -> node) on
  // every render, which during a touch drag would momentarily null the grid ref
  // on each move. Keyed on innerRef so it stays stable across the hot path.
  const setGridRef = useCallback(
    (node: HTMLDivElement | null) => {
      gridContainerRef.current = node;
      if (typeof innerRef === "function") {
        innerRef(node);
      } else if (innerRef && "current" in innerRef) {
        (innerRef as MutableRefObject<HTMLDivElement | null>).current = node;
      }
    },
    [innerRef]
  );

  const mergedClassName = clsx(layoutClassName, className);
  const mergedStyle: CSSProperties = {
    height: containerHeight,
    ...style
  };

  const grid = (
    <div
      ref={setGridRef}
      className={mergedClassName}
      style={mergedStyle}
      onDrop={isDroppable ? handleDrop : undefined}
      onDragLeave={isDroppable ? handleDragLeave : undefined}
      onDragEnter={isDroppable ? handleDragEnter : undefined}
      onDragOver={isDroppable ? handleDragOver : undefined}
    >
      {React.Children.map(children, child => {
        if (!React.isValidElement(child)) return null;
        return processGridItem(child);
      })}
      {isDroppable && droppingDOMNode && processGridItem(droppingDOMNode, true)}
      {renderPlaceholder()}
    </div>
  );
  // A modern grid nested in a legacy grid's item is not legacy.
  return legacyEntry ? (
    <LegacyEntryContext.Provider value={false}>
      {grid}
    </LegacyEntryContext.Provider>
  ) : (
    grid
  );
}

/**
 * The caller's layout behind each validated copy. Revalidating for new bounds
 * makes a new array; prop sync compares the authored layout, so a bounds change
 * alone does not read as a new layout prop and reset the grid's edits.
 */
const authoredLayouts = new WeakMap<Layout, Layout>();
const authoredLayout = (layout: Layout): Layout =>
  authoredLayouts.get(layout) ?? layout;

/**
 * Re-bound the grid's own layout for new bounds. Positions and sizes come from
 * state (the user's edits); min/max constraints come from where the item was
 * authored, the props layout just validated for these bounds or else the
 * child's data-grid, so a larger grid restores constraints a smaller one
 * clamped.
 */
function reboundLayout(
  state: Layout,
  props: Layout,
  children: React.ReactNode,
  cols: number,
  maxRows: number
): Layout {
  const dataGrid = new Map<string, Partial<LayoutItem>>();
  React.Children.forEach(children, child => {
    if (!React.isValidElement(child) || child.key === null) return;
    const authored = (child.props as { "data-grid"?: Partial<LayoutItem> })[
      "data-grid"
    ];
    if (authored) dataGrid.set(String(child.key), authored);
  });
  const merged = state.map(item => {
    const authored = getLayoutItem(props, item.i) ?? dataGrid.get(item.i);
    if (!authored) return item;
    return {
      ...item,
      minW: authored.minW,
      maxW: authored.maxW,
      minH: authored.minH,
      maxH: authored.maxH
    };
  });
  // A bounds change clamps the grid's own state, not the caller's input:
  // the wrapper already warned for the props layout at these bounds.
  return boundLayoutInput(merged, { cols, maxRows }, false);
}

/** Public intake. Responsive rendering uses the resolved entry below. */
function UntrustedGridLayout(props: GridLayoutProps): ReactElement {
  const cols = props.gridConfig?.cols ?? defaultGridConfig.cols;
  const maxRows = props.gridConfig?.maxRows ?? defaultGridConfig.maxRows;
  const warnScope = useWarningScope();
  const layout = useMemo(() => {
    const authored = props.layout ?? [];
    const validated = boundLayoutInput(authored, { cols, maxRows }, warnScope);
    if (validated !== authored) authoredLayouts.set(validated, authored);
    return validated;
  }, [props.layout, cols, maxRows, warnScope]);
  return <GridLayout {...props} layout={layout} warnScope={warnScope} />;
}
// Keep the 2.x name for DevTools, WidthProvider labels and name selectors.
UntrustedGridLayout.displayName = "GridLayout";

export { UntrustedGridLayout as GridLayout, GridLayout as ResolvedGridLayout };
export default UntrustedGridLayout;
