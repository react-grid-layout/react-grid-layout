import React, {
  useState,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  type ReactElement,
  type CSSProperties,
  type DragEvent as ReactDragEvent
} from "react";

import type {
  Breakpoint,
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
  TransferConfig,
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
  cloneLayout,
  cloneLayoutItem,
  withLayoutItem
} from "../../core/layout.js";
import {
  createHorizontalDragBase,
  moveWithoutMutation,
  resolveHorizontalDrag,
  type HorizontalDragBase
} from "../../core/interaction/resolveDrag.js";
import { boundLayoutInput } from "../../core/validation.js";
import { getAllCollisions } from "../../core/collision.js";
import { compactorFor } from "../../core/compactors.js";
import { defaultPositionStrategy } from "../../core/position.js";
import { defaultConstraints } from "../../core/constraints.js";
import { devWarn, isDevelopment } from "../../core/dev.js";

import {
  GridItem,
  getDragGrabInfo,
  pointerOf,
  type ResizeHandle
} from "./GridItem.js";
import { computeDropPosition } from "./dropMath.js";
import {
  GridTransferContext,
  GridTransferOverlayContext,
  type PreparedTransferDrop,
  type RegisteredGridTarget
} from "../context/GridTransferContext.js";
import {
  clampTransferredItem,
  computeTransferCell,
  computeTransferPlacement,
  uniqueGhostId
} from "../context/transferMath.js";
import {
  cx,
  deepEqual,
  eachChild,
  indexById,
  dataGridOf,
  sameCompactor,
  synchronizeLayoutWithChildren,
  useEvent,
  useWarningScope,
  type PendingTransferSync
} from "../utils.js";

export interface GridLayoutProps {
  children: React.ReactNode;
  /** Width of the container in pixels */
  width: number;
  gridConfig?: Partial<GridConfig>;
  dragConfig?: Partial<DragConfig>;
  resizeConfig?: Partial<ResizeConfig>;
  dropConfig?: Partial<DropConfig>;
  /** Cross-grid transfer configuration (requires a `<GridTransferProvider>` ancestor). */
  transferConfig?: TransferConfig;
  /** transformStrategy (default), absoluteStrategy or createScaledStrategy */
  positionStrategy?: PositionStrategy;
  /** verticalCompactor (default), horizontalCompactor or noCompactor */
  compactor?: Compactor;
  /** Applied during drag and resize. Default: [gridBounds, minMaxSize] */
  constraints?: LayoutConstraint[];
  layout?: Layout;
  /** Prefer `dropConfig.defaultItem`. */
  droppingItem?: LayoutItem;
  autoSize?: boolean;
  className?: string;
  style?: CSSProperties;
  /** `data-*` and ARIA attributes for the drag and resize placeholder. */
  placeholderProps?: React.AriaAttributes & {
    [key: `data-${string}`]: string | number | boolean | undefined;
  };
  innerRef?: React.Ref<HTMLDivElement>;
  onLayoutChange?: (layout: Layout) => void;
  onDragStart?: EventCallback;
  onDrag?: EventCallback;
  onDragStop?: EventCallback;
  onResizeStart?: EventCallback;
  onResize?: EventCallback;
  onResizeStop?: EventCallback;
  onDrop?: (layout: Layout, item: LayoutItem | undefined, e: Event) => void;
  /** Prefer `dropConfig.onDragOver`, which receives the native DragEvent. */
  onDropDragOver?: (
    e: ReactDragEvent
  ) =>
    | { w?: number; h?: number; dragOffsetX?: number; dragOffsetY?: number }
    | false
    | void;
}

/** Internal: a wrapper passes its warning scope and optional responsive transfer sync hooks. */
type CoreProps = GridLayoutProps & {
  warnScope: object;
  _transferBreakpoint?: Breakpoint;
  _onTransferCacheSync?: (
    kind: "in" | "out",
    item: LayoutItem,
    nextLayout: Layout
  ) => void;
};

const noop = () => {};
const layoutClassName = "react-grid-layout";
const isNorth = (handle: string) => handle.includes("n");
const isWest = (handle: string) => handle.includes("w");
const isFirefox =
  typeof navigator !== "undefined" && /firefox/i.test(navigator.userAgent);

/** The moved item sits at its old index (by position, so duplicate ids work). */
const movedItem = (before: Layout, after: Layout, item: LayoutItem) =>
  after[before.indexOf(item)] ?? item;

/** A config prop merged over its defaults, stable while the prop is. */
function useConfig<T extends object>(defaults: T, partial?: Partial<T>): T {
  return useMemo(() => ({ ...defaults, ...partial }), [defaults, partial]);
}

/** Layout equality, ignoring `moved` so a drag that ends where it began is no change. */
function sameLayout(a: Layout, b: Layout): boolean {
  return (
    a === b ||
    (a.length === b.length &&
      a.every((item, n) =>
        deepEqual({ ...item, moved: false }, { ...b[n], moved: false })
      ))
  );
}

function childrenEqual(a: React.ReactNode, b: React.ReactNode): boolean {
  const aArr = React.Children.toArray(a) as ReactElement[];
  const bArr = React.Children.toArray(b) as ReactElement[];
  return (
    aArr.length === bArr.length && aArr.every((c, n) => c?.key === bArr[n]?.key)
  );
}

/** The caller's layout behind each validated copy: new bounds are no new prop. */
const authoredLayouts = new WeakMap<Layout, Layout>();
const authoredLayout = (layout: Layout): Layout =>
  authoredLayouts.get(layout) ?? layout;

/** Keeps the user's edits, restores authored min/max, then bounds to new cols. */
function reboundLayout(
  state: Layout,
  props: Layout,
  children: React.ReactNode,
  cols: number,
  maxRows: number
): Layout {
  const fromProps = indexById(props);
  const fromChildren = new Map<string, Partial<LayoutItem>>();
  eachChild(children, (key, child) => {
    const authored = dataGridOf(child);
    if (authored) fromChildren.set(key, authored);
  });
  const merged = state.map(item => {
    const authored = fromProps.get(item.i) ?? fromChildren.get(item.i);
    if (!authored) return item;
    const { minW, maxW, minH, maxH } = authored;
    return { ...item, minW, maxW, minH, maxH };
  });
  const noWarnings = false;
  return boundLayoutInput(merged, { cols, maxRows }, noWarnings);
}

/** Fast fixpoint check: drag/resize + compact only change geometry and moved. */
function samePositions(a: Layout, b: Layout): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let n = 0; n < a.length; n++) {
    const x = a[n]!;
    const y = b[n]!;
    if (
      x.i !== y.i ||
      x.x !== y.x ||
      x.y !== y.y ||
      x.w !== y.w ||
      x.h !== y.h ||
      Boolean(x.moved) !== Boolean(y.moved) ||
      Boolean(x.static) !== Boolean(y.static)
    ) {
      return false;
    }
  }
  return true;
}

/** Only `data-*` and `aria-*` reach the placeholder: it is not the consumer's. */
function placeholderAttributes(props?: object) {
  if (!props) return;
  const entries = Object.entries(props);
  return Object.fromEntries(
    entries.filter(([key]) => /^(data|aria)-/.test(key))
  );
}

function samePlaceholder(a: LayoutItem | null, b: LayoutItem): boolean {
  return (
    a !== null &&
    a.i === b.i &&
    a.x === b.x &&
    a.y === b.y &&
    a.w === b.w &&
    a.h === b.h
  );
}

interface Settled {
  key: string;
  layout: Layout;
  newLayout: Layout;
  moved: LayoutItem;
  placeholder: LayoutItem;
}

