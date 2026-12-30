import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import type {
  Layout,
  LayoutItem,
  DroppingPosition,
  Compactor
} from "../../core/types.js";
import {
  cloneLayout,
  cloneLayoutItem,
  correctBounds,
  bottom,
  getLayoutItem
} from "../../core/layout.js";
import {
  createHorizontalDragBase,
  moveWithoutMutation,
  resolveHorizontalDrag,
  type HorizontalDragBase
} from "../../core/interaction/resolveDrag.js";
import { boundLayoutInput } from "../../core/validation.js";
import { verticalCompactor } from "../../core/compactors.js";
import { deepEqual, sameCompactor } from "../utils.js";

export interface DragState {
  activeDrag: LayoutItem | null;
  oldDragItem: LayoutItem | null;
  /** Layout before the drag started */
  oldLayout: Layout | null;
}

export interface ResizeState {
  resizing: boolean;
  oldResizeItem: LayoutItem | null;
  /** Layout before the resize started */
  oldLayout: Layout | null;
}

export interface DropState {
  droppingDOMNode: React.ReactElement | null;
  droppingPosition: DroppingPosition | null;
}

export interface UseGridLayoutOptions {
  layout: Layout;
  cols: number;
  /** Maximum input rows (also capped at MAX_GRID_ROWS). */
  maxRows?: number;
  preventCollision?: boolean;
  onLayoutChange?: (layout: Layout) => void;
  /** Default: verticalCompactor */
  compactor?: Compactor;
}

type Move = (itemId: string, x: number, y: number) => void;

export interface UseGridLayoutResult {
  layout: Layout;
  setLayout: (layout: Layout) => void;
  dragState: DragState;
  resizeState: ResizeState;
  dropState: DropState;
  onDragStart: (itemId: string, x: number, y: number) => LayoutItem | null;
  onDrag: Move;
  onDragStop: Move;
  onResizeStart: (itemId: string) => LayoutItem | null;
  onResize: (id: string, w: number, h: number, x?: number, y?: number) => void;
  onResizeStop: (itemId: string, w: number, h: number) => void;
  /** Start an external drag-in */
  onDropDragOver: (item: LayoutItem, position: DroppingPosition) => void;
  onDropDragLeave: () => void;
  onDrop: (droppingItem: LayoutItem) => void;
  /** Container height in rows */
  containerHeight: number;
  /** Whether any drag, resize or drop is active */
  isInteracting: boolean;
  compactor: Compactor;
}

const IDLE_DRAG: DragState = {
  activeDrag: null,
  oldDragItem: null,
  oldLayout: null
};
const IDLE_RESIZE: ResizeState = {
  resizing: false,
  oldResizeItem: null,
  oldLayout: null
};
const IDLE_DROP: DropState = { droppingDOMNode: null, droppingPosition: null };
const DROPPING_ID = "__dropping-elem__";

/**
 * Grid layout state with drag, resize and drop operations: immutable updates,
 * callbacks for every interaction.
 */
