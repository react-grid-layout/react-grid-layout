import React, {
  useRef,
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  type ReactElement,
  type CSSProperties
} from "react";
import { DraggableCore, type DraggableEventHandler } from "react-draggable";
import { Resizable } from "react-resizable";
import {
  createEdgeScrollController,
  type EdgeScrollController
} from "./edgeScroll.js";
import { cx } from "../utils.js";

import type {
  Position,
  DroppingPosition,
  ResizeHandleAxis,
  GridDragEvent,
  GridResizeEvent,
  LayoutConstraint,
  ConstraintContext,
  Layout,
  LayoutItem,
  PositionStrategy
} from "../../core/types.js";
import {
  calcGridItemPosition,
  calcGridItemWHPx,
  calcGridColWidth,
  calcXYRaw,
  calcWHRaw,
  clamp,
  type PositionParams
} from "../../core/calculate.js";
import {
  applyPositionConstraints,
  applySizeConstraints,
  defaultConstraints
} from "../../core/constraints.js";
import {
  defaultPositionStrategy,
  mirrorHandleAxis,
  resizeItemInDirection
} from "../../core/position.js";

type PartialPosition = { top: number; left: number };
type Pointer = { clientX: number; clientY: number; identifier?: number };
/** Pointer origin of a drag under the threshold, and the movement it ate. */
type Pending = { x: number; y: number; dx: number; dy: number };
type ResizeData = {
  node: HTMLElement;
  size: { width: number; height: number };
  handle: string;
};

export type GridItemCallback<Data extends GridDragEvent | GridResizeEvent> = (
  i: string,
  w: number,
  h: number,
  data: Data
) => void;

export type ResizeHandle =
  | ReactElement
  | ((axis: ResizeHandleAxis, ref: React.Ref<HTMLElement>) => ReactElement);

export interface GridItemProps extends PositionParams {
  children: ReactElement;
  isDraggable: boolean;
  isResizable: boolean;
  isBounded: boolean;
  allowMobileScroll?: boolean;
  dragEnableUserSelectHack?: boolean;
  resizeEnableUserSelectHack?: boolean;
  static?: boolean;
  /** Adds the `cssTransforms` class (the grid withholds it until mounted). */
  cssTransforms?: boolean;
  transformScale?: number;
  positionStrategy?: PositionStrategy;
  /** Pixels the pointer must travel before a drag starts (#2217). */
  dragThreshold?: number;
  droppingPosition?: DroppingPosition;
  className?: string;
  style?: CSSProperties;
  handle?: string;
  cancel?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  maxW?: number;
  minH?: number;
  maxH?: number;
  i: string;
  resizeHandles?: readonly ResizeHandleAxis[];
  resizeHandle?: ResizeHandle;
  constraints?: LayoutConstraint[];
  layoutItem?: LayoutItem;
  layout?: Layout;
  onDragStart?: GridItemCallback<GridDragEvent>;
  onDrag?: GridItemCallback<GridDragEvent>;
  onDragStop?: GridItemCallback<GridDragEvent>;
  onResizeStart?: GridItemCallback<GridResizeEvent>;
  onResize?: GridItemCallback<GridResizeEvent>;
  onResizeStop?: GridItemCallback<GridResizeEvent>;
  /** Pause edge auto-scroll while dragging over a peer grid. */
  suppressEdgeScroll?: boolean;
  /** Hide the in-grid dragged item while GridTransferProvider renders a portal overlay. */
  hideForOverlay?: boolean;
}

const UNITLESS = new Set([
  "animationIterationCount",
  "columnCount",
  "fillOpacity",
  "flex",
  "flexGrow",
  "flexShrink",
  "fontWeight",
  "gridColumn",
  "gridRow",
  "lineHeight",
  "opacity",
  "order",
  "scale",
  "strokeOpacity",
  "zIndex",
  "zoom"
]);
const NO_LAYOUT: Layout = [];
const ZERO_POSITION: Position = { top: 0, left: 0, width: 0, height: 0 };
const asEvent = (e: unknown) => e as Event;
const HANDLE_LABELS: Record<ResizeHandleAxis, string> = {
  n: "Resize north",
  s: "Resize south",
  e: "Resize east",
  w: "Resize west",
  ne: "Resize northeast",
  nw: "Resize northwest",
  se: "Resize southeast",
  sw: "Resize southwest"
};

