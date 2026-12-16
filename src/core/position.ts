/** CSS generation, resize clamping and position strategies. */

import type {
  Position,
  PartialPosition,
  ResizeHandleAxis,
  PositionStrategy
} from "./types.js";

/** Transform positioning, which avoids layout recalculation. */
export function setTransform({
  top,
  left,
  width,
  height
}: Position): Record<string, string> {
  const translate = `translate(${left}px,${top}px)`;
  return {
    transform: translate,
    WebkitTransform: translate,
    MozTransform: translate,
    msTransform: translate,
    OTransform: translate,
    width: `${width}px`,
    height: `${height}px`,
    position: "absolute"
  };
}

/** top/left positioning, for printing or where transforms cause issues. */
export function setTopLeft({
  top,
  left,
  width,
  height
}: Position): Record<string, string> {
  return {
    top: `${top}px`,
    left: `${left}px`,
    width: `${width}px`,
    height: `${height}px`,
    position: "absolute"
  };
}

/** 0.5 to "50%". */
export function perc(num: number): string {
  return num * 100 + "%";
}

const MIRRORED_HANDLES: Record<ResizeHandleAxis, ResizeHandleAxis> = {
  n: "n",
  s: "s",
  e: "w",
  w: "e",
  ne: "nw",
  nw: "ne",
  se: "sw",
  sw: "se"
};

const HANDLES = new Set<string>(Object.keys(MIRRORED_HANDLES));

/** Mirror east/west resize handle axes for RTL grids. */
export function mirrorHandleAxis(handle: ResizeHandleAxis): ResizeHandleAxis {
  return HANDLES.has(handle) ? MIRRORED_HANDLES[handle] : handle;
}

/** Resize from one edge or corner, without leaving the container. */
export function resizeItemInDirection(
  direction: ResizeHandleAxis,
  currentSize: Position,
  newSize: Position,
  containerWidth: number
): Position {
  if (!HANDLES.has(direction)) return newSize;
  let { left, top, width, height } = { ...currentSize, ...newSize };
  // A corner applies its horizontal edge, then its vertical one.
  if (direction.includes("e")) {
    if (currentSize.left + width > containerWidth) width = currentSize.width;
    left = Math.max(0, left);
  }
  if (direction.includes("w")) {
    const right = currentSize.left + currentSize.width;
    left = right - width;
    if (left < 0) {
      width = right;
      left = 0;
    }
    top = Math.max(0, top);
  }
  const north = direction.includes("n");
  if (north) top = currentSize.top - (height - currentSize.height);
  if (north || direction.includes("s")) {
    if (top < 0) height = currentSize.height;
    top = Math.max(0, top);
  }
  return { left, top, width, height };
}

function calcStyle(pos: Position): React.CSSProperties {
  return setTransform(pos) as React.CSSProperties;
}

/** The default strategy. */
export const transformStrategy: PositionStrategy = {
  type: "transform",
  scale: 1,
  calcStyle
};

/** top/left positioning. */
export const absoluteStrategy: PositionStrategy = {
  type: "absolute",
  scale: 1,
  calcStyle(pos: Position): React.CSSProperties {
    return setTopLeft(pos) as React.CSSProperties;
  }
};

/** For a grid inside a `transform: scale(scale)` parent. */
export function createScaledStrategy(scale: number): PositionStrategy {
  return {
    type: "transform",
    scale,
    calcStyle,
    calcDragPosition(
      clientX: number,
      clientY: number,
      offsetX: number,
      offsetY: number
    ): PartialPosition {
      return {
        left: (clientX - offsetX) / scale,
        top: (clientY - offsetY) / scale
      };
    }
  };
}

export const defaultPositionStrategy = transformStrategy;