function GridLayoutCore(props: CoreProps): ReactElement {
  const {
    children,
    width,
    positionStrategy = defaultPositionStrategy,
    compactor: compactorProp,
    constraints = defaultConstraints,
    layout: propsLayout = [],
    autoSize = true,
    className = "",
    style = {},
    placeholderProps,
    innerRef,
    onLayoutChange = noop,
    onDragStart: onDragStartProp = noop,
    onDrag: onDragProp = noop,
    onDragStop: onDragStopProp = noop,
    onResizeStart: onResizeStartProp = noop,
    onResize: onResizeProp = noop,
    onResizeStop: onResizeStopProp = noop,
    onDrop: onDropProp = noop,
    onDropDragOver: onDropDragOverProp = noop,
    transferConfig,
    warnScope,
    _transferBreakpoint,
    _onTransferCacheSync
  } = props;

  const { cols, rowHeight, maxRows, margin, containerPadding, direction } =
    useConfig(defaultGridConfig, props.gridConfig);
  const drag = useConfig<DragConfig>(defaultDragConfig, props.dragConfig);
  const resize = useConfig<ResizeConfig>(
    defaultResizeConfig,
    props.resizeConfig
  );
  const drop = useConfig<DropConfig>(defaultDropConfig, props.dropConfig);
  const { enabled: isDroppable, touchEnabled = true } = drop;
  const { touchDragSource = "[data-rgl-draggable]" } = drop;

  const compactor = compactorProp ?? compactorFor("vertical");
  const { allowOverlap, preventCollision = false } = compactor;
  const useCSSTransforms = positionStrategy.type === "transform";
  const transformScale = positionStrategy.scale;
  // Grid measurements shared by items, the placeholder and drop math.
  const geometry = {
    cols,
    margin,
    maxRows,
    rowHeight,
    containerWidth: width,
    containerPadding: containerPadding ?? margin,
    direction
  };
  const bound = (item: LayoutItem): LayoutItem =>
    boundLayoutInput([item], { cols, maxRows }, warnScope)[0]!;

  const droppingItem = useMemo(
    () =>
      bound({
        x: 0,
        y: 0,
        ...(props.droppingItem ?? {
          // `dropConfig={{ defaultItem: undefined }}` is a valid Partial.
          ...(drop.defaultItem ?? defaultDropConfig.defaultItem),
          // An own `i: undefined` must not replace the default id.
          i: drop.defaultItem?.i ?? "__dropping-elem__"
        })
      } as LayoutItem),
    // oxlint-disable-next-line react/exhaustive-deps
    [props.droppingItem, drop.defaultItem, cols, maxRows, warnScope]
  );

  // RGL_W018: a child using the dropping id vanishes on the next external drag.
  useEffect(() => {
    if (!isDroppable || !isDevelopment()) return;
    let clash = false;
    eachChild(children, key => {
      clash ||= key === droppingItem.i;
    });
    if (!clash) return;
    devWarn(
      warnScope,
      "RGL_W018",
      `ReactGridLayout: a grid item uses the dropping item's id ${JSON.stringify(droppingItem.i)}. ` +
        "The grid removes the item with this id whenever an external drag enters " +
        "or leaves. Give a dropped item its own id in onDrop, or set " +
        "dropConfig.defaultItem.i to an id no item uses."
    );
  }, [isDroppable, droppingItem.i, children, warnScope]);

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
  // Indexed access avoids Array.prototype[Symbol.iterator] overhead in bench:ops.
  const transferGhostState = useState<LayoutItem | null>(null);
  const transferGhost = transferGhostState[0];
  const setTransferGhost = transferGhostState[1];
  const overPeerState = useState(false);
  const overPeer = overPeerState[0];
  const setOverPeer = overPeerState[1];

  const coordinator = useContext(GridTransferContext);
  const hasTransferOverlay = useContext(GridTransferOverlayContext);
  const registeredTargetRef = useRef<RegisteredGridTarget | null>(null);
  const transferGhostRef = useRef<LayoutItem | null>(null);
  const lastPreviewLayoutRef = useRef<Layout | null>(null);
  const preHoverLayoutRef = useRef<Layout | null>(null);
  const snapshotMetaRef = useRef<{
    propsLayout: Layout;
    children: React.ReactNode;
    cols: number;
    maxRows: number;
    compactor: Compactor;
  } | null>(null);
  const previewMetaRef = useRef<{
    propsLayout: Layout;
    children: React.ReactNode;
    cols: number;
    maxRows: number;
    compactor: Compactor;
    preventCollision: boolean;
    allowOverlap: boolean;
    itemW: number;
    itemH: number;
    itemStatic: boolean;
  } | null>(null);
  const lastHoverCacheRef = useRef<{
    key: string;
    snapshot: Layout;
    cols: number;
    maxRows: number;
    compactor: Compactor;
    preventCollision: boolean;
    allowOverlap: boolean;
  } | null>(null);
  const overPeerRef = useRef(false);
  const sourcePreDragLayoutRef = useRef<Layout | null>(null);
  const sourcePreDragMetaRef = useRef<{
    propsLayout: Layout;
    children: React.ReactNode;
    cols: number;
    maxRows: number;
    compactor: Compactor;
  } | null>(null);
  const dragTouchIdRef = useRef<number | undefined>(undefined);
  const activeGestureIdRef = useRef<number | null>(null);
  const pendingTransferInRef = useRef<LayoutItem | null>(null);
  const pendingTransferOutRef = useRef<string | null>(null);

  const oldDragItemRef = useRef<LayoutItem | null>(null);
  const horizontalDragBaseRef = useRef<HorizontalDragBase | null>(null);
  const oldResizeItemRef = useRef<LayoutItem | null>(null);
  const settledRef = useRef<Settled | null>(null);
  const dragEnterCounterRef = useRef(0);
  const prevLayoutRef = useRef<Layout>(layout);
  const prevRef = useRef({ propsLayout, children, cols, maxRows, compactor });
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const touchIdRef = useRef<number | null>(null);

  // Mirrors for handlers that read current state without being rebuilt
  // (#2204). The id index keeps lookups O(1) on large grids.
  const layoutMap = useMemo(() => indexById(layout), [layout]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const horizontalDragConfigRef = useRef({ compactor, cols, preventCollision });
  horizontalDragConfigRef.current.compactor = compactor;
  horizontalDragConfigRef.current.cols = cols;
  horizontalDragConfigRef.current.preventCollision = preventCollision;
  const prevHorizontalConfigRef = useRef({ compactor, cols, preventCollision });
  const activeDragRef = useRef<LayoutItem | null>(activeDrag);
  activeDragRef.current = activeDrag;
  const layoutMapRef = useRef(layoutMap);
  layoutMapRef.current = layoutMap;
  const droppingPositionRef = useRef(droppingPosition);
  droppingPositionRef.current = droppingPosition;
  const droppingDOMNodeRef = useRef(droppingDOMNode);
  droppingDOMNodeRef.current = droppingDOMNode;
  const droppingIdRef = useRef<string | null>(null);
  const onDropPropRef = useRef(onDropProp);
  useLayoutEffect(() => {
    onDropPropRef.current = onDropProp;
  });

  const transferEnv = {
    transferConfig,
    coordinator,
    geometry,
    propsLayout,
    children,
    cols,
    maxRows,
    compactor,
    preventCollision,
    allowOverlap,
    transformScale,
    dragBounded: drag.bounded,
    isDroppable,
    droppingItemId: droppingItem.i,
    onLayoutChange,
    warnScope,
    _transferBreakpoint,
    _onTransferCacheSync
  };
  const transferEnvRef = useRef(transferEnv);
  useLayoutEffect(() => {
    transferEnvRef.current = transferEnv;
  });

  const canTransferItem = (item: LayoutItem): boolean => {
    const env = transferEnvRef.current;
    return Boolean(
      env.transferConfig &&
      env.transferConfig.gridId &&
      env.coordinator &&
      !(env.dragBounded && item.isBounded !== false)
    );
  };

  const applyLayout = useCallback((next: Layout) => {
    layoutRef.current = next;
    layoutMapRef.current = indexById(next);
    setLayout(next);
  }, []);

  const reconcileSnapshot = (
    env: typeof transferEnv,
    baseSnapshot: Layout,
    prev: {
      propsLayout: Layout;
      children: React.ReactNode;
      cols: number;
      maxRows: number;
      compactor: Compactor;
    }
  ): Layout => {
    const layoutChanged = !deepEqual(
      authoredLayout(env.propsLayout),
      authoredLayout(prev.propsLayout)
    );
    const boundsChanged =
      env.cols !== prev.cols || env.maxRows !== prev.maxRows;
    const childrenChanged = !childrenEqual(env.children, prev.children);
    const compactorChanged = !sameCompactor(env.compactor, prev.compactor);
    if (
      !layoutChanged &&
      !boundsChanged &&
      !childrenChanged &&
      !compactorChanged
    ) {
      return baseSnapshot;
    }
    const base = layoutChanged
      ? env.propsLayout
      : boundsChanged
        ? reboundLayout(
            baseSnapshot,
            env.propsLayout,
            env.children,
            env.cols,
            env.maxRows
          )
        : baseSnapshot;
    return synchronizeLayoutWithChildren(
      base,
      env.children,
      env.cols,
      env.compactor,
      env.maxRows,
      env.warnScope
    );
  };

  const resetSourceTransfer = useCallback(() => {
    if (overPeerRef.current) {
      overPeerRef.current = false;
      setOverPeer(false);
      settledRef.current = null;
    }
    sourcePreDragLayoutRef.current = null;
    sourcePreDragMetaRef.current = null;
    dragTouchIdRef.current = undefined;
    activeGestureIdRef.current = null;
  }, [setOverPeer]);

  const transferGridId = transferConfig?.gridId;
  useEffect(() => {
    if (!transferGridId) return;
    if (!coordinator) {
      devWarn(
        warnScope,
        "RGL_W019",
        `ReactGridLayout: transferConfig (gridId=${JSON.stringify(transferGridId)}) ` +
          "requires a <GridTransferProvider> ancestor. Cross-grid transfer is disabled."
      );
      return;
    }

    const resolveFreshSnapshot = (
      env: typeof transferEnv,
      baseSnapshot: Layout
    ): Layout =>
      reconcileSnapshot(
        env,
        baseSnapshot,
        snapshotMetaRef.current ?? prevRef.current
      );

    const leaveTarget = () => {
      const snapshot = preHoverLayoutRef.current;
      const hadPreview =
        transferGhostRef.current !== null ||
        snapshot !== null ||
        lastHoverCacheRef.current !== null;
      lastHoverCacheRef.current = null;
      transferGhostRef.current = null;
      lastPreviewLayoutRef.current = null;
      preHoverLayoutRef.current = null;
      snapshotMetaRef.current = null;
      previewMetaRef.current = null;
      if (!hadPreview) return;
      if (snapshot) {
        applyLayout(snapshot);
      }
      setTransferGhost(null);
    };

    const target: RegisteredGridTarget = {
      id: transferGridId,
      get element() {
        return gridContainerRef.current;
      },
      getRect: () => gridContainerRef.current?.getBoundingClientRect() ?? null,
      canAccept: (item, fromGridId) =>
        transferEnvRef.current.transferConfig?.canAccept?.(item, fromGridId) ??
        true,
      hasItem: itemId =>
        (transferEnvRef.current.isDroppable &&
          itemId === transferEnvRef.current.droppingItemId) ||
        (itemId !== transferGhostRef.current?.i &&
          layoutMapRef.current.has(itemId)),
      isBusy: () =>
        oldResizeItemRef.current !== null ||
        oldDragItemRef.current !== null ||
        droppingDOMNodeRef.current !== null ||
        droppingIdRef.current !== null,
      hover(item, clientX, clientY, draggedNode, event) {
        const gridEl = gridContainerRef.current;
        if (
          !gridEl ||
          oldResizeItemRef.current !== null ||
          oldDragItemRef.current !== null ||
          droppingDOMNodeRef.current !== null ||
          droppingIdRef.current !== null
        ) {
          return;
        }
        const env = transferEnvRef.current;
        const baseSnapshot = preHoverLayoutRef.current ?? layoutRef.current;
        const snapshot = resolveFreshSnapshot(env, baseSnapshot);
        const snapshotChanged = snapshot !== baseSnapshot;
        if (snapshotChanged && snapshot.some(it => it.i === item.i)) {
          if (transferGhostRef.current !== null) {
            transferGhostRef.current = null;
            lastPreviewLayoutRef.current = null;
            preHoverLayoutRef.current = null;
            snapshotMetaRef.current = null;
            previewMetaRef.current = null;
            lastHoverCacheRef.current = null;
            applyLayout(snapshot);
            setTransferGhost(null);
          }
          return;
        }

        const clamped = clampTransferredItem(item, env.cols, env.maxRows);
        const { x, y } = computeTransferCell(
          env.geometry,
          gridEl,
          draggedNode,
          clientX,
          clientY,
          clamped.w,
          clamped.h,
          env.transformScale,
          event
        );
        const hoverKey = `${x},${y},${clamped.w},${clamped.h}`;
        const cache = lastHoverCacheRef.current;
        if (
          !snapshotChanged &&
          cache !== null &&
          cache.key === hoverKey &&
          cache.snapshot === snapshot &&
          cache.cols === env.cols &&
          cache.maxRows === env.maxRows &&
          cache.preventCollision === env.preventCollision &&
          cache.allowOverlap === env.allowOverlap &&
          sameCompactor(cache.compactor, env.compactor)
        ) {
          return;
        }
        lastHoverCacheRef.current = {
          key: hoverKey,
          snapshot,
          cols: env.cols,
          maxRows: env.maxRows,
          compactor: env.compactor,
          preventCollision: env.preventCollision,
          allowOverlap: env.allowOverlap
        };

        const ghostId = uniqueGhostId(snapshot, item.i);
        const placed = computeTransferPlacement(
          snapshot,
          item,
          ghostId,
          x,
          y,
          env.cols,
          env.maxRows,
          env.compactor,
          env.preventCollision,
          env.allowOverlap,
          true
        );
        if (!placed) {
          if (transferGhostRef.current !== null) {
            transferGhostRef.current = null;
            lastPreviewLayoutRef.current = null;
            preHoverLayoutRef.current = null;
            snapshotMetaRef.current = null;
            previewMetaRef.current = null;
            applyLayout(snapshot);
            setTransferGhost(null);
          }
          return;
        }
        // Only latch preHoverLayoutRef once a valid ghost is shown; otherwise
        // prop updates during a blocked hover would be overwritten on leave.
        if (!preHoverLayoutRef.current || snapshotChanged) {
          preHoverLayoutRef.current = snapshot;
          snapshotMetaRef.current = {
            propsLayout: env.propsLayout,
            children: env.children,
            cols: env.cols,
            maxRows: env.maxRows,
            compactor: env.compactor
          };
        }
        const currentMeta = {
          propsLayout: env.propsLayout,
          children: env.children,
          cols: env.cols,
          maxRows: env.maxRows,
          compactor: env.compactor,
          preventCollision: env.preventCollision,
          allowOverlap: env.allowOverlap,
          itemW: clamped.w,
          itemH: clamped.h,
          itemStatic: Boolean(clamped.static)
        };
        const prevGhost = transferGhostRef.current;
        if (
          prevGhost &&
          prevGhost.i === placed.landed.i &&
          prevGhost.x === placed.landed.x &&
          prevGhost.y === placed.landed.y &&
          prevGhost.w === placed.landed.w &&
          prevGhost.h === placed.landed.h &&
          samePositions(placed.layout, layoutRef.current)
        ) {
          lastPreviewLayoutRef.current = placed.layout;
          previewMetaRef.current = currentMeta;
          return;
        }
        transferGhostRef.current = placed.landed;
        lastPreviewLayoutRef.current = placed.layout;
        previewMetaRef.current = currentMeta;
        // Close the effect gate before mutating layout so an unbatched legacy
        // root never flushes notifyLayoutChange with the transient preview.
        setTransferGhost(placed.landed);
        applyLayout(placed.layout);
      },
      leave: leaveTarget,
      clearSourceOverPeer() {
        if (!overPeerRef.current) return;
        overPeerRef.current = false;
        setOverPeer(false);
        settledRef.current = null;
      },
      prepareDrop(
        item,
        clientX,
        clientY,
        draggedNode,
        event
      ): PreparedTransferDrop | null {
        const gridEl = gridContainerRef.current;
        if (
          !gridEl ||
          oldResizeItemRef.current !== null ||
          oldDragItemRef.current !== null ||
          droppingDOMNodeRef.current !== null ||
          droppingIdRef.current !== null
        ) {
          return null;
        }
        const env = transferEnvRef.current;
        const ghost = transferGhostRef.current;
        const preview = lastPreviewLayoutRef.current;
        const previewMeta = previewMetaRef.current;
        const clamped = clampTransferredItem(item, env.cols, env.maxRows);

        const previewMatchesTarget =
          ghost !== null &&
          preview !== null &&
          previewMeta !== null &&
          previewMeta.itemW === clamped.w &&
          previewMeta.itemH === clamped.h &&
          previewMeta.itemStatic === Boolean(clamped.static) &&
          previewMeta.cols === env.cols &&
          previewMeta.maxRows === env.maxRows &&
          previewMeta.preventCollision === env.preventCollision &&
          previewMeta.allowOverlap === env.allowOverlap &&
          sameCompactor(previewMeta.compactor, env.compactor) &&
          childrenEqual(previewMeta.children, env.children) &&
          deepEqual(
            authoredLayout(previewMeta.propsLayout),
            authoredLayout(env.propsLayout)
          );

        let placedItem: LayoutItem;
        let finalTargetLayout: Layout;
        if (previewMatchesTarget) {
          // Commit the exact previewed layout directly (swapping the unique
          // ghost id for the clamped real item) so drop matches hover across
          // all compactors.
          placedItem = {
            ...clamped,
            i: item.i,
            x: ghost.x,
            y: ghost.y,
            w: ghost.w,
            h: ghost.h
          };
          finalTargetLayout = preview.map(it =>
            it.i === ghost.i ? placedItem : it
          );
        } else {
          const baseSnapshot = preHoverLayoutRef.current ?? layoutRef.current;
          const snapshot = resolveFreshSnapshot(env, baseSnapshot);
          if (snapshot.some(it => it.i === item.i)) return null;
          const cell = computeTransferCell(
            env.geometry,
            gridEl,
            draggedNode,
            clientX,
            clientY,
            clamped.w,
            clamped.h,
            env.transformScale,
            event
          );
          const placed = computeTransferPlacement(
            snapshot,
            item,
            item.i,
            cell.x,
            cell.y,
            env.cols,
            env.maxRows,
            env.compactor,
            env.preventCollision,
            env.allowOverlap,
            false
          );
          if (!placed) return null;
          placedItem = placed.landed;
          finalTargetLayout = placed.layout;
        }

        const targetChanged = !sameLayout(
          finalTargetLayout,
          prevLayoutRef.current
        );
        const committedMeta = {
          propsLayout: env.propsLayout,
          children: env.children,
          cols: env.cols,
          maxRows: env.maxRows,
          compactor: env.compactor
        };
        return {
          targetGridId: transferGridId,
          placedItem,
          finalTargetLayout,
          targetBreakpoint: env._transferBreakpoint,
          commitState() {
            prevLayoutRef.current = finalTargetLayout;
            prevRef.current = committedMeta;
            pendingTransferInRef.current = placedItem;
            lastHoverCacheRef.current = null;
            transferGhostRef.current = null;
            lastPreviewLayoutRef.current = null;
            preHoverLayoutRef.current = null;
            snapshotMetaRef.current = null;
            previewMetaRef.current = null;
            applyLayout(finalTargetLayout);
            setTransferGhost(null);
            env._onTransferCacheSync?.("in", placedItem, finalTargetLayout);
          },
          fireTransferIn(fromGridId) {
            env.transferConfig?.onTransferIn?.(
              placedItem,
              finalTargetLayout,
              fromGridId
            );
          },
          fireLayoutChange() {
            if (targetChanged) {
              env.onLayoutChange(finalTargetLayout);
            }
          }
        };
      }
    };

    registeredTargetRef.current = target;
    const unregister = coordinator.register(transferGridId, target);
    return () => {
      unregister();
      if (registeredTargetRef.current === target) {
        registeredTargetRef.current = null;
      }
      leaveTarget();
      resetSourceTransfer();
    };
  }, [
    coordinator,
    transferGridId,
    warnScope,
    applyLayout,
    resetSourceTransfer,
    setTransferGhost,
    setOverPeer
  ]);

  useEffect(() => {
    if (!transferGridId || !coordinator) return;
    const boundedActive =
      drag.bounded && oldDragItemRef.current?.isBounded !== false;
    if (drag.enabled && !boundedActive) return;
    const gid = activeGestureIdRef.current;
    if (gid !== null) {
      coordinator.cancel(transferGridId, gid);
    }
    resetSourceTransfer();
    if (!drag.enabled && oldDragItemRef.current !== null) {
      oldDragItemRef.current = null;
      horizontalDragBaseRef.current = null;
      activeDragRef.current = null;
      setActiveDrag(null);
    }
  }, [
    drag.enabled,
    drag.bounded,
    coordinator,
    transferGridId,
    resetSourceTransfer
  ]);

  // If the dragged child unmounts during an active cross-grid transfer while
  // the source grid stays mounted, DraggableCore removes its listeners without
  // calling onStop. Cancel the matching transfer gesture and clear drag state
  // so the coordinator and target preview are released and layout sync resumes.
  useEffect(() => {
    const gid = activeGestureIdRef.current;
    const draggedId = oldDragItemRef.current?.i;
    if (gid === null || !draggedId || droppingIdRef.current === draggedId) {
      return;
    }
    let stillPresent = false;
    eachChild(children, key => {
      if (key === draggedId) stillPresent = true;
    });
    if (stillPresent) return;
    if (transferGridId && coordinator) {
      coordinator.cancel(transferGridId, gid);
    }
    resetSourceTransfer();
    settledRef.current = null;
    oldDragItemRef.current = null;
    horizontalDragBaseRef.current = null;
    activeDragRef.current = null;
    setActiveDrag(null);
  }, [children, coordinator, transferGridId, resetSourceTransfer]);

  const move = useCallback(
    (from: Layout, item: LayoutItem, x: number, y: number) =>
      moveWithoutMutation(
        compactor.type,
        from,
        item,
        x,
        y,
        true,
        preventCollision,
        allowOverlap
      ),
    [compactor.type, preventCollision, allowOverlap]
  );

  useEffect(() => {
    settledRef.current = null;
    const prev = prevHorizontalConfigRef.current;
    if (
      cols !== prev.cols ||
      preventCollision !== prev.preventCollision ||
      !sameCompactor(compactor, prev.compactor)
    ) {
      horizontalDragBaseRef.current = null;
      prevHorizontalConfigRef.current = { compactor, cols, preventCollision };
    }
  }, [compactor, cols, preventCollision, move]);

  useEffect(() => {
    setMounted(true);
    // Report the corrected layout when it differs from the prop.
    if (!deepEqual(layout, propsLayout)) onLayoutChange(layout);
    // oxlint-disable-next-line react/exhaustive-deps
  }, []);

  // Sync layout from props, children, bounds or compactor changes.
  useEffect(() => {
    if (activeDrag || droppingDOMNode || transferGhost) return;

    const prev = prevRef.current;
    const layoutChanged = !deepEqual(
      authoredLayout(propsLayout),
      authoredLayout(prev.propsLayout)
    );
    const boundsChanged = cols !== prev.cols || maxRows !== prev.maxRows;
    const childrenChanged = !childrenEqual(children, prev.children);
    let pendingTransfer: PendingTransferSync | undefined;
    const pendingIn = pendingTransferInRef.current;
    const pendingOut = pendingTransferOutRef.current;
    if (pendingIn !== null || pendingOut !== null) {
      let hasIn = false;
      let hasOut = false;
      eachChild(children, key => {
        if (pendingIn !== null && key === pendingIn.i) hasIn = true;
        if (pendingOut !== null && key === pendingOut) hasOut = true;
      });
      if (pendingIn !== null && hasIn) pendingTransferInRef.current = null;
      if (pendingOut !== null && !hasOut) pendingTransferOutRef.current = null;
      if (pendingIn !== null || (pendingOut !== null && hasOut)) {
        pendingTransfer = {
          add: pendingIn,
          removeId: hasOut ? pendingOut : null
        };
      }
    }
    if (
      layoutChanged ||
      boundsChanged ||
      childrenChanged ||
      !sameCompactor(compactor, prev.compactor)
    ) {
      const base = layoutChanged
        ? propsLayout
        : boundsChanged
          ? reboundLayout(layout, propsLayout, children, cols, maxRows)
          : layout;
      const next = synchronizeLayoutWithChildren(
        base,
        children,
        cols,
        compactor,
        maxRows,
        warnScope,
        false,
        pendingTransfer
      );
      // Skip an identical result so controlled state cannot loop (#2210).
      if (!deepEqual(next, layout)) setLayout(next);
    }

    prevRef.current = { propsLayout, children, cols, maxRows, compactor };
  }, [
    warnScope,
    propsLayout,
    children,
    cols,
    maxRows,
    compactor,
    activeDrag,
    droppingDOMNode,
    transferGhost,
    layout
  ]);

  // The one path to onLayoutChange after mount: prevLayoutRef is the last layout
  // reported, so a stop and the effect below notify once (RX-5, #1984) and a
  // drag that ends where it began notifies never (C-B2). `hideDropping` drops
  // the placeholder (#2210).
  const notifyLayoutChange = useCallback(
    (next: Layout, hideDropping = false) => {
      if (sameLayout(next, prevLayoutRef.current)) return;
      prevLayoutRef.current = next;
      let publicLayout = hideDropping
        ? next.filter(l => l.i !== droppingItem.i)
        : next;
      const activeGhostId = transferGhostRef.current?.i;
      if (activeGhostId) {
        publicLayout = publicLayout.filter(l => l.i !== activeGhostId);
      }
      onLayoutChange(publicLayout);
    },
    [onLayoutChange, droppingItem.i]
  );

  // Mid-gesture the only change is the transient placeholder (#2219).
  useEffect(() => {
    if (activeDrag || droppingDOMNode || transferGhost) return;
    notifyLayoutChange(layout, true);
  }, [layout, activeDrag, droppingDOMNode, transferGhost, notifyLayoutChange]);

  const containerHeight = useMemo(() => {
    const rows = bottom(layout);
    const padding = geometry.containerPadding[1] * 2;
    return `${rows * rowHeight + (rows - 1) * margin[1] + padding}px`;
    // oxlint-disable-next-line react/exhaustive-deps
  }, [layout, rowHeight, margin, containerPadding]);

  // Cache only a true fixpoint: when compacted matches currentLayout,
  // repeating the same cell produces the exact same result.
  const commitGesture = (
    key: string,
    currentLayout: Layout,
    compacted: Layout,
    newLayout: Layout,
    moved: LayoutItem,
    placeholder: LayoutItem
  ) => {
    if (samePositions(compacted, currentLayout)) {
      const unchanged = samePlaceholder(activeDragRef.current, placeholder);
      settledRef.current = {
        key,
        layout: unchanged ? currentLayout : compacted,
        newLayout,
        moved,
        placeholder
      };
      if (unchanged) return;
    } else {
      settledRef.current = null;
    }
    activeDragRef.current = placeholder;
    layoutRef.current = compacted;
    setLayout(compacted);
    setActiveDrag(placeholder);
  };

  const clearStalePendingTransfer = () => {
    const scope = transferEnvRef.current.warnScope;
    if (pendingTransferInRef.current) {
      devWarn(
        scope,
        "RGL_W021",
        `ReactGridLayout: transferred item ${JSON.stringify(pendingTransferInRef.current.i)} ` +
          "was never added to children before the next gesture."
      );
      pendingTransferInRef.current = null;
    }
    if (pendingTransferOutRef.current) {
      devWarn(
        scope,
        "RGL_W021",
        `ReactGridLayout: transferred item ${JSON.stringify(pendingTransferOutRef.current)} ` +
          "was never removed from children before the next gesture."
      );
      pendingTransferOutRef.current = null;
    }
  };

  const onDragStart = useCallback(
    (i: string, _x: number, _y: number, data: GridDragEvent) => {
      if (
        activeGestureIdRef.current !== null ||
        transferGhostRef.current !== null
      ) {
        return;
      }
      if (
        pendingTransferInRef.current !== null ||
        pendingTransferOutRef.current !== null
      ) {
        clearStalePendingTransfer();
      }
      const l = layoutMapRef.current.get(i);
      if (!l) return;

      const {
        compactor: dragCompactor,
        cols: dragCols,
        preventCollision: dragPreventCollision
      } = horizontalDragConfigRef.current;
      const nextBase =
        dragCompactor.type === "horizontal"
          ? createHorizontalDragBase(
              layoutRef.current,
              l,
              dragCompactor,
              dragCols,
              dragPreventCollision
            )
          : null;
      settledRef.current = null;
      oldDragItemRef.current = cloneLayoutItem(l);
      horizontalDragBaseRef.current = nextBase;

      let startedGestureId: number | null = null;
      if (
        canTransferItem(l) &&
        droppingIdRef.current !== i &&
        oldResizeItemRef.current === null
      ) {
        const tEnv = transferEnvRef.current;
        const lockedTouchId = getDragGrabInfo(data.node)?.touchId;
        const ptr = pointerOf(data.e, lockedTouchId);
        const gestureId = tEnv.coordinator!.start(
          tEnv.transferConfig!.gridId,
          registeredTargetRef.current,
          l,
          ptr?.clientX ?? 0,
          ptr?.clientY ?? 0,
          data.node
        );
        if (gestureId !== null) {
          startedGestureId = gestureId;
          activeGestureIdRef.current = gestureId;
          sourcePreDragLayoutRef.current = layoutRef.current;
          sourcePreDragMetaRef.current = prevRef.current;
          dragTouchIdRef.current = lockedTouchId ?? ptr?.identifier;
        }
      }

      const startPlaceholder = { w: l.w, h: l.h, x: l.x, y: l.y, i };
      activeDragRef.current = startPlaceholder;
      setActiveDrag(startPlaceholder);
      try {
        onDragStartProp(layoutRef.current, l, l, null, data.e, data.node);
      } catch (err) {
        if (startedGestureId !== null) {
          const tEnv = transferEnvRef.current;
          if (tEnv.transferConfig?.gridId) {
            tEnv.coordinator?.cancel(
              tEnv.transferConfig.gridId,
              startedGestureId
            );
          }
          resetSourceTransfer();
        }
        settledRef.current = null;
        oldDragItemRef.current = null;
        horizontalDragBaseRef.current = null;
        activeDragRef.current = null;
        setActiveDrag(null);
        throw err;
      }
    },
    [onDragStartProp, resetSourceTransfer]
  );

  const resolveDragStep = (
    currentLayout: Layout,
    l: LayoutItem,
    i: string,
    x: number,
    y: number
  ) => {
    const hBase = horizontalDragBaseRef.current;
    if (
      hBase &&
      hBase.oldItem.i === i &&
      hBase.cols === cols &&
      hBase.owned.has(currentLayout) &&
      sameCompactor(hBase.compactor, compactor) &&
      compactor.type === "horizontal" &&
      !preventCollision &&
      !allowOverlap
    ) {
      return resolveHorizontalDrag(hBase, x, y, compactor, cols);
    }
    const newLayout = move(currentLayout, l, x, y);
    const compacted = compactor.compact(newLayout, cols);
    return {
      newLayout,
      compacted,
      moved: movedItem(currentLayout, newLayout, l)
    };
  };

  const onDrag = useEvent(
    (i: string, x: number, y: number, data: GridDragEvent) => {
      if (
        transferGhostRef.current !== null ||
        oldDragItemRef.current?.i !== i
      ) {
        return;
      }
      const currentLayout = layoutRef.current;
      const l =
        currentLayout === layout
          ? layoutMapRef.current.get(i)
          : currentLayout.find(it => it.i === i);
      if (!l) return;
      const { e, node } = data;
      const oldItem = oldDragItemRef.current;

      // Cross-grid hit-test runs before the settled cache so hovering across a
      // peer grid still updates target cells while source's clamped cell is constant.
      const gestureId = activeGestureIdRef.current;
      if (gestureId !== null && canTransferItem(l)) {
        const ptr = pointerOf(e, dragTouchIdRef.current);
        if (ptr) {
          const isOver = coordinator!.move(
            transferConfig!.gridId,
            gestureId,
            l,
            ptr.clientX,
            ptr.clientY,
            node,
            e
          );
          if (isOver) {
            if (!overPeerRef.current) {
              overPeerRef.current = true;
              const preDrag = sourcePreDragLayoutRef.current;
              if (preDrag && layoutRef.current !== preDrag) {
                settledRef.current = null;
                applyLayout(preDrag);
              }
              setOverPeer(true);
            }
            return;
          }
          if (overPeerRef.current) {
            overPeerRef.current = false;
            settledRef.current = null;
            setOverPeer(false);
          }
        }
      }

      // A repeat of the last event over an unchanged layout (a pointer moving
      // inside one cell) settles to the same state: report it, skip the rest.
      const key = `${i},${x},${y}`;
      const hit = settledRef.current;
      if (hit?.key === key && hit.layout === currentLayout) {
        onDragProp(hit.newLayout, oldItem, hit.moved, hit.placeholder, e, node);
        return;
      }

      const { newLayout, compacted, moved } = resolveDragStep(
        currentLayout,
        l,
        i,
        x,
        y
      );
      // The placeholder shows where this event puts the item (C-B2).
      const landed = compacted.find(item => item.i === i) ?? l;
      const { w, h } = landed;
      const placeholder = { w, h, x: landed.x, y: landed.y, i };

      onDragProp(newLayout, oldItem, moved, placeholder, e, node);
      commitGesture(
        key,
        currentLayout,
        compacted,
        newLayout,
        moved,
        placeholder
      );
    }
  );

  const onDragStop = useEvent(
    (i: string, x: number, y: number, data: GridDragEvent) => {
      if (
        transferGhostRef.current !== null ||
        oldDragItemRef.current?.i !== i
      ) {
        return;
      }
      const oldItem = oldDragItemRef.current;
      const currentLayout = layoutRef.current;
      const l =
        currentLayout === layout
          ? layoutMapRef.current.get(i)
          : currentLayout.find(it => it.i === i);
      if (!oldItem || !l) return;

      const gestureId = activeGestureIdRef.current;
      if (gestureId !== null && canTransferItem(l)) {
        const gridId = transferConfig!.gridId;
        const coord = coordinator!;
        const revertSource = () => {
          const preDrag = sourcePreDragLayoutRef.current ?? currentLayout;
          settledRef.current = null;
          oldDragItemRef.current = null;
          horizontalDragBaseRef.current = null;
          activeDragRef.current = null;
          overPeerRef.current = false;
          sourcePreDragLayoutRef.current = null;
          sourcePreDragMetaRef.current = null;
          dragTouchIdRef.current = undefined;
          activeGestureIdRef.current = null;
          applyLayout(preDrag);
          setOverPeer(false);
          setActiveDrag(null);
          onDragStopProp(preDrag, oldItem, oldItem, null, data.e, data.node);
        };

        if (data.e.type === "touchcancel") {
          coord.cancel(gridId, gestureId);
          revertSource();
          return;
        }

        const ptr = pointerOf(data.e, dragTouchIdRef.current);
        const wasOverPeer = overPeerRef.current;
        let prepared: PreparedTransferDrop | null = null;
        let finalSourceLayout: Layout | null = null;
        try {
          if (ptr) {
            const preDrag = sourcePreDragLayoutRef.current ?? currentLayout;
            const reconciledSource = reconcileSnapshot(
              transferEnvRef.current,
              preDrag,
              sourcePreDragMetaRef.current ?? prevRef.current
            );
            const currentItem = reconciledSource.find(li => li.i === i);
            if (currentItem && canTransferItem(currentItem)) {
              prepared = coord.prepareDrop(
                gridId,
                gestureId,
                currentItem,
                ptr.clientX,
                ptr.clientY,
                data.node,
                data.e
              );
              if (prepared) {
                finalSourceLayout = compactor.compact(
                  cloneLayout(reconciledSource.filter(li => li.i !== i)),
                  cols
                );
              }
            } else if (wasOverPeer) {
              coord.cancel(gridId, gestureId);
            }
          } else if (wasOverPeer) {
            coord.cancel(gridId, gestureId);
          }
        } catch (err) {
          coord.cancel(gridId, gestureId);
          coord.finish(gridId, gestureId);
          revertSource();
          throw err;
        }

        if (!prepared || !finalSourceLayout) {
          coord.finish(gridId, gestureId);
          if (wasOverPeer) {
            revertSource();
            return;
          }
          sourcePreDragLayoutRef.current = null;
          sourcePreDragMetaRef.current = null;
          dragTouchIdRef.current = undefined;
          activeGestureIdRef.current = null;
        } else {
          const sourceChanged = !sameLayout(
            finalSourceLayout,
            prevLayoutRef.current
          );
          prevLayoutRef.current = finalSourceLayout;
          prevRef.current = { propsLayout, children, cols, maxRows, compactor };
          pendingTransferOutRef.current = i;
          settledRef.current = null;
          oldDragItemRef.current = null;
          horizontalDragBaseRef.current = null;
          activeDragRef.current = null;
          overPeerRef.current = false;
          sourcePreDragLayoutRef.current = null;
          sourcePreDragMetaRef.current = null;
          dragTouchIdRef.current = undefined;
          activeGestureIdRef.current = null;

          // Commit state on both grids (setLayout before gate setters so
          // unbatched legacy roots never flush stale passive notifications),
          // then sync ResponsiveGridLayout's layoutsRef before user callbacks.
          prepared.commitState();
          applyLayout(finalSourceLayout);
          setOverPeer(false);
          setActiveDrag(null);
          _onTransferCacheSync?.("out", oldItem, finalSourceLayout);
          coord.finish(gridId, gestureId);

          // Deliver every ownership and layout notification in documented
          // order even if an earlier user callback throws, then rethrow the
          // first error.
          let firstError: unknown;
          let hasError = false;
          const runStep = (fn: () => void) => {
            try {
              fn();
            } catch (err) {
              if (!hasError) {
                hasError = true;
                firstError = err;
              }
            }
          };
          runStep(() =>
            coord.fireOnTransfer({
              item: prepared.placedItem,
              previousItem: oldItem,
              fromGridId: gridId,
              toGridId: prepared.targetGridId,
              sourceLayout: finalSourceLayout,
              targetLayout: prepared.finalTargetLayout,
              sourceBreakpoint: _transferBreakpoint,
              targetBreakpoint: prepared.targetBreakpoint
            })
          );
          runStep(() => prepared.fireTransferIn(gridId));
          runStep(() =>
            transferConfig!.onTransferOut?.(
              prepared.placedItem,
              finalSourceLayout,
              prepared.targetGridId
            )
          );
          runStep(() =>
            onDragStopProp(
              finalSourceLayout,
              oldItem,
              null,
              null,
              data.e,
              data.node
            )
          );
          runStep(() => prepared.fireLayoutChange());
          if (sourceChanged) {
            runStep(() => onLayoutChange(finalSourceLayout));
          }
          if (hasError) throw firstError;
          return;
        }
      }

      const { compacted: finalLayout, moved } = resolveDragStep(
        currentLayout,
        l,
        i,
        x,
        y
      );
      onDragStopProp(finalLayout, oldItem, moved, null, data.e, data.node);

      settledRef.current = null;
      oldDragItemRef.current = null;
      horizontalDragBaseRef.current = null;
      activeDragRef.current = null;
      resetSourceTransfer();
      setActiveDrag(null);
      setLayout(finalLayout);
      notifyLayoutChange(finalLayout);
    }
  );

  const onResizeStart = useCallback(
    (i: string, _w: number, _h: number, data: GridResizeEvent) => {
      if (
        pendingTransferInRef.current !== null ||
        pendingTransferOutRef.current !== null
      ) {
        clearStalePendingTransfer();
      }
      if (
        transferGhostRef.current !== null ||
        activeGestureIdRef.current !== null
      ) {
        return;
      }
      if (
        data.e.type === "keydown" &&
        (oldDragItemRef.current !== null ||
          oldResizeItemRef.current !== null ||
          droppingDOMNodeRef.current !== null ||
          droppingIdRef.current !== null)
      ) {
        return;
      }
      const l = layoutMapRef.current.get(i);
      if (!l) return;

      settledRef.current = null;
      oldResizeItemRef.current = cloneLayoutItem(l);
      setResizing(true);
      onResizeStartProp(layoutRef.current, l, l, null, data.e, data.node);
    },
    [onResizeStartProp]
  );

  const onResize = useEvent(
    (i: string, w: number, h: number, data: GridResizeEvent) => {
      if (
        transferGhostRef.current !== null ||
        activeGestureIdRef.current !== null ||
        oldResizeItemRef.current?.i !== i
      ) {
        return;
      }
      const currentLayout = layoutRef.current;
      const { handle, e, node } = data;
      const oldItem = oldResizeItemRef.current;

      const key = `${i},${w},${h},${handle}`;
      const hit = settledRef.current;
      if (hit?.key === key && hit.layout === currentLayout) {
        onResizeProp(
          hit.newLayout,
          oldItem,
          hit.moved,
          hit.placeholder,
          e,
          node
        );
        return;
      }
      const item =
        currentLayout === layout
          ? layoutMapRef.current.get(i)
          : currentLayout.find(it => it.i === i);
      if (!item) return;

      // West and north handles move the item as they resize; at the grid edge
      // the size is kept and the item snaps to the edge.
      let { x, y } = item;
      let shouldMove = isWest(handle) || isNorth(handle);
      if (isWest(handle)) {
        x = item.x + (item.w - w);
        if (x < 0) [w, x] = [item.w, 0];
      }
      if (isNorth(handle)) {
        y = item.y + (item.h - h);
        if (y < 0) [h, y] = [item.h, 0];
      }
      if (preventCollision && !allowOverlap) {
        const target = { ...item, w, h, x, y };
        if (getAllCollisions(currentLayout, target).some(c => c.i !== i)) {
          [x, y, w, h, shouldMove] = [item.x, item.y, item.w, item.h, false];
        }
      }

      // A north-side resize anchors the bottom edge: the item shrinks from the
      // top instead of staying put and sliding up (#2203).
      const [resizedLayout, l] = withLayoutItem(currentLayout, i, it =>
        Object.assign(
          it as Mutable<LayoutItem>,
          { w, h },
          isNorth(handle) && { y }
        )
      );
      if (!l) return;

      const finalLayout = shouldMove
        ? move(resizedLayout, l, x, y)
        : resizedLayout;
      const moved = movedItem(resizedLayout, finalLayout, l);
      const { w: mw, h: mh, x: mx, y: my } = moved;
      const placeholder = { w: mw, h: mh, x: mx, y: my, i, static: true };

      onResizeProp(finalLayout, oldItem, moved, placeholder, e, node);

      const compacted = compactor.compact(finalLayout, cols);
      // Compaction floats items up, which would slide a north-resized item
      // past the one above it: re-apply the anchored y (#2203).
      const resized = compacted.find(it => it.i === i);
      if (resized && isNorth(handle)) (resized as Mutable<LayoutItem>).y = my;

      commitGesture(
        key,
        currentLayout,
        compacted,
        finalLayout,
        moved,
        placeholder
      );
    }
  );

  const onResizeStop = useEvent(
    (i: string, _w: number, _h: number, data: GridResizeEvent) => {
      if (
        transferGhostRef.current !== null ||
        activeGestureIdRef.current !== null ||
        oldResizeItemRef.current?.i !== i
      ) {
        return;
      }
      const finalLayout = compactor.compact(layoutRef.current, cols);
      const l =
        (layoutRef.current === layout
          ? layoutMapRef.current.get(i)
          : finalLayout.find(it => it.i === i)) ?? null;
      onResizeStopProp(
        finalLayout,
        oldResizeItemRef.current,
        l,
        null,
        data.e,
        data.node
      );

      settledRef.current = null;
      oldResizeItemRef.current = null;
      activeDragRef.current = null;
      setActiveDrag(null);
      setResizing(false);
      setLayout(finalLayout);
      notifyLayoutChange(
        finalLayout,
        isDroppable || droppingDOMNodeRef.current !== null
      );
    }
  );

  // The drop pipeline below is shared by the HTML5 drag-over and the touch
  // adapter so the two event sources behave identically.

  /** Create or update the dropping placeholder and its layout entry. */
  const placeDroppingItem = (
    item: { i: string; w: number; h: number },
    position: DroppingPosition,
    xy: { x: number; y: number },
    hasPlaceholder: boolean
  ) => {
    if (transferGhostRef.current !== null) return;
    // Move the dropping item to the hovered cell the way a drag does, so it
    // pushes the items it lands on (#2313), and keep its layout entry on the
    // latest cell so commitDrop/onDrop reads it (#2284). The compactor writes
    // into the items it is given, so this works on copies: the layout already
    // sent to onLayoutChange stays untouched.
    const moveToHoveredCell = (current: Layout): Layout => {
      const placed = current.find(l => l.i === item.i);
      if (!placed) return current;
      const target = bound({ ...placed, x: xy.x, y: xy.y });
      if (placed.x === target.x && placed.y === target.y) return current;
      const working = current.map(cloneLayoutItem);
      const from = working.find(l => l.i === item.i)!;
      return compactor.compact(move(working, from, target.x, target.y), cols);
    };

    if (!hasPlaceholder) {
      droppingIdRef.current = item.i;
      setDroppingDOMNode(<div key={item.i} />);
      setDroppingPosition(position);
      // Drop a stale placeholder a batched setLayout may have left behind
      // (see removeDroppingPlaceholder). Enter below every item, then move in,
      // so a first hover on an occupied cell pushes like any later one.
      const base = layoutRef.current.filter(l => l.i !== item.i);
      const entry = bound({
        ...item,
        x: xy.x,
        y: bottom(base),
        static: false,
        isDraggable: true
      });
      const next = moveToHoveredCell([...base, entry]);
      // Sync layoutRef now, matching removeDroppingPlaceholder, so a fast
      // dragLeave before React renders can find and remove this entry.
      layoutRef.current = next;
      setLayout(next);
      return;
    }
    const last = droppingPositionRef.current;
    if (last && (last.left !== position.left || last.top !== position.top)) {
      setDroppingPosition(position);
      setLayout(moveToHoveredCell);
    }
  };

  const removeDroppingPlaceholder = useCallback(() => {
    // Idempotent: with nothing to remove it only resets the drop state (#2210).
    const activeId = droppingIdRef.current ?? droppingItem.i;
    const current = layoutRef.current;
    if (current.some(l => l.i === activeId)) {
      const next = compactor.compact(
        current.filter(l => l.i !== activeId),
        cols
      );
      // Sync the refs now, not on the next render: an onDrag from the dropping
      // item that runs first must find no dropping item and bail, or it
      // re-sets activeDrag and leaves a placeholder behind (#2248, #2239).
      layoutRef.current = next;
      layoutMapRef.current = indexById(next);
      setLayout(next);
    }
    if (oldDragItemRef.current?.i === activeId) {
      oldDragItemRef.current = null;
    }
    if (activeDragRef.current?.i === activeId) {
      activeDragRef.current = null;
      setActiveDrag(null);
    }
    droppingIdRef.current = null;
    setDroppingDOMNode(null);
    setDroppingPosition(undefined);
  }, [droppingItem.i, cols, compactor]);

  /** Find the placed item, clear the placeholder, fire onDrop. */
  const commitDrop = useCallback(
    (nativeEvent: Event) => {
      if (transferGhostRef.current !== null) return;
      const current = layoutRef.current;
      const activeId = droppingIdRef.current ?? droppingItem.i;
      const item = current.find(l => l.i === activeId);
      removeDroppingPlaceholder();
      onDropPropRef.current(current, item, nativeEvent);
    },
    [droppingItem.i, removeDroppingPlaceholder]
  );

  const placeAt = (
    point: { clientX: number; clientY: number },
    gridElement: HTMLElement,
    item: LayoutItem,
    event: Event,
    offset?: { dragOffsetX?: number; dragOffsetY?: number }
  ) => {
    const { newDroppingPosition, calculatedXY } = computeDropPosition({
      ...geometry,
      clientX: point.clientX,
      clientY: point.clientY,
      dragOffsetX: offset?.dragOffsetX,
      dragOffsetY: offset?.dragOffsetY,
      gridElement,
      droppingItem: item,
      event,
      transformScale
    });
    placeDroppingItem(
      item,
      newDroppingPosition,
      calculatedXY,
      !!droppingDOMNodeRef.current
    );
  };
  const placeAtRef = useRef(placeAt);
  placeAtRef.current = placeAt;

  const handleDragOver = (e: ReactDragEvent): void | false => {
    e.preventDefault();
    e.stopPropagation();
    if (transferGhostRef.current !== null) return false;

    const target = e.nativeEvent.target as HTMLElement | null;
    if (isFirefox && !target?.classList.contains(layoutClassName)) return false;

    // dropConfig.onDragOver takes the native event, onDropDragOver React's (#2212).
    const result = drop.onDragOver
      ? drop.onDragOver(e.nativeEvent as DragEvent)
      : onDropDragOverProp(e);
    if (result === false) {
      if (droppingDOMNode || droppingIdRef.current !== null) {
        removeDroppingPlaceholder();
      }
      return false;
    }
    const { dragOffsetX, dragOffsetY, ...overrides } = result ?? {};
    placeAt(
      e,
      e.currentTarget as HTMLElement,
      bound({ ...droppingItem, ...overrides }),
      e.nativeEvent,
      { dragOffsetX, dragOffsetY }
    );
  };

  const handleDragEnter = (e: ReactDragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragEnterCounterRef.current++;
  };

  const handleDragLeave = (e: ReactDragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // Clamp: event timing and bubbling can underflow the counter (#2210).
    dragEnterCounterRef.current = Math.max(0, dragEnterCounterRef.current - 1);
    if (dragEnterCounterRef.current === 0) removeDroppingPlaceholder();
  };

  const handleDrop = (e: ReactDragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragEnterCounterRef.current = 0;
    commitDrop(e.nativeEvent);
  };

  // HTML5 dragover/drop never fire on touch devices. This adapter feeds touch
  // events on a marked source element into the same pipeline: touchmove places
  // the placeholder under the finger, touchend commits it, and a touch that
  // leaves the grid removes it. The listeners sit on the document because the
  // source is outside the grid, and a touch retargets to where it started.
  useEffect(() => {
    const gridEl = gridContainerRef.current;
    if (!isDroppable || !touchEnabled || !gridEl) {
      if (!isDroppable) {
        dragEnterCounterRef.current = 0;
      }
      if (!isDroppable || touchIdRef.current !== null) {
        touchIdRef.current = null;
        if (droppingDOMNodeRef.current || droppingIdRef.current !== null) {
          removeDroppingPlaceholder();
        }
      }
      return;
    }

    const onTouch = (e: TouchEvent) => {
      const { type, target } = e;
      if (type === "touchstart") {
        const source =
          target instanceof HTMLElement && target.closest(touchDragSource);
        const touch = e.changedTouches?.[0];
        if (!source || touchIdRef.current !== null || !touch) return;
        e.preventDefault();
        touchIdRef.current = touch.identifier;
        return;
      }
      const id = touchIdRef.current;
      if (id === null) return;
      if (type === "touchcancel") {
        touchIdRef.current = null;
        removeDroppingPlaceholder();
        return;
      }
      e.preventDefault();
      const touches = Array.from(e.changedTouches ?? []);
      const touch = touches.find(t => t.identifier === id);
      if (type === "touchend") touchIdRef.current = null;
      if (!touch) return;
      const el = document.elementFromPoint(touch.clientX, touch.clientY);
      const over = !!el && gridEl.contains(el);
      if (type === "touchend") {
        if (over) commitDrop(e);
        else removeDroppingPlaceholder();
      } else if (over) {
        placeAtRef.current(touch, gridEl, droppingItem, e);
      } else if (droppingDOMNodeRef.current || droppingIdRef.current !== null) {
        removeDroppingPlaceholder();
      }
    };

    const opts: AddEventListenerOptions = { passive: false };
    const types = ["touchstart", "touchmove", "touchend", "touchcancel"];
    for (const type of types)
      document.addEventListener(type, onTouch as EventListener, opts);
    return () => {
      for (const type of types)
        document.removeEventListener(type, onTouch as EventListener, opts);
    };
  }, [
    isDroppable,
    touchEnabled,
    touchDragSource,
    droppingItem,
    removeDroppingPlaceholder,
    commitDrop
  ]);

  const processGridItem = (
    child: ReactElement,
    isDroppingItem?: boolean
  ): ReactElement | null => {
    const l = child?.key ? layoutMap.get(String(child.key)) : undefined;
    if (!l) return null;

    const draggable = l.isDraggable ?? (!l.static && drag.enabled);
    const resizable = l.isResizable ?? (!l.static && resize.enabled);
    const isBounded = draggable && drag.bounded && l.isBounded !== false;
    const isActiveDragged = activeDrag !== null && activeDrag.i === l.i;
    const suppressEdgeScroll = overPeer && isActiveDragged ? true : undefined;
    const hideForOverlay =
      isActiveDragged &&
      hasTransferOverlay &&
      Boolean(transferGridId) &&
      coordinator?.isSessionOwner(transferGridId!, activeGestureIdRef.current)
        ? true
        : undefined;

    return (
      <GridItem
        {...geometry}
        key={l.i}
        i={l.i}
        x={l.x}
        y={l.y}
        w={l.w}
        h={l.h}
        minW={l.minW}
        maxW={l.maxW}
        minH={l.minH}
        maxH={l.maxH}
        static={l.static}
        cancel={drag.cancel}
        handle={drag.handle}
        onDragStart={onDragStart}
        onDrag={onDrag}
        onDragStop={onDragStop}
        onResizeStart={onResizeStart}
        onResize={onResize}
        onResizeStop={onResizeStop}
        isDraggable={draggable}
        isResizable={resizable}
        isBounded={isBounded}
        allowMobileScroll={drag.allowMobileScroll}
        dragEnableUserSelectHack={drag.enableUserSelectHack}
        resizeEnableUserSelectHack={resize.enableUserSelectHack}
        cssTransforms={useCSSTransforms && mounted}
        transformScale={transformScale}
        positionStrategy={positionStrategy}
        dragThreshold={drag.threshold}
        droppingPosition={isDroppingItem ? droppingPosition : undefined}
        resizeHandles={l.resizeHandles ?? resize.handles}
        resizeHandle={resize.handleComponent as ResizeHandle | undefined}
        constraints={constraints}
        layoutItem={l}
        layout={layout}
        suppressEdgeScroll={suppressEdgeScroll}
        hideForOverlay={hideForOverlay}
      >
        {child}
      </GridItem>
    );
  };

  // A stable ref callback: an inline arrow would null the grid ref on every
  // render, which during a touch drag would happen on each move.
  const setGridRef = useCallback(
    (node: HTMLDivElement | null) => {
      gridContainerRef.current = node;
      if (typeof innerRef === "function") innerRef(node);
      else if (innerRef) innerRef.current = node;
    },
    [innerRef]
  );

  const placeholderItem = activeDrag && !overPeer ? activeDrag : transferGhost;

  return (
    <div
      ref={setGridRef}
      dir={direction === "rtl" ? "rtl" : undefined}
      className={cx(layoutClassName, className)}
      style={{ height: autoSize ? containerHeight : undefined, ...style }}
      onDrop={isDroppable ? handleDrop : undefined}
      onDragLeave={isDroppable ? handleDragLeave : undefined}
      onDragEnter={isDroppable ? handleDragEnter : undefined}
      onDragOver={isDroppable ? handleDragOver : undefined}
    >
      {React.Children.map(children, child =>
        React.isValidElement(child) ? processGridItem(child) : null
      )}
      {isDroppable && droppingDOMNode && processGridItem(droppingDOMNode, true)}
      {placeholderItem && (
        <GridItem
          {...geometry}
          i={placeholderItem.i}
          x={placeholderItem.x}
          y={placeholderItem.y}
          w={placeholderItem.w}
          h={placeholderItem.h}
          className={cx(
            "react-grid-placeholder",
            resizing && "placeholder-resizing"
          )}
          isDraggable={false}
          isResizable={false}
          isBounded={false}
          cssTransforms={useCSSTransforms}
          transformScale={transformScale}
          positionStrategy={positionStrategy}
          constraints={constraints}
          layout={layout}
        >
          <div {...placeholderAttributes(placeholderProps)} />
        </GridItem>
      )}
    </div>
  );
}

/** Public intake: bounds the layout prop, then renders the grid. */
function GridLayout(props: GridLayoutProps): ReactElement {
  const cols = props.gridConfig?.cols ?? defaultGridConfig.cols;
  const maxRows = props.gridConfig?.maxRows ?? defaultGridConfig.maxRows;
  const warnScope = useWarningScope();
  const layout = useMemo(() => {
    const authored = props.layout ?? [];
    const validated = boundLayoutInput(authored, { cols, maxRows }, warnScope);
    if (validated !== authored) authoredLayouts.set(validated, authored);
    return validated;
  }, [props.layout, cols, maxRows, warnScope]);
  return <GridLayoutCore {...props} layout={layout} warnScope={warnScope} />;
}
GridLayout.displayName = "GridLayout";

export { GridLayout, GridLayoutCore };
export default GridLayout;