function resizeKeyDelta(
  key: string,
  axis: ResizeHandleAxis
): [dw: number, dh: number] {
  if (key === "ArrowRight")
    return [axis.includes("e") ? 1 : axis.includes("w") ? -1 : 0, 0];
  if (key === "ArrowLeft")
    return [axis.includes("e") ? -1 : axis.includes("w") ? 1 : 0, 0];
  if (key === "ArrowDown")
    return [0, axis.includes("s") ? 1 : axis.includes("n") ? -1 : 0];
  if (key === "ArrowUp")
    return [0, axis.includes("s") ? -1 : axis.includes("n") ? 1 : 0];
  return [0, 0];
}

export interface DragGrabInfo {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly width: number;
  readonly height: number;
  readonly touchId?: number;
}

const dragGrabInfo = new WeakMap<HTMLElement, DragGrabInfo>();

export function measureDragGrab(
  rect: DOMRect,
  clientX: number,
  clientY: number,
  touchId?: number
): DragGrabInfo {
  return {
    offsetX: rect.width > 0 ? clientX - rect.left : rect.width / 2,
    offsetY: rect.height > 0 ? clientY - rect.top : rect.height / 2,
    width: rect.width,
    height: rect.height,
    touchId
  };
}

/** Initial pointer-to-node offset captured at mousedown/touchstart (before dragThreshold). */
export function getDragGrabInfo(node: HTMLElement): DragGrabInfo | undefined {
  return dragGrabInfo.get(node);
}

/**
 * Where the drag pointer is: the mouse event itself, or the touch DraggableCore
 * follows, which another finger on the item must not steer.
 */
export function pointerOf(e: unknown, touchId?: number): Pointer | undefined {
  const { targetTouches, changedTouches } = e as Partial<TouchEvent>;
  if (!targetTouches && !changedTouches) return e as Pointer;
  const touches = [
    ...Array.from(targetTouches ?? []),
    ...Array.from(changedTouches ?? [])
  ];
  return touches.find(t => touchId === undefined || t.identifier === touchId);
}

/** Write a style object straight onto the node, clearing dropped live keys. */
function paintStyle(
  node: HTMLElement,
  style: CSSProperties,
  tracked: Set<string>,
  fallback?: CSSProperties
): void {
  const target = node.style as unknown as Record<string, unknown>;
  const next = style as Record<string, unknown>;
  const base = fallback as Record<string, unknown> | undefined;
  const format = (key: string, value: unknown) =>
    typeof value === "number" && !UNITLESS.has(key) ? `${value}px` : value;
  for (const key of tracked) {
    if (next[key] == null) {
      const prev = base?.[key];
      target[key] = prev == null ? "" : format(key, prev);
    }
  }
  for (const [key, value] of Object.entries(style)) {
    if (value == null) continue;
    tracked.add(key);
    target[key] = format(key, value);
  }
}

/**
 * An item within a grid layout. Drag and resize moves are painted straight onto
 * the node and never re-render the item; the layout effect below hands the
 * style back to React on the next render. The handlers close over the props of
 * the last render, which the memo comparator below gates.
 */
