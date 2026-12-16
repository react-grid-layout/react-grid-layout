import React, { useRef, useState } from "react";
import ReactDOM from "react-dom";
import { act, fireEvent, render } from "@testing-library/react";
import GridLayout from "../../src/react/components/GridLayout";
import { ResponsiveGridLayout } from "../../src/react/components/ResponsiveGridLayout";
import { GridTransferProvider } from "../../src/react/context/GridTransferProvider";
import { pickTarget } from "../../src/react/context/pickTarget";
import {
  horizontalCompactor,
  noCompactor,
  verticalCompactor
} from "../../src/core/compactors";
import { createScaledStrategy } from "../../src/core/position";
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
    let unrelatedRenders = 0;
    const UnrelatedGrid = React.memo(function UnrelatedGrid() {
      unrelatedRenders++;
      return (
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
    const rendersBefore = unrelatedRenders;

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

    expect(unrelatedRenders).toBe(rendersBefore);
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
});
