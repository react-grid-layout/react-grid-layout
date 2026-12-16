import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import type {
  Layout,
  Breakpoint,
  Breakpoints,
  ResponsiveLayouts,
  Compactor
} from "../../core/types.js";
import { boundLayoutInput } from "../../core/validation.js";
import { cloneLayout, correctBounds } from "../../core/layout.js";
import {
  getBreakpointFromWidth,
  getColsFromBreakpoint,
  findOrGenerateResponsiveLayout,
  sortBreakpoints
} from "../../core/responsive.js";
import { verticalCompactor } from "../../core/compactors.js";
import { deepEqual } from "../utils.js";

export type DefaultBreakpoints = "lg" | "md" | "sm" | "xs" | "xxs";

export const DEFAULT_BREAKPOINTS: Breakpoints<DefaultBreakpoints> = {
  lg: 1200,
  md: 996,
  sm: 768,
  xs: 480,
  xxs: 0
};

export const DEFAULT_COLS: Breakpoints<DefaultBreakpoints> = {
  lg: 12,
  md: 10,
  sm: 6,
  xs: 4,
  xxs: 2
};

export interface UseResponsiveLayoutOptions<
  B extends Breakpoint = DefaultBreakpoints
> {
  width: number;
  /** Maximum input rows (also capped at MAX_GRID_ROWS). */
  maxRows?: number;
  breakpoints?: Breakpoints<B>;
  cols?: Breakpoints<B>;
  layouts?: ResponsiveLayouts<B>;
  /** Default: verticalCompactor */
  compactor?: Compactor;
  onBreakpointChange?: (newBreakpoint: B, cols: number) => void;
  onLayoutChange?: (layout: Layout, layouts: ResponsiveLayouts<B>) => void;
  onWidthChange?: (
    width: number,
    margin: readonly [number, number],
    cols: number,
    containerPadding: readonly [number, number] | null
  ) => void;
}

export interface UseResponsiveLayoutResult<
  B extends Breakpoint = DefaultBreakpoints
> {
  layout: Layout;
  layouts: ResponsiveLayouts<B>;
  breakpoint: B;
  cols: number;
  setLayoutForBreakpoint: (breakpoint: B, layout: Layout) => void;
  setLayouts: (layouts: ResponsiveLayouts<B>) => void;
  sortedBreakpoints: B[];
}

/** `inputs`: the consumer's layouts (copied); `generated`: our compaction output. */
interface StoredLayouts<B extends Breakpoint> {
  inputs: ResponsiveLayouts<B>;
  generated: ResponsiveLayouts<B>;
}

/** Copy the consumer's layouts so a later mutation of theirs is not stored. */
function copyInputs<B extends Breakpoint>(
  input: ResponsiveLayouts<B>
): ResponsiveLayouts<B> {
  const inputs = {} as Record<B, Layout>;
  for (const bp of Object.keys(input) as B[]) {
    const layout = input[bp];
    if (layout) inputs[bp] = layout.map(item => ({ ...item }));
  }
  return inputs;
}

/**
 * The layouts a render exposes: inputs are validated with this render's config
 * every render, so no stored value carries bounds from another commit. A
 * generated layout wider than its breakpoint's cols is reflowed.
 */
function resolveLayouts<B extends Breakpoint>(
  stored: StoredLayouts<B>,
  colsConfig: Breakpoints<B>,
  maxRows: number | undefined,
  warnScope: object,
  compactor: Compactor
): ResponsiveLayouts<B> {
  const layouts = { ...stored.generated } as Record<B, Layout>;
  for (const bp of Object.keys(layouts) as B[]) {
    const cols = colsConfig[bp];
    if (cols === undefined || layouts[bp].every(it => it.x + it.w <= cols)) {
      continue;
    }
    layouts[bp] = compactor.compact(
      correctBounds(cloneLayout(layouts[bp]), { cols }),
      cols
    );
  }
  for (const bp of Object.keys(stored.inputs) as B[]) {
    const layout = stored.inputs[bp];
    if (!layout) continue;
    const cols = colsConfig[bp];
    const validated = boundLayoutInput(layout, { cols, maxRows }, warnScope);
    // A saved key without cols keeps the consumer's item shape.
    layouts[bp] = cols === undefined ? validated : cloneLayout(validated);
  }
  return layouts;
}

/**
 * Selects the layout for the container width and generates layouts for new
 * breakpoints from existing ones.
 */
