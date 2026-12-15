import React from "react";
import {
  Responsive,
  useContainerWidth,
  getCompactor,
  absoluteStrategy,
  transformStrategy,
  createScaledStrategy
} from "react-grid-layout";

/**
 * Example-only wrapper that measures container width with useContainerWidth
 * and maps classic demo props onto v3 GridLayout / Responsive props.
 */
export default function withWidth(GridComponent) {
  const isResponsive = GridComponent === Responsive;
  return function MeasuredGrid(props) {
    const {
      measureBeforeMount = false,
      cols,
      rowHeight,
      margin,
      containerPadding,
      maxRows,
      isDraggable,
      isResizable,
      isBounded,
      draggableHandle,
      draggableCancel,
      resizeHandles,
      compactType,
      preventCollision,
      allowOverlap,
      useCSSTransforms = true,
      transformScale = 1,
      isDroppable,
      compactor,
      positionStrategy,
      gridConfig,
      dragConfig,
      resizeConfig,
      dropConfig,
      ...rest
    } = props;
    const { width, containerRef, mounted } = useContainerWidth({
      measureBeforeMount
    });
    const resolvedCompactor =
      compactor ??
      getCompactor(
        compactType === undefined ? "vertical" : compactType,
        Boolean(allowOverlap),
        Boolean(preventCollision)
      );
    const resolvedStrategy =
      positionStrategy ??
      (!useCSSTransforms
        ? absoluteStrategy
        : transformScale !== 1
          ? createScaledStrategy(transformScale)
          : transformStrategy);
    const configProps = isResponsive
      ? {
          ...(cols !== undefined && { cols }),
          ...(rowHeight !== undefined && { rowHeight }),
          ...(margin !== undefined && { margin }),
          ...(containerPadding !== undefined && { containerPadding }),
          ...(maxRows !== undefined && { maxRows })
        }
      : {
          gridConfig: {
            ...(cols !== undefined && { cols }),
            ...(rowHeight !== undefined && { rowHeight }),
            ...(margin !== undefined && { margin }),
            ...(containerPadding !== undefined && { containerPadding }),
            ...(maxRows !== undefined && { maxRows }),
            ...gridConfig
          }
        };
    return (
      <div ref={containerRef}>
        {(!measureBeforeMount || mounted) && (
          <GridComponent
            {...rest}
            {...configProps}
            width={width}
            compactor={resolvedCompactor}
            positionStrategy={resolvedStrategy}
            dragConfig={{
              ...(isDraggable !== undefined && { enabled: isDraggable }),
              ...(isBounded !== undefined && { bounded: isBounded }),
              ...(draggableHandle !== undefined && { handle: draggableHandle }),
              ...(draggableCancel !== undefined && { cancel: draggableCancel }),
              ...dragConfig
            }}
            resizeConfig={{
              ...(isResizable !== undefined && { enabled: isResizable }),
              ...(resizeHandles !== undefined && { handles: resizeHandles }),
              ...resizeConfig
            }}
            dropConfig={{
              ...(isDroppable !== undefined && { enabled: isDroppable }),
              ...dropConfig
            }}
          />
        )}
      </div>
    );
  };
}
