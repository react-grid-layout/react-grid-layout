import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  type ReactElement
} from "react";

import type {
  Layout,
  LayoutItem,
  Breakpoint,
  Breakpoints,
  ResponsiveLayouts,
  Compactor,
  GridDirection
} from "../../core/types.js";
import { validateResponsiveLayoutsInput } from "../../core/validation.js";
import { cloneLayout } from "../../core/layout.js";
import {
  getBreakpointFromWidth,
  getColsFromBreakpoint,
  findOrGenerateResponsiveLayout,
  getIndentationValue
} from "../../core/responsive.js";
import { compactorFor, noCompactor } from "../../core/compactors.js";
import {
  DEFAULT_BREAKPOINTS,
  DEFAULT_COLS
} from "../hooks/useResponsiveLayout.js";
import {
  deepEqual,
  eachChild,
  synchronizeLayoutWithChildren,
  useWarningScope,
  type PendingTransferSync
} from "../utils.js";
import { clampTransferredItem } from "../context/transferMath.js";
import { GridLayoutCore, type GridLayoutProps } from "./GridLayout.js";

type Margin = readonly [number, number];

export interface ResponsiveGridLayoutProps<
  B extends Breakpoint = string
> extends Omit<GridLayoutProps, "gridConfig" | "layout" | "onLayoutChange"> {
  /** Current breakpoint (auto-detected from width when omitted) */
  breakpoint?: B;
  /** Breakpoint name -> min-width */
  breakpoints?: Breakpoints<B>;
  /** Column count per breakpoint */
  cols?: Breakpoints<B>;
  layouts?: ResponsiveLayouts<B>;
  /** Default: 150 */
  rowHeight?: number;
  /** Default: Infinity */
  maxRows?: number;
  /** Fixed, or per breakpoint */
  margin?: Margin | Partial<Record<B, Margin>>;
  /** Fixed, or per breakpoint */
  containerPadding?: Margin | Partial<Record<B, Margin | null>> | null;
  /** Layout direction. Default: 'ltr' */
  direction?: GridDirection;
  onBreakpointChange?: (newBreakpoint: B, cols: number) => void;
  onLayoutChange?: (layout: Layout, layouts: ResponsiveLayouts<B>) => void;
  onWidthChange?: (
    containerWidth: number,
    margin: Margin,
    cols: number,
    containerPadding: Margin | null
  ) => void;
}

const noop = () => {};
type IndentationInput = Parameters<typeof getIndentationValue>[0];
const indentation = (value: unknown, breakpoint: Breakpoint) =>
  getIndentationValue(value as IndentationInput, breakpoint);