function GridItemInner(props: GridItemProps): ReactElement {
  const {
    children,
    isDraggable,
    isResizable,
    isBounded,
    static: isStatic,
    transformScale = 1,
    positionStrategy = defaultPositionStrategy,
    cssTransforms = positionStrategy.type === "transform",
    dragThreshold = 0,
    droppingPosition,
    className = "",
    style,
    handle = "",
    cancel = "",
    x,
    y,
    w,
    h,
    minW = 1,
    maxW = Infinity,
    minH = 1,
    maxH = Infinity,
    i,
    constraints = defaultConstraints,
    layout = NO_LAYOUT,
    onDragStart: onDragStartProp,
    onDrag: onDragProp,
    onDragStop: onDragStopProp,
    suppressEdgeScroll,
    hideForOverlay
  } = props;
  const { cols, containerWidth, margin, rowHeight, maxRows } = props;

  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);

  const elementRef = useRef<HTMLDivElement>(null);
  const dragPositionRef = useRef<PartialPosition>({ left: 0, top: 0 });
  const resizePositionRef = useRef(ZERO_POSITION);
  const paintedRef = useRef<Set<string> | null>(null);
  const prevDroppingRef = useRef<DroppingPosition | undefined>(undefined);
  const pendingRef = useRef<Pending | null>(null);
  const touchIdRef = useRef<number | undefined>(undefined);
  const edgeScrollRef = useRef<EdgeScrollController | null>(null);
  const stopEdgeScroll = () => {
    edgeScrollRef.current?.stop();
    edgeScrollRef.current = null;
  };
  // The dropping placeholder unmounts without a drag stop (#2312).
  useEffect(() => stopEdgeScroll, []);

  const layoutItem: LayoutItem = props.layoutItem ?? {
    i,
    x,
    y,
    w,
    h,
    minW,
    maxW,
    minH,
    maxH
  };
  // containerHeight is measured only when a constraint reads it (#1779):
  // offsetParent.clientHeight forces a layout.
  const constraintContext = (node?: HTMLElement): ConstraintContext => ({
    cols,
    maxRows,
    containerWidth,
    rowHeight,
    margin,
    layout,
    get containerHeight() {
      return node?.offsetParent?.clientHeight ?? 0;
    }
  });
  const constrainedXY = (top: number, left: number) => {
    const raw = calcXYRaw(props, top, left, w);
    return applyPositionConstraints(
      constraints,
      layoutItem,
      raw.x,
      raw.y,
      constraintContext()
    );
  };

  const positionOf = (drag: PartialPosition | null, resize: Position | null) =>
    calcGridItemPosition(props, x, y, w, h, drag, resize);
  const paint = (drag: PartialPosition | null, resize: Position | null) => {
    if (!elementRef.current) return;
    const live = positionStrategy.calcStyle(positionOf(drag, resize));
    const tracked = (paintedRef.current ??= new Set());
    paintStyle(elementRef.current, live, tracked, style);
  };

  const onDragStart: DraggableEventHandler = (e, { node }) => {
    const { offsetParent } = node;
    const pointer = pointerOf(e);
    if (!onDragStartProp || !offsetParent || !pointer) return;
    touchIdRef.current = pointer.identifier;

    const parent = offsetParent.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    dragGrabInfo.set(
      node,
      measureDragGrab(
        rect,
        pointer.clientX,
        pointer.clientY,
        pointer.identifier
      )
    );
    let { left, top } = rect;
    if (positionStrategy.calcDragPosition) {
      // Page coordinates scaled by the strategy (#2231).
      ({ left, top } = positionStrategy.calcDragPosition(
        pointer.clientX,
        pointer.clientY,
        pointer.clientX - rect.left,
        pointer.clientY - rect.top
      ));
    } else {
      left /= transformScale;
      top /= transformScale;
    }
    const { clientLeft: borderLeft, clientTop: borderTop } = offsetParent;
    const newPosition = {
      left:
        left -
        parent.left / transformScale +
        offsetParent.scrollLeft -
        borderLeft,
      top:
        top - parent.top / transformScale + offsetParent.scrollTop - borderTop
    };
    dragPositionRef.current = newPosition;

    // Walk up from the node, not offsetParent, which may skip an overflow
    // wrapper that is not positioned (#2232).
    stopEdgeScroll();
    edgeScrollRef.current = createEdgeScrollController(
      node,
      pointer.identifier
    );

    setDragging(true);
    if (dragThreshold > 0) {
      pendingRef.current = {
        x: pointer.clientX,
        y: pointer.clientY,
        dx: 0,
        dy: 0
      };
      return;
    }
    const { x: newX, y: newY } = constrainedXY(
      newPosition.top,
      newPosition.left
    );
    onDragStartProp(i, newX, newY, { e: asEvent(e), node, newPosition });
  };

  const onDrag: DraggableEventHandler = (e, { node, deltaX, deltaY }) => {
    const pointer = pointerOf(e, touchIdRef.current);
    if (!onDragProp || !dragging || !pointer) return;

    const pending = pendingRef.current;
    let moveX = deltaX;
    let moveY = deltaY;
    if (pending) {
      // DraggableCore advances its last pointer on every move, so the deltas
      // below the threshold are kept for the move that crosses it.
      pending.dx += deltaX;
      pending.dy += deltaY;
      const travelled = Math.hypot(
        pointer.clientX - pending.x,
        pointer.clientY - pending.y
      );
      if (travelled < dragThreshold) return;
      pendingRef.current = null;
      moveX = pending.dx;
      moveY = pending.dy;
      // The item was drawn from its grid position while pending (#2354), so the
      // drag starts there. A dropping preview is drawn from its drag position.
      if (!droppingPosition) {
        const { left, top } = positionOf(null, null);
        dragPositionRef.current = { left, top };
      }
      const { top, left } = dragPositionRef.current;
      const start = constrainedXY(top, left);
      onDragStartProp?.(i, start.x, start.y, {
        e: asEvent(e),
        node,
        newPosition: dragPositionRef.current
      });
    }

    if (!suppressEdgeScroll) {
      edgeScrollRef.current?.feed(pointer.clientX, pointer.clientY);
    }

    let top = dragPositionRef.current.top + moveY;
    let left = dragPositionRef.current.left + moveX;
    if (isBounded && node.offsetParent) {
      const hPx = calcGridItemWHPx(h, rowHeight, margin[1]);
      top = clamp(top, 0, node.offsetParent.clientHeight - hPx);
      const wPx = calcGridItemWHPx(w, calcGridColWidth(props), margin[0]);
      left = clamp(left, 0, containerWidth - wPx);
    }

    const newPosition = { top, left };
    dragPositionRef.current = newPosition;
    paint(newPosition, null);

    const { x: newX, y: newY } = constrainedXY(top, left);
    onDragProp(i, newX, newY, { e: asEvent(e), node, newPosition });
  };

  const onDragStop: DraggableEventHandler = (e, { node }) => {
    stopEdgeScroll();
    if (!onDragStopProp || !dragging) return;

    const wasPending = pendingRef.current !== null;
    pendingRef.current = null;
    const { left, top } = dragPositionRef.current;
    setDragging(false);
    dragPositionRef.current = { left: 0, top: 0 };
    // The consumer never saw the start of a drag that stayed under the threshold.
    if (wasPending) return;

    const { x: newX, y: newY } = constrainedXY(top, left);
    const newPosition = { top, left };
    onDragStopProp(i, newX, newY, { e: asEvent(e), node, newPosition });
  };

  const resizeEvent =
    (
      handler: GridItemCallback<GridResizeEvent> | undefined,
      before?: () => void,
      live = false
    ) =>
    (e: React.SyntheticEvent, { node, size, handle: axis }: ResizeData) => {
      before?.();
      if (!handler) return;
      const handleAxis = axis as ResizeHandleAxis;
      const logicalHandle =
        props.direction === "rtl" ? mirrorHandleAxis(handleAxis) : handleAxis;
      const updatedSize = resizeItemInDirection(
        handleAxis,
        positionOf(null, null),
        size as Position,
        containerWidth
      );
      resizePositionRef.current = updatedSize;
      if (live && resizing) paint(null, updatedSize);

      const raw = calcWHRaw(props, updatedSize.width, updatedSize.height);
      const { w: newW, h: newH } = applySizeConstraints(
        constraints,
        layoutItem,
        raw.w,
        raw.h,
        logicalHandle,
        constraintContext(node)
      );
      handler(i, newW, newH, {
        // react-resizable forwards the native event, which has no nativeEvent (#2264).
        e: e.nativeEvent ?? asEvent(e),
        node,
        size: updatedSize,
        handle: logicalHandle
      });
    };

  // An external drag drives the dropping placeholder through the drag handlers.
  // They are read from refs so a new callback does not re-run the effect (#2210).
  const dragHandlersRef = useRef({ onDragStart, onDrag });
  dragHandlersRef.current = { onDragStart, onDrag };
  useEffect(() => {
    const node = elementRef.current;
    if (!droppingPosition || !node) return;
    const { left, top } = droppingPosition;
    const prev = prevDroppingRef.current ?? { left: 0, top: 0 };
    const event = droppingPosition.e as unknown as MouseEvent;
    const drag = dragPositionRef.current;
    const swallowed = pendingRef.current ?? { dx: 0, dy: 0 };
    const data = { node, x: left, y: top };

    if (!dragging) {
      const start = { ...data, deltaX: left, deltaY: top, lastX: 0, lastY: 0 };
      dragHandlersRef.current.onDragStart(event, start);
    } else if (left !== prev.left || top !== prev.top) {
      const step = {
        ...data,
        deltaX: left - drag.left - swallowed.dx,
        deltaY: top - drag.top - swallowed.dy,
        lastX: drag.left,
        lastY: drag.top
      };
      dragHandlersRef.current.onDrag(event, step);
    }
    prevDroppingRef.current = droppingPosition;
  }, [droppingPosition, dragging, i]);

  // A press under the threshold has not started a drag: the item keeps the size
  // it has at rest (#2354). A dropping preview draws from its drag position.
  const dragPosition =
    dragging && (!pendingRef.current || droppingPosition)
      ? dragPositionRef.current
      : null;
  const pos = positionOf(
    dragPosition,
    resizing ? resizePositionRef.current : null
  );

  // Pause edge auto-scroll while dragging over a peer grid, and recreate it if
  // the pointer returns to the source grid during the same gesture.
  useLayoutEffect(() => {
    if (!dragging) return;
    if (suppressEdgeScroll && edgeScrollRef.current) {
      stopEdgeScroll();
    } else if (
      !suppressEdgeScroll &&
      !edgeScrollRef.current &&
      elementRef.current
    ) {
      edgeScrollRef.current = createEdgeScrollController(
        elementRef.current,
        touchIdRef.current
      );
    }
  }, [dragging, suppressEdgeScroll]);

  // A paint can leave the node ahead of React's last style diff: write the
  // rendered style and restore any live-only keys so React's next diff matches.
  useLayoutEffect(() => {
    const tracked = paintedRef.current;
    if (!tracked || !elementRef.current) return;
    paintedRef.current = null;
    paintStyle(
      elementRef.current,
      positionStrategy.calcStyle(pos),
      tracked,
      style
    );
  });

  const colWidth = calcGridColWidth(props);
  const minConstraints = useMemo<[number, number]>(
    () => [
      calcGridItemWHPx(minW, colWidth, margin[0]),
      calcGridItemWHPx(minH, rowHeight, margin[1])
    ],
    [minW, minH, colWidth, rowHeight, margin]
  );
  const maxConstraints = useMemo<[number, number]>(
    () => [
      calcGridItemWHPx(maxW, colWidth, margin[0]),
      calcGridItemWHPx(maxH, rowHeight, margin[1])
    ],
    [maxW, maxH, colWidth, rowHeight, margin]
  );
  const resizableOpts = useMemo(
    () => ({
      disabled: !isResizable,
      enableUserSelectHack: props.resizeEnableUserSelectHack
    }),
    [isResizable, props.resizeEnableUserSelectHack]
  );

  const onResizeKeyDown = (
    e: React.KeyboardEvent<HTMLElement>,
    axis: ResizeHandleAxis
  ) => {
    if (
      !isResizable ||
      resizing ||
      dragging ||
      e.defaultPrevented ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey
    )
      return;
    const [dw, dh] = resizeKeyDelta(e.key, axis);
    if (dw === 0 && dh === 0) return;
    e.preventDefault();
    e.stopPropagation();

    const node = e.currentTarget;
    const logicalHandle =
      props.direction === "rtl" ? mirrorHandleAxis(axis) : axis;
    const { w: newW, h: newH } = applySizeConstraints(
      constraints,
      layoutItem,
      clamp(w + dw, minW, maxW),
      clamp(h + dh, minH, maxH),
      logicalHandle,
      constraintContext(elementRef.current ?? node)
    );
    if (newW === w && newH === h) return;

    const nextPos = calcGridItemPosition(props, x, y, newW, newH);
    const data: GridResizeEvent = {
      e: e.nativeEvent,
      node,
      size: { width: nextPos.width, height: nextPos.height },
      handle: logicalHandle
    };
    props.onResizeStart?.(i, w, h, data);
    props.onResize?.(i, newW, newH, data);
    props.onResizeStop?.(i, newW, newH, data);
  };

  const renderDefaultHandle = (
    axis: ResizeHandleAxis,
    ref: React.Ref<HTMLElement>
  ) => {
    const verticalOnly = axis === "n" || axis === "s";
    const maxVal = verticalOnly ? maxH : maxW;
    return (
      <span
        ref={ref}
        className={`react-resizable-handle react-resizable-handle-${axis}`}
        tabIndex={0}
        role="slider"
        aria-label={HANDLE_LABELS[axis]}
        aria-orientation={
          verticalOnly
            ? "vertical"
            : axis === "e" || axis === "w"
              ? "horizontal"
              : undefined
        }
        aria-valuemin={verticalOnly ? minH : minW}
        aria-valuemax={Number.isFinite(maxVal) ? maxVal : undefined}
        aria-valuenow={verticalOnly ? h : w}
        aria-valuetext={`${w} by ${h}`}
        onKeyDown={e => onResizeKeyDown(e, axis)}
      />
    );
  };

  const child = React.Children.only(children);
  const childProps = child.props as {
    className?: string;
    style?: CSSProperties;
  };

  return (
    <DraggableCore
      disabled={!isDraggable}
      onStart={onDragStart}
      onDrag={onDrag}
      onStop={onDragStop}
      handle={handle}
      cancel={".react-resizable-handle" + (cancel ? "," + cancel : "")}
      scale={transformScale}
      allowMobileScroll={props.allowMobileScroll}
      enableUserSelectHack={props.dragEnableUserSelectHack}
      nodeRef={elementRef}
    >
      <Resizable
        draggableOpts={resizableOpts}
        className={isResizable ? undefined : "react-resizable-hide"}
        width={pos.width}
        height={pos.height}
        minConstraints={minConstraints}
        maxConstraints={maxConstraints}
        onResizeStart={resizeEvent(props.onResizeStart, () =>
          setResizing(true)
        )}
        onResize={resizeEvent(props.onResize, undefined, true)}
        onResizeStop={resizeEvent(props.onResizeStop, () => {
          setResizing(false);
          resizePositionRef.current = ZERO_POSITION;
        })}
        transformScale={transformScale}
        resizeHandles={
          (props.direction === "rtl" && props.resizeHandles
            ? props.resizeHandles.map(mirrorHandleAxis)
            : props.resizeHandles) as ResizeHandleAxis[] | undefined
        }
        handle={
          (props.resizeHandle ??
            (isResizable
              ? renderDefaultHandle
              : undefined)) as React.ComponentProps<typeof Resizable>["handle"]
        }
      >
        {React.cloneElement(child, {
          ref: elementRef,
          className: cx(
            "react-grid-item",
            childProps.className,
            className,
            isStatic && "static",
            resizing && "resizing",
            isDraggable && "react-draggable",
            dragging && "react-draggable-dragging",
            droppingPosition && "dropping",
            cssTransforms && "cssTransforms"
          ),
          style: {
            ...style,
            ...childProps.style,
            ...positionStrategy.calcStyle(pos),
            ...(dragging && hideForOverlay ? { opacity: 0 } : null)
          }
        } as Record<string, unknown>)}
      </Resizable>
    </DraggableCore>
  );
}

/**
 * A shallow compare on geometry and grid config skips unchanged items (#2240).
 * Children are memoized by the consumer, so they compare by identity.
 */
const MEMO_KEYS = [
  ...["x", "y", "w", "h", "minW", "maxW", "minH", "maxH", "cols", "rowHeight"],
  ...[
    "containerWidth",
    "maxRows",
    "margin",
    "containerPadding",
    "direction",
    "children"
  ],
  ...["transformScale", "isDraggable", "isResizable", "isBounded"],
  ...["allowMobileScroll", "dragEnableUserSelectHack", "cssTransforms"],
  ...["resizeEnableUserSelectHack", "droppingPosition"],
  ...["suppressEdgeScroll", "hideForOverlay"],
  ...["onDrag", "onDragStop", "onResize", "onResizeStop"]
] as (keyof GridItemProps)[];

export const GridItem = React.memo(GridItemInner, (prev, next) =>
  MEMO_KEYS.every(key => prev[key] === next[key])
);
GridItem.displayName = "GridItem";
export default GridItem;
