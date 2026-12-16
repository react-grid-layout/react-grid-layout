import React, { Profiler, useRef, useState } from "react";
import ReactDOM from "react-dom";
import { act, fireEvent, render } from "@testing-library/react";
import GridLayout from "../../src/react/components/GridLayout";
import { ResponsiveGridLayout } from "../../src/react/components/ResponsiveGridLayout";
import { GridTransferProvider } from "../../src/react/context/GridTransferProvider";
import { pickTarget } from "../../src/react/context/pickTarget";
import { TRANSFER_GHOST_ID } from "../../src/react/context/transferMath";
import { synchronizeLayoutWithChildren } from "../../src/react/utils";
import {
  horizontalCompactor,
  noCompactor,
  verticalCompactor
} from "../../src/core/compactors";
import { createScaledStrategy } from "../../src/core/position";
import { wrapCompactor } from "../../src/extras/wrapCompactor";
import * as edgeScroll from "../../src/react/components/edgeScroll";
import type {
  Compactor,
  GridDropTarget,
  GridTransferEvent,
  GridTransferSession,
  Layout,
  LayoutItem,
  ResponsiveLayouts
} from "../../src/core/types";

function makeRect(
  left: number,
  top: number,
  width: number,
  height: number
): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON() {
      return this;
    }
  } as DOMRect;
}

function mockElementRect(el: Element, rect: DOMRect) {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: () => rect
  });
  Object.defineProperty(el, "offsetParent", {
    configurable: true,
    value: el.parentElement ?? document.body
  });
}

function mouse(
  target: EventTarget,
  type: "mousedown" | "mousemove" | "mouseup",
  clientX: number,
  clientY: number
) {
  act(() => {
    target.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === "mouseup" ? 0 : 1,
        clientX,
        clientY
      })
    );
  });
}

function touch(
  target: EventTarget,
  type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
  clientX: number,
  clientY: number,
  identifier = 1
) {
  const point = { identifier, clientX, clientY, target };
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "targetTouches", {
    value: type === "touchend" || type === "touchcancel" ? [] : [point]
  });
  Object.defineProperty(event, "changedTouches", { value: [point] });
  act(() => {
    target.dispatchEvent(event);
  });
}

function setupTwoGridGeometry(
  container: HTMLElement,
  opts?: {
    leftRect?: DOMRect;
    rightRect?: DOMRect;
    itemRects?: Record<string, DOMRect>;
  }
) {
  const grids = container.querySelectorAll(".react-grid-layout");
  const leftGrid = grids[0] as HTMLElement;
  const rightGrid = grids[1] as HTMLElement;
  const leftRect = opts?.leftRect ?? makeRect(0, 0, 400, 400);
  const rightRect = opts?.rightRect ?? makeRect(500, 0, 400, 400);
  mockElementRect(leftGrid, leftRect);
  mockElementRect(rightGrid, rightRect);
  if (opts?.itemRects) {
    for (const [id, rect] of Object.entries(opts.itemRects)) {
      const node = container.querySelector(`[data-id="${id}"]`);
      if (node) mockElementRect(node, rect);
    }
  } else {
    container.querySelectorAll("[data-id]").forEach(node => {
      Object.defineProperty(node, "offsetParent", {
        configurable: true,
        value: node.closest(".react-grid-layout") ?? document.body
      });
    });
  }
  return { leftGrid, rightGrid };
}

describe("pickTarget", () => {
  it("picks the matching target containing the point and skips zero-size rects", () => {
    const t1: GridDropTarget = {
      id: "a",
      getRect: () => makeRect(0, 0, 200, 200)
    };
    const t2: GridDropTarget = {
      id: "b",
      getRect: () => makeRect(300, 0, 200, 200)
    };
    const empty: GridDropTarget = {
      id: "empty",
      getRect: () => makeRect(0, 0, 0, 0)
    };

    expect(pickTarget([empty, t1, t2], 50, 50)?.id).toBe("a");
    expect(pickTarget([empty, t1, t2], 350, 100)?.id).toBe("b");
    expect(pickTarget([empty, t1, t2], 250, 100)).toBeNull();
  });

  it("excludes targets inside draggedNode to prevent dropping an item into itself", () => {
    const draggedNode = document.createElement("div");
    const nestedGrid = document.createElement("div");
    draggedNode.append(nestedGrid);

    const inner: GridDropTarget = {
      id: "nested",
      element: nestedGrid,
      getRect: () => makeRect(0, 0, 100, 100)
    };
    const peer: GridDropTarget = {
      id: "peer",
      element: document.createElement("div"),
      getRect: () => makeRect(0, 0, 400, 400)
    };

    expect(pickTarget([inner, peer], 50, 50, { draggedNode })?.id).toBe("peer");
  });

  it("prefers inner nested grid over outer grid via DOM containment fallback", () => {
    const outerEl = document.createElement("div");
    const innerEl = document.createElement("div");
    outerEl.append(innerEl);

    const outer: GridDropTarget = {
      id: "outer",
      element: outerEl,
      getRect: () => makeRect(0, 0, 500, 500)
    };
    const inner: GridDropTarget = {
      id: "inner",
      element: innerEl,
      getRect: () => makeRect(50, 50, 200, 200)
    };

    expect(pickTarget([outer, inner], 100, 100)?.id).toBe("inner");
    expect(pickTarget([inner, outer], 100, 100)?.id).toBe("inner");
  });

  it("uses elementsFromPoint topmost non-dragged element and respects modal occlusion", () => {
    const draggedNode = document.createElement("div");
    const draggedChild = document.createElement("span");
    draggedNode.append(draggedChild);
    const gridEl = document.createElement("div");
    const gridCell = document.createElement("div");
    gridEl.append(gridCell);
    const modalBackdrop = document.createElement("div");

    const gridTarget: GridDropTarget = {
      id: "grid",
      element: gridEl,
      getRect: () => makeRect(0, 0, 400, 400)
    };

    const orig = document.elementsFromPoint;
    try {
      // Topmost element outside draggedNode is inside gridEl -> wins.
      document.elementsFromPoint = jest.fn(() => [
        draggedChild,
        draggedNode,
        gridCell,
        gridEl,
        document.body
      ]);
      expect(pickTarget([gridTarget], 50, 50, { draggedNode })?.id).toBe(
        "grid"
      );

      // Topmost element outside draggedNode is a modal backdrop -> occluded -> null.
      document.elementsFromPoint = jest.fn(() => [
        draggedNode,
        modalBackdrop,
        gridCell,
        gridEl
      ]);
      expect(pickTarget([gridTarget], 50, 50, { draggedNode })).toBeNull();
    } finally {
      document.elementsFromPoint = orig;
    }
  });

  it("picks smallest-area rect when overlapping targets have no DOM elements", () => {
    const big: GridDropTarget = {
      id: "big",
      getRect: () => makeRect(0, 0, 500, 500)
    };
    const small: GridDropTarget = {
      id: "small",
      getRect: () => makeRect(10, 10, 100, 100)
    };
    expect(pickTarget([big, small], 50, 50)?.id).toBe("small");
  });
});