export function useResponsiveLayout<B extends Breakpoint = DefaultBreakpoints>({
  width,
  maxRows = Infinity,
  breakpoints = DEFAULT_BREAKPOINTS as unknown as Breakpoints<B>,
  cols: colsConfig = DEFAULT_COLS as unknown as Breakpoints<B>,
  layouts: unvalidatedLayouts = {} as ResponsiveLayouts<B>,
  compactor = verticalCompactor,
  onBreakpointChange,
  onLayoutChange,
  onWidthChange
}: UseResponsiveLayoutOptions<B>): UseResponsiveLayoutResult<B> {
  const sortedBreakpoints = useMemo(
    () => sortBreakpoints(breakpoints),
    [breakpoints]
  );

  // Initial breakpoint and cols are computed once, on mount.
  const [initialBreakpoint] = useState(() =>
    getBreakpointFromWidth(breakpoints, width)
  );
  const [breakpoint, setBreakpoint] = useState<B>(initialBreakpoint);
  const [cols, setCols] = useState<number>(() =>
    getColsFromBreakpoint(initialBreakpoint, colsConfig)
  );
  const [stored, setStored] = useState<StoredLayouts<B>>(() => ({
    inputs: copyInputs(unvalidatedLayouts),
    generated: {} as ResponsiveLayouts<B>
  }));

  // Key cols on its content so `layouts` stays stable for an inline object.
  const colsKey = JSON.stringify(colsConfig);
  // RGL_W002/W007 warn once per hook instance, not per render.
  const warnScope = useRef({}).current;
  // oxlint-disable-next-line react/exhaustive-deps
  const stableCols = useMemo(() => colsConfig, [colsKey]);
  const layouts = useMemo(
    () => resolveLayouts(stored, stableCols, maxRows, warnScope, compactor),
    [stored, stableCols, maxRows, warnScope, compactor]
  );

  const prevWidthRef = useRef(width);
  const prevBreakpointRef = useRef(breakpoint);
  // Props are compared to props and state to state, or inline layouts loop (#2202).
  const prevPropsLayoutsRef = useRef(unvalidatedLayouts);

  const layout = useMemo(
    () =>
      findOrGenerateResponsiveLayout(
        layouts,
        breakpoints,
        breakpoint,
        prevBreakpointRef.current,
        cols,
        compactor,
        colsConfig
      ),
    [layouts, breakpoints, breakpoint, cols, compactor, colsConfig]
  );
  const prevEmittedRef = useRef({ layout, layouts });

  // Setters store input only; a render validates it, so they stay stable.
  const setLayoutForBreakpoint = useCallback((bp: B, newLayout: Layout) => {
    const input = newLayout.map(item => ({ ...item }));
    setStored(prev => {
      const generated = { ...prev.generated };
      delete generated[bp];
      return { inputs: { ...prev.inputs, [bp]: input }, generated };
    });
  }, []);

  const setLayouts = useCallback((newLayouts: ResponsiveLayouts<B>) => {
    setStored({
      inputs: copyInputs(newLayouts),
      generated: {} as ResponsiveLayouts<B>
    });
  }, []);

  useEffect(() => {
    const widthChanged = prevWidthRef.current !== width;
    prevWidthRef.current = width;

    // A changed breakpoints or cols config re-selects with the same width.
    const newBreakpoint = getBreakpointFromWidth(breakpoints, width);
    const newCols = getColsFromBreakpoint(newBreakpoint, colsConfig);
    if (widthChanged) onWidthChange?.(width, [10, 10], newCols, null);
    if (newCols !== cols) setCols(newCols);
    if (newBreakpoint === breakpoint) return;

    // Store only a layout that was generated; an existing one is unchanged.
    if (!layouts[newBreakpoint]) {
      const generated = findOrGenerateResponsiveLayout(
        layouts,
        breakpoints,
        newBreakpoint,
        breakpoint,
        newCols,
        compactor,
        colsConfig
      );
      setStored(prev => ({
        inputs: prev.inputs,
        generated: { ...prev.generated, [newBreakpoint]: generated }
      }));
    }
    setBreakpoint(newBreakpoint);
    onBreakpointChange?.(newBreakpoint, newCols);
    prevBreakpointRef.current = newBreakpoint;
  }, [
    width,
    breakpoints,
    colsConfig,
    maxRows,
    breakpoint,
    cols,
    layouts,
    compactor,
    onBreakpointChange,
    onWidthChange
  ]);

  // Compare the raw prop: its validated form also changes with cols.
  useEffect(() => {
    if (deepEqual(unvalidatedLayouts, prevPropsLayoutsRef.current)) return;
    setLayouts(unvalidatedLayouts);
    prevPropsLayoutsRef.current = unvalidatedLayouts;
  }, [unvalidatedLayouts, setLayouts]);

  useEffect(() => {
    const prev = prevEmittedRef.current;
    if (deepEqual(layouts, prev.layouts) && deepEqual(layout, prev.layout)) {
      return;
    }
    prevEmittedRef.current = { layout, layouts };
    onLayoutChange?.(layout, layouts);
  }, [layout, layouts, onLayoutChange]);

  return {
    layout,
    layouts,
    breakpoint,
    cols,
    setLayoutForBreakpoint,
    setLayouts,
    sortedBreakpoints
  };
}

export default useResponsiveLayout;