export function useGridLayout({
  layout: propsLayout,
  cols,
  maxRows = Infinity,
  preventCollision = false,
  onLayoutChange,
  compactor = verticalCompactor
}: UseGridLayoutOptions): UseGridLayoutResult {
  const isDraggingRef = useRef(false);
  const horizontalDragBaseRef = useRef<HorizontalDragBase | null>(null);
  const prevHorizontalConfigRef = useRef({ compactor, cols, preventCollision });
  // RGL_W002/W007 warn once per hook instance, not per setLayout or drop.
  const warnScope = useRef({}).current;

  // Correct bounds, then compact (#2213).
  const settle = useCallback(
    (next: LayoutItem[]) =>
      compactor.compact(correctBounds(next, { cols }), cols),
    [cols, compactor]
  );
  const intake = useCallback(
    (input: Layout) =>
      settle(
        cloneLayout(boundLayoutInput(input, { cols, maxRows }, warnScope))
      ),
    [settle, cols, maxRows, warnScope]
  );

  const [layout, setLayoutState] = useState<Layout>(() => intake(propsLayout));
  const [dragState, setDragState] = useState(IDLE_DRAG);
  const [resizeState, setResizeState] = useState(IDLE_RESIZE);
  const [dropState, setDropState] = useState(IDLE_DROP);
  // Raw props can differ from the settled layout even on the first render.
  const prevInputRef = useRef({
    layout: null as Layout | null,
    settled: layout,
    cols,
    maxRows,
    compactor
  });
  const prevLayoutRef = useRef<Layout>(layout);

  const setLayout = useCallback(
    (next: Layout) => setLayoutState(intake(next)),
    [intake]
  );

  useEffect(() => {
    if (isDraggingRef.current) return;
    const prev = prevInputRef.current;
    const sameInput =
      cols === prev.cols &&
      maxRows === prev.maxRows &&
      deepEqual(propsLayout, prev.layout);
    if (sameInput && compactor === prev.compactor) return;

    // A replacement may read custom options via `this`. Compare its result
    // with the last props result so equivalent replacements keep local edits.
    const settled =
      sameInput || !deepEqual(propsLayout, prevLayoutRef.current)
        ? intake(propsLayout)
        : prevLayoutRef.current;
    prevInputRef.current = {
      layout: propsLayout,
      settled,
      cols,
      maxRows,
      compactor
    };
    if (sameInput && deepEqual(settled, prev.settled)) {
      setLayoutState(current => {
        if (deepEqual(current, settled)) return current;
        const next = settle(cloneLayout(current));
        return deepEqual(next, current) ? current : next;
      });
      return;
    }
    if (settled !== prevLayoutRef.current) setLayoutState(settled);
  }, [propsLayout, cols, maxRows, compactor, intake, settle]);

  useEffect(() => {
    if (deepEqual(layout, prevLayoutRef.current)) return;
    prevLayoutRef.current = layout;
    onLayoutChange?.(layout);
  }, [layout, onLayoutChange]);

  useEffect(() => {
    const prev = prevHorizontalConfigRef.current;
    if (
      cols !== prev.cols ||
      preventCollision !== prev.preventCollision ||
      !sameCompactor(compactor, prev.compactor)
    ) {
      horizontalDragBaseRef.current = null;
      prevHorizontalConfigRef.current = { compactor, cols, preventCollision };
    }
  }, [compactor, cols, preventCollision]);

  const moveAndCompact = useCallback(
    (itemId: string, x: number, y: number): Layout | null => {
      const hBase = horizontalDragBaseRef.current;
      if (
        hBase &&
        hBase.oldItem.i === itemId &&
        hBase.cols === cols &&
        hBase.owned.has(layout) &&
        sameCompactor(hBase.compactor, compactor) &&
        compactor.type === "horizontal" &&
        !preventCollision &&
        !compactor.preventCollision &&
        !compactor.allowOverlap
      ) {
        return resolveHorizontalDrag(hBase, x, y, compactor, cols).compacted;
      }
      const item = getLayoutItem(layout, itemId);
      if (!item) return null;
      const moved = moveWithoutMutation(
        compactor.type,
        layout,
        item,
        x,
        y,
        true,
        preventCollision,
        compactor.allowOverlap
      );
      return compactor.compact(moved, cols);
    },
    [layout, cols, compactor, preventCollision]
  );

  const onDragStart = useCallback(
    (itemId: string, x: number, y: number): LayoutItem | null => {
      const item = getLayoutItem(layout, itemId);
      if (!item) return null;
      const nextBase =
        compactor.type === "horizontal"
          ? createHorizontalDragBase(
              layout,
              item,
              compactor,
              cols,
              preventCollision
            )
          : null;
      isDraggingRef.current = true;
      horizontalDragBaseRef.current = nextBase;
      const activeDrag = {
        ...cloneLayoutItem(item),
        x,
        y,
        static: false,
        moved: false
      };
      setDragState({
        activeDrag,
        oldDragItem: cloneLayoutItem(item),
        oldLayout: cloneLayout(layout)
      });
      return activeDrag;
    },
    [layout, compactor, cols, preventCollision]
  );

  const onDrag = useCallback<Move>(
    (id, x, y) => {
      const compacted = moveAndCompact(id, x, y);
      if (!compacted) return;
      setDragState(prev => ({
        ...prev,
        activeDrag: prev.activeDrag && { ...prev.activeDrag, x, y }
      }));
      setLayoutState(compacted);
    },
    [moveAndCompact]
  );

  const onDragStop = useCallback<Move>(
    (id, x, y) => {
      const compacted = moveAndCompact(id, x, y);
      horizontalDragBaseRef.current = null;
      if (!compacted) return;
      isDraggingRef.current = false;
      setDragState(IDLE_DRAG);
      setLayoutState(compacted);
    },
    [moveAndCompact]
  );

  const onResizeStart = useCallback(
    (itemId: string): LayoutItem | null => {
      const item = getLayoutItem(layout, itemId);
      if (!item) return null;
      setResizeState({
        resizing: true,
        oldResizeItem: cloneLayoutItem(item),
        oldLayout: cloneLayout(layout)
      });
      return item;
    },
    [layout]
  );

  const onResize = useCallback(
    (itemId: string, w: number, h: number, x?: number, y?: number) => {
      setLayoutState(
        settle(
          layout.map(item => {
            if (item.i !== itemId) return item;
            return {
              ...item,
              w,
              h,
              ...(x !== undefined && { x }),
              ...(y !== undefined && { y })
            };
          })
        )
      );
    },
    [layout, settle]
  );

  const onResizeStop = useCallback(
    (itemId: string, w: number, h: number) => {
      onResize(itemId, w, h);
      setResizeState(IDLE_RESIZE);
    },
    [onResize]
  );

  const onDropDragOver = useCallback(
    (droppingItem: LayoutItem, position: DroppingPosition) => {
      if (!getLayoutItem(layout, droppingItem.i)) {
        // Resolved rows may exceed intake bounds: validate only the new item.
        const bounded = boundLayoutInput(
          [droppingItem],
          { cols, maxRows },
          warnScope
        );
        setLayoutState(settle([...layout, bounded[0]!]));
      }
      setDropState({ droppingDOMNode: null, droppingPosition: position });
    },
    [layout, cols, maxRows, settle, warnScope]
  );

  const onDropDragLeave = useCallback(() => {
    setLayoutState(layout.filter(item => item.i !== DROPPING_ID));
    setDropState(IDLE_DROP);
  }, [layout]);

  const onDrop = useCallback(
    (droppingItem: LayoutItem) => {
      setLayoutState(
        settle(
          layout.map(item =>
            item.i === DROPPING_ID
              ? { ...item, i: droppingItem.i, static: false }
              : item
          )
        )
      );
      setDropState(IDLE_DROP);
    },
    [layout, settle]
  );

  const containerHeight = useMemo(() => bottom(layout), [layout]);
  const isInteracting =
    dragState.activeDrag !== null ||
    resizeState.resizing ||
    dropState.droppingPosition !== null;

  return {
    layout,
    setLayout,
    dragState,
    resizeState,
    dropState,
    onDragStart,
    onDrag,
    onDragStop,
    onResizeStart,
    onResize,
    onResizeStop,
    onDropDragOver,
    onDropDragLeave,
    onDrop,
    containerHeight,
    isInteracting,
    compactor
  };
}

export default useGridLayout;
