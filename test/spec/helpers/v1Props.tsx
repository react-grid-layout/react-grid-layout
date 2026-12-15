/**
 * Test-only adapter: renders the v3 GridLayout / ResponsiveGridLayout from the
 * flat v1-style props that many behavioral tests are written in, so those
 * tests keep exercising the real v3 components (v3 ships no such wrapper).
 */
import React from "react";
import GridLayout from "../../../src/react/components/GridLayout";
import ResponsiveGridLayout from "../../../src/react/components/ResponsiveGridLayout";
import { useContainerWidth } from "../../../src/react/hooks/useContainerWidth";
import { compactorFor } from "../../../src/core/compactors";
import {
  absoluteStrategy,
  createScaledStrategy,
  transformStrategy
} from "../../../src/core/position";
import {
  containerBounds,
  defaultConstraints
} from "../../../src/core/constraints";

function strategyFor(useCSSTransforms = true, transformScale = 1) {
  if (!useCSSTransforms) return absoluteStrategy;
  return transformScale !== 1
    ? createScaledStrategy(transformScale)
    : transformStrategy;
}

function sharedConfigs(props: any) {
  const {
    compactType = "vertical",
    preventCollision = false,
    allowOverlap = false,
    isDraggable = true,
    isBounded = false,
    draggableHandle,
    draggableCancel,
    allowMobileScroll,
    isResizable = true,
    resizeHandles = ["se"],
    resizeHandle,
    isDroppable = false,
    useCSSTransforms,
    transformScale
  } = props;
  return {
    dragConfig: {
      enabled: isDraggable,
      bounded: isBounded,
      handle: draggableHandle,
      cancel: draggableCancel,
      allowMobileScroll
    },
    resizeConfig: {
      enabled: isResizable,
      handles: resizeHandles,
      handleComponent: resizeHandle
    },
    dropConfig: { enabled: isDroppable },
    positionStrategy: strategyFor(useCSSTransforms, transformScale),
    compactor: compactorFor(compactType, allowOverlap, preventCollision)
  };
}

export function ReactGridLayout(props: any) {
  const {
    children,
    width,
    cols = 12,
    rowHeight = 150,
    maxRows = Infinity,
    margin = [10, 10],
    containerPadding = null,
    layout,
    droppingItem,
    isBounded = false,
    autoSize,
    className,
    style,
    innerRef,
    onLayoutChange,
    onDragStart,
    onDrag,
    onDragStop,
    onResizeStart,
    onResize,
    onResizeStop,
    onDrop,
    onDropDragOver
  } = props;
  const shared = sharedConfigs(props);
  return (
    <GridLayout
      width={width}
      gridConfig={{ cols, rowHeight, maxRows, margin, containerPadding }}
      {...shared}
      // v1 started a drag on the first pixel of movement.
      dragConfig={{ ...shared.dragConfig, threshold: 0 }}
      constraints={
        isBounded ? [...defaultConstraints, containerBounds] : undefined
      }
      layout={layout}
      droppingItem={droppingItem}
      autoSize={autoSize}
      className={className}
      style={style}
      innerRef={innerRef}
      onLayoutChange={onLayoutChange}
      onDragStart={onDragStart}
      onDrag={onDrag}
      onDragStop={onDragStop}
      onResizeStart={onResizeStart}
      onResize={onResize}
      onResizeStop={onResizeStop}
      onDrop={onDrop}
      onDropDragOver={onDropDragOver}
    >
      {children}
    </GridLayout>
  );
}

export const ResponsiveReactGridLayout = React.forwardRef<HTMLDivElement, any>(
  function ResponsiveReactGridLayoutAdapter(props, ref) {
    const {
      children,
      width,
      breakpoint,
      breakpoints,
      cols,
      layouts,
      onBreakpointChange,
      onLayoutChange,
      onWidthChange,
      rowHeight,
      maxRows,
      margin,
      containerPadding,
      droppingItem,
      autoSize,
      className,
      style,
      innerRef,
      onDragStart,
      onDrag,
      onDragStop,
      onResizeStart,
      onResize,
      onResizeStop,
      onDrop,
      onDropDragOver
    } = props;
    return (
      <ResponsiveGridLayout
        width={width}
        breakpoint={breakpoint}
        breakpoints={breakpoints}
        cols={cols}
        layouts={layouts}
        rowHeight={rowHeight}
        maxRows={maxRows}
        margin={margin}
        containerPadding={containerPadding}
        {...sharedConfigs(props)}
        droppingItem={droppingItem}
        autoSize={autoSize}
        className={className}
        style={style}
        innerRef={innerRef ?? ref}
        onBreakpointChange={onBreakpointChange}
        onLayoutChange={onLayoutChange}
        onWidthChange={onWidthChange}
        onDragStart={onDragStart}
        onDrag={onDrag}
        onDragStop={onDragStop}
        onResizeStart={onResizeStart}
        onResize={onResize}
        onResizeStop={onResizeStop}
        onDrop={onDrop}
        onDropDragOver={onDropDragOver}
      >
        {children}
      </ResponsiveGridLayout>
    );
  }
);

/** HOC over useContainerWidth, in the shape the v1 WidthProvider had. */
export function WidthProvider(Composed: React.ComponentType<any>) {
  function WithWidth(props: any) {
    const { measureBeforeMount = false, className, style, ...rest } = props;
    const { width, mounted, containerRef } = useContainerWidth({
      measureBeforeMount
    });
    if (measureBeforeMount && !mounted) {
      return (
        <div
          className={[className, "react-grid-layout"].filter(Boolean).join(" ")}
          style={style}
          ref={containerRef}
        />
      );
    }
    return (
      <Composed
        innerRef={containerRef}
        className={className}
        style={style}
        {...rest}
        width={width}
      />
    );
  }
  WithWidth.displayName = `WidthProvider(${Composed.displayName || Composed.name || "Component"})`;
  return WithWidth;
}

export default ReactGridLayout;
