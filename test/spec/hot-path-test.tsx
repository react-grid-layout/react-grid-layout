import React from "react";
import { render } from "@testing-library/react";
import GridLayout from "../../src/react/components/GridLayout";
import {
  horizontalCompactor,
  noCompactor,
  verticalCompactor
} from "../../src/core/compactors";
import type { Compactor, Layout } from "../../src/core/types";
import { deepEqual, indexById } from "../../src/react/utils";
import { installGridGeometry } from "../golden-react/geometry";
import { createPointer, resizeHandle } from "../golden-react/pointer";
import { gridConfig } from "../golden-react/scenarioDefinitions";

const layout: Layout = Array.from({ length: 24 }, (_, n) => ({
  i: `k${n}`,
  x: n % 6,
  y: Math.floor(n / 6) * 2,
  w: 1,
  h: 2
}));

function setup() {
  const renders: Record<string, number> = {};
  const compactions = { count: 0 };
  const compactor: Compactor = {
    ...verticalCompactor,
    compact: (items, cols) => {
      compactions.count++;
      return verticalCompactor.compact(items, cols);
    }
  };
  const onDrag = jest.fn();
  const onResize = jest.fn();
  const onLayoutChange = jest.fn();
  const children = layout.map(l => (
    <div key={l.i} data-item={l.i}>
      {(renders[l.i] = (renders[l.i] ?? 0) + 1) && null}
    </div>
  ));
  const { container } = render(
    <GridLayout
      width={600}
      layout={layout}
      gridConfig={gridConfig}
      compactor={compactor}
      onDrag={onDrag}
      onResize={onResize}
      onLayoutChange={onLayoutChange}
    >
      {children}
    </GridLayout>
  );
  const geometry = installGridGeometry(container, { width: 600, height: 600 });
  geometry.refresh();
  onLayoutChange.mockClear();
  const item = (id: string) =>
    container.querySelector<HTMLElement>(`[data-item="${id}"]`)!;
  const renderTotal = () =>
    Object.values(renders).reduce((sum, n) => sum + n, 0);
  return {
    container,
    item,
    renderTotal,
    compactions,
    onDrag,
    onResize,
    onLayoutChange
  };
}

