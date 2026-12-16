import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import GridLayout from "../../src/react/components/GridLayout";
import ResponsiveGridLayout from "../../src/react/components/ResponsiveGridLayout";
import {
  calcGridItemPosition,
  calcXY,
  type PositionParams
} from "../../src/core/calculate";
import { mirrorHandleAxis } from "../../src/core/position";
import { noCompactor } from "../../src/core/compactors";
import { computeDropPosition } from "../../src/react/components/dropMath";
import type { Layout, ResizeHandleAxis } from "../../src/core/types";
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

describe("RTL coordinate math (#1794)", () => {
  it.each([
    {
      name: "zero margin",
      containerWidth: 1200,
      cols: 12,
      margin: [0, 0] as const,
      containerPadding: [0, 0] as const
    },
    {
      name: "10px margin and non-divisible width",
      containerWidth: 1173,
      cols: 12,
      margin: [10, 10] as const,
      containerPadding: [10, 10] as const
    }
  ])(
    "mirrors horizontal placement, keeps exact margins, and round-trips calcXY ($name)",
    ({ containerWidth, cols, margin, containerPadding }) => {
      const params: PositionParams = {
        cols,
        rowHeight: 50,
        margin,
        containerPadding,
        containerWidth,
        maxRows: Infinity,
        direction: "rtl"
      };

      // x=0 sits flush against the container's right padding.
      const first = calcGridItemPosition(params, 0, 0, 2, 1);
      expect(first.left + first.width).toBe(
        containerWidth - containerPadding[0]
      );

      // Adjacent logical neighbor sits immediately to the left with exact margin.
      const second = calcGridItemPosition(params, 2, 0, 3, 1);
      expect(first.left - (second.left + second.width)).toBe(margin[0]);

      // Round-trip over every valid (x, w) pair.
      for (let w = 1; w <= 4; w++) {
        for (let x = 0; x <= cols - w; x++) {
          const pos = calcGridItemPosition(params, x, 2, w, 1);
          expect(calcXY(params, pos.top, pos.left, w, 1)).toEqual({ x, y: 2 });
        }
      }
    }
  );

  it("mirrors east/west resize handle axes and is an involution", () => {
    const pairs: [ResizeHandleAxis, ResizeHandleAxis][] = [
      ["n", "n"],
      ["s", "s"],
      ["e", "w"],
      ["w", "e"],
      ["ne", "nw"],
      ["nw", "ne"],
      ["se", "sw"],
      ["sw", "se"]
    ];
    for (const [axis, expected] of pairs) {
      expect(mirrorHandleAxis(axis)).toBe(expected);
      expect(mirrorHandleAxis(expected)).toBe(axis);
    }
    // Inherited Object.prototype property names must not resolve to functions.
    expect(mirrorHandleAxis("constructor" as ResizeHandleAxis)).toBe(
      "constructor"
    );
    expect(mirrorHandleAxis("toString" as ResizeHandleAxis)).toBe("toString");
  });

  it("maps external drops near the right edge to x=0 in RTL", () => {
    const gridEl = document.createElement("div");
    gridEl.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 1200,
        height: 600,
        right: 1200,
        bottom: 600,
        x: 0,
        y: 0,
        toJSON: () => ({})
      }) as DOMRect;
    const base = {
      cols: 12,
      rowHeight: 100,
      margin: [0, 0] as const,
      containerPadding: [0, 0] as const,
      containerWidth: 1200,
      maxRows: Infinity,
      direction: "rtl" as const,
      gridElement: gridEl,
      droppingItem: { w: 2, h: 1 },
      event: new Event("dragover"),
      transformScale: 1
    };

    const nearRight = computeDropPosition({
      ...base,
      clientX: 1100,
      clientY: 50
    });
    expect(nearRight.calculatedXY).toEqual({ x: 0, y: 0 });

    const nearLeft = computeDropPosition({
      ...base,
      clientX: 100,
      clientY: 50
    });
    expect(nearLeft.calculatedXY).toEqual({ x: 10, y: 0 });
  });
});

