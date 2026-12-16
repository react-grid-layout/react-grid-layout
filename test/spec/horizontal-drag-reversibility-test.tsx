import React, { useLayoutEffect, useRef, useState } from "react";
import { act, render, renderHook } from "@testing-library/react";
import GridLayout from "../../src/react/components/GridLayout";
import { useGridLayout } from "../../src/react/hooks/useGridLayout";
import {
  horizontalCompactor,
  horizontalOverlapCompactor
} from "../../src/core/compactors";
import { fastHorizontalCompactor } from "../../src/extras/fastHorizontalCompactor";
import { createHorizontalDragBase } from "../../src/core/interaction/resolveDrag";
import type { Compactor, Layout, LayoutItem } from "../../src/core/types";
import { installGridGeometry } from "../golden-react/geometry";

function mouse(node: Element | Document, type: string, x: number, y: number) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: type === "mouseup" ? 0 : 1,
    clientX: x,
    clientY: y
  });
  act(() => {
    node.dispatchEvent(event);
  });
}

function positionOf(el: HTMLElement): [number, number] {
  const match = el.style.transform.match(/-?\d+(?:\.\d+)?(?=px)/g);
  return match ? [Number(match[0]), Number(match[1])] : [0, 0];
}

describe("horizontal compaction drag reversibility (#2156)", () => {
  const fullRowLayout: Layout = [
    { i: "0", x: 0, y: 0, w: 2, h: 2 },
    { i: "1", x: 2, y: 0, w: 2, h: 2 },
    { i: "2", x: 4, y: 0, w: 2, h: 2 },
    { i: "3", x: 6, y: 0, w: 2, h: 2 },
    { i: "4", x: 8, y: 0, w: 2, h: 2 },
    { i: "5", x: 10, y: 0, w: 2, h: 2 },
    { i: "6", x: 0, y: 2, w: 2, h: 2 }
  ];

  it("restores tiles displaced to a lower row when dragging back to the start position", () => {
    const onLayoutChange = jest.fn();
    const { container } = render(
      <GridLayout
        width={1200}
        layout={fullRowLayout}
        gridConfig={{
          cols: 12,
          rowHeight: 100,
          margin: [0, 0],
          containerPadding: [0, 0]
        }}
        dragConfig={{ threshold: 0 }}
        compactor={horizontalCompactor}
        onLayoutChange={onLayoutChange}
      >
        {fullRowLayout.map(item => (
          <div key={item.i} data-id={item.i}>
            {item.i}
          </div>
        ))}
      </GridLayout>
    );

    onLayoutChange.mockClear();
    const geometry = installGridGeometry(container, {
      width: 1200,
      height: 600
    });

    const item5 = container.querySelector('[data-id="5"]') as HTMLElement;
    const item6 = container.querySelector('[data-id="6"]') as HTMLElement;
    expect(positionOf(item5)).toEqual([1000, 0]);
    expect(positionOf(item6)).toEqual([0, 200]);

    // Drag item 6 from (0, 2) up onto (0, 0), overflowing item 5 onto row 2.
    mouse(item6, "mousedown", 50, 250);
    mouse(document, "mousemove", 50, 50);
    expect(positionOf(item5)[1]).toBeGreaterThan(0);

    // Drag item 6 back to (0, 2) and drop: item 5 must return to (10, 0)
    // instead of staying stranded on row 2.
    mouse(document, "mousemove", 50, 250);
    mouse(document, "mouseup", 50, 250);

    expect(positionOf(item5)).toEqual([1000, 0]);
    expect(positionOf(item6)).toEqual([0, 200]);
    expect(onLayoutChange).not.toHaveBeenCalled();
    geometry.uninstall();
  });

  it("does not strand displaced tiles from intermediate hovered rows when dropping elsewhere", () => {
    const onDragStop = jest.fn();
    const { container } = render(
      <GridLayout
        width={1200}
        layout={fullRowLayout}
        gridConfig={{
          cols: 12,
          rowHeight: 100,
          margin: [0, 0],
          containerPadding: [0, 0]
        }}
        dragConfig={{ threshold: 0 }}
        compactor={horizontalCompactor}
        onDragStop={onDragStop}
      >
        {fullRowLayout.map(item => (
          <div key={item.i} data-id={item.i}>
            {item.i}
          </div>
        ))}
      </GridLayout>
    );

    const geometry = installGridGeometry(container, {
      width: 1200,
      height: 800
    });
    const item6 = container.querySelector('[data-id="6"]') as HTMLElement;
    // Hover over row 0 (displacing item 5), then drop on row 4.
    mouse(item6, "mousedown", 50, 250);
    mouse(document, "mousemove", 50, 50);
    mouse(document, "mousemove", 50, 450);
    mouse(document, "mouseup", 50, 450);

    const finalLayout = onDragStop.mock.calls[0][0] as Layout;
    const final5 = finalLayout.find((it: LayoutItem) => it.i === "5");
    const final6 = finalLayout.find((it: LayoutItem) => it.i === "6");
    expect(final5).toMatchObject({ x: 10, y: 0 });
    expect(final6).toMatchObject({ x: 0, y: 4 });
    geometry.uninstall();
  });

  it("keeps the drag-start base immutable across multi-hop hovers with statics", () => {
    const layoutWithStatics: Layout = [
      { i: "0", x: 8, y: 0, w: 4, h: 2, static: true },
      { i: "1", x: 0, y: 2, w: 4, h: 3, static: true },
      { i: "2", x: 4, y: 1, w: 4, h: 3 },
      { i: "3", x: 8, y: 2, w: 2, h: 3 }
    ];
    const runPath = (hops: [number, number][]) => {
      const onDragStop = jest.fn();
      const { container, unmount } = render(
        <GridLayout
          width={1200}
          layout={layoutWithStatics}
          gridConfig={{
            cols: 12,
            rowHeight: 100,
            margin: [0, 0],
            containerPadding: [0, 0]
          }}
          dragConfig={{ threshold: 0 }}
          compactor={horizontalCompactor}
          onDragStop={onDragStop}
        >
          {layoutWithStatics.map(item => (
            <div key={item.i} data-id={item.i}>
              {item.i}
            </div>
          ))}
        </GridLayout>
      );
      const geometry = installGridGeometry(container, {
        width: 1200,
        height: 800
      });
      const item3 = container.querySelector('[data-id="3"]') as HTMLElement;
      mouse(item3, "mousedown", 850, 250);
      for (const [tx, ty] of hops) {
        mouse(document, "mousemove", tx * 100 + 50, ty * 100 + 50);
      }
      const [lastX, lastY] = hops[hops.length - 1]!;
      mouse(document, "mouseup", lastX * 100 + 50, lastY * 100 + 50);
      geometry.uninstall();
      unmount();
      return (onDragStop.mock.calls[0][0] as Layout).map(({ i, x, y }) => ({
        i,
        x,
        y
      }));
    };

    const direct = runPath([[9, 1]]);
    const viaDetour = runPath([
      [2, 3],
      [9, 1]
    ]);
    expect(viaDetour).toEqual(direct);
  });

  it("keeps the drag base intact when parent re-renders with an inline horizontal compactor", () => {
    function Wrapper() {
      const [, setTicks] = useState(0);
      return (
        <GridLayout
          width={1200}
          layout={fullRowLayout}
          gridConfig={{
            cols: 12,
            rowHeight: 100,
            margin: [0, 0],
            containerPadding: [0, 0]
          }}
          dragConfig={{ threshold: 0 }}
          compactor={{ ...horizontalCompactor }}
          onDragStart={() => setTicks(t => t + 1)}
          onDrag={() => setTicks(t => t + 1)}
        >
          {fullRowLayout.map(item => (
            <div key={item.i} data-id={item.i}>
              {item.i}
            </div>
          ))}
        </GridLayout>
      );
    }

    const { container } = render(<Wrapper />);
    const geometry = installGridGeometry(container, {
      width: 1200,
      height: 600
    });
    const item5 = container.querySelector('[data-id="5"]') as HTMLElement;
    const item6 = container.querySelector('[data-id="6"]') as HTMLElement;

    mouse(item6, "mousedown", 50, 250);
    mouse(document, "mousemove", 50, 50);
    mouse(document, "mousemove", 50, 250);
    mouse(document, "mouseup", 50, 250);

    expect(positionOf(item5)).toEqual([1000, 0]);
    expect(positionOf(item6)).toEqual([0, 200]);
    geometry.uninstall();
  });

  it("respects preventCollision and allowOverlap on horizontal compactors", () => {
    const simple: Layout = [
      { i: "a", x: 0, y: 0, w: 2, h: 2 },
      { i: "b", x: 2, y: 0, w: 2, h: 2 }
    ];

    const cases: [Compactor, number][] = [
      [{ ...horizontalCompactor, preventCollision: true }, 0],
      [horizontalOverlapCompactor, 2]
    ];
    for (const [compactor, expectedAX] of cases) {
      const onDragStop = jest.fn();
      const { container, unmount } = render(
        <GridLayout
          width={1200}
          layout={simple}
          gridConfig={{
            cols: 12,
            rowHeight: 100,
            margin: [0, 0],
            containerPadding: [0, 0]
          }}
          dragConfig={{ threshold: 0 }}
          compactor={compactor}
          onDragStop={onDragStop}
        >
          {simple.map(it => (
            <div key={it.i} data-id={it.i}>
              {it.i}
            </div>
          ))}
        </GridLayout>
      );
      const geometry = installGridGeometry(container, {
        width: 1200,
        height: 400
      });
      const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
      mouse(itemA, "mousedown", 50, 50);
      mouse(document, "mousemove", 250, 50);
      mouse(document, "mouseup", 250, 50);
      expect(onDragStop.mock.calls[0][0]).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ i: "a", x: expectedAX, y: 0 }),
          expect.objectContaining({ i: "b", x: 2, y: 0 })
        ])
      );
      geometry.uninstall();
      unmount();
    }

    // Static non-draggable item returns null base.
    const staticItem: LayoutItem = {
      i: "s",
      x: 0,
      y: 0,
      w: 2,
      h: 2,
      static: true
    };
    expect(
      createHorizontalDragBase(
        [staticItem],
        staticItem,
        horizontalCompactor,
        12,
        false
      )
    ).toBeNull();
  });

  it("drops the horizontal drag base if preventCollision turns on mid-drag", () => {
    const simple: Layout = [
      { i: "a", x: 0, y: 0, w: 2, h: 2 },
      { i: "b", x: 2, y: 0, w: 2, h: 2 }
    ];
    const onDragStop = jest.fn();
    const make = (compactor: Compactor) => (
      <GridLayout
        width={1200}
        layout={simple}
        gridConfig={{
          cols: 12,
          rowHeight: 100,
          margin: [0, 0],
          containerPadding: [0, 0]
        }}
        dragConfig={{ threshold: 0 }}
        compactor={compactor}
        onDragStop={onDragStop}
      >
        {simple.map(it => (
          <div key={it.i} data-id={it.i}>
            {it.i}
          </div>
        ))}
      </GridLayout>
    );

    const { container, rerender } = render(make(horizontalCompactor));
    const geometry = installGridGeometry(container, {
      width: 1200,
      height: 400
    });
    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;

    mouse(itemA, "mousedown", 50, 50);
    // Turning preventCollision on mid-drag must disengage the base so a cannot push b.
    rerender(make({ ...horizontalCompactor, preventCollision: true }));
    mouse(document, "mousemove", 250, 50);
    mouse(document, "mouseup", 250, 50);

    const finalLayout = onDragStop.mock.calls[0][0] as Layout;
    expect(finalLayout.find(it => it.i === "a")).toMatchObject({ x: 0, y: 0 });
    expect(finalLayout.find(it => it.i === "b")).toMatchObject({ x: 2, y: 0 });
    geometry.uninstall();
  });

  it("does not revert a concurrent resize while dragging another item in GridLayout", () => {
    const layout: Layout = [
      { i: "0", x: 0, y: 0, w: 2, h: 2 },
      { i: "6", x: 0, y: 2, w: 2, h: 2 }
    ];
    const onResizeStop = jest.fn();
    const onDragStop = jest.fn();
    const { container } = render(
      <GridLayout
        width={1200}
        layout={layout}
        gridConfig={{
          cols: 12,
          rowHeight: 100,
          margin: [0, 0],
          containerPadding: [0, 0]
        }}
        dragConfig={{ threshold: 0 }}
        compactor={horizontalCompactor}
        onResizeStop={onResizeStop}
        onDragStop={onDragStop}
      >
        {layout.map(it => (
          <div key={it.i} data-id={it.i}>
            {it.i}
          </div>
        ))}
      </GridLayout>
    );

    const geometry = installGridGeometry(container, {
      width: 1200,
      height: 800
    });
    const item6 = container.querySelector('[data-id="6"]') as HTMLElement;
    const handle0 = container.querySelector(
      '[data-id="0"] .react-resizable-handle-se'
    ) as HTMLElement;

    // Start dragging item 6 down to row 4.
    mouse(item6, "mousedown", 50, 250);
    mouse(document, "mousemove", 50, 450);

    // Resize item 0 to 4x3 mid-drag via a separate touch gesture.
    const touch = (type: string, target: EventTarget, x: number, y: number) => {
      const point = { identifier: 7, clientX: x, clientY: y, target };
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "targetTouches", {
        value: type === "touchend" ? [] : [point]
      });
      Object.defineProperty(event, "changedTouches", { value: [point] });
      act(() => {
        target.dispatchEvent(event);
      });
    };
    touch("touchstart", handle0, 200, 200);
    touch("touchmove", document, 400, 300);
    touch("touchend", document, 400, 300);
    expect(
      onResizeStop.mock.calls[0][0].find((it: LayoutItem) => it.i === "0")
    ).toMatchObject({ w: 4, h: 3 });

    // Continue moving item 6 and drop: item 0's 4x3 resize must persist.
    mouse(document, "mousemove", 150, 450);
    mouse(document, "mouseup", 150, 450);

    const finalLayout = onDragStop.mock.calls[0][0] as Layout;
    expect(finalLayout.find(it => it.i === "0")).toMatchObject({ w: 4, h: 3 });
    geometry.uninstall();
  });

  it.each([
    ["horizontalCompactor", horizontalCompactor],
    ["fastHorizontalCompactor", fastHorizontalCompactor]
  ])(
    "keeps useGridLayout hover-and-return reversible with %s",
    (_name, compactor) => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: fullRowLayout,
          cols: 12,
          compactor
        })
      );

      act(() => {
        result.current.onDragStart("6", 0, 2);
      });
      act(() => {
        result.current.onDrag("6", 0, 0);
      });
      // Item 5 wrapped to a lower row while hovering row 0.
      expect(result.current.layout.find(it => it.i === "5")!.y).toBeGreaterThan(
        0
      );

      act(() => {
        result.current.onDrag("6", 0, 2);
      });
      act(() => {
        result.current.onDragStop("6", 0, 2);
      });

      expect(result.current.layout.find(it => it.i === "5")).toMatchObject({
        x: 10,
        y: 0
      });
      expect(result.current.layout.find(it => it.i === "6")).toMatchObject({
        x: 0,
        y: 2
      });
    }
  );

  it("keeps the useGridLayout drag base for equivalent inline compactors", () => {
    const { result, rerender } = renderHook(
      ({ compactor }: { compactor: Compactor }) =>
        useGridLayout({
          layout: fullRowLayout,
          cols: 12,
          compactor
        }),
      { initialProps: { compactor: { ...horizontalCompactor } as Compactor } }
    );

    act(() => {
      result.current.onDragStart("6", 0, 2);
    });
    // Host re-renders with a newly allocated but semantically equivalent compactor.
    rerender({ compactor: { ...horizontalCompactor } });
    act(() => {
      result.current.onDrag("6", 0, 0);
    });
    expect(result.current.layout.find(it => it.i === "5")!.y).toBeGreaterThan(
      0
    );

    rerender({ compactor: { ...horizontalCompactor } });
    act(() => {
      result.current.onDrag("6", 0, 2);
    });
    // Item 5 must be restored in the return preview itself, before onDragStop.
    expect(result.current.layout.find(it => it.i === "5")).toMatchObject({
      x: 10,
      y: 0
    });
    act(() => {
      result.current.onDragStop("6", 0, 2);
    });
    expect(result.current.layout.find(it => it.i === "5")).toMatchObject({
      x: 10,
      y: 0
    });
  });

  it("preserves mid-drag setLayout, onResize, preventCollision, and compactor changes in useGridLayout", () => {
    // Mid-drag setLayout adding an item must not be discarded by the drag base.
    const { result, rerender } = renderHook(
      ({
        compactor,
        preventCollision
      }: {
        compactor: Compactor;
        preventCollision: boolean;
      }) =>
        useGridLayout({
          layout: fullRowLayout,
          cols: 12,
          compactor,
          preventCollision
        }),
      {
        initialProps: {
          compactor: horizontalCompactor as Compactor,
          preventCollision: false
        }
      }
    );

    act(() => {
      result.current.onDragStart("6", 0, 2);
    });
    act(() => {
      result.current.setLayout([
        ...fullRowLayout,
        { i: "new", x: 0, y: 6, w: 2, h: 2 }
      ]);
    });
    act(() => {
      result.current.onDrag("6", 0, 0);
      result.current.onDragStop("6", 0, 0);
    });
    expect(result.current.layout.find(it => it.i === "new")).toBeDefined();

    // Mid-drag onResize must not be reverted by the drag base.
    act(() => {
      result.current.setLayout(fullRowLayout);
    });
    act(() => {
      result.current.onDragStart("6", 0, 2);
    });
    act(() => {
      result.current.onResize("0", 1, 1);
    });
    act(() => {
      result.current.onDrag("6", 2, 2);
      result.current.onDragStop("6", 2, 2);
    });
    expect(result.current.layout.find(it => it.i === "0")).toMatchObject({
      w: 1,
      h: 1
    });

    // Same-batch setLayout + onDragStart must not lose the added item on drag.
    act(() => {
      result.current.setLayout([
        ...fullRowLayout,
        { i: "batched", x: 0, y: 6, w: 2, h: 2 }
      ]);
      result.current.onDragStart("6", 0, 2);
    });
    act(() => {
      result.current.onDrag("6", 0, 0);
      result.current.onDragStop("6", 0, 0);
    });
    expect(result.current.layout.find(it => it.i === "batched")).toBeDefined();

    // Switching preventCollision on mid-drag clears the base so collisions block.
    act(() => {
      result.current.setLayout([
        { i: "a", x: 0, y: 0, w: 2, h: 2 },
        { i: "b", x: 2, y: 0, w: 2, h: 2 }
      ]);
    });
    act(() => {
      result.current.onDragStart("a", 0, 0);
    });
    rerender({ compactor: horizontalCompactor, preventCollision: true });
    act(() => {
      result.current.onDrag("a", 2, 0);
      result.current.onDragStop("a", 2, 0);
    });
    expect(result.current.layout.find(it => it.i === "a")).toMatchObject({
      x: 0,
      y: 0
    });
    expect(result.current.layout.find(it => it.i === "b")).toMatchObject({
      x: 2,
      y: 0
    });
  });

  it("uses a replacement horizontal compactor if onDragStop runs before passive cleanup", () => {
    const replacementCompact = jest.fn((layout: Layout) =>
      layout.map(item => (item.i === "6" ? { ...item, x: 4, y: 4 } : item))
    );
    const replacementCompactor: Compactor = {
      type: "horizontal",
      allowOverlap: false,
      compact: replacementCompact
    };

    const { result, rerender } = renderHook(
      ({ compactor, stopNow }: { compactor: Compactor; stopNow: boolean }) => {
        const hook = useGridLayout({
          layout: fullRowLayout,
          cols: 12,
          compactor
        });
        const stoppedRef = useRef(false);
        useLayoutEffect(() => {
          if (stopNow && !stoppedRef.current) {
            stoppedRef.current = true;
            hook.onDragStop("6", 0, 2);
          }
        }, [stopNow, hook]);
        return hook;
      },
      {
        initialProps: {
          compactor: horizontalCompactor as Compactor,
          stopNow: false
        }
      }
    );

    act(() => {
      result.current.onDragStart("6", 0, 2);
    });
    rerender({ compactor: replacementCompactor, stopNow: true });

    expect(replacementCompact).toHaveBeenCalled();
    expect(result.current.layout.find(it => it.i === "6")).toMatchObject({
      x: 4,
      y: 4
    });
  });

  it("does not stick in dragging state if a custom horizontal compactor throws at drag start", () => {
    let shouldThrow = true;
    const throwingCompactor: Compactor = {
      type: "horizontal",
      allowOverlap: false,
      compact(layout, cols) {
        if (shouldThrow) throw new Error("incomplete input");
        return horizontalCompactor.compact(layout, cols);
      }
    };

    const initial: Layout = [
      { i: "a", x: 0, y: 0, w: 2, h: 2 },
      { i: "b", x: 2, y: 0, w: 2, h: 2 }
    ];
    const updated: Layout = [
      { i: "a", x: 0, y: 0, w: 4, h: 2 },
      { i: "b", x: 4, y: 0, w: 2, h: 2 }
    ];

    shouldThrow = false;
    const { result, rerender } = renderHook(
      ({ layout }: { layout: Layout }) =>
        useGridLayout({ layout, cols: 12, compactor: throwingCompactor }),
      { initialProps: { layout: initial } }
    );

    shouldThrow = true;
    expect(() => {
      act(() => {
        result.current.onDragStart("a", 0, 0);
      });
    }).toThrow("incomplete input");

    shouldThrow = false;
    rerender({ layout: updated });
    expect(result.current.layout.find(it => it.i === "a")).toMatchObject({
      w: 4
    });
  });
});