describe("interaction hot path", () => {
  it("answers sub-cell drag moves without compacting, re-rendering or recording a layout change", () => {
    const grid = setup();
    const node = grid.item("k7");
    const at = node.getBoundingClientRect();
    const origin = { x: at.left + 20, y: at.top + 20 };
    const pointer = createPointer();

    pointer.down(node, origin);
    pointer.move({ x: origin.x + 3, y: origin.y });
    const compactionsAfterFirstMove = grid.compactions.count;
    const rendersAfterFirstMove = grid.renderTotal();
    const calls = grid.onDrag.mock.calls.length;
    const seen = new Set<string>();

    for (const dx of [6, 9, 12, 15, 18, 21]) {
      pointer.move({ x: origin.x + dx, y: origin.y + 2 });
      seen.add(grid.item("k7").style.transform);
    }

    expect(grid.onDrag.mock.calls.length - calls).toBe(6);
    expect(grid.compactions.count).toBe(compactionsAfterFirstMove);
    expect(grid.renderTotal()).toBe(rendersAfterFirstMove);
    // The node follows the pointer even though React did not render.
    expect(seen.size).toBe(6);

    pointer.up();
    expect(grid.item("k7").style.transform).toBe("translate(100px,200px)");
    expect(grid.onLayoutChange).not.toHaveBeenCalled();
  });

  it("hands the painted style back to React when the drag stops in a new cell", () => {
    const grid = setup();
    const node = grid.item("k0");
    const origin = { x: 20, y: 20 };
    const pointer = createPointer();

    pointer.down(node, origin);
    for (const dx of [10, 40, 90, 140]) {
      pointer.move({ x: origin.x + dx, y: origin.y });
    }
    pointer.up();

    expect(grid.item("k0").style.transform).toBe("translate(100px,0px)");
    expect(grid.item("k0").className).not.toContain("react-draggable-dragging");
  });

  it("answers sub-cell resize moves without compacting or re-rendering", () => {
    const grid = setup();
    const handle = resizeHandle(grid.container, "k7", "se");
    const at = handle.getBoundingClientRect();
    const origin = { x: at.left + 2, y: at.top + 2 };
    const pointer = createPointer();

    pointer.down(handle, origin);
    pointer.move({ x: origin.x + 3, y: origin.y + 3 });
    const compactionsAfterFirstMove = grid.compactions.count;
    const rendersAfterFirstMove = grid.renderTotal();
    const calls = grid.onResize.mock.calls.length;

    for (const d of [6, 9, 12, 15]) {
      pointer.move({ x: origin.x + d, y: origin.y + d });
    }

    expect(grid.onResize.mock.calls.length - calls).toBe(4);
    expect(grid.compactions.count).toBe(compactionsAfterFirstMove);
    expect(grid.renderTotal()).toBe(rendersAfterFirstMove);
    expect(grid.item("k7").style.width).toBe("115px");

    pointer.up();
    expect(grid.item("k7").style.width).toBe("100px");
  });

  it("does not cache a drag cell until compaction reaches a fixpoint", () => {
    const start: Layout = [
      { i: "0", x: 5, y: 2, w: 4, h: 1 },
      { i: "1", x: 7, y: 3, w: 3, h: 1 },
      { i: "2", x: 6, y: 0, w: 4, h: 2 }
    ];
    const placeholders: Array<[number, number]> = [];
    const onDrag = jest.fn((_layout, _old, _next, placeholder) => {
      if (placeholder) placeholders.push([placeholder.x, placeholder.y]);
    });
    const onDragStop = jest.fn();
    const cfg = {
      cols: 12,
      rowHeight: 100,
      margin: [0, 0] as const,
      containerPadding: [0, 0] as const
    };
    const { container } = render(
      <GridLayout
        width={1200}
        layout={start}
        gridConfig={cfg}
        compactor={verticalCompactor}
        dragConfig={{ threshold: 0 }}
        onDrag={onDrag}
        onDragStop={onDragStop}
      >
        {start.map(l => (
          <div key={l.i} data-item={l.i} />
        ))}
      </GridLayout>
    );
    const geometry = installGridGeometry(container, {
      width: 1200,
      height: 600
    });
    geometry.refresh();

    const node = container.querySelector<HTMLElement>('[data-item="2"]')!;
    const at = node.getBoundingClientRect();
    const origin = { x: at.left + 20, y: at.top + 20 };
    const pointer = createPointer();

    pointer.down(node, origin);
    // Drag "2" from (6, 0) to cell (4, 2), then move 1px inside (4, 2) three times.
    pointer.move({ x: origin.x - 200, y: origin.y + 200 });
    pointer.move({ x: origin.x - 199, y: origin.y + 200 });
    pointer.move({ x: origin.x - 198, y: origin.y + 200 });
    pointer.move({ x: origin.x - 197, y: origin.y + 200 });
    pointer.up();

    // Move 1 compacts "2" to (4, 1), not a fixpoint; move 2 settles to (4, 2).
    expect(placeholders).toEqual([
      [4, 1],
      [4, 2],
      [4, 2],
      [4, 2]
    ]);
    const finalLayout = onDragStop.mock.calls[0][0] as Layout;
    expect(finalLayout.find(l => l.i === "2")).toMatchObject({ x: 4, y: 2 });
  });

  it("does not cache a west resize until horizontal compaction settles", () => {
    const start: Layout = [{ i: "a", x: 0, y: 0, w: 3, h: 1 }];
    const seen: string[] = [];
    const { container } = render(
      <GridLayout
        width={1200}
        layout={start}
        gridConfig={{
          cols: 12,
          rowHeight: 100,
          margin: [0, 0],
          containerPadding: [0, 0]
        }}
        compactor={horizontalCompactor}
        resizeConfig={{ handles: ["w"] }}
        onResize={(_layout, _old, item, placeholder) =>
          seen.push(`item ${item!.x},${item!.w} placeholder ${placeholder!.x}`)
        }
      >
        <div key="a" data-item="a" />
      </GridLayout>
    );
    installGridGeometry(container, { width: 1200, height: 600 }).refresh();
    const handle = resizeHandle(container, "a", "w");
    const at = handle.getBoundingClientRect();
    const origin = { x: at.left + 2, y: at.top + 2 };
    const pointer = createPointer();

    pointer.down(handle, origin);
    pointer.move({ x: origin.x + 100, y: origin.y });
    pointer.move({ x: origin.x + 101, y: origin.y });
    pointer.move({ x: origin.x + 102, y: origin.y });
    const shown = container.querySelector<HTMLElement>(
      ".react-grid-placeholder"
    )!.style.transform;
    pointer.up();

    expect(seen).toEqual([
      "item 1,2 placeholder 1",
      "item 0,2 placeholder 0",
      "item 0,2 placeholder 0"
    ]);
    expect(shown).toBe("translate(0px,0px)");
  });

  it("recomputes y-only non-fixpoint drags when repeated inside one cell", () => {
    const start: Layout = [
      { i: "0", x: 2, y: 4, w: 2, h: 3 },
      { i: "1", x: 6, y: 6, w: 4, h: 3 }
    ];
    const steps: string[] = [];
    const { container } = render(
      <GridLayout
        width={1200}
        layout={start}
        gridConfig={{
          cols: 12,
          rowHeight: 100,
          margin: [0, 0],
          containerPadding: [0, 0]
        }}
        compactor={noCompactor}
        dragConfig={{ threshold: 0 }}
        onDrag={(layout, _old, _next, placeholder) => {
          const other = layout.find(l => l.i === "0")!;
          steps.push(
            `0@${other.x},${other.y} ph@${placeholder!.x},${placeholder!.y}`
          );
        }}
      >
        {start.map(l => (
          <div key={l.i} data-item={l.i} />
        ))}
      </GridLayout>
    );
    installGridGeometry(container, { width: 1200, height: 1200 }).refresh();
    const node = container.querySelector<HTMLElement>('[data-item="1"]')!;
    const at = node.getBoundingClientRect();
    const origin = { x: at.left + 20, y: at.top + 20 };
    const pointer = createPointer();

    pointer.down(node, origin);
    // Drag "1" from (6, 6) to (0, 5), then repeat inside (0, 5).
    pointer.move({ x: origin.x - 600, y: origin.y - 100 });
    pointer.move({ x: origin.x - 599, y: origin.y - 100 });
    pointer.move({ x: origin.x - 598, y: origin.y - 100 });
    pointer.move({ x: origin.x - 597, y: origin.y - 100 });
    const shown = container.querySelector<HTMLElement>(
      ".react-grid-placeholder"
    )!.style.transform;
    pointer.up();

    // Only y coordinates change across repeats until both item and placeholder settle.
    expect(steps).toEqual([
      "0@2,7 ph@0,4",
      "0@2,10 ph@0,7",
      "0@2,10 ph@0,5",
      "0@2,10 ph@0,5"
    ]);
    expect(shown).toBe("translate(0px,500px)");
  });

  it("keeps first item on duplicate ids and distinguishes Dates/RegExps in deepEqual", () => {
    const first = { i: "dup", x: 0, y: 0, w: 1, h: 1 };
    const second = { i: "dup", x: 3, y: 3, w: 2, h: 2 };
    expect(indexById([first, second]).get("dup")).toBe(first);

    expect(deepEqual(new Date(1000), new Date(2000))).toBe(false);
    expect(deepEqual(new Date(1000), new Date(1000))).toBe(true);
    expect(deepEqual(/a/g, /b/g)).toBe(false);
    expect(deepEqual(/a/g, /a/g)).toBe(true);
    expect(deepEqual(new Map([["a", 1]]), new Map([["b", 2]]))).toBe(false);
    expect(deepEqual(new Set([1]), new Set([2]))).toBe(false);
  });
});
