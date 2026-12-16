import React from "react";
import { act, render, renderHook } from "@testing-library/react";
import GridLayout from "../../src/react/components/GridLayout";
import { useGridLayout } from "../../src/react/hooks/useGridLayout";
import { horizontalCompactor } from "../../src/core/compactors";
import { fastHorizontalCompactor } from "../../src/extras/fastHorizontalCompactor";
import type { Layout, LayoutItem } from "../../src/core/types";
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
    const layout: Layout = [
      { i: "0", x: 0, y: 0, w: 2, h: 2 },
      { i: "1", x: 2, y: 0, w: 2, h: 2 },
      { i: "2", x: 4, y: 0, w: 2, h: 2 },
      { i: "3", x: 6, y: 0, w: 2, h: 2 },
      { i: "4", x: 8, y: 0, w: 2, h: 2 },
      { i: "5", x: 10, y: 0, w: 2, h: 2 },
      { i: "6", x: 0, y: 2, w: 2, h: 2 }
    ];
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
        onDragStop={onDragStop}
      >
        {layout.map(item => (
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
});
