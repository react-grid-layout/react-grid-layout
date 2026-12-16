import React, { useState, useMemo, useCallback } from "react";
import {
  GridLayout,
  GridTransferProvider,
  useContainerWidth
} from "react-grid-layout";

const containerStyle = {
  display: "flex",
  gap: 0,
  alignItems: "flex-start"
};

const columnStyle = {
  flex: 1,
  minWidth: 0
};

const dividerStyle = {
  width: 2,
  alignSelf: "stretch",
  background: "#ddd",
  margin: "0 8px",
  flexShrink: 0
};

const headingStyle = {
  margin: "0 0 8px 0",
  textAlign: "center",
  color: "#555",
  fontWeight: 600
};

const cardStyle = {
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  height: "100%",
  gap: 4
};

const INITIAL_GRIDS = [
  {
    id: "grid-1",
    label: "Grid 1",
    layout: [
      { i: "a", x: 0, y: 0, w: 2, h: 2 },
      { i: "b", x: 2, y: 0, w: 2, h: 1 },
      { i: "c", x: 0, y: 2, w: 2, h: 1 },
      { i: "d", x: 2, y: 1, w: 2, h: 2 }
    ]
  },
  {
    id: "grid-2",
    label: "Grid 2",
    layout: [
      { i: "e", x: 0, y: 0, w: 4, h: 1 },
      { i: "f", x: 0, y: 1, w: 2, h: 2 },
      { i: "g", x: 2, y: 1, w: 2, h: 1 }
    ]
  },
  {
    id: "grid-3",
    label: "Grid 3",
    layout: [
      { i: "h", x: 0, y: 0, w: 2, h: 2 },
      { i: "i", x: 2, y: 0, w: 2, h: 2 },
      { i: "j", x: 0, y: 2, w: 4, h: 1 }
    ]
  },
  {
    id: "grid-4",
    label: "Grid 4",
    layout: [
      { i: "k", x: 0, y: 0, w: 2, h: 1 },
      { i: "l", x: 2, y: 0, w: 2, h: 2 },
      { i: "m", x: 0, y: 1, w: 2, h: 2 }
    ]
  }
];

function GridColumn({ gridId, label, layout, onLayoutChange }) {
  const { width, containerRef, mounted } = useContainerWidth();

  const transferConfig = useMemo(() => ({ gridId }), [gridId]);

  const handleLayoutChange = useCallback(
    newLayout => {
      onLayoutChange(gridId, newLayout);
    },
    [gridId, onLayoutChange]
  );

  const children = useMemo(
    () =>
      layout.map(item => (
        <div key={item.i}>
          <div style={cardStyle}>
            <span className="text">{item.i}</span>
          </div>
        </div>
      )),
    [layout]
  );

  return (
    <div style={columnStyle} ref={containerRef}>
      <h4 style={headingStyle}>
        {label} ({layout.length})
      </h4>
      {mounted && (
        <GridLayout
          className="layout"
          width={width}
          layout={layout}
          gridConfig={{ cols: 4, rowHeight: 40 }}
          transferConfig={transferConfig}
          onLayoutChange={handleLayoutChange}
          style={{ minHeight: 200, background: "#f8f8f8" }}
        >
          {children}
        </GridLayout>
      )}
    </div>
  );
}

export default function CrossGridDragLayout() {
  const [grids, setGrids] = useState(INITIAL_GRIDS);

  const handleLayoutChange = useCallback((gridId, nextLayout) => {
    setGrids(prev =>
      prev.map(g => (g.id === gridId ? { ...g, layout: nextLayout } : g))
    );
  }, []);

  const handleTransfer = useCallback(ev => {
    setGrids(prev =>
      prev.map(g => {
        if (g.id === ev.fromGridId) return { ...g, layout: ev.sourceLayout };
        if (g.id === ev.toGridId) return { ...g, layout: ev.targetLayout };
        return g;
      })
    );
  }, []);

  const handleReset = useCallback(() => {
    setGrids(INITIAL_GRIDS);
  }, []);

  return (
    <div>
      <div style={{ marginBottom: 12 }}>
        <button type="button" onClick={handleReset}>
          Reset Grids
        </button>
      </div>
      <GridTransferProvider onTransfer={handleTransfer}>
        <div style={containerStyle}>
          {grids.map((grid, idx) => (
            <React.Fragment key={grid.id}>
              {idx > 0 && <div style={dividerStyle} />}
              <GridColumn
                gridId={grid.id}
                label={grid.label}
                layout={grid.layout}
                onLayoutChange={handleLayoutChange}
              />
            </React.Fragment>
          ))}
        </div>
      </GridTransferProvider>
    </div>
  );
}

if (process.env.STATIC_EXAMPLES === true) {
  import("../test-hook.jsx").then(fn => fn.default(CrossGridDragLayout));
}