function ResponsiveGridLayoutInner<B extends Breakpoint = string>(
  props: ResponsiveGridLayoutProps<B>
): ReactElement {
  const {
    children,
    width,
    breakpoint: propBreakpoint,
    breakpoints = DEFAULT_BREAKPOINTS as unknown as Breakpoints<B>,
    cols: colsConfig = DEFAULT_COLS as unknown as Breakpoints<B>,
    layouts: unvalidatedLayouts = {} as ResponsiveLayouts<B>,
    rowHeight = 150,
    maxRows = Infinity,
    margin: propMargin = [10, 10] as Margin,
    containerPadding: propContainerPadding = null,
    direction,
    compactor: compactorProp,
    onBreakpointChange = noop,
    onLayoutChange = noop,
    onWidthChange = noop,
    ...restProps
  } = props;

  // RGL_W002/W007 warn once per grid, not per render.
  const warnScope = useWarningScope();
  const propsLayouts = useMemo(
    () =>
      validateResponsiveLayoutsInput(
        unvalidatedLayouts,
        colsConfig,
        maxRows,
        warnScope
      ),
    [unvalidatedLayouts, colsConfig, maxRows, warnScope]
  );

  const compactor: Compactor = compactorProp ?? compactorFor("vertical");
  const compactType = compactor.type;

  const [breakpoint, setBreakpoint] = useState<B>(
    () => propBreakpoint ?? getBreakpointFromWidth(breakpoints, width)
  );
  const [cols, setCols] = useState(() =>
    getColsFromBreakpoint(breakpoint, colsConfig)
  );
  const [layout, setLayout] = useState<Layout>(() =>
    findOrGenerateResponsiveLayout(
      propsLayouts,
      breakpoints,
      breakpoint,
      breakpoint,
      cols,
      // Keep built-in generation unchanged. Let GridLayoutCore apply a custom
      // compact function so it can report any moves on mount.
      compactor.compact === compactorFor(compactType).compact
        ? compactor
        : noCompactor,
      colsConfig
    )
  );
  const [layouts, setLayouts] = useState(propsLayouts);

  const prevWidthRef = useRef(width);
  const prevBreakpointRef = useRef(propBreakpoint);
  const prevBreakpointsRef = useRef(breakpoints);
  const prevColsRef = useRef(colsConfig);
  // The raw prop: its validated form also changes with cols, which is not a
  // prop change and must not reset the stored layouts.
  const prevLayoutsPropRef = useRef(unvalidatedLayouts);
  const prevCompactTypeRef = useRef(compactType);
  // Always current, so callbacks never read a stale closure.
  const layoutsRef = useRef(layouts);
  const pendingTransferInRef = useRef<LayoutItem | null>(null);
  const pendingTransferOutRef = useRef<string | null>(null);

  const resolvePendingTransfer = (
    kids: React.ReactNode
  ): PendingTransferSync | undefined => {
    const pendingIn = pendingTransferInRef.current;
    const pendingOut = pendingTransferOutRef.current;
    if (pendingIn === null && pendingOut === null) return undefined;
    let hasIn = false;
    let hasOut = false;
    eachChild(kids, key => {
      if (pendingIn !== null && key === pendingIn.i) hasIn = true;
      if (pendingOut !== null && key === pendingOut) hasOut = true;
    });
    if (pendingIn !== null && hasIn) pendingTransferInRef.current = null;
    if (pendingOut !== null && !hasOut) pendingTransferOutRef.current = null;
    if (pendingIn !== null || (pendingOut !== null && hasOut)) {
      return {
        add: pendingIn,
        removeId: hasOut ? pendingOut : null
      };
    }
    return undefined;
  };

  // A changed layouts prop is derived during render, so GridLayout never sees
  // the children before their layout.
  const derivedLayout = useMemo(
    () =>
      deepEqual(unvalidatedLayouts, prevLayoutsPropRef.current)
        ? null
        : findOrGenerateResponsiveLayout(
            propsLayouts,
            breakpoints,
            breakpoint,
            breakpoint,
            cols,
            compactor,
            colsConfig
          ),
    [
      unvalidatedLayouts,
      propsLayouts,
      breakpoints,
      breakpoint,
      cols,
      compactor,
      colsConfig
    ]
  );
  const effectiveLayout = derivedLayout ?? layout;

  useEffect(() => {
    if (derivedLayout === null) return;
    setLayout(derivedLayout);
    setLayouts(propsLayouts);
    layoutsRef.current = propsLayouts;
    prevLayoutsPropRef.current = unvalidatedLayouts;
  }, [derivedLayout, propsLayouts, unvalidatedLayouts]);

  const storeLayout = (next: Layout, bp: B, base = layoutsRef.current) => {
    const nextLayouts = { ...base, [bp]: next } as ResponsiveLayouts<B>;
    setLayout(next);
    setLayouts(nextLayouts);
    layoutsRef.current = nextLayouts;
    return nextLayouts;
  };

  // A new compactType re-compacts the current layout. GridLayout re-syncs on
  // it too and reports the result once, so no onLayoutChange here (RX-5).
  useEffect(() => {
    if (compactType === prevCompactTypeRef.current) return;
    storeLayout(
      compactor.compact(cloneLayout(effectiveLayout), cols),
      breakpoint
    );
    prevCompactTypeRef.current = compactType;
    // oxlint-disable-next-line react/exhaustive-deps
  }, [compactType, compactor, effectiveLayout, cols, breakpoint]);

  useEffect(() => {
    const breakpointsChanged = !deepEqual(
      breakpoints,
      prevBreakpointsRef.current
    );
    const colsChanged = !deepEqual(colsConfig, prevColsRef.current);
    if (
      width === prevWidthRef.current &&
      propBreakpoint === prevBreakpointRef.current &&
      !breakpointsChanged &&
      !colsChanged
    ) {
      return;
    }

    const newBreakpoint =
      propBreakpoint ?? getBreakpointFromWidth(breakpoints, width);
    const newCols = getColsFromBreakpoint(newBreakpoint, colsConfig);

    if (newBreakpoint !== breakpoint || breakpointsChanged || colsChanged) {
      const known = { ...layoutsRef.current } as ResponsiveLayouts<B>;
      // Preserve the current layout when the stored ones lack it.
      if (!known[breakpoint]) {
        (known as Record<B, Layout>)[breakpoint] = cloneLayout(layout);
      }
      // Re-seed from the children's data-grid only when the target layout was
      // generated by cloning another breakpoint's; a stored one is the user's
      // own state (#2110).
      const generated = !known[newBreakpoint];
      const rawPending = resolvePendingTransfer(children);
      const pendingTransfer =
        rawPending?.add != null
          ? {
              ...rawPending,
              add: clampTransferredItem(rawPending.add, newCols, maxRows)
            }
          : rawPending;
      let baseLayout = findOrGenerateResponsiveLayout(
        known,
        breakpoints,
        newBreakpoint,
        breakpoint,
        newCols,
        compactor,
        colsConfig
      );
      if (generated && pendingTransfer?.add != null) {
        const pendingId = pendingTransfer.add.i;
        baseLayout = baseLayout.map(it =>
          it.i === pendingId ? clampTransferredItem(it, newCols, maxRows) : it
        );
      }
      const newLayout = synchronizeLayoutWithChildren(
        baseLayout,
        children,
        newCols,
        compactor,
        maxRows,
        warnScope,
        generated,
        pendingTransfer
      );
      const newLayouts = storeLayout(newLayout, newBreakpoint, known);
      setBreakpoint(newBreakpoint);
      setCols(newCols);
      onBreakpointChange(newBreakpoint, newCols);
      onLayoutChange(newLayout, newLayouts);
    }

    onWidthChange(
      width,
      indentation(propMargin, newBreakpoint),
      newCols,
      propContainerPadding
        ? indentation(propContainerPadding, newBreakpoint)
        : null
    );
    prevWidthRef.current = width;
    prevBreakpointRef.current = propBreakpoint;
    prevBreakpointsRef.current = breakpoints;
    prevColsRef.current = colsConfig;
    // oxlint-disable-next-line react/exhaustive-deps
  }, [
    warnScope,
    width,
    propBreakpoint,
    breakpoints,
    colsConfig,
    maxRows,
    breakpoint,
    cols,
    layout,
    children,
    compactor,
    propMargin,
    propContainerPadding,
    onBreakpointChange,
    onLayoutChange,
    onWidthChange
  ]);

  // Retire pending transfer guards once children adopt them without a
  // simultaneous breakpoint transition (runs after the breakpoint effect so
  // simultaneous child adoption + breakpoint switches still consume the
  // pending placement first).
  useEffect(() => {
    resolvePendingTransfer(children);
  }, [children]);

  const handleLayoutChange = useCallback(
    (newLayout: Layout) => {
      onLayoutChange(newLayout, storeLayout(newLayout, breakpoint));
    },
    // oxlint-disable-next-line react/exhaustive-deps
    [breakpoint, onLayoutChange]
  );

  // Synchronous pre-callback cache sync for cross-grid transfers: purges the
  // transferred item id from all inactive breakpoints on both out and in so
  // stale entries from inactive breakpoints can never resurrect or shadow the
  // newly transferred placement before handleLayoutChange merges onto layoutsRef.
  const handleTransferCacheSync = useCallback(
    (kind: "in" | "out", item: LayoutItem, nextLayout: Layout) => {
      if (kind === "out") {
        pendingTransferOutRef.current = item.i;
      } else {
        pendingTransferInRef.current = item;
      }
      const synced: Record<string, Layout> = {};
      for (const [bp, bpLayout] of Object.entries(
        layoutsRef.current as Record<string, Layout | undefined>
      )) {
        if (!bpLayout) continue;
        synced[bp] = bpLayout.filter(l => l.i !== item.i);
      }
      synced[breakpoint] = nextLayout;
      storeLayout(nextLayout, breakpoint, synced as ResponsiveLayouts<B>);
    },
    // oxlint-disable-next-line react/exhaustive-deps
    [breakpoint]
  );

  const currentMargin = useMemo(
    () => indentation(propMargin, breakpoint),
    [propMargin, breakpoint]
  );
  const currentContainerPadding = useMemo(
    () =>
      propContainerPadding === null
        ? null
        : indentation(propContainerPadding, breakpoint),
    [propContainerPadding, breakpoint]
  );
  const gridConfig = useMemo(
    () => ({
      cols,
      rowHeight,
      maxRows,
      margin: currentMargin,
      containerPadding: currentContainerPadding,
      direction
    }),
    [
      cols,
      rowHeight,
      maxRows,
      currentMargin,
      currentContainerPadding,
      direction
    ]
  );

  return (
    <GridLayoutCore
      {...restProps}
      width={width}
      gridConfig={gridConfig}
      compactor={compactor}
      onLayoutChange={handleLayoutChange}
      layout={effectiveLayout}
      warnScope={warnScope}
      _transferBreakpoint={restProps.transferConfig ? breakpoint : undefined}
      _onTransferCacheSync={
        restProps.transferConfig ? handleTransferCacheSync : undefined
      }
    >
      {children}
    </GridLayoutCore>
  );
}

/** forwardRef so consumers can capture the container div (#2244). */
export const ResponsiveGridLayout = React.forwardRef<
  HTMLDivElement,
  ResponsiveGridLayoutProps
>(function ResponsiveGridLayout({ innerRef, ...rest }, ref) {
  return <ResponsiveGridLayoutInner {...rest} innerRef={innerRef ?? ref} />;
});

ResponsiveGridLayout.displayName = "ResponsiveGridLayout";

export default ResponsiveGridLayout;