describe("RTL GridLayout and ResponsiveGridLayout interactions (#1794, #2002)", () => {
  const layout: Layout = [
    { i: "a", x: 0, y: 0, w: 2, h: 2 },
    { i: "b", x: 4, y: 0, w: 2, h: 2 }
  ];

  it("positions items from the right, mirrors handles, and reacts to direction toggles", () => {
    const make = (direction: "ltr" | "rtl") => (
      <GridLayout
        width={1200}
        layout={layout}
        gridConfig={{
          cols: 12,
          rowHeight: 100,
          margin: [0, 0],
          containerPadding: [0, 0],
          direction
        }}
        compactor={noCompactor}
      >
        {layout.map(it => (
          <div key={it.i} data-id={it.i}>
            {it.i}
          </div>
        ))}
      </GridLayout>
    );

    const { container, rerender } = render(make("rtl"));
    const grid = container.querySelector(".react-grid-layout") as HTMLElement;
    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    const itemB = container.querySelector('[data-id="b"]') as HTMLElement;

    expect(grid.getAttribute("dir")).toBe("rtl");
    expect(positionOf(itemA)).toEqual([1000, 0]);
    expect(positionOf(itemB)).toEqual([600, 0]);
    // Default logical "se" handle renders on physical bottom-left ("sw") in RTL.
    expect(itemA.querySelector(".react-resizable-handle-sw")).not.toBeNull();
    expect(itemA.querySelector(".react-resizable-handle-se")).toBeNull();

    rerender(make("ltr"));
    expect(grid.getAttribute("dir")).toBeNull();
    expect(positionOf(itemA)).toEqual([0, 0]);
    expect(positionOf(itemB)).toEqual([400, 0]);
    expect(itemA.querySelector(".react-resizable-handle-se")).not.toBeNull();
  });

  it("moves logical x upward when dragging leftward in RTL", () => {
    const onDragStop = jest.fn();
    const { container } = render(
      <GridLayout
        width={1200}
        layout={layout}
        gridConfig={{
          cols: 12,
          rowHeight: 100,
          margin: [0, 0],
          containerPadding: [0, 0],
          direction: "rtl"
        }}
        dragConfig={{ threshold: 0 }}
        compactor={noCompactor}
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
      height: 600
    });
    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    expect(positionOf(itemA)).toEqual([1000, 0]);

    // Drag item A 200px to the left: logical x moves 0 -> 2, screen left 1000 -> 800.
    mouse(itemA, "mousedown", 1050, 50);
    mouse(document, "mousemove", 850, 50);
    mouse(document, "mouseup", 850, 50);

    expect(onDragStop).toHaveBeenCalledTimes(1);
    expect(onDragStop.mock.calls[0][2]).toMatchObject({ x: 2, y: 0 });
    expect(positionOf(itemA)).toEqual([800, 0]);
    geometry.uninstall();
  });

  it("grows leftward and shrinks rightward on the inline-end handle in RTL (#2002)", () => {
    const onResizeStop = jest.fn();
    const { container } = render(
      <GridLayout
        width={1200}
        layout={layout}
        gridConfig={{
          cols: 12,
          rowHeight: 100,
          margin: [0, 0],
          containerPadding: [0, 0],
          direction: "rtl"
        }}
        resizeConfig={{ handles: ["se", "sw"] }}
        compactor={noCompactor}
        onResizeStop={onResizeStop}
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
      height: 600
    });
    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    // Logical "se" is physically "sw" on the left edge of itemA (x=0, left=1000..1200).
    const inlineEndHandle = itemA.querySelector(
      ".react-resizable-handle-sw"
    ) as HTMLElement;

    // Drag leftward 100px -> grows w: 2 -> 3, logical x stays 0 (anchored at right edge).
    mouse(inlineEndHandle, "mousedown", 1000, 200);
    mouse(document, "mousemove", 900, 200);
    mouse(document, "mouseup", 900, 200);

    expect(onResizeStop.mock.calls[0][2]).toMatchObject({ x: 0, w: 3, h: 2 });
    expect(positionOf(itemA)).toEqual([900, 0]);
    expect(itemA.style.width).toBe("300px");

    // Drag rightward 100px -> shrinks w: 3 -> 2 (must shrink, not grow).
    geometry.refresh();
    mouse(inlineEndHandle, "mousedown", 900, 200);
    mouse(document, "mousemove", 1000, 200);
    mouse(document, "mouseup", 1000, 200);

    expect(onResizeStop.mock.calls[1][2]).toMatchObject({ x: 0, w: 2, h: 2 });
    expect(positionOf(itemA)).toEqual([1000, 0]);
    expect(itemA.style.width).toBe("200px");

    // Logical "sw" is physically "se" on itemB (x=4, left=600..800).
    // Dragging rightward 100px expands toward x=0 (x: 4 -> 3, w: 2 -> 3, left stays 600).
    const itemB = container.querySelector('[data-id="b"]') as HTMLElement;
    const inlineStartHandle = itemB.querySelector(
      ".react-resizable-handle-se"
    ) as HTMLElement;
    mouse(inlineStartHandle, "mousedown", 800, 200);
    mouse(document, "mousemove", 900, 200);
    mouse(document, "mouseup", 900, 200);

    expect(onResizeStop.mock.calls[2][2]).toMatchObject({ x: 3, w: 3, h: 2 });
    expect(positionOf(itemB)).toEqual([600, 0]);
    expect(itemB.style.width).toBe("300px");
    geometry.uninstall();
  });

  it("forwards direction prop from ResponsiveGridLayout", () => {
    const { container } = render(
      <ResponsiveGridLayout
        width={1200}
        breakpoint="lg"
        direction="rtl"
        margin={[0, 0]}
        containerPadding={[0, 0]}
        rowHeight={100}
        layouts={{ lg: [{ i: "a", x: 0, y: 0, w: 2, h: 2 }] }}
      >
        <div key="a" data-id="a">
          a
        </div>
      </ResponsiveGridLayout>
    );
    const grid = container.querySelector(".react-grid-layout") as HTMLElement;
    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    expect(grid.getAttribute("dir")).toBe("rtl");
    expect(positionOf(itemA)).toEqual([1000, 0]);
  });

  it("resizes the inline-end handle leftward via keyboard in RTL", () => {
    const onResizeStop = jest.fn();
    const { container } = render(
      <GridLayout
        width={1200}
        layout={[{ i: "a", x: 0, y: 0, w: 2, h: 2 }]}
        gridConfig={{
          cols: 12,
          rowHeight: 100,
          margin: [0, 0],
          containerPadding: [0, 0],
          direction: "rtl"
        }}
        compactor={noCompactor}
        onResizeStop={onResizeStop}
      >
        <div key="a" data-id="a">
          a
        </div>
      </GridLayout>
    );

    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    const handle = itemA.querySelector(
      ".react-resizable-handle-sw"
    ) as HTMLElement;

    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    });
    expect(onResizeStop.mock.calls[0][2]).toMatchObject({ x: 0, w: 3, h: 2 });
    expect(positionOf(itemA)).toEqual([900, 0]);
    expect(itemA.style.width).toBe("300px");

    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowRight" });
    });
    expect(onResizeStop.mock.calls[1][2]).toMatchObject({ x: 0, w: 2, h: 2 });
    expect(positionOf(itemA)).toEqual([1000, 0]);
    expect(itemA.style.width).toBe("200px");
  });

  it.each(["ltr", "rtl"] as const)(
    "reports matching newItem on same-tick mousemove + mouseup (%s)",
    direction => {
      const onDragStop = jest.fn();
      const { container } = render(
        <GridLayout
          width={1200}
          layout={[{ i: "a", x: 4, y: 0, w: 2, h: 2 }]}
          gridConfig={{
            cols: 12,
            rowHeight: 100,
            margin: [0, 0],
            containerPadding: [0, 0],
            direction
          }}
          dragConfig={{ threshold: 0 }}
          compactor={noCompactor}
          onDragStop={onDragStop}
        >
          <div key="a" data-id="a">
            a
          </div>
        </GridLayout>
      );

      const geometry = installGridGeometry(container, {
        width: 1200,
        height: 600
      });
      const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
      const startX = direction === "rtl" ? 650 : 450;

      // Move once so the drag is active and rendered, then dispatch final
      // mousemove + mouseup in one synchronous batch before React commits.
      mouse(itemA, "mousedown", startX, 50);
      mouse(document, "mousemove", startX + 100, 50);
      act(() => {
        document.dispatchEvent(
          new MouseEvent("mousemove", {
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: 1,
            clientX: startX + 300,
            clientY: 50
          })
        );
        document.dispatchEvent(
          new MouseEvent("mouseup", {
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: 0,
            clientX: startX + 300,
            clientY: 50
          })
        );
      });

      const [finalLayout, , newItem] = onDragStop.mock.calls[0];
      const expectedX = direction === "rtl" ? 1 : 7;
      expect(finalLayout[0].x).toBe(expectedX);
      expect(newItem.x).toBe(expectedX);
      geometry.uninstall();
    }
  );
});