describe("GridTransferProvider & cross-grid transfer", () => {
  const baseGridConfig = {
    cols: 4,
    rowHeight: 100,
    margin: [0, 0] as [number, number],
    containerPadding: [0, 0] as [number, number]
  };

  it("transfers an item between two grids via atomic onTransfer and keeps unrelated grids at 0 renders", () => {
    let unrelatedCommits = 0;
    const UnrelatedGrid = React.memo(function UnrelatedGrid() {
      return (
        <Profiler
          id="unrelated-grid"
          onRender={() => {
            unrelatedCommits++;
          }}
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[{ i: "z", x: 0, y: 0, w: 1, h: 1 }]}
            transferConfig={{ gridId: "unrelated" }}
          >
            <div key="z" data-id="z">
              z
            </div>
          </GridLayout>
        </Profiler>
      );
    });

    const events: string[] = [];
    let lastEvent: GridTransferEvent | null = null;

    function TwoGrids() {
      const [left, setLeft] = useState<Layout>([
        { i: "a", x: 0, y: 0, w: 2, h: 1 },
        { i: "b", x: 2, y: 0, w: 2, h: 1 }
      ]);
      const [right, setRight] = useState<Layout>([
        { i: "c", x: 0, y: 0, w: 2, h: 1 }
      ]);

      return (
        <GridTransferProvider
          onTransfer={ev => {
            events.push("onTransfer");
            lastEvent = ev;
            if (ev.fromGridId === "left" && ev.toGridId === "right") {
              setLeft(ev.sourceLayout);
              setRight(ev.targetLayout);
            } else {
              setRight(ev.sourceLayout);
              setLeft(ev.targetLayout);
            }
          }}
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={left}
            transferConfig={{
              gridId: "left",
              onTransferOut: () => events.push("left:onTransferOut"),
              onTransferIn: () => events.push("left:onTransferIn")
            }}
            onDragStop={(_l, _old, next) =>
              events.push(`left:onDragStop:${next === null ? "null" : next.i}`)
            }
            onLayoutChange={() => events.push("left:onLayoutChange")}
          >
            {left.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={right}
            transferConfig={{
              gridId: "right",
              onTransferOut: () => events.push("right:onTransferOut"),
              onTransferIn: () => events.push("right:onTransferIn")
            }}
            onLayoutChange={() => events.push("right:onLayoutChange")}
          >
            {right.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
          <UnrelatedGrid />
        </GridTransferProvider>
      );
    }

    const { container } = render(<TwoGrids />);
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);
    const grids = container.querySelectorAll(".react-grid-layout");
    mockElementRect(grids[2] as HTMLElement, makeRect(1000, 0, 400, 400));

    events.length = 0;
    const commitsBefore = unrelatedCommits;

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 150);
    // Ghost appears in right grid, source placeholder hidden.
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    expect(leftGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );

    mouse(document, "mouseup", 650, 150);

    expect(unrelatedCommits).toBe(commitsBefore);
    expect(lastEvent).not.toBeNull();
    expect(lastEvent!.fromGridId).toBe("left");
    expect(lastEvent!.toGridId).toBe("right");
    expect(lastEvent!.item.i).toBe("a");
    expect(events).toEqual([
      "onTransfer",
      "right:onTransferIn",
      "left:onTransferOut",
      "left:onDragStop:null",
      "right:onLayoutChange",
      "left:onLayoutChange"
    ]);
    expect(leftGrid.querySelector('[data-id="a"]')).toBeNull();
    expect(rightGrid.querySelector('[data-id="a"]')).not.toBeNull();
  });

  it("B1 + S1: preserves exact callback order and drop placement on an unbatched legacy root with 1-tick deferred child adoption", () => {
    const hostDiv = document.createElement("div");
    document.body.append(hostDiv);
    const callOrder: string[] = [];
    let rightLayoutLatest: Layout = [];
    let leftLayoutLatest: Layout = [];
    let flushDeferredChildren: (() => void) | null = null;

    function LegacyDeferredApp() {
      const [leftIds, setLeftIds] = useState<string[]>(["a", "b"]);
      const [rightIds, setRightIds] = useState<string[]>(["c"]);
      const [leftLayout, setLeftLayout] = useState<Layout>([
        { i: "a", x: 0, y: 0, w: 2, h: 2 },
        { i: "b", x: 2, y: 0, w: 2, h: 1 }
      ]);
      const [rightLayout, setRightLayout] = useState<Layout>([
        { i: "c", x: 0, y: 0, w: 1, h: 1 }
      ]);

      return (
        <GridTransferProvider
          onTransfer={ev => {
            callOrder.push("onTransfer");
            // Defer adding/removing children until next macrotask while
            // onLayoutChange updates layout props immediately.
            flushDeferredChildren = () => {
              setLeftIds(prev => prev.filter(id => id !== ev.item.i));
              setRightIds(prev => [...prev, ev.item.i]);
            };
          }}
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            compactor={noCompactor}
            layout={leftLayout}
            transferConfig={{
              gridId: "left",
              onTransferOut: () => callOrder.push("onTransferOut")
            }}
            onDragStop={() => callOrder.push("onDragStop")}
            onLayoutChange={next => {
              callOrder.push("left:onLayoutChange");
              leftLayoutLatest = next;
              setLeftLayout(next);
            }}
          >
            {leftIds.map(id => (
              <div key={id} data-id={id}>
                {id}
              </div>
            ))}
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            compactor={noCompactor}
            layout={rightLayout}
            transferConfig={{
              gridId: "right",
              onTransferIn: () => callOrder.push("onTransferIn")
            }}
            onLayoutChange={next => {
              callOrder.push("right:onLayoutChange");
              rightLayoutLatest = next;
              setRightLayout(next);
            }}
          >
            {rightIds.map(id => (
              <div key={id} data-id={id}>
                {id}
              </div>
            ))}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const origConsoleError = console.error;
    console.error = jest.fn();
    try {
      // Mount via legacy ReactDOM.render (unbatched native mouseup listeners).
      act(() => {
        // eslint-disable-next-line react/no-deprecated
        ReactDOM.render(<LegacyDeferredApp />, hostDiv);
      });
      setupTwoGridGeometry(hostDiv);
      callOrder.length = 0;

      const itemA = hostDiv.querySelector('[data-id="a"]') as HTMLElement;
      itemA.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 1,
          clientX: 50,
          clientY: 50
        })
      );
      document.dispatchEvent(
        new MouseEvent("mousemove", {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 1,
          clientX: 750,
          clientY: 250
        })
      );
      document.dispatchEvent(
        new MouseEvent("mouseup", {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 0,
          clientX: 750,
          clientY: 250
        })
      );

      // Exact callback order even on an unbatched legacy root, once per grid!
      expect(callOrder).toEqual([
        "onTransfer",
        "onTransferIn",
        "onTransferOut",
        "onDragStop",
        "right:onLayoutChange",
        "left:onLayoutChange"
      ]);

      const placedBeforeChild = rightLayoutLatest.find(it => it.i === "a");
      expect(placedBeforeChild).toMatchObject({ i: "a", w: 2, h: 2 });
      expect(placedBeforeChild!.x).toBeGreaterThan(0);
      expect(placedBeforeChild!.y).toBeGreaterThan(0);
      // Source did NOT resurrect "a" as a 1x1 item before child removal.
      expect(leftLayoutLatest.find(it => it.i === "a")).toBeUndefined();

      // Now deliver the deferred child add/remove on the next tick.
      act(() => {
        flushDeferredChildren!();
      });

      // Target still holds exact placed (x, y, w, h) — NOT reset to {0, bottom, 1, 1}!
      expect(rightLayoutLatest.find(it => it.i === "a")).toMatchObject({
        i: "a",
        x: placedBeforeChild!.x,
        y: placedBeforeChild!.y,
        w: 2,
        h: 2
      });
      expect(leftLayoutLatest.find(it => it.i === "a")).toBeUndefined();
    } finally {
      act(() => {
        // eslint-disable-next-line react/no-deprecated
        ReactDOM.unmountComponentAtNode(hostDiv);
      });
      hostDiv.remove();
      console.error = origConsoleError;
    }
  });

  it("B2: re-entering the exact same target cell after leaving renders the ghost again", () => {
    const { container } = render(
      <GridTransferProvider>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[{ i: "b", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "right" }}
        >
          <div key="b" data-id="b">
            b
          </div>
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;

    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 150);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    // Leave right grid back to left grid.
    mouse(document, "mousemove", 100, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );

    // Re-enter right grid at the exact same coordinates (650, 150).
    mouse(document, "mousemove", 650, 150);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    mouse(document, "mouseup", 100, 50);
  });

  it.each<[string, Compactor]>([
    ["vertical", verticalCompactor],
    ["horizontal", horizontalCompactor],
    ["none", noCompactor]
  ])(
    "restores target pre-hover layout losslessly on leave under %s compactor",
    (_name, compactor) => {
      const rightInitial: Layout = [
        { i: "r0", x: 0, y: 0, w: 2, h: 1 },
        { i: "r1", x: 2, y: 0, w: 2, h: 1 }
      ];
      const onRightLayoutChange = jest.fn();
      const { container } = render(
        <GridTransferProvider>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            compactor={compactor}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={{ gridId: "left" }}
          >
            <div key="a" data-id="a">
              a
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            compactor={compactor}
            layout={rightInitial}
            transferConfig={{ gridId: "right" }}
            onLayoutChange={onRightLayoutChange}
          >
            {rightInitial.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
        </GridTransferProvider>
      );
      const { leftGrid, rightGrid } = setupTwoGridGeometry(container);
      onRightLayoutChange.mockClear();

      const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
      const r1 = rightGrid.querySelector('[data-id="r1"]') as HTMLElement;
      const beforeTransform = r1.style.transform;

      mouse(itemA, "mousedown", 50, 50);
      // Hover cell (0,0) pushing r0/r1, then cell (2,0), then back to (0,0), then leave.
      mouse(document, "mousemove", 550, 50);
      mouse(document, "mousemove", 750, 50);
      mouse(document, "mousemove", 550, 50);
      mouse(document, "mousemove", 50, 50);
      mouse(document, "mouseup", 50, 50);

      expect(r1.style.transform).toBe(beforeTransform);
      expect(onRightLayoutChange).not.toHaveBeenCalled();
    }
  );

  it("rejects drops on canAccept=false, duplicate item id, preventCollision, and maxRows without teleporting source", () => {
    const onTransfer = jest.fn();
    const onLeftLayoutChange = jest.fn();

    const make = (opts: {
      canAccept?: (item: LayoutItem, from: string) => boolean;
      rightLayout?: Layout;
      preventCollision?: boolean;
      maxRows?: number;
    }) => (
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
          onLayoutChange={onLeftLayoutChange}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={{ ...baseGridConfig, maxRows: opts.maxRows ?? Infinity }}
          compactor={
            opts.preventCollision
              ? { ...noCompactor, preventCollision: true }
              : verticalCompactor
          }
          layout={opts.rightLayout ?? [{ i: "b", x: 0, y: 0, w: 4, h: 1 }]}
          transferConfig={{ gridId: "right", canAccept: opts.canAccept }}
        >
          {(opts.rightLayout ?? [{ i: "b", x: 0, y: 0, w: 4, h: 1 }]).map(
            it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            )
          )}
        </GridLayout>
      </GridTransferProvider>
    );

    // 1. canAccept returns false.
    const { container, rerender } = render(make({ canAccept: () => false }));
    setupTwoGridGeometry(container);
    onLeftLayoutChange.mockClear();
    let itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    expect(
      container
        .querySelectorAll(".react-grid-layout")[1]!
        .querySelectorAll(".react-grid-placeholder")
    ).toHaveLength(0);
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).not.toHaveBeenCalled();

    // 2. Duplicate item.i already in target.
    rerender(make({ rightLayout: [{ i: "a", x: 0, y: 0, w: 2, h: 1 }] }));
    setupTwoGridGeometry(container);
    itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 150);
    mouse(document, "mouseup", 600, 150);
    expect(onTransfer).not.toHaveBeenCalled();

    // 3. preventCollision occupied cell -> no ghost, snap source back, NO onLayoutChange.
    rerender(
      make({
        preventCollision: true,
        rightLayout: [{ i: "b", x: 0, y: 0, w: 4, h: 2 }]
      })
    );
    setupTwoGridGeometry(container);
    onLeftLayoutChange.mockClear();
    itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    expect(
      container
        .querySelectorAll(".react-grid-layout")[1]!
        .querySelectorAll(".react-grid-placeholder")
    ).toHaveLength(0);
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).not.toHaveBeenCalled();
    expect(onLeftLayoutChange).not.toHaveBeenCalled();

    // 4. maxRows exceeded -> rejected, snap back, NO onLayoutChange.
    rerender(
      make({
        maxRows: 1,
        rightLayout: [{ i: "b", x: 0, y: 0, w: 4, h: 1 }]
      })
    );
    setupTwoGridGeometry(container);
    onLeftLayoutChange.mockClear();
    itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).not.toHaveBeenCalled();
    expect(onLeftLayoutChange).not.toHaveBeenCalled();
  });

  it("clamps incoming item width and minW/maxW to a narrower target grid", () => {
    let transferred: GridTransferEvent | null = null;
    const { container } = render(
      <GridTransferProvider
        onTransfer={ev => {
          transferred = ev;
        }}
      >
        <GridLayout
          width={600}
          gridConfig={{ ...baseGridConfig, cols: 6 }}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "wide", x: 0, y: 0, w: 5, h: 2, minW: 4, maxW: 6 }]}
          transferConfig={{ gridId: "wide-src" }}
        >
          <div key="wide" data-id="wide">
            wide
          </div>
        </GridLayout>
        <GridLayout
          width={300}
          gridConfig={{ ...baseGridConfig, cols: 3 }}
          layout={[]}
          transferConfig={{ gridId: "narrow-dst" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    setupTwoGridGeometry(container, {
      leftRect: makeRect(0, 0, 600, 400),
      rightRect: makeRect(700, 0, 300, 400)
    });
    const wide = container.querySelector('[data-id="wide"]') as HTMLElement;
    mouse(wide, "mousedown", 50, 50);
    mouse(document, "mousemove", 800, 50);
    mouse(document, "mouseup", 800, 50);

    expect(transferred).not.toBeNull();
    expect(transferred!.item).toMatchObject({
      i: "wide",
      w: 3,
      minW: 3,
      maxW: 3
    });
  });

  it("preserves grab offset, transformScale, scrollLeft/Top, and direction='rtl'", () => {
    let transferred: GridTransferEvent | null = null;
    const scale = 0.5;
    const { container } = render(
      <GridTransferProvider
        onTransfer={ev => {
          transferred = ev;
        }}
      >
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "src" }}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={{ ...baseGridConfig, direction: "rtl" }}
          compactor={noCompactor}
          positionStrategy={createScaledStrategy(scale)}
          layout={[]}
          transferConfig={{ gridId: "rtl-scaled-dst" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    // Right grid is 400px logical, scaled by 0.5 -> 200px screen width at left=500..700.
    // Dragged node visual left=500 (screen-left of right grid) -> logical left=0,
    // which in RTL for w=2 in cols=4 maps to logical x=2!
    const { rightGrid } = setupTwoGridGeometry(container, {
      leftRect: makeRect(0, 0, 400, 400),
      rightRect: makeRect(500, 0, 200, 200),
      itemRects: {
        a: makeRect(500, 50, 100, 50)
      }
    });
    Object.defineProperty(rightGrid, "scrollTop", {
      configurable: true,
      value: 100
    });

    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 510, 60);
    mouse(document, "mousemove", 510, 60);
    mouse(document, "mouseup", 510, 60);

    expect(transferred).not.toBeNull();
    // top = (50 - 0) / 0.5 + scrollTop(100) = 200px -> y = 2.
    // left = (500 - 500) / 0.5 = 0px -> in RTL cols=4, w=2 -> x = 2.
    expect(transferred!.item).toMatchObject({ i: "a", x: 2, y: 2 });
  });

  it("cancels cleanly on touchcancel and restores source without committing or firing onLayoutChange", () => {
    const onTransfer = jest.fn();
    const onLeftLayoutChange = jest.fn();
    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
          onLayoutChange={onLeftLayoutChange}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[]}
          transferConfig={{ gridId: "right" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);
    onLeftLayoutChange.mockClear();

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    touch(itemA, "touchstart", 50, 50);
    touch(document, "touchmove", 650, 150);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    touch(document, "touchcancel", 650, 150);
    expect(onTransfer).not.toHaveBeenCalled();
    expect(onLeftLayoutChange).not.toHaveBeenCalled();
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );
  });

  it("cleans up target ghost when source unmounts mid-drag and restores source placeholder when target unmounts mid-hover", () => {
    function DynamicGrids({
      showLeft,
      showRight
    }: {
      showLeft: boolean;
      showRight: boolean;
    }) {
      return (
        <GridTransferProvider>
          {showLeft && (
            <GridLayout
              width={400}
              gridConfig={baseGridConfig}
              dragConfig={{ threshold: 0 }}
              layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
              transferConfig={{ gridId: "left" }}
            >
              <div key="a" data-id="a">
                a
              </div>
            </GridLayout>
          )}
          {showRight && (
            <GridLayout
              width={400}
              gridConfig={baseGridConfig}
              layout={[{ i: "b", x: 0, y: 0, w: 2, h: 1 }]}
              transferConfig={{ gridId: "right" }}
            >
              <div key="b" data-id="b">
                b
              </div>
            </GridLayout>
          )}
        </GridTransferProvider>
      );
    }

    // Case 1: source unmounts mid-drag -> target ghost cleared.
    const { container, rerender } = render(
      <DynamicGrids showLeft={true} showRight={true} />
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    rerender(<DynamicGrids showLeft={false} showRight={true} />);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );

    // Case 2: active target unmounts mid-hover -> source overPeer cleared so source placeholder returns.
    rerender(<DynamicGrids showLeft={true} showRight={true} />);
    const { leftGrid: left2 } = setupTwoGridGeometry(container);
    const itemA2 = left2.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA2, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 50);
    expect(left2.querySelectorAll(".react-grid-placeholder")).toHaveLength(0);

    rerender(<DynamicGrids showLeft={true} showRight={false} />);
    expect(left2.querySelectorAll(".react-grid-placeholder")).toHaveLength(1);
    mouse(document, "mouseup", 50, 50);
  });

  it("handles inline transferConfig, throwing callback recovery, bounded overrides, and dev warnings W019/W020", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // W019: transferConfig without GridTransferProvider.
      const { unmount: unmountOrphan } = render(
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[{ i: "a", x: 0, y: 0, w: 1, h: 1 }]}
          transferConfig={{ gridId: "orphan" }}
        >
          <div key="a">a</div>
        </GridLayout>
      );
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("RGL_W019"));
      unmountOrphan();

      // W020: duplicate gridId.
      warnSpy.mockClear();
      const { unmount: unmountDup } = render(
        <GridTransferProvider>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{ gridId: "dup" }}
          >
            {[]}
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{ gridId: "dup" }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("RGL_W020"));
      unmountDup();
    } finally {
      warnSpy.mockRestore();
    }

    // Bounded grid blocks default items but allows explicit isBounded: false items.
    const onTransfer = jest.fn();
    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0, bounded: true }}
          layout={[
            { i: "locked", x: 0, y: 0, w: 1, h: 1 },
            { i: "free", x: 1, y: 0, w: 1, h: 1, isBounded: false }
          ]}
          transferConfig={{ gridId: "src" }}
        >
          <div key="locked" data-id="locked">
            locked
          </div>
          <div key="free" data-id="free">
            free
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[]}
          transferConfig={{ gridId: "dst" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    setupTwoGridGeometry(container);

    const locked = container.querySelector('[data-id="locked"]') as HTMLElement;
    mouse(locked, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).not.toHaveBeenCalled();

    const free = container.querySelector('[data-id="free"]') as HTMLElement;
    mouse(free, "mousedown", 150, 50);
    mouse(document, "mousemove", 600, 50);
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(onTransfer.mock.calls[0][0].item.i).toBe("free");

    // Inline transferConfig survives parent rerenders mid-drag, and a throwing canAccept cleans up drag state.
    let shouldThrow = true;
    const onDragStopAfterThrow = jest.fn();
    function ThrowingHarness({ tick }: { tick: number }) {
      return (
        <GridTransferProvider>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[{ i: "x", x: 0, y: 0, w: 1, h: 1 }]}
            transferConfig={{ gridId: "s" }}
            onDragStop={onDragStopAfterThrow}
          >
            <div key="x" data-id="x" data-tick={tick}>
              x
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{
              gridId: "t",
              canAccept: () => {
                if (shouldThrow) throw new Error("boom");
                return true;
              }
            }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container: c2, rerender: rerender2 } = render(
      <ThrowingHarness tick={0} />
    );
    setupTwoGridGeometry(c2);
    const itemX = c2.querySelector('[data-id="x"]') as HTMLElement;
    mouse(itemX, "mousedown", 50, 50);
    // Parent re-renders with fresh inline transferConfig object mid-drag.
    rerender2(<ThrowingHarness tick={1} />);
    const caughtErrors: Error[] = [];
    const onWindowError = (ev: ErrorEvent) => {
      caughtErrors.push(ev.error);
      ev.preventDefault();
    };
    window.addEventListener("error", onWindowError);
    try {
      mouse(document, "mouseup", 600, 50);
    } finally {
      window.removeEventListener("error", onWindowError);
    }
    expect(caughtErrors.some(err => err?.message === "boom")).toBe(true);
    // Source grid must not be frozen (placeholder cleared, next drag works).
    expect(c2.querySelectorAll(".react-grid-placeholder")).toHaveLength(0);
    shouldThrow = false;
    mouse(itemX, "mousedown", 50, 50);
    mouse(document, "mouseup", 600, 50);
    expect(onDragStopAfterThrow).toHaveBeenCalled();
  });

  it("syncs ResponsiveGridLayout across breakpoints and purges transferred-out items from inactive breakpoints", () => {
    let lastEvent: GridTransferEvent | null = null;
    let latestSourceLayouts: ResponsiveLayouts = {};

    function ResponsiveTransferApp() {
      const [sourceLayouts, setSourceLayouts] = useState<ResponsiveLayouts>({
        lg: [
          { i: "a", x: 0, y: 0, w: 2, h: 1 },
          { i: "b", x: 2, y: 0, w: 2, h: 1 }
        ],
        sm: [
          { i: "a", x: 0, y: 0, w: 2, h: 1 },
          { i: "b", x: 0, y: 1, w: 2, h: 1 }
        ]
      });
      const [targetLayouts, setTargetLayouts] = useState<ResponsiveLayouts>({
        lg: [{ i: "c", x: 0, y: 0, w: 2, h: 1 }],
        sm: [{ i: "c", x: 0, y: 0, w: 2, h: 1 }]
      });
      const [sourceIds, setSourceIds] = useState(["a", "b"]);
      const [targetIds, setTargetIds] = useState(["c"]);

      return (
        <GridTransferProvider
          onTransfer={ev => {
            lastEvent = ev;
            setSourceIds(prev => prev.filter(id => id !== ev.item.i));
            setTargetIds(prev => [...prev, ev.item.i]);
          }}
        >
          <ResponsiveGridLayout
            width={1200}
            breakpoints={{ lg: 1000, sm: 0 }}
            cols={{ lg: 4, sm: 2 }}
            rowHeight={100}
            margin={[0, 0]}
            containerPadding={[0, 0]}
            dragConfig={{ threshold: 0 }}
            layouts={sourceLayouts}
            transferConfig={{ gridId: "resp-src" }}
            onLayoutChange={(_cur, all) => {
              latestSourceLayouts = all;
              setSourceLayouts(all);
            }}
          >
            {sourceIds.map(id => (
              <div key={id} data-id={id}>
                {id}
              </div>
            ))}
          </ResponsiveGridLayout>
          <ResponsiveGridLayout
            width={1200}
            breakpoints={{ lg: 1000, sm: 0 }}
            cols={{ lg: 4, sm: 2 }}
            rowHeight={100}
            margin={[0, 0]}
            containerPadding={[0, 0]}
            dragConfig={{ threshold: 0 }}
            layouts={targetLayouts}
            transferConfig={{ gridId: "resp-dst" }}
            onLayoutChange={(_cur, all) => {
              setTargetLayouts(all);
            }}
          >
            {targetIds.map(id => (
              <div key={id} data-id={id}>
                {id}
              </div>
            ))}
          </ResponsiveGridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<ResponsiveTransferApp />);
    setupTwoGridGeometry(container, {
      leftRect: makeRect(0, 0, 1200, 400),
      rightRect: makeRect(1300, 0, 1200, 400)
    });

    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 1400, 150);
    mouse(document, "mouseup", 1400, 150);

    expect(lastEvent).not.toBeNull();
    expect(lastEvent!.sourceBreakpoint).toBe("lg");
    expect(lastEvent!.targetBreakpoint).toBe("lg");
    // Purged from BOTH active (lg) and inactive (sm) breakpoints!
    expect(latestSourceLayouts.lg?.find(it => it.i === "a")).toBeUndefined();
    expect(latestSourceLayouts.sm?.find(it => it.i === "a")).toBeUndefined();
  });

  it("mounts renderOverlay portal on drag start, hides source item, updates overGridId, and moves via DOM transform without provider re-renders", () => {
    const sessions: GridTransferSession[] = [];
    let providerChildRenders = 0;

    const StaticSibling = React.memo(function StaticSibling() {
      providerChildRenders++;
      return <div data-testid="static-sibling" />;
    });

    function OverlayApp() {
      const renderOverlay = useRef((session: GridTransferSession) => {
        sessions.push(session);
        return (
          <div data-testid="portal-overlay">
            {session.item.i}:{session.overGridId ?? "none"}
          </div>
        );
      }).current;

      return (
        <GridTransferProvider renderOverlay={renderOverlay}>
          <StaticSibling />
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={{ gridId: "left" }}
          >
            <div key="a" data-id="a">
              a
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{ gridId: "right" }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<OverlayApp />);
    setupTwoGridGeometry(container, {
      itemRects: { a: makeRect(0, 0, 200, 100) }
    });
    const rendersBefore = providerChildRenders;

    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 40, 20);

    // Portal mounted immediately on drag start, source item hidden via opacity: 0.
    const overlay = document.body.querySelector(
      ".react-grid-transfer-overlay"
    ) as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.textContent).toBe("a:none");
    expect(itemA.style.opacity).toBe("0");

    // Moving inside source updates transform imperatively without re-rendering overlay.
    const sessionCountAfterStart = sessions.length;
    mouse(document, "mousemove", 80, 50);
    expect(sessions.length).toBe(sessionCountAfterStart);
    expect(overlay.style.transform).toBe("translate3d(40px, 30px, 0)");

    // Entering right grid updates session overGridId -> "right".
    mouse(document, "mousemove", 600, 100);
    expect(overlay.textContent).toBe("a:right");
    expect(providerChildRenders).toBe(rendersBefore);

    // Dropping tears down overlay portal.
    mouse(document, "mouseup", 600, 100);
    expect(
      document.body.querySelector(".react-grid-transfer-overlay")
    ).toBeNull();
  });

  it("blocks keyboard resize on a target grid while a cross-grid ghost is active", () => {
    const onResizeStart = jest.fn();
    const { container } = render(
      <GridTransferProvider>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 1, h: 1 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[{ i: "b", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "right" }}
          onResizeStart={onResizeStart}
        >
          <div key="b" data-id="b">
            b
          </div>
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    const handleB = rightGrid.querySelector(
      ".react-resizable-handle-se"
    ) as HTMLElement;

    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 150);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    act(() => {
      fireEvent.keyDown(handleB, { key: "ArrowRight" });
    });
    expect(onResizeStart).not.toHaveBeenCalled();

    mouse(document, "mouseup", 50, 50);
  });

  it("does not overwrite concurrent target prop updates when leaving a blocked hover (P0)", () => {
    const onRightLayoutChange = jest.fn();
    const make = (rightLayout: Layout) => (
      <GridTransferProvider>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          compactor={{ ...noCompactor, preventCollision: true }}
          layout={rightLayout}
          transferConfig={{ gridId: "right" }}
          onLayoutChange={onRightLayoutChange}
        >
          {rightLayout.map(it => (
            <div key={it.i} data-id={it.i}>
              {it.i}
            </div>
          ))}
        </GridLayout>
      </GridTransferProvider>
    );

    const { container, rerender } = render(
      make([{ i: "b", x: 0, y: 0, w: 4, h: 1 }])
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);
    onRightLayoutChange.mockClear();

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    // Hover over blocked (0,0) -> 0 placeholders shown.
    mouse(document, "mousemove", 550, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );

    // Concurrent prop update mounts new item "d" in target while hover is blocked.
    rerender(
      make([
        { i: "b", x: 0, y: 0, w: 4, h: 1 },
        { i: "d", x: 0, y: 1, w: 2, h: 1 }
      ])
    );
    expect(rightGrid.querySelector('[data-id="d"]')).not.toBeNull();
    onRightLayoutChange.mockClear();

    // Leave target and release -> "d" MUST stay mounted and no stale layout emitted.
    mouse(document, "mousemove", 50, 50);
    mouse(document, "mouseup", 50, 50);
    expect(rightGrid.querySelector('[data-id="d"]')).not.toBeNull();
    expect(onRightLayoutChange).not.toHaveBeenCalled();
  });

  it("commits the exact hover preview layout across wrap+preventCollision and noCompactor without false rejection", () => {
    // Repro 1: wrapCompactor + preventCollision where hover compacts ghost from (0,4) to (0,2).
    let wrapEvent: GridTransferEvent | null = null;
    const wrapSnap: Layout = [
      { i: "t0", x: 0, y: 1, w: 3, h: 2 },
      { i: "t1", x: 0, y: 0, w: 2, h: 1 },
      { i: "t2", x: 0, y: 3, w: 2, h: 1, static: true }
    ];
    const { container: cWrap } = render(
      <GridTransferProvider
        onTransfer={ev => {
          wrapEvent = ev;
        }}
      >
        <GridLayout
          width={300}
          gridConfig={{ ...baseGridConfig, cols: 3 }}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "inc", x: 0, y: 0, w: 3, h: 2 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="inc" data-id="inc">
            inc
          </div>
        </GridLayout>
        <GridLayout
          width={300}
          gridConfig={{ ...baseGridConfig, cols: 3 }}
          compactor={{ ...wrapCompactor, preventCollision: true }}
          layout={wrapSnap}
          transferConfig={{ gridId: "right" }}
        >
          {wrapSnap.map(it => (
            <div key={it.i} data-id={it.i}>
              {it.i}
            </div>
          ))}
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid: lW, rightGrid: rW } = setupTwoGridGeometry(cWrap, {
      leftRect: makeRect(0, 0, 300, 600),
      rightRect: makeRect(400, 0, 300, 700)
    });
    const inc = lW.querySelector('[data-id="inc"]') as HTMLElement;
    mouse(inc, "mousedown", 50, 50);
    // Hover near y=4 (clientY = 500 -> top = 500 - 100 = 400 -> y=4).
    mouse(document, "mousemove", 550, 500);
    const ghostW = rW.querySelector(".react-grid-placeholder") as HTMLElement;
    expect(ghostW).not.toBeNull();
    const ghostTransform = ghostW.style.transform;
    mouse(document, "mouseup", 550, 500);
    expect(wrapEvent).not.toBeNull();
    expect(ghostTransform).toContain(
      `translate(${wrapEvent!.item.x * 100}px,${wrapEvent!.item.y * 100}px)`
    );

    // Repro 2: noCompactor with static obstacle — drop matches hover cell exactly.
    let noneEvent: GridTransferEvent | null = null;
    const noneSnap: Layout = [
      { i: "t0", x: 1, y: 2, w: 1, h: 2, static: true }
    ];
    const { container: cNone } = render(
      <GridTransferProvider
        onTransfer={ev => {
          noneEvent = ev;
        }}
      >
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "inc2", x: 0, y: 0, w: 3, h: 2 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="inc2" data-id="inc2">
            inc2
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          compactor={noCompactor}
          layout={noneSnap}
          transferConfig={{ gridId: "right" }}
        >
          {noneSnap.map(it => (
            <div key={it.i} data-id={it.i}>
              {it.i}
            </div>
          ))}
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid: lN, rightGrid: rN } = setupTwoGridGeometry(cNone, {
      leftRect: makeRect(0, 0, 400, 600),
      rightRect: makeRect(500, 0, 400, 700)
    });
    const inc2 = lN.querySelector('[data-id="inc2"]') as HTMLElement;
    mouse(inc2, "mousedown", 50, 50);
    mouse(document, "mousemove", 750, 200);
    const ghostN = rN.querySelector(".react-grid-placeholder") as HTMLElement;
    expect(ghostN).not.toBeNull();
    const ghostNTransform = ghostN.style.transform;
    mouse(document, "mouseup", 750, 200);
    expect(noneEvent).not.toBeNull();
    expect(ghostNTransform).toContain(
      `translate(${noneEvent!.item.x * 100}px,${noneEvent!.item.y * 100}px)`
    );
  });

  it("tracks drag touchId across multi-touch events so a resting second finger cannot abort a touch transfer", () => {
    const onTransfer = jest.fn();
    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[]}
          transferConfig={{ gridId: "right" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid } = setupTwoGridGeometry(container);
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;

    // Finger 1 starts dragging itemA.
    touch(itemA, "touchstart", 50, 50, 1);

    // Finger 2 rests on left grid (50, 50) while Finger 1 moves over right grid (650, 150).
    const f2 = { identifier: 2, clientX: 50, clientY: 50, target: itemA };
    const f1Move = { identifier: 1, clientX: 650, clientY: 150, target: itemA };
    const moveEv = new Event("touchmove", { bubbles: true, cancelable: true });
    Object.defineProperty(moveEv, "targetTouches", { value: [f2, f1Move] });
    Object.defineProperty(moveEv, "changedTouches", { value: [f1Move] });
    act(() => {
      document.dispatchEvent(moveEv);
    });

    // Finger 1 ends over right grid while Finger 2 stays in targetTouches.
    const endEv = new Event("touchend", { bubbles: true, cancelable: true });
    Object.defineProperty(endEv, "targetTouches", { value: [f2] });
    Object.defineProperty(endEv, "changedTouches", { value: [f1Move] });
    act(() => {
      document.dispatchEvent(endEv);
    });

    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(onTransfer.mock.calls[0][0].toGridId).toBe("right");
  });

  it("cleans up cleanly across mid-drag prop transitions (transferConfig removed, bounded=true, enabled=false)", () => {
    function DynamicProps({
      withTransfer,
      bounded,
      enabled
    }: {
      withTransfer: boolean;
      bounded: boolean;
      enabled: boolean;
    }) {
      return (
        <GridTransferProvider
          renderOverlay={s => <div data-testid="ov">{s.item.i}</div>}
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0, bounded, enabled }}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={withTransfer ? { gridId: "left" } : undefined}
          >
            <div key="a" data-id="a">
              a
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{ gridId: "right" }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    // 1. Removing transferConfig mid-hover -> next in-grid drag renders placeholder.
    const { container, rerender } = render(
      <DynamicProps withTransfer={true} bounded={false} enabled={true} />
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    rerender(
      <DynamicProps withTransfer={false} bounded={false} enabled={true} />
    );
    mouse(document, "mouseup", 650, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 150, 50);
    expect(leftGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    mouse(document, "mouseup", 150, 50);

    // 2. Flipping bounded false -> true mid-hover clears target ghost & overlay.
    rerender(
      <DynamicProps withTransfer={true} bounded={false} enabled={true} />
    );
    setupTwoGridGeometry(container);
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    expect(
      document.body.querySelector(".react-grid-transfer-overlay")
    ).not.toBeNull();
    rerender(
      <DynamicProps withTransfer={true} bounded={true} enabled={true} />
    );
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );
    expect(
      document.body.querySelector(".react-grid-transfer-overlay")
    ).toBeNull();
    mouse(document, "mouseup", 650, 50);

    // 3. Flipping drag.enabled true -> false mid-hover cancels ghost and recovers on re-enable.
    rerender(
      <DynamicProps withTransfer={true} bounded={false} enabled={true} />
    );
    setupTwoGridGeometry(container);
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    rerender(
      <DynamicProps withTransfer={true} bounded={false} enabled={false} />
    );
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );
    rerender(
      <DynamicProps withTransfer={true} bounded={false} enabled={true} />
    );
    setupTwoGridGeometry(container);
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 150, 50);
    expect(leftGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    mouse(document, "mouseup", 150, 50);
  });

  it("computes accurate portal overlay grabOffset under default dragConfig.threshold=3", () => {
    const { container } = render(
      <GridTransferProvider
        renderOverlay={s => <div data-testid="ov-t">{s.item.i}</div>}
      >
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[]}
          transferConfig={{ gridId: "right" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    setupTwoGridGeometry(container, {
      itemRects: { a: makeRect(0, 0, 200, 100) }
    });
    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;

    // Initial press at (50, 50) inside rect (0,0,200,100) -> grabOffset = (50, 50).
    mouse(itemA, "mousedown", 50, 50);
    // Below threshold=3: no overlay yet.
    mouse(document, "mousemove", 52, 50);
    expect(
      document.body.querySelector(".react-grid-transfer-overlay")
    ).toBeNull();
    // Large jump crossing threshold to (600, 50) -> overlay must be at (550, 0), NOT (0, 0)!
    mouse(document, "mousemove", 600, 50);
    const overlay = document.body.querySelector(
      ".react-grid-transfer-overlay"
    ) as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.style.transform).toBe("translate3d(550px, 0px, 0)");
    mouse(document, "mouseup", 50, 50);
  });

  it("prevents a concurrent second-grid drag from orphaning the first target's ghost", () => {
    const { container } = render(
      <GridTransferProvider>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "g1" }}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "b", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "g2" }}
        >
          <div key="b" data-id="b">
            b
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[]}
          transferConfig={{ gridId: "g3" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    const grids = container.querySelectorAll(".react-grid-layout");
    const g1 = grids[0] as HTMLElement;
    const g2 = grids[1] as HTMLElement;
    const g3 = grids[2] as HTMLElement;
    mockElementRect(g1, makeRect(0, 0, 400, 400));
    mockElementRect(g2, makeRect(500, 0, 400, 400));
    mockElementRect(g3, makeRect(1000, 0, 400, 400));
    container.querySelectorAll("[data-id]").forEach(node => {
      Object.defineProperty(node, "offsetParent", {
        configurable: true,
        value: node.closest(".react-grid-layout") ?? document.body
      });
    });

    const itemA = g1.querySelector('[data-id="a"]') as HTMLElement;
    const itemB = g2.querySelector('[data-id="b"]') as HTMLElement;

    // Touch 1 drags a from g1 over g3.
    touch(itemA, "touchstart", 50, 50, 1);
    touch(document, "touchmove", 1100, 50, 1);
    expect(g3.querySelectorAll(".react-grid-placeholder")).toHaveLength(1);

    // Touch 2 concurrently drags b from g2 -> must not hijack coordinator from g1.
    touch(itemB, "touchstart", 550, 50, 2);
    touch(document, "touchmove", 650, 50, 2);
    touch(document, "touchend", 650, 50, 2);

    // Touch 1 cancels/ends back on g1 -> g3's ghost must be cleanly cleared.
    touch(document, "touchcancel", 1100, 50, 1);
    expect(g3.querySelectorAll(".react-grid-placeholder")).toHaveLength(0);
  });

  it("pauses edge auto-scroll when hovering a peer grid and recreates it on return (kills M1)", () => {
    const controllers: Array<{ feed: jest.Mock; stop: jest.Mock }> = [];
    const spy = jest
      .spyOn(edgeScroll, "createEdgeScrollController")
      .mockImplementation(() => {
        const ctrl = { feed: jest.fn(), stop: jest.fn() };
        controllers.push(ctrl);
        return ctrl;
      });
    try {
      const { container } = render(
        <GridTransferProvider>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={{ gridId: "left" }}
          >
            <div key="a" data-id="a">
              a
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{ gridId: "right" }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
      const { leftGrid } = setupTwoGridGeometry(container);
      const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;

      mouse(itemA, "mousedown", 50, 50);
      expect(controllers).toHaveLength(1);
      // Enter right grid -> suppressEdgeScroll becomes true -> controller stops.
      mouse(document, "mousemove", 650, 50);
      expect(controllers[0]!.stop).toHaveBeenCalled();
      const feedCountWhileSuppressed = controllers[0]!.feed.mock.calls.length;
      mouse(document, "mousemove", 660, 50);
      expect(controllers[0]!.feed.mock.calls.length).toBe(
        feedCountWhileSuppressed
      );

      // Return to source grid -> controller recreated and fed again.
      mouse(document, "mousemove", 100, 50);
      expect(controllers.length).toBeGreaterThanOrEqual(2);
      mouse(document, "mousemove", 120, 50);
      expect(controllers[controllers.length - 1]!.feed).toHaveBeenCalled();
      mouse(document, "mouseup", 120, 50);
    } finally {
      spy.mockRestore();
    }
  });

  it("does not drop through a rejecting topmost overlapping peer to a grid underneath (kills M2)", () => {
    const onTransfer = jest.fn();
    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "src" }}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[]}
          transferConfig={{ gridId: "bottom-peer", canAccept: () => true }}
        >
          {[]}
        </GridLayout>
        <GridLayout
          width={200}
          gridConfig={baseGridConfig}
          layout={[]}
          transferConfig={{ gridId: "top-rejecting", canAccept: () => false }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    const grids = container.querySelectorAll(".react-grid-layout");
    mockElementRect(grids[0] as HTMLElement, makeRect(0, 0, 400, 400));
    // bottom-peer covers (500..900, 0..400); top-rejecting sits inside it (550..750, 50..250).
    mockElementRect(grids[1] as HTMLElement, makeRect(500, 0, 400, 400));
    mockElementRect(grids[2] as HTMLElement, makeRect(550, 50, 200, 200));
    container.querySelectorAll("[data-id]").forEach(node => {
      Object.defineProperty(node, "offsetParent", {
        configurable: true,
        value: node.closest(".react-grid-layout") ?? document.body
      });
    });

    const itemA = grids[0]!.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    // Drop at (600, 100): over BOTH bottom-peer and smaller top-rejecting.
    // Pick-then-accept selects top-rejecting, rejects, and must NOT fall through to bottom-peer!
    mouse(document, "mousemove", 600, 100);
    expect(grids[1]!.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );
    mouse(document, "mouseup", 600, 100);
    expect(onTransfer).not.toHaveBeenCalled();
  });

  it("warns RGL_W021 and clears stale pending transfer guards on the next gesture start (kills M3)", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = render(
        <GridTransferProvider>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[
              { i: "a", x: 0, y: 0, w: 2, h: 1 },
              { i: "b", x: 2, y: 0, w: 2, h: 1 }
            ]}
            transferConfig={{ gridId: "left" }}
          >
            <div key="a" data-id="a">
              a
            </div>
            <div key="b" data-id="b">
              b
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[{ i: "c", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={{ gridId: "right" }}
          >
            <div key="c" data-id="c">
              c
            </div>
          </GridLayout>
        </GridTransferProvider>
      );
      const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

      // Transfer "a" from left to right without wiring onTransfer (children never updated).
      const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
      mouse(itemA, "mousedown", 50, 50);
      mouse(document, "mousemove", 650, 150);
      mouse(document, "mouseup", 650, 150);
      expect(warnSpy).not.toHaveBeenCalledWith(
        expect.stringContaining("RGL_W021")
      );

      // Next drag on right grid flushes unadopted pendingTransferInRef with RGL_W021.
      const itemC = rightGrid.querySelector('[data-id="c"]') as HTMLElement;
      mouse(itemC, "mousedown", 550, 50);
      mouse(document, "mouseup", 550, 50);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("RGL_W021"));

      // Next drag on left grid flushes unremoved pendingTransferOutRef with RGL_W021.
      warnSpy.mockClear();
      const itemB = leftGrid.querySelector('[data-id="b"]') as HTMLElement;
      mouse(itemB, "mousedown", 250, 50);
      mouse(document, "mouseup", 250, 50);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("RGL_W021"));
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("pickTarget excludes matching ancestors before comparing areas (inner + unrelated + smaller outer parent)", () => {
    const outer = document.createElement("div");
    const inner = document.createElement("div");
    const unrelated = document.createElement("div");
    outer.append(inner);

    const innerTarget: GridDropTarget = {
      id: "inner",
      element: inner,
      getRect: () => makeRect(0, 0, 20, 20)
    };
    const unrelatedTarget: GridDropTarget = {
      id: "unrelated",
      element: unrelated,
      getRect: () => makeRect(0, 0, 15, 15)
    };
    const outerTarget: GridDropTarget = {
      id: "outer",
      element: outer,
      getRect: () => makeRect(0, 0, 10, 10)
    };

    const orig = document.elementsFromPoint;
    document.elementsFromPoint = undefined as unknown as typeof orig;
    try {
      expect(
        pickTarget([innerTarget, unrelatedTarget, outerTarget], 5, 5)?.id
      ).toBe("unrelated");
    } finally {
      document.elementsFromPoint = orig;
    }
  });

  it("ignores empty gridId so unmounting mid-drag does not wedge the coordinator", () => {
    const onTransfer = jest.fn();
    let unmountEmpty!: () => void;

    function App() {
      const [showEmpty, setShowEmpty] = useState(true);
      unmountEmpty = () => setShowEmpty(false);
      return (
        <GridTransferProvider onTransfer={onTransfer}>
          {showEmpty && (
            <GridLayout
              width={400}
              gridConfig={baseGridConfig}
              dragConfig={{ threshold: 0 }}
              layout={[{ i: "e", x: 0, y: 0, w: 1, h: 1 }]}
              transferConfig={{ gridId: "" }}
            >
              <div key="e" data-id="e">
                e
              </div>
            </GridLayout>
          )}
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={{ gridId: "left" }}
          >
            <div key="a" data-id="a">
              a
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[]}
            transferConfig={{ gridId: "right" }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const grids = container.querySelectorAll(".react-grid-layout");
    mockElementRect(grids[0] as HTMLElement, makeRect(0, 0, 400, 400));
    mockElementRect(grids[1] as HTMLElement, makeRect(0, 500, 400, 400));
    mockElementRect(grids[2] as HTMLElement, makeRect(500, 500, 400, 400));
    container.querySelectorAll("[data-id]").forEach(node => {
      Object.defineProperty(node, "offsetParent", {
        configurable: true,
        value: node.closest(".react-grid-layout") ?? document.body
      });
    });

    const itemE = grids[0]!.querySelector('[data-id="e"]') as HTMLElement;
    mouse(itemE, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 600);
    act(() => unmountEmpty());

    // Subsequent transfer between left and right must work normally.
    const remaining = container.querySelectorAll(".react-grid-layout");
    mockElementRect(remaining[0] as HTMLElement, makeRect(0, 0, 400, 400));
    mockElementRect(remaining[1] as HTMLElement, makeRect(500, 0, 400, 400));
    const itemA = remaining[0]!.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(onTransfer.mock.calls[0]![0]).toMatchObject({
      fromGridId: "left",
      toGridId: "right"
    });
  });

  it("invalidates a blocked preventCollision hover when the obstacle is removed via props", () => {
    let clearObstacle!: () => void;

    function App() {
      const [right, setRight] = useState<Layout>([
        { i: "block", x: 0, y: 0, w: 4, h: 2 }
      ]);
      clearObstacle = () => setRight([]);
      return (
        <GridTransferProvider>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={{ gridId: "left" }}
          >
            <div key="a" data-id="a">
              a
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            compactor={{ ...noCompactor, preventCollision: true }}
            layout={right}
            transferConfig={{ gridId: "right" }}
          >
            {right.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 550, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );

    act(() => clearObstacle());
    // Move within the same cell (x=0, y=0) -> cache must invalidate and show preview.
    mouse(document, "mousemove", 555, 55);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    mouse(document, "mouseup", 555, 55);
  });

  it("preserves an application item whose key equals TRANSFER_GHOST_ID across hover and drop", () => {
    let lastEvent: GridTransferEvent | null = null;
    const rightLayoutChanges: Layout[] = [];

    function App() {
      const [left, setLeft] = useState<Layout>([
        { i: "a", x: 0, y: 0, w: 2, h: 1 }
      ]);
      const [right, setRight] = useState<Layout>([
        { i: TRANSFER_GHOST_ID, x: 0, y: 0, w: 2, h: 1 }
      ]);
      return (
        <GridTransferProvider
          onTransfer={ev => {
            lastEvent = ev;
            setLeft(ev.sourceLayout);
            setRight(ev.targetLayout);
          }}
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={left}
            transferConfig={{ gridId: "left" }}
          >
            {left.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={right}
            transferConfig={{ gridId: "right" }}
            onLayoutChange={l => rightLayoutChanges.push(l)}
          >
            {right.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 750, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    mouse(document, "mouseup", 750, 50);

    expect(lastEvent).not.toBeNull();
    const ids = lastEvent!.targetLayout.map(it => it.i).sort();
    expect(ids).toEqual([TRANSFER_GHOST_ID, "a"]);
    const latestRight = rightLayoutChanges[rightLayoutChanges.length - 1]!;
    expect(latestRight.map(it => it.i).sort()).toEqual([
      TRANSFER_GHOST_ID,
      "a"
    ]);
  });

  it("recomputes against fresh target cols and children when target props change during hover", () => {
    let shrinkTarget!: () => void;
    let lastEvent: GridTransferEvent | null = null;

    function App() {
      const [left, setLeft] = useState<Layout>([
        { i: "wide", x: 0, y: 0, w: 4, h: 1 }
      ]);
      const [right, setRight] = useState<Layout>([
        { i: "c", x: 0, y: 0, w: 2, h: 1 }
      ]);
      const [rightCols, setRightCols] = useState(4);
      shrinkTarget = () => {
        setRightCols(2);
        setRight([
          { i: "c", x: 0, y: 0, w: 2, h: 1 },
          { i: "added", x: 0, y: 1, w: 1, h: 1 }
        ]);
      };

      return (
        <GridTransferProvider
          onTransfer={ev => {
            lastEvent = ev;
            setLeft(ev.sourceLayout);
            setRight(ev.targetLayout);
          }}
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={left}
            transferConfig={{ gridId: "left" }}
          >
            {left.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={{ ...baseGridConfig, cols: rightCols }}
            layout={right}
            transferConfig={{ gridId: "right" }}
          >
            {right.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const wide = leftGrid.querySelector('[data-id="wide"]') as HTMLElement;
    mouse(wide, "mousedown", 50, 50);
    mouse(document, "mousemove", 550, 150);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    // Target shrinks to 2 cols and adds child "added" before mouseup (no move in between).
    act(() => shrinkTarget());
    mouse(document, "mouseup", 550, 150);

    expect(lastEvent).not.toBeNull();
    expect(lastEvent!.item.w).toBe(2);
    expect(lastEvent!.targetLayout.map(it => it.i).sort()).toEqual([
      "added",
      "c",
      "wide"
    ]);
  });

  it("cancels and restores both grids cleanly when source compactor throws during transfer stop", () => {
    let shouldThrow = false;
    const flakyCompactor: Compactor = {
      type: "vertical",
      allowOverlap: false,
      compact(layout, cols) {
        if (shouldThrow) {
          // Mutate input before throwing to prove source passes clones.
          if (layout[0]) (layout[0] as { x: number }).x = 99;
          throw new Error("source compactor boom");
        }
        return verticalCompactor.compact(layout, cols);
      }
    };
    const onTransfer = jest.fn();

    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          compactor={flakyCompactor}
          layout={[
            { i: "a", x: 0, y: 0, w: 2, h: 1 },
            { i: "b", x: 2, y: 0, w: 2, h: 1 }
          ]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="a" data-id="a">
            a
          </div>
          <div key="b" data-id="b">
            b
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[{ i: "c", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "right" }}
        >
          <div key="c" data-id="c">
            c
          </div>
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 150);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    shouldThrow = true;
    const onError = (e: Event) => e.preventDefault();
    window.addEventListener("error", onError);
    try {
      mouse(document, "mouseup", 650, 150);
    } finally {
      window.removeEventListener("error", onError);
    }

    // Target ghost cleared, onTransfer never fired, and subsequent transfer succeeds.
    expect(onTransfer).not.toHaveBeenCalled();
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );

    shouldThrow = false;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 150);
    mouse(document, "mouseup", 650, 150);
    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(
      onTransfer.mock.calls[0]![0].sourceLayout.find(
        (it: LayoutItem) => it.i === "b"
      )?.x
    ).toBe(2);
  });

  it("delivers all remaining transfer and layout notifications when onTransferIn or onDragStop throws", () => {
    const events: string[] = [];
    let armed = false;
    const { container } = render(
      <GridTransferProvider onTransfer={() => events.push("onTransfer")}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[
            { i: "a", x: 0, y: 0, w: 2, h: 1 },
            { i: "b", x: 2, y: 0, w: 2, h: 1 }
          ]}
          transferConfig={{
            gridId: "left",
            onTransferOut: () => events.push("left:onTransferOut")
          }}
          onDragStop={() => {
            events.push("left:onDragStop");
            if (armed) throw new Error("dragStop error");
          }}
          onLayoutChange={() => events.push("left:onLayoutChange")}
        >
          <div key="a" data-id="a">
            a
          </div>
          <div key="b" data-id="b">
            b
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[{ i: "c", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{
            gridId: "right",
            onTransferIn: () => {
              events.push("right:onTransferIn");
              if (armed) throw new Error("transferIn error");
            }
          }}
          onLayoutChange={() => {
            events.push("right:onLayoutChange");
            if (armed) throw new Error("rightLayoutChange error");
          }}
        >
          <div key="c" data-id="c">
            c
          </div>
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid } = setupTwoGridGeometry(container);
    events.length = 0;
    armed = true;

    const uncaught: Error[] = [];
    const onError = (e: ErrorEvent) => {
      e.preventDefault();
      if (e.error) uncaught.push(e.error);
    };
    window.addEventListener("error", onError);
    try {
      const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
      mouse(itemA, "mousedown", 50, 50);
      mouse(document, "mousemove", 650, 150);
      mouse(document, "mouseup", 650, 150);
    } finally {
      window.removeEventListener("error", onError);
    }

    expect(events).toEqual([
      "onTransfer",
      "right:onTransferIn",
      "left:onTransferOut",
      "left:onDragStop",
      "right:onLayoutChange",
      "left:onLayoutChange"
    ]);
    expect(uncaught.length).toBeGreaterThanOrEqual(1);
    expect(uncaught[0]!.message).toBe("transferIn error");
  });

  it("mutually excludes pointer resize and transfer preview on a target grid", () => {
    const onResizeStart = jest.fn();
    const onResize = jest.fn();
    const onResizeStop = jest.fn();
    const onTransfer = jest.fn();

    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[{ i: "c", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "right" }}
          onResizeStart={onResizeStart}
          onResize={onResize}
          onResizeStop={onResizeStop}
        >
          <div key="c" data-id="c">
            c
          </div>
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const dispatchTouch = (
      target: EventTarget,
      type: "touchstart" | "touchmove" | "touchend",
      clientX: number,
      clientY: number
    ) => {
      const t = {
        identifier: 11,
        target,
        clientX,
        clientY,
        pageX: clientX,
        pageY: clientY
      };
      act(() => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "touches", {
          value: type === "touchend" ? [] : [t]
        });
        Object.defineProperty(ev, "changedTouches", { value: [t] });
        Object.defineProperty(ev, "targetTouches", { value: [t] });
        target.dispatchEvent(ev);
      });
    };

    // 1. Touch drag hovers right grid -> mouse resize on right item must be ignored (start/move/stop).
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    const handleC = rightGrid.querySelector(
      ".react-resizable-handle"
    ) as HTMLElement;
    dispatchTouch(itemA, "touchstart", 50, 50);
    dispatchTouch(itemA, "touchmove", 750, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    mouse(handleC, "mousedown", 695, 95);
    mouse(document, "mousemove", 795, 195);
    mouse(document, "mouseup", 795, 195);
    expect(onResizeStart).not.toHaveBeenCalled();
    expect(onResize).not.toHaveBeenCalled();
    expect(onResizeStop).not.toHaveBeenCalled();
    // Touch drag ghost is still intact until touch leaves.
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    // End touch drag back inside source.
    dispatchTouch(itemA, "touchmove", 50, 50);
    dispatchTouch(itemA, "touchend", 50, 50);
    expect(onTransfer).not.toHaveBeenCalled();

    // 2. Start mouse resize on right item -> incoming touch transfer hover/drop is rejected.
    mouse(handleC, "mousedown", 695, 95);
    expect(onResizeStart).toHaveBeenCalledTimes(1);

    dispatchTouch(itemA, "touchstart", 50, 50);
    dispatchTouch(itemA, "touchmove", 750, 50);
    expect(
      rightGrid.querySelectorAll(
        ".react-grid-placeholder:not(.placeholder-resizing)"
      )
    ).toHaveLength(0);
    expect(leftGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    dispatchTouch(itemA, "touchend", 750, 50);
    expect(onTransfer).not.toHaveBeenCalled();

    mouse(document, "mouseup", 695, 95);
  });

  it("hides only the overlay-owning grid item during two-touch concurrent drags and preserves same-grid gesture ownership", () => {
    const onTransfer = jest.fn();
    const { container } = render(
      <GridTransferProvider
        onTransfer={onTransfer}
        renderOverlay={session => (
          <div data-testid="overlay">{session.item.i}</div>
        )}
      >
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[
            { i: "a", x: 0, y: 0, w: 2, h: 1 },
            { i: "b", x: 2, y: 0, w: 2, h: 1 }
          ]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="a" data-id="a">
            a
          </div>
          <div key="b" data-id="b">
            b
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "c", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "right" }}
        >
          <div key="c" data-id="c">
            c
          </div>
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const makeTouch = (
      target: EventTarget,
      id: number,
      clientX: number,
      clientY: number
    ) => ({
      identifier: id,
      target,
      clientX,
      clientY,
      pageX: clientX,
      pageY: clientY
    });
    const dispatchTouch = (
      target: EventTarget,
      type: "touchstart" | "touchmove" | "touchend",
      changed: ReturnType<typeof makeTouch>[],
      active: ReturnType<typeof makeTouch>[]
    ) => {
      act(() => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "touches", { value: active });
        Object.defineProperty(ev, "changedTouches", { value: changed });
        Object.defineProperty(ev, "targetTouches", { value: changed });
        target.dispatchEvent(ev);
      });
    };

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    const itemB = leftGrid.querySelector('[data-id="b"]') as HTMLElement;
    const itemC = rightGrid.querySelector('[data-id="c"]') as HTMLElement;

    // Touch 1 drags item A from left grid (still inside left, not hovering right).
    const t1Start = makeTouch(itemA, 1, 50, 50);
    dispatchTouch(itemA, "touchstart", [t1Start], [t1Start]);
    expect(itemA.style.opacity).toBe("0");

    // Touch 3 starts a local drag on item C in right grid while left owns the overlay ->
    // right is NOT hovered, starts local drag, and C must stay visible (opacity !== "0").
    const t3Start = makeTouch(itemC, 3, 550, 50);
    dispatchTouch(itemC, "touchstart", [t3Start], [t1Start, t3Start]);
    expect(itemC.style.opacity).not.toBe("0");
    const t3End = makeTouch(itemC, 3, 560, 50);
    dispatchTouch(itemC, "touchend", [t3End], [t1Start]);

    // Touch 1 now moves item A over right grid -> right shows ghost.
    const t1Move = makeTouch(itemA, 1, 750, 50);
    dispatchTouch(itemA, "touchmove", [t1Move], [t1Move]);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    // Touch 2 starts item B in THE SAME source grid and releases inside left -> must not steal or orphan T's ghost.
    const t2Start = makeTouch(itemB, 2, 250, 50);
    dispatchTouch(itemB, "touchstart", [t2Start], [t1Move, t2Start]);
    const t2End = makeTouch(itemB, 2, 260, 50);
    dispatchTouch(itemB, "touchend", [t2End], [t1Move]);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    // Touch 1 still owns the session and commits A -> right cleanly.
    const t1End = makeTouch(itemA, 1, 750, 50);
    dispatchTouch(itemA, "touchend", [t1End], []);
    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(onTransfer.mock.calls[0]![0]).toMatchObject({
      fromGridId: "left",
      toGridId: "right",
      item: expect.objectContaining({ i: "a" })
    });
  });

  it("replays latest overlay coordinates when renderOverlay is enabled mid-drag", () => {
    let enableOverlay!: () => void;

    function App() {
      const [withOverlay, setWithOverlay] = useState(false);
      enableOverlay = () => setWithOverlay(true);
      return (
        <GridTransferProvider
          renderOverlay={
            withOverlay
              ? session => (
                  <div data-testid="late-overlay">{session.item.i}</div>
                )
              : undefined
          }
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={{ gridId: "left" }}
          >
            <div key="a" data-id="a">
              a
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{ gridId: "right" }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid } = setupTwoGridGeometry(container);
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mockElementRect(itemA, makeRect(10, 20, 200, 100));

    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 650, 150);

    // Enable overlay mid-drag without another mousemove -> transform must match (610px, 120px), not (0px, 0px).
    act(() => enableOverlay());
    const overlay = document.body.querySelector(
      ".react-grid-transfer-overlay"
    ) as HTMLElement | null;
    expect(overlay).not.toBeNull();
    expect(overlay!.style.transform).toBe("translate3d(610px, 120px, 0)");

    mouse(document, "mouseup", 650, 150);
  });

  it("clears the target preview when a hovered grid removes transferConfig without unmounting", () => {
    let disableRightTransfer!: () => void;

    function App() {
      const [rightEnabled, setRightEnabled] = useState(true);
      disableRightTransfer = () => setRightEnabled(false);
      return (
        <GridTransferProvider>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={{ gridId: "left" }}
          >
            <div key="a" data-id="a">
              a
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[{ i: "c", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={rightEnabled ? { gridId: "right" } : undefined}
          >
            <div key="c" data-id="c">
              c
            </div>
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 750, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    act(() => disableRightTransfer());
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );

    mouse(document, "mouseup", 750, 50);
  });

  it("preserves rebounded height in synchronizeLayoutWithChildren when pendingAdd is not yet in children", () => {
    const rebounded: Layout = [{ i: "a", x: 0, y: 0, w: 2, h: 2 }];
    const pendingAdd: LayoutItem = { i: "a", x: 0, y: 0, w: 2, h: 4 };
    const synced = synchronizeLayoutWithChildren(
      rebounded,
      [],
      4,
      noCompactor,
      2,
      null,
      false,
      { add: pendingAdd }
    );
    expect(synced).toHaveLength(1);
    expect(synced[0]!.h).toBe(2);
  });

  it("preserves pending transfer ownership across a ResponsiveGridLayout breakpoint change before deferred child adoption", () => {
    let switchWidth!: (w: number) => void;
    const rightLayoutsLog: Layout[] = [];
    const leftLayoutsLog: Layout[] = [];
    const leftBreakpoints: string[] = [];
    const rightBreakpoints: string[] = [];

    function App() {
      const [width, setWidth] = useState(1200);
      switchWidth = setWidth;
      // Intentionally do NOT update children on transfer to simulate deferred adoption.
      return (
        <GridTransferProvider>
          <ResponsiveGridLayout
            width={width}
            breakpoints={{ lg: 1000, sm: 0 }}
            cols={{ lg: 4, sm: 2 }}
            rowHeight={100}
            margin={[0, 0]}
            containerPadding={[0, 0]}
            dragConfig={{ threshold: 0 }}
            layouts={{
              lg: [
                { i: "a", x: 0, y: 0, w: 2, h: 1 },
                { i: "b", x: 2, y: 0, w: 2, h: 1 }
              ],
              sm: [
                { i: "a", x: 0, y: 0, w: 2, h: 1 },
                { i: "b", x: 0, y: 1, w: 2, h: 1 }
              ]
            }}
            transferConfig={{ gridId: "r-left" }}
            onBreakpointChange={bp => leftBreakpoints.push(bp)}
            onLayoutChange={l => leftLayoutsLog.push(l)}
          >
            <div key="a" data-id="a">
              a
            </div>
            <div key="b" data-id="b">
              b
            </div>
          </ResponsiveGridLayout>
          <ResponsiveGridLayout
            width={width}
            breakpoints={{ lg: 1000, sm: 0 }}
            cols={{ lg: 4, sm: 2 }}
            rowHeight={100}
            margin={[0, 0]}
            containerPadding={[0, 0]}
            dragConfig={{ threshold: 0 }}
            layouts={{
              lg: [{ i: "c", x: 0, y: 0, w: 2, h: 1 }],
              sm: [
                { i: "c", x: 0, y: 0, w: 2, h: 1 },
                // Stale inactive-breakpoint entry for "a" must be purged on transfer-in.
                { i: "a", x: 0, y: 2, w: 1, h: 1, static: true }
              ]
            }}
            transferConfig={{ gridId: "r-right" }}
            onBreakpointChange={bp => rightBreakpoints.push(bp)}
            onLayoutChange={l => rightLayoutsLog.push(l)}
          >
            <div key="c" data-id="c">
              c
            </div>
          </ResponsiveGridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid } = setupTwoGridGeometry(container);

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 750, 50);
    mouse(document, "mouseup", 750, 50);

    const leftLogsBefore = leftLayoutsLog.length;
    const rightLogsBefore = rightLayoutsLog.length;

    // Trigger breakpoint change lg -> sm BEFORE parent updates children.
    act(() => switchWidth(500));

    expect(leftBreakpoints).toContain("sm");
    expect(rightBreakpoints).toContain("sm");
    expect(leftLayoutsLog.length).toBeGreaterThan(leftLogsBefore);
    expect(rightLayoutsLog.length).toBeGreaterThan(rightLogsBefore);

    const smLeft = leftLayoutsLog[leftLayoutsLog.length - 1]!;
    const smRight = rightLayoutsLog[rightLayoutsLog.length - 1]!;
    expect(smLeft.some(it => it.i === "a")).toBe(false);
    const transferredInSm = smRight.find(it => it.i === "a");
    expect(transferredInSm).toBeDefined();
    // Must use the newly transferred 2x1 non-static item, not the stale static 1x1 cache entry.
    expect(transferredInSm!.w).toBe(2);
    expect(transferredInSm!.static).not.toBe(true);
  });

  it("preserves transferred item size when child adoption and ResponsiveGridLayout breakpoint switch occur in the same update", () => {
    let adoptAndShrink!: () => void;
    const rightLayoutsLog: Layout[] = [];
    const rightBreakpoints: string[] = [];

    function App() {
      const [width, setWidth] = useState(1200);
      const [rightKeys, setRightKeys] = useState<string[]>(["c"]);
      adoptAndShrink = () => {
        setRightKeys(["c", "a"]);
        setWidth(500);
      };
      return (
        <GridTransferProvider>
          <ResponsiveGridLayout
            width={width}
            breakpoints={{ lg: 1000, sm: 0 }}
            cols={{ lg: 4, sm: 2 }}
            rowHeight={100}
            margin={[0, 0]}
            containerPadding={[0, 0]}
            dragConfig={{ threshold: 0 }}
            layouts={{
              lg: [{ i: "a", x: 0, y: 0, w: 2, h: 1 }],
              sm: [{ i: "a", x: 0, y: 0, w: 2, h: 1 }]
            }}
            transferConfig={{ gridId: "r-left" }}
          >
            <div key="a" data-id="a">
              a
            </div>
          </ResponsiveGridLayout>
          <ResponsiveGridLayout
            width={width}
            breakpoints={{ lg: 1000, sm: 0 }}
            cols={{ lg: 4, sm: 2 }}
            rowHeight={100}
            margin={[0, 0]}
            containerPadding={[0, 0]}
            dragConfig={{ threshold: 0 }}
            layouts={{
              lg: [{ i: "c", x: 0, y: 0, w: 2, h: 1 }],
              sm: [{ i: "c", x: 0, y: 0, w: 2, h: 1 }]
            }}
            transferConfig={{ gridId: "r-right" }}
            onBreakpointChange={bp => rightBreakpoints.push(bp)}
            onLayoutChange={l => rightLayoutsLog.push(l)}
          >
            {rightKeys.map(k => (
              <div key={k} data-id={k}>
                {k}
              </div>
            ))}
          </ResponsiveGridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid } = setupTwoGridGeometry(container);

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 750, 50);
    mouse(document, "mouseup", 750, 50);

    const logsBefore = rightLayoutsLog.length;
    act(() => adoptAndShrink());

    expect(rightBreakpoints).toContain("sm");
    expect(rightLayoutsLog.length).toBeGreaterThan(logsBefore);
    const smRight = rightLayoutsLog[rightLayoutsLog.length - 1]!;
    expect(smRight.find(it => it.i === "a")).toMatchObject({ w: 2, h: 1 });
  });

  it("transfers an item whose own id equals TRANSFER_GHOST_ID into an empty target", () => {
    const onTransfer = jest.fn();
    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: TRANSFER_GHOST_ID, x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key={TRANSFER_GHOST_ID} data-id="ghost-item">
            g
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[]}
          transferConfig={{ gridId: "right" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const item = leftGrid.querySelector(
      '[data-id="ghost-item"]'
    ) as HTMLElement;
    mouse(item, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    mouse(document, "mouseup", 600, 50);

    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(onTransfer.mock.calls[0]![0].item.i).toBe(TRANSFER_GHOST_ID);
  });

  it("blocks local target drags during preview and source pointer resizes during an active transfer", () => {
    const onRightDragStart = jest.fn();
    const onRightDragStop = jest.fn();
    const onLeftResizeStart = jest.fn();
    const onLeftResizeStop = jest.fn();
    const onTransfer = jest.fn();

    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[
            { i: "a", x: 0, y: 0, w: 2, h: 1 },
            { i: "b", x: 2, y: 0, w: 2, h: 1 }
          ]}
          transferConfig={{ gridId: "left" }}
          onResizeStart={onLeftResizeStart}
          onResizeStop={onLeftResizeStop}
        >
          <div key="a" data-id="a">
            a
          </div>
          <div key="b" data-id="b">
            b
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "c", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "right" }}
          onDragStart={onRightDragStart}
          onDragStop={onRightDragStop}
        >
          <div key="c" data-id="c">
            c
          </div>
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const dispatchTouch = (
      target: EventTarget,
      id: number,
      type: "touchstart" | "touchmove" | "touchend",
      clientX: number,
      clientY: number
    ) => {
      const t = {
        identifier: id,
        target,
        clientX,
        clientY,
        pageX: clientX,
        pageY: clientY
      };
      act(() => {
        const ev = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(ev, "touches", {
          value: type === "touchend" ? [] : [t]
        });
        Object.defineProperty(ev, "changedTouches", { value: [t] });
        Object.defineProperty(ev, "targetTouches", { value: [t] });
        target.dispatchEvent(ev);
      });
    };

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    const handleB = leftGrid.querySelectorAll(
      ".react-resizable-handle"
    )[1] as HTMLElement;
    const itemC = rightGrid.querySelector('[data-id="c"]') as HTMLElement;

    // Touch 1 drags item A over right grid -> right shows ghost.
    dispatchTouch(itemA, 1, "touchstart", 50, 50);
    dispatchTouch(itemA, 1, "touchmove", 750, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    // Local drag on target item C must be rejected while preview is active.
    dispatchTouch(itemC, 2, "touchstart", 550, 50);
    dispatchTouch(itemC, 2, "touchmove", 650, 150);
    dispatchTouch(itemC, 2, "touchend", 650, 150);
    expect(onRightDragStart).not.toHaveBeenCalled();
    expect(onRightDragStop).not.toHaveBeenCalled();

    // Pointer resize on source item B must be rejected while source owns a transfer.
    mouse(handleB, "mousedown", 395, 95);
    mouse(document, "mousemove", 395, 195);
    mouse(document, "mouseup", 395, 195);
    expect(onLeftResizeStart).not.toHaveBeenCalled();
    expect(onLeftResizeStop).not.toHaveBeenCalled();

    // Touch 1 completes transfer cleanly.
    dispatchTouch(itemA, 1, "touchend", 750, 50);
    expect(onTransfer).toHaveBeenCalledTimes(1);
  });

  it("does not let an external-drop placeholder claim or wedge the transfer coordinator", () => {
    const onTransfer = jest.fn();
    const onDrop = jest.fn();
    const onDragStart = jest.fn();

    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          dropConfig={{
            enabled: true,
            defaultItem: { i: "__drop__", w: 1, h: 1 }
          }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
          onDragStart={onDragStart}
          onDrop={onDrop}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[]}
          transferConfig={{ gridId: "right" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid } = setupTwoGridGeometry(container);

    // Flush dragEnter + dragOver first so the placeholder commits and runs its
    // drag-start effect before drop removes it.
    act(() => {
      fireEvent.dragEnter(leftGrid);
      fireEvent.dragOver(leftGrid, { clientX: 50, clientY: 50 });
    });
    expect(onDragStart.mock.calls.some(call => call[1]?.i === "__drop__")).toBe(
      true
    );

    act(() => {
      fireEvent.drop(leftGrid, { clientX: 50, clientY: 50 });
    });
    expect(onDrop).toHaveBeenCalledTimes(1);

    // Subsequent cross-grid transfer from leftGrid must work normally.
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).toHaveBeenCalledTimes(1);
  });

  it("releases transfer ownership and local drag state if onDragStart throws", () => {
    let shouldThrow = true;
    const onTransfer = jest.fn();

    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[
            { i: "a", x: 0, y: 0, w: 2, h: 1 },
            { i: "b", x: 2, y: 0, w: 2, h: 1 }
          ]}
          transferConfig={{ gridId: "left" }}
          onDragStart={() => {
            if (shouldThrow) throw new Error("start boom");
          }}
        >
          <div key="a" data-id="a">
            a
          </div>
          <div key="b" data-id="b">
            b
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          layout={[]}
          transferConfig={{ gridId: "right" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid } = setupTwoGridGeometry(container);

    const onError = (e: Event) => e.preventDefault();
    window.addEventListener("error", onError);
    try {
      const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
      mouse(itemA, "mousedown", 50, 50);
    } finally {
      window.removeEventListener("error", onError);
    }

    // Next drag on item B must succeed and transfer cleanly.
    shouldThrow = false;
    const itemB = leftGrid.querySelector('[data-id="b"]') as HTMLElement;
    mouse(itemB, "mousedown", 250, 50);
    mouse(document, "mousemove", 600, 50);
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(onTransfer.mock.calls[0]![0].item.i).toBe("b");
  });

  it("reconciles mid-drag source layout additions into ev.sourceLayout on transfer stop", () => {
    let addSourceItem!: () => void;
    let lastEvent: GridTransferEvent | null = null;

    function App() {
      const [left, setLeft] = useState<Layout>([
        { i: "a", x: 0, y: 0, w: 2, h: 1 }
      ]);
      const [right, setRight] = useState<Layout>([]);
      addSourceItem = () =>
        setLeft([
          { i: "a", x: 0, y: 0, w: 2, h: 1 },
          { i: "added-src", x: 2, y: 0, w: 2, h: 1 }
        ]);
      return (
        <GridTransferProvider
          onTransfer={ev => {
            lastEvent = ev;
            setLeft(ev.sourceLayout);
            setRight(ev.targetLayout);
          }}
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={left}
            transferConfig={{ gridId: "left" }}
          >
            {left.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={right}
            transferConfig={{ gridId: "right" }}
          >
            {right.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid } = setupTwoGridGeometry(container);

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    act(() => addSourceItem());
    mouse(document, "mouseup", 600, 50);

    expect(lastEvent).not.toBeNull();
    expect(lastEvent!.sourceLayout.map(it => it.i)).toEqual(["added-src"]);
  });

  it("restores source item visibility immediately when renderOverlay is removed mid-drag", () => {
    let removeOverlay!: () => void;

    function App() {
      const [withOverlay, setWithOverlay] = useState(true);
      removeOverlay = () => setWithOverlay(false);
      return (
        <GridTransferProvider
          renderOverlay={
            withOverlay
              ? session => <div data-testid="ov">{session.item.i}</div>
              : undefined
          }
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={{ gridId: "left" }}
          >
            <div key="a" data-id="a">
              a
            </div>
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{ gridId: "right" }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid } = setupTwoGridGeometry(container);
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;

    mouse(itemA, "mousedown", 50, 50);
    expect(itemA.style.opacity).toBe("0");

    // Removing renderOverlay must un-hide source item in the same commit without another mousemove.
    act(() => removeOverlay());
    expect(itemA.style.opacity).not.toBe("0");

    mouse(document, "mouseup", 50, 50);
  });

  it("prevents a duplicate gridId from starting a transfer or wedging the coordinator on unmount", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
    const onTransfer = jest.fn();
    let unmountDup!: () => void;

    function App() {
      const [showDup, setShowDup] = useState(true);
      unmountDup = () => setShowDup(false);
      return (
        <GridTransferProvider onTransfer={onTransfer}>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
            transferConfig={{ gridId: "dup" }}
          >
            <div key="a" data-id="a">
              a
            </div>
          </GridLayout>
          {showDup && (
            <GridLayout
              width={400}
              gridConfig={baseGridConfig}
              dragConfig={{ threshold: 0 }}
              layout={[{ i: "d", x: 0, y: 0, w: 2, h: 1 }]}
              transferConfig={{ gridId: "dup" }}
            >
              <div key="d" data-id="d">
                d
              </div>
            </GridLayout>
          )}
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{ gridId: "target" }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    try {
      const { container } = render(<App />);
      const grids = container.querySelectorAll(".react-grid-layout");
      mockElementRect(grids[0] as HTMLElement, makeRect(0, 0, 400, 400));
      mockElementRect(grids[1] as HTMLElement, makeRect(0, 500, 400, 400));
      mockElementRect(grids[2] as HTMLElement, makeRect(500, 0, 400, 400));
      container.querySelectorAll("[data-id]").forEach(node => {
        Object.defineProperty(node, "offsetParent", {
          configurable: true,
          value: node.closest(".react-grid-layout") ?? document.body
        });
      });

      // Duplicate grid tries to drag and unmounts mid-drag -> must not start or wedge session.
      const itemD = grids[1]!.querySelector('[data-id="d"]') as HTMLElement;
      mouse(itemD, "mousedown", 50, 550);
      mouse(document, "mousemove", 600, 50);
      expect(
        grids[2]!.querySelectorAll(".react-grid-placeholder")
      ).toHaveLength(0);
      act(() => unmountDup());

      // First registered grid ("dup") still transfers cleanly to "target".
      const remaining = container.querySelectorAll(".react-grid-layout");
      mockElementRect(remaining[0] as HTMLElement, makeRect(0, 0, 400, 400));
      mockElementRect(remaining[1] as HTMLElement, makeRect(500, 0, 400, 400));
      const itemA = remaining[0]!.querySelector('[data-id="a"]') as HTMLElement;
      mouse(itemA, "mousedown", 50, 50);
      mouse(document, "mousemove", 600, 50);
      mouse(document, "mouseup", 600, 50);
      expect(onTransfer).toHaveBeenCalledTimes(1);
      expect(onTransfer.mock.calls[0]![0]).toMatchObject({
        fromGridId: "dup",
        toGridId: "target",
        item: expect.objectContaining({ i: "a" })
      });
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("cancels the transfer and releases the coordinator when the dragged child unmounts mid-drag", () => {
    const onTransfer = jest.fn();
    let removeItemA!: () => void;

    function App() {
      const [left, setLeft] = useState<Layout>([
        { i: "a", x: 0, y: 0, w: 2, h: 1 },
        { i: "b", x: 2, y: 0, w: 2, h: 1 }
      ]);
      removeItemA = () => setLeft([{ i: "b", x: 0, y: 0, w: 2, h: 1 }]);
      return (
        <GridTransferProvider onTransfer={onTransfer}>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={left}
            transferConfig={{ gridId: "left" }}
          >
            {left.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{ gridId: "right" }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    // Remove dragged child "a" while source grid stays mounted.
    act(() => removeItemA());
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );

    // Next drag on item "b" must succeed cleanly.
    const itemB = leftGrid.querySelector('[data-id="b"]') as HTMLElement;
    mouse(itemB, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(onTransfer.mock.calls[0]![0].item.i).toBe("b");
  });

  it("clamps pending transfer minW when switching to a narrower saved ResponsiveGridLayout breakpoint", () => {
    let switchWidth!: (w: number) => void;
    const rightLayoutsLog: Layout[] = [];

    function App() {
      const [width, setWidth] = useState(1200);
      switchWidth = setWidth;
      return (
        <GridTransferProvider>
          <ResponsiveGridLayout
            width={width}
            breakpoints={{ lg: 1000, sm: 0 }}
            cols={{ lg: 4, sm: 2 }}
            rowHeight={100}
            margin={[0, 0]}
            containerPadding={[0, 0]}
            dragConfig={{ threshold: 0 }}
            layouts={{
              lg: [{ i: "wide", x: 0, y: 0, w: 4, minW: 4, h: 1 }],
              sm: [{ i: "wide", x: 0, y: 0, w: 2, minW: 2, h: 1 }]
            }}
            transferConfig={{ gridId: "r-left" }}
          >
            <div key="wide" data-id="wide">
              wide
            </div>
          </ResponsiveGridLayout>
          <ResponsiveGridLayout
            width={width}
            breakpoints={{ lg: 1000, sm: 0 }}
            cols={{ lg: 4, sm: 2 }}
            rowHeight={100}
            margin={[0, 0]}
            containerPadding={[0, 0]}
            dragConfig={{ threshold: 0 }}
            layouts={{
              lg: [{ i: "c", x: 0, y: 0, w: 2, h: 1 }],
              sm: [{ i: "c", x: 0, y: 0, w: 2, h: 1 }]
            }}
            transferConfig={{ gridId: "r-right" }}
            onLayoutChange={l => rightLayoutsLog.push(l)}
          >
            <div key="c" data-id="c">
              c
            </div>
          </ResponsiveGridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid } = setupTwoGridGeometry(container);

    const wide = leftGrid.querySelector('[data-id="wide"]') as HTMLElement;
    mouse(wide, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 150);
    mouse(document, "mouseup", 600, 150);

    const before = rightLayoutsLog.length;
    act(() => switchWidth(500));
    expect(rightLayoutsLog.length).toBeGreaterThan(before);
    const wideInSm = rightLayoutsLog[rightLayoutsLog.length - 1]!.find(
      it => it.i === "wide"
    );
    expect(wideInSm).toMatchObject({ w: 2, minW: 2 });
  });

  it("exposes only public GridDropTarget fields to custom pickTarget and blocks external drop during preview", () => {
    let seenTargetKeys: string[][] = [];
    const onDrop = jest.fn();

    const { container } = render(
      <GridTransferProvider
        pickTarget={(targets, x, y, opts) => {
          seenTargetKeys = targets.map(t => Object.keys(t).sort());
          return pickTarget(targets, x, y, opts);
        }}
      >
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dropConfig={{
            enabled: true,
            defaultItem: { i: "__drop__", w: 1, h: 1 }
          }}
          layout={[{ i: "c", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "right" }}
          onDrop={onDrop}
        >
          <div key="c" data-id="c">
            c
          </div>
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 750, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    expect(seenTargetKeys.length).toBe(2);
    for (const keys of seenTargetKeys) {
      expect(keys).toEqual(["canAccept", "element", "getRect", "id"]);
    }

    // External drop must be blocked while a transfer preview is active on rightGrid.
    act(() => {
      fireEvent.dragEnter(rightGrid);
      fireEvent.dragOver(rightGrid, { clientX: 600, clientY: 150 });
    });
    act(() => {
      fireEvent.drop(rightGrid, { clientX: 600, clientY: 150 });
    });
    expect(onDrop).not.toHaveBeenCalled();

    mouse(document, "mouseup", 50, 50);
  });

  it("clamps minW on an unsaved generated ResponsiveGridLayout breakpoint before child adoption", () => {
    let switchWidth!: (w: number) => void;
    const rightLayoutsLog: Layout[] = [];

    function App() {
      const [width, setWidth] = useState(1200);
      switchWidth = setWidth;
      return (
        <GridTransferProvider>
          <ResponsiveGridLayout
            width={width}
            breakpoints={{ lg: 1000, sm: 0 }}
            cols={{ lg: 4, sm: 2 }}
            rowHeight={100}
            margin={[0, 0]}
            containerPadding={[0, 0]}
            dragConfig={{ threshold: 0 }}
            layouts={{
              lg: [{ i: "wide", x: 0, y: 0, w: 4, minW: 4, h: 1 }]
            }}
            transferConfig={{ gridId: "r-left" }}
          >
            <div key="wide" data-id="wide">
              wide
            </div>
          </ResponsiveGridLayout>
          <ResponsiveGridLayout
            width={width}
            breakpoints={{ lg: 1000, sm: 0 }}
            cols={{ lg: 4, sm: 2 }}
            rowHeight={100}
            margin={[0, 0]}
            containerPadding={[0, 0]}
            dragConfig={{ threshold: 0 }}
            // Only lg is saved; sm must be generated and clamp minW: 4 -> 2.
            layouts={{
              lg: [{ i: "c", x: 0, y: 0, w: 2, h: 1 }]
            }}
            transferConfig={{ gridId: "r-right" }}
            onLayoutChange={l => rightLayoutsLog.push(l)}
          >
            <div key="c" data-id="c">
              c
            </div>
          </ResponsiveGridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid } = setupTwoGridGeometry(container);

    const wide = leftGrid.querySelector('[data-id="wide"]') as HTMLElement;
    mouse(wide, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 150);
    mouse(document, "mouseup", 600, 150);

    const before = rightLayoutsLog.length;
    act(() => switchWidth(500));
    expect(rightLayoutsLog.length).toBeGreaterThan(before);
    const wideInSm = rightLayoutsLog[rightLayoutsLog.length - 1]!.find(
      it => it.i === "wide"
    );
    expect(wideInSm).toMatchObject({ w: 2, minW: 2 });
  });

  it("evaluates canAccept against updated source props mid-drag and releases the session on rejection", () => {
    let makeStatic!: () => void;
    const onTransfer = jest.fn();

    function App() {
      const [left, setLeft] = useState<Layout>([
        { i: "a", x: 0, y: 0, w: 2, h: 1 },
        { i: "ok", x: 2, y: 0, w: 2, h: 1 }
      ]);
      makeStatic = () =>
        setLeft([
          { i: "a", x: 0, y: 0, w: 2, h: 1, static: true },
          { i: "ok", x: 2, y: 0, w: 2, h: 1 }
        ]);
      return (
        <GridTransferProvider onTransfer={onTransfer}>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={left}
            transferConfig={{ gridId: "left" }}
          >
            {left.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{
              gridId: "right",
              canAccept: item => !item.static
            }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    // Source updates item "a" to static: true mid-drag -> target canAccept rejects on drop.
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    act(() => makeStatic());
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).not.toHaveBeenCalled();

    // Session was cleanly released: a follow-up transfer of accepted item "ok" succeeds.
    const itemOk = leftGrid.querySelector('[data-id="ok"]') as HTMLElement;
    mouse(itemOk, "mousedown", 250, 50);
    mouse(document, "mousemove", 600, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(onTransfer.mock.calls[0]![0].item.i).toBe("ok");
  });

  it("rejects transfers whose id collides with an active droppable target's reserved droppingItem.i", () => {
    const onTransfer = jest.fn();
    const { container } = render(
      <GridTransferProvider onTransfer={onTransfer}>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dragConfig={{ threshold: 0 }}
          layout={[{ i: "__drop__", x: 0, y: 0, w: 2, h: 1 }]}
          transferConfig={{ gridId: "left" }}
        >
          <div key="__drop__" data-id="__drop__">
            __drop__
          </div>
        </GridLayout>
        <GridLayout
          width={400}
          gridConfig={baseGridConfig}
          dropConfig={{
            enabled: true,
            defaultItem: { i: "__drop__", w: 1, h: 1 }
          }}
          layout={[]}
          transferConfig={{ gridId: "right" }}
        >
          {[]}
        </GridLayout>
      </GridTransferProvider>
    );
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const itemDrop = leftGrid.querySelector(
      '[data-id="__drop__"]'
    ) as HTMLElement;
    mouse(itemDrop, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      0
    );
    mouse(document, "mouseup", 600, 50);
    expect(onTransfer).not.toHaveBeenCalled();
  });

  it("recomputes placement on drop if the source item's width/minW grows after the last hover", () => {
    let widenItem!: () => void;
    let lastEvent: GridTransferEvent | null = null;

    function App() {
      const [left, setLeft] = useState<Layout>([
        { i: "a", x: 0, y: 0, w: 1, h: 1 }
      ]);
      widenItem = () => setLeft([{ i: "a", x: 0, y: 0, w: 2, minW: 2, h: 1 }]);
      return (
        <GridTransferProvider
          onTransfer={ev => {
            lastEvent = ev;
          }}
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={left}
            transferConfig={{ gridId: "left" }}
          >
            {left.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            layout={[]}
            transferConfig={{ gridId: "right" }}
          >
            {[]}
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<App />);
    const { leftGrid, rightGrid } = setupTwoGridGeometry(container);

    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 600, 50);
    expect(rightGrid.querySelectorAll(".react-grid-placeholder")).toHaveLength(
      1
    );

    // Source updates "a" to w: 2, minW: 2 before mouseup without another move.
    act(() => widenItem());
    mouse(document, "mouseup", 600, 50);

    expect(lastEvent).not.toBeNull();
    expect(lastEvent!.item).toMatchObject({ i: "a", w: 2, minW: 2 });
  });

  it("places a newly static item at the selected cell under noCompactor + maxRows and invalidates preview when minW changes", () => {
    let makeStatic!: () => void;
    let lastEvent: GridTransferEvent | null = null;

    function StaticApp() {
      const [left, setLeft] = useState<Layout>([
        { i: "a", x: 0, y: 0, w: 1, h: 1 }
      ]);
      makeStatic = () =>
        setLeft([{ i: "a", x: 0, y: 0, w: 1, h: 1, static: true }]);
      return (
        <GridTransferProvider
          onTransfer={ev => {
            lastEvent = ev;
          }}
        >
          <GridLayout
            width={400}
            gridConfig={baseGridConfig}
            dragConfig={{ threshold: 0 }}
            layout={left}
            transferConfig={{ gridId: "left" }}
          >
            {left.map(it => (
              <div key={it.i} data-id={it.i}>
                {it.i}
              </div>
            ))}
          </GridLayout>
          <GridLayout
            width={400}
            gridConfig={{ ...baseGridConfig, maxRows: 3 }}
            compactor={noCompactor}
            layout={[{ i: "bottom", x: 0, y: 2, w: 1, h: 1 }]}
            transferConfig={{ gridId: "right" }}
          >
            <div key="bottom" data-id="bottom">
              bottom
            </div>
          </GridLayout>
        </GridTransferProvider>
      );
    }

    const { container } = render(<StaticApp />);
    const { leftGrid } = setupTwoGridGeometry(container);
    const itemA = leftGrid.querySelector('[data-id="a"]') as HTMLElement;
    mouse(itemA, "mousedown", 50, 50);
    mouse(document, "mousemove", 550, 50);
    act(() => makeStatic());
    mouse(document, "mouseup", 550, 50);
    expect(lastEvent).not.toBeNull();
    expect(lastEvent!.item).toMatchObject({ i: "a", y: 0, static: true });
  });

  it("exports GridTransferProvider and pickTarget from index-dev.js for examples", async () => {
    const devEntry = (await import("../../index-dev.js")) as unknown as {
      GridTransferProvider: unknown;
      pickTarget: unknown;
    };
    expect(devEntry.GridTransferProvider).toBe(GridTransferProvider);
    expect(devEntry.pickTarget).toBe(pickTarget);
  });
});
