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
  resizeItemInDirection
} from "../../core/position.js";

type PartialPosition = { top: number; left: number };
type Pointer = { clientX: number; clientY: number };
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
}

const UNITLESS = new Set(["opacity", "zIndex"]);
const NO_LAYOUT: Layout = [];
const ZERO_POSITION: Position = { top: 0, left: 0, width: 0, height: 0 };
const asEvent = (e: unknown) => e as Event;

/** Write a style object straight onto the node, as React would. */
function paintStyle(node: HTMLElement, style: CSSProperties): void {
  const target = node.style as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(style)) {
    if (value == null) continue;
    const unit = typeof value === "number" && !UNITLESS.has(key) ? "px" : "";
    target[key] = value + unit;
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
    onDragStop: onDragStopProp
  } = props;
  const { cols, containerWidth, margin, rowHeight, maxRows } = props;

  const [dragging, setDragging] = useState(false);
  const [resizing, setResizing] = useState(false);

  const elementRef = useRef<HTMLDivElement>(null);
  const dragPositionRef = useRef<PartialPosition>({ left: 0, top: 0 });
  const resizePositionRef = useRef(ZERO_POSITION);
  const paintedRef = useRef(false);
  const prevDroppingRef = useRef<DroppingPosition | undefined>(undefined);
  // The pointer position a drag is waiting to travel from (#2217).
  const pendingRef = useRef<{ x: number; y: number } | null>(null);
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
    const raw = calcXYRaw(props, top, left);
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
    const style = positionStrategy.calcStyle(positionOf(drag, resize));
    paintStyle(elementRef.current, style);
    paintedRef.current = true;
  };

  const onDragStart: DraggableEventHandler = (e, { node }) => {
    const { offsetParent } = node;
    if (!onDragStartProp || !offsetParent) return;

    const parent = offsetParent.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    const pointer = e as unknown as Pointer;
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
    const newPosition = {
      left: left - parent.left / transformScale + offsetParent.scrollLeft,
      top: top - parent.top / transformScale + offsetParent.scrollTop
    };
    dragPositionRef.current = newPosition;

    // Walk up from the node, not offsetParent, which may skip an overflow
    // wrapper that is not positioned (#2232).
    edgeScrollRef.current ??= createEdgeScrollController(node);

    setDragging(true);
    if (dragThreshold > 0) {
      pendingRef.current = { x: pointer.clientX, y: pointer.clientY };
      return;
    }
    const { x: newX, y: newY } = constrainedXY(
      newPosition.top,
      newPosition.left
    );
    onDragStartProp(i, newX, newY, { e: asEvent(e), node, newPosition });
  };

  const onDrag: DraggableEventHandler = (e, { node, deltaX, deltaY }) => {
    if (!onDragProp || !dragging) return;
    const pointer = e as unknown as Pointer;

    const pending = pendingRef.current;
    if (pending) {
      const travelled = Math.hypot(
        pointer.clientX - pending.x,
        pointer.clientY - pending.y
      );
      if (travelled < dragThreshold) return;
      pendingRef.current = null;
      const { top, left } = dragPositionRef.current;
      const start = constrainedXY(top, left);
      onDragStartProp?.(i, start.x, start.y, {
        e: asEvent(e),
        node,
        newPosition: dragPositionRef.current
      });
    }

    edgeScrollRef.current?.feed(pointer.clientX, pointer.clientY);

    let top = dragPositionRef.current.top + deltaY;
    let left = dragPositionRef.current.left + deltaX;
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
        handleAxis,
        constraintContext(node)
      );
      handler(i, newW, newH, {
        // react-resizable forwards the native event, which has no nativeEvent (#2264).
        e: e.nativeEvent ?? asEvent(e),
        node,
        size: updatedSize,
        handle: handleAxis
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
    const data = { node, x: left, y: top };

    if (!dragging) {
      const start = { ...data, deltaX: left, deltaY: top, lastX: 0, lastY: 0 };
      dragHandlersRef.current.onDragStart(event, start);
    } else if (left !== prev.left || top !== prev.top) {
      const step = {
        ...data,
        deltaX: left - drag.left,
        deltaY: top - drag.top,
        lastX: drag.left,
        lastY: drag.top
      };
      dragHandlersRef.current.onDrag(event, step);
    }
    prevDroppingRef.current = droppingPosition;
  }, [droppingPosition, dragging, i]);

  const pos = positionOf(
    dragging ? dragPositionRef.current : null,
    resizing ? resizePositionRef.current : null
  );

  // A paint can leave the node ahead of React's last style diff: write the
  // rendered style so the next diff starts from the truth.
  useLayoutEffect(() => {
    if (!paintedRef.current || !elementRef.current) return;
    paintedRef.current = false;
    paintStyle(elementRef.current, positionStrategy.calcStyle(pos));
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
        resizeHandles={props.resizeHandles as ResizeHandleAxis[] | undefined}
        handle={
          props.resizeHandle as React.ComponentProps<typeof Resizable>["handle"]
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
            ...positionStrategy.calcStyle(pos)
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
  ...["containerWidth", "maxRows", "margin", "containerPadding", "children"],
  ...["transformScale", "isDraggable", "isResizable", "isBounded"],
  ...["allowMobileScroll", "dragEnableUserSelectHack", "cssTransforms"],
  ...["resizeEnableUserSelectHack", "droppingPosition"],
  ...["onDrag", "onDragStop", "onResize", "onResizeStop"]
] as (keyof GridItemProps)[];

export const GridItem = React.memo(GridItemInner, (prev, next) =>
  MEMO_KEYS.every(key => prev[key] === next[key])
);
GridItem.displayName = "GridItem";
export default GridItem;
