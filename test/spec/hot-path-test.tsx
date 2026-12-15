import React from "react";
import { render } from "@testing-library/react";
import GridLayout from "../../src/react/components/GridLayout";
import { verticalCompactor } from "../../src/core/compactors";
import type { Compactor, Layout } from "../../src/core/types";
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
});
