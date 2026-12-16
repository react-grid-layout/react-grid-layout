/** Framework-agnostic types used by the layout algorithms. */

/** Resize handle: a side ('n', 's', 'e', 'w') or a corner. */
export type ResizeHandleAxis =
  | "s"
  | "w"
  | "e"
  | "n"
  | "sw"
  | "nw"
  | "se"
  | "ne";

/** A single grid item. Position (x, y) and size (w, h) are in grid units. */
export interface LayoutItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
  /** Cannot be dragged or resized; other items move around it. */
  static?: boolean;
  /** Overrides the grid-level isDraggable. */
  isDraggable?: boolean;
  /** Overrides the grid-level isResizable. */
  isResizable?: boolean;
  /** Overrides the grid-level resizeHandles. */
  resizeHandles?: ResizeHandleAxis[];
  /** Overrides the grid-level isBounded. */
  isBounded?: boolean;
  /** @internal Set once a drag or resize has moved the item. */
  moved?: boolean;
  /** Applied after the grid-level constraints. */
  constraints?: LayoutConstraint[];
}

export type Layout = readonly LayoutItem[];

export interface Position {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PartialPosition {
  left: number;
  top: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface DroppingPosition {
  left: number;
  top: number;
  e: Event;
}

export interface ReactDraggableCallbackData {
  node: HTMLElement;
  x?: number;
  y?: number;
  deltaX: number;
  deltaY: number;
  lastX?: number;
  lastY?: number;
}

export interface GridDragEvent {
  e: Event;
  node: HTMLElement;
  newPosition: PartialPosition;
}

export interface GridResizeEvent {
  e: Event;
  node: HTMLElement;
  size: Size;
  handle: ResizeHandleAxis;
}

export interface DragOverEvent extends MouseEvent {
  nativeEvent: Event & {
    layerX: number;
    layerY: number;
  };
}

/** 'wrap' flows items like words in a paragraph; null positions freely. */
export type CompactType = "horizontal" | "vertical" | "wrap" | null;

export type EventCallback = (
  layout: Layout,
  oldItem: LayoutItem | null,
  newItem: LayoutItem | null,
  placeholder: LayoutItem | null,
  event: Event,
  element: HTMLElement | null
) => void;

export type OnLayoutChangeCallback = (layout: Layout) => void;

export interface Compactor {
  readonly type: CompactType;
  /** Items may stack: no pushing, and no compaction after drag/resize. */
  readonly allowOverlap: boolean;
  /** Reject moves into occupied cells; no effect with allowOverlap. */
  readonly preventCollision?: boolean;
  compact(layout: Layout, cols: number): Layout;
}

export interface PositionStrategy {
  readonly type: "transform" | "absolute";
  readonly scale: number;
  calcStyle(pos: Position): React.CSSProperties;
  /**
   * Position during drag, for transformed or scaled containers. Omit it to use
   * react-draggable's parent-relative calculation.
   *
   * @returns The item's top-left in page coordinates divided by the scale.
   *   GridItem subtracts the grid's page offset and adds its scroll to get the
   *   parent-relative position, so do not return a parent-relative value.
   */
  calcDragPosition?(
    clientX: number,
    clientY: number,
    offsetX: number,
    offsetY: number
  ): PartialPosition;
}

export interface ConstraintContext {
  cols: number;
  maxRows: number;
  containerWidth: number;
  containerHeight: number;
  rowHeight: number;
  margin: readonly [number, number];
  layout: Layout;
}

export interface LayoutConstraint {
  readonly name: string;
  constrainPosition?(
    item: LayoutItem,
    x: number,
    y: number,
    context: ConstraintContext
  ): { x: number; y: number };
  constrainSize?(
    item: LayoutItem,
    w: number,
    h: number,
    handle: ResizeHandleAxis,
    context: ConstraintContext
  ): { w: number; h: number };
}

/** Layout direction: 'ltr' (x=0 on left) or 'rtl' (x=0 on right). */
export type GridDirection = "ltr" | "rtl";

export interface GridConfig {
  /** Default: 12 */
  cols: number;
  /** Pixels. Default: 150 */
  rowHeight: number;
  /** [x, y] between items in pixels. Default: [10, 10] */
  margin: readonly [number, number];
  /** [x, y] inside the container. Default: null, which uses margin */
  containerPadding: readonly [number, number] | null;
  /** Default: Infinity */
  maxRows: number;
  /** Layout direction. Default: 'ltr' */
  direction?: GridDirection;
}

export const defaultGridConfig: GridConfig = {
  cols: 12,
  rowHeight: 150,
  margin: [10, 10],
  containerPadding: null,
  maxRows: Infinity,
  direction: "ltr"
};

export interface DragConfig {
  /** Default: true */
  enabled: boolean;
  /** Keep items inside the container. Default: false */
  bounded: boolean;
  /** CSS selector for the drag handle */
  handle?: string;
  /** CSS selector for elements that do not start a drag */
  cancel?: string;
  /** Pixels to move before a drag starts (#1341, #1401). @default 3 */
  threshold: number;
  /**
   * Allow the browser's native scroll on touch devices while dragging.
   * react-draggable calls preventDefault() on touchstart unless this is set,
   * which suppresses child onClick and touch scroll. Set true when grid items
   * contain interactive children or the page must scroll on touch.
   * @default false
   */
  allowMobileScroll?: boolean;
  /**
   * Hide text selection while dragging (react-draggable's
   * enableUserSelectHack). Its `<body>` class restyles the whole page at
   * pick-up and drop, which stalls large pages. Set false to skip it, and
   * prevent selection another way, e.g. `user-select: none` on the grid.
   * @default true
   */
  enableUserSelectHack?: boolean;
}

export const defaultDragConfig: DragConfig = {
  enabled: true,
  bounded: false,
  threshold: 3
};

export interface ResizeConfig {
  /** Default: true */
  enabled: boolean;
  /** Default: ['se'] */
  handles: readonly ResizeHandleAxis[];
  handleComponent?:
    | React.ReactNode
    | ((
        axis: ResizeHandleAxis,
        ref: React.Ref<HTMLElement>
      ) => React.ReactNode);
  /**
   * As `DragConfig.enableUserSelectHack`, while resizing.
   * @default true
   */
  enableUserSelectHack?: boolean;
}

export const defaultResizeConfig: ResizeConfig = {
  enabled: true,
  handles: ["se"]
};

/** Dropping external elements onto the grid. */
export interface DropConfig {
  /** Default: false */
  enabled: boolean;
  /**
   * The dropped item (default: { w: 1, h: 1 }). `w` and `h` are required; any
   * other layout field is optional, including the id `i` (default:
   * "__dropping-elem__"). As with `droppingItem`, the grid removes any layout
   * item with this id when a drag enters or leaves, so give the item a new id
   * in `onDrop`. Replaces the deprecated `droppingItem` prop; 3.0 renames it
   * `dropConfig.item`.
   */
  defaultItem: { w: number; h: number } & Partial<Omit<LayoutItem, "w" | "h">>;
  /** Return overrides for defaultItem and drag offsets, or false to reject. */
  onDragOver?: (
    e: DragEvent
  ) =>
    | { w?: number; h?: number; dragOffsetX?: number; dragOffsetY?: number }
    | false
    | void;
  /** Feed touchmove/touchend into the drop pipeline. @default true */
  touchEnabled?: boolean;
  /** Only matching elements are captured. @default `[data-rgl-draggable]` */
  touchDragSource?: string;
}

export const defaultDropConfig: DropConfig = {
  enabled: false,
  defaultItem: { w: 1, h: 1 },
  touchEnabled: true,
  touchDragSource: "[data-rgl-draggable]"
};

/** Drop target registered with `GridTransferProvider`. */
export interface GridDropTarget {
  readonly id: string;
  readonly element?: HTMLElement | null;
  getRect(): DOMRect | null;
  canAccept?(item: LayoutItem, fromGridId: string): boolean;
}

/** Reactive session metadata passed to `GridTransferProviderProps.renderOverlay`. */
export interface GridTransferSession {
  readonly item: LayoutItem;
  readonly sourceGridId: string;
  readonly overGridId: string | null;
  /** Rendered viewport CSS pixels from the dragged node's bounding rect. */
  readonly width: number;
  readonly height: number;
}

/** Atomic transfer event emitted once per committed cross-grid move. */
export interface GridTransferEvent {
  /** Placed item in the target grid (clamped to target bounds). */
  readonly item: LayoutItem;
  /** Original item as it was in the source grid before the transfer. */
  readonly previousItem: LayoutItem;
  readonly fromGridId: string;
  readonly toGridId: string;
  /** Compacted layout for the source grid with the item removed. */
  readonly sourceLayout: Layout;
  /** Compacted layout for the target grid with the item inserted. */
  readonly targetLayout: Layout;
  readonly sourceBreakpoint?: Breakpoint;
  readonly targetBreakpoint?: Breakpoint;
}

/** Cross-grid transfer configuration for a `GridLayout` or `ResponsiveGridLayout`. */
export interface TransferConfig {
  /** Unique identifier for this grid within `GridTransferProvider`. */
  readonly gridId: string;
  /** Optional predicate to accept or reject incoming items from a peer grid. */
  readonly canAccept?: (item: LayoutItem, fromGridId: string) => boolean;
  /**
   * Optional per-grid callback fired on the source grid before `onLayoutChange`.
   * Prefer `<GridTransferProvider onTransfer>` when one parent owns both grids.
   */
  readonly onTransferOut?: (
    item: LayoutItem,
    nextLayout: Layout,
    toGridId: string
  ) => void;
  /**
   * Optional per-grid callback fired on the target grid before `onLayoutChange`.
   * Prefer `<GridTransferProvider onTransfer>` when one parent owns both grids.
   */
  readonly onTransferIn?: (
    item: LayoutItem,
    nextLayout: Layout,
    fromGridId: string
  ) => void;
}

/**
 * Pure hit-testing function for selecting the topmost target grid at a point.
 * Receives ALL registered targets (including the source grid) and must not
 * pre-exclude the source or filter by `canAccept`; the coordinator applies
 * source-topmost and pick-then-accept checks to the returned winner.
 */
export type PickTargetFn = (
  targets: readonly GridDropTarget[],
  clientX: number,
  clientY: number,
  options?: { draggedNode?: HTMLElement | null }
) => GridDropTarget | null;

export type Breakpoint = string;

export type Breakpoints<B extends Breakpoint = Breakpoint> = Record<B, number>;

export type BreakpointCols<B extends Breakpoint = Breakpoint> = Record<
  B,
  number
>;

export type ResponsiveLayouts<B extends Breakpoint = Breakpoint> = Partial<
  Record<B, Layout>
>;

export type OnBreakpointChangeCallback<B extends Breakpoint = Breakpoint> = (
  newBreakpoint: B,
  cols: number
) => void;

export type Mutable<T> = {
  -readonly [P in keyof T]: T[P];
};

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

export type ArrayElement<T> = T extends readonly (infer U)[] ? U : never;
