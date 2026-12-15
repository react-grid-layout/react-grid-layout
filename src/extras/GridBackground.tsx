/** An SVG background that aligns with GridLayout cells. */

import * as React from "react";
import { useMemo } from "react";
import { calcGridCellDimensions } from "../core/calculate.js";
import type { GridCellConfig } from "../core/calculate.js";

export interface GridBackgroundProps extends GridCellConfig {
  /** Rows to draw, or "auto" to fill `height`. @default 10 */
  rows?: number | "auto";
  /** Height in pixels, used when rows="auto" */
  height?: number;
  /** Cell fill. @default "#e0e0e0" */
  color?: string;
  /** Cell corner radius in pixels. @default 4 */
  borderRadius?: number;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Position this behind a GridLayout with the same metrics, inside a
 * `position: relative` container.
 *
 * @example
 * ```tsx
 * <GridBackground width={width} cols={12} rowHeight={30} rows={10} />
 * <GridLayout width={width} gridConfig={{ cols: 12, rowHeight: 30 }}>
 *   {children}
 * </GridLayout>
 * ```
 */
export function GridBackground({
  width,
  cols,
  rowHeight,
  margin = [10, 10],
  containerPadding,
  rows = 10,
  height,
  color = "#e0e0e0",
  borderRadius = 4,
  className,
  style
}: GridBackgroundProps): React.ReactElement {
  const dims = useMemo(
    () =>
      calcGridCellDimensions({
        width,
        cols,
        rowHeight,
        margin,
        containerPadding
      }),
    [width, cols, rowHeight, margin, containerPadding]
  );

  const padding = containerPadding ?? margin;
  let rowCount = 10;
  if (rows !== "auto") rowCount = rows;
  else if (height) {
    rowCount = Math.ceil(
      (height - padding[1] * 2 + margin[1]) / (rowHeight + margin[1])
    );
  }
  const totalHeight =
    padding[1] * 2 + rowCount * rowHeight + (rowCount - 1) * margin[1];

  const cells = useMemo(() => {
    const rects: React.ReactElement[] = [];
    const { cellWidth, cellHeight, offsetX, offsetY, gapX, gapY } = dims;
    for (let row = 0; row < rowCount; row++) {
      for (let col = 0; col < cols; col++) {
        rects.push(
          <rect
            key={`${row}-${col}`}
            x={offsetX + col * (cellWidth + gapX)}
            y={offsetY + row * (cellHeight + gapY)}
            width={cellWidth}
            height={cellHeight}
            rx={borderRadius}
            ry={borderRadius}
            fill={color}
          />
        );
      }
    }
    return rects;
  }, [dims, rowCount, cols, borderRadius, color]);

  return (
    <svg
      className={className}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: width,
        height: totalHeight,
        pointerEvents: "none",
        ...style
      }}
      aria-hidden="true"
    >
      {cells}
    </svg>
  );
}

export default GridBackground;
