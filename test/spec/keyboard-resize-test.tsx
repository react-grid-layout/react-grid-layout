import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import GridLayout from "../../src/react/components/GridLayout";
import { noCompactor, verticalCompactor } from "../../src/core/compactors";
import type { Layout, ResizeHandleAxis } from "../../src/core/types";

function renderGrid(
  layout: Layout,
  options: {
    handles?: readonly ResizeHandleAxis[];
    resizeEnabled?: boolean;
    handleComponent?: React.ReactNode;
    compactor?: typeof verticalCompactor;
    onResizeStart?: jest.Mock;
    onResize?: jest.Mock;
    onResizeStop?: jest.Mock;
    onLayoutChange?: jest.Mock;
  } = {}
) {
  return render(
    <GridLayout
      width={1200}
      layout={layout}
      gridConfig={{
        cols: 12,
        rowHeight: 100,
        margin: [0, 0],
        containerPadding: [0, 0]
      }}
      resizeConfig={{
        enabled: options.resizeEnabled ?? true,
        handles: options.handles ?? ["se"],
        handleComponent: options.handleComponent
      }}
      compactor={options.compactor ?? verticalCompactor}
      onResizeStart={options.onResizeStart}
      onResize={options.onResize}
      onResizeStop={options.onResizeStop}
      onLayoutChange={options.onLayoutChange}
    >
      {layout.map(item => (
        <div key={item.i} data-id={item.i}>
          {item.i}
        </div>
      ))}
    </GridLayout>
  );
}

describe("keyboard-accessible resize handles (#1907)", () => {
  it("renders focusable default handles with ARIA slider attributes only for resizable items", () => {
    const layout: Layout = [
      { i: "a", x: 0, y: 0, w: 2, h: 3, minW: 1, maxW: 5, minH: 2, maxH: 6 },
      { i: "b", x: 2, y: 0, w: 2, h: 2, static: true },
      { i: "c", x: 4, y: 0, w: 2, h: 2, isResizable: false }
    ];
    const { container } = renderGrid(layout, { handles: ["se", "e", "s"] });

    const aSe = container.querySelector(
      '[data-id="a"] .react-resizable-handle-se'
    ) as HTMLElement;
    expect(aSe.getAttribute("tabindex")).toBe("0");
    expect(aSe.getAttribute("role")).toBe("slider");
    expect(aSe.getAttribute("aria-label")).toBe("Resize southeast");
    expect(aSe.getAttribute("aria-valuemin")).toBe("1");
    expect(aSe.getAttribute("aria-valuemax")).toBe("5");
    expect(aSe.getAttribute("aria-valuenow")).toBe("2");
    expect(aSe.getAttribute("aria-valuetext")).toBe("2 by 3");
    expect(aSe.getAttribute("aria-orientation")).toBeNull();

    const aE = container.querySelector(
      '[data-id="a"] .react-resizable-handle-e'
    ) as HTMLElement;
    expect(aE.getAttribute("aria-orientation")).toBe("horizontal");

    const aS = container.querySelector(
      '[data-id="a"] .react-resizable-handle-s'
    ) as HTMLElement;
    expect(aS.getAttribute("aria-orientation")).toBe("vertical");
    expect(aS.getAttribute("aria-valuenow")).toBe("3");
    expect(aS.getAttribute("aria-valuemin")).toBe("2");
    expect(aS.getAttribute("aria-valuemax")).toBe("6");

    // Static and non-resizable items must not put hidden handles in the tab order.
    const bSe = container.querySelector(
      '[data-id="b"] .react-resizable-handle-se'
    ) as HTMLElement;
    const cSe = container.querySelector(
      '[data-id="c"] .react-resizable-handle-se'
    ) as HTMLElement;
    expect(bSe.getAttribute("tabindex")).toBeNull();
    expect(cSe.getAttribute("tabindex")).toBeNull();
  });

  it("resizes southeast handle with arrow keys and fires the resize lifecycle callbacks", () => {
    const onResizeStart = jest.fn();
    const onResize = jest.fn();
    const onResizeStop = jest.fn();
    const onLayoutChange = jest.fn();
    const { container } = renderGrid([{ i: "a", x: 0, y: 0, w: 2, h: 2 }], {
      onResizeStart,
      onResize,
      onResizeStop,
      onLayoutChange
    });
    onLayoutChange.mockClear();

    const handle = container.querySelector(
      ".react-resizable-handle-se"
    ) as HTMLElement;
    const item = container.querySelector('[data-id="a"]') as HTMLElement;
    expect(item.style.width).toBe("200px");
    expect(item.style.height).toBe("200px");

    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowRight" });
    });
    expect(item.style.width).toBe("300px");
    expect(item.style.height).toBe("200px");
    expect(onResizeStart).toHaveBeenCalledTimes(1);
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResizeStop).toHaveBeenCalledTimes(1);
    expect(onResizeStop.mock.calls[0][1]).toMatchObject({ w: 2, h: 2 });
    expect(onResizeStop.mock.calls[0][2]).toMatchObject({ w: 3, h: 2 });
    expect(onLayoutChange).toHaveBeenCalledTimes(1);
    expect(handle.getAttribute("aria-valuenow")).toBe("3");
    expect(handle.getAttribute("aria-valuetext")).toBe("3 by 2");

    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowDown" });
    });
    expect(item.style.width).toBe("300px");
    expect(item.style.height).toBe("300px");

    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    });
    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowUp" });
    });
    expect(item.style.width).toBe("200px");
    expect(item.style.height).toBe("200px");
  });

  it("anchors far edge for west and north handles on keyboard resize", () => {
    const onResizeStop = jest.fn();
    const { container } = renderGrid([{ i: "a", x: 4, y: 4, w: 2, h: 2 }], {
      handles: ["nw"],
      compactor: noCompactor,
      onResizeStop
    });

    const handle = container.querySelector(
      ".react-resizable-handle-nw"
    ) as HTMLElement;

    // ArrowLeft on a west handle expands leftward (x: 4 -> 3, w: 2 -> 3).
    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    });
    expect(onResizeStop.mock.calls[0][2]).toMatchObject({
      x: 3,
      y: 4,
      w: 3,
      h: 2
    });

    // ArrowUp on a north handle expands upward (y: 4 -> 3, h: 2 -> 3).
    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowUp" });
    });
    expect(onResizeStop.mock.calls[1][2]).toMatchObject({
      x: 3,
      y: 3,
      w: 3,
      h: 3
    });

    // ArrowRight on a west handle shrinks from the left (x: 3 -> 4, w: 3 -> 2).
    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowRight" });
    });
    expect(onResizeStop.mock.calls[2][2]).toMatchObject({
      x: 4,
      y: 3,
      w: 2,
      h: 3
    });
  });

  it("respects min/max constraints, grid bounds, preventCollision, and ignores irrelevant keys", () => {
    const onResize = jest.fn();
    const onLayoutChange = jest.fn();
    const { container } = renderGrid(
      [
        { i: "a", x: 0, y: 0, w: 2, h: 2, minW: 2, maxW: 3 },
        { i: "b", x: 2, y: 0, w: 2, h: 2 }
      ],
      {
        handles: ["e"],
        compactor: { ...verticalCompactor, preventCollision: true },
        onResize,
        onLayoutChange
      }
    );
    onLayoutChange.mockClear();

    const handle = container.querySelector(
      '[data-id="a"] .react-resizable-handle-e'
    ) as HTMLElement;

    // Shrinking below minW is a no-op (no resize callbacks).
    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowLeft" });
    });
    expect(onResize).not.toHaveBeenCalled();

    // Irrelevant axis (ArrowUp on east handle) and modifier keys do not preventDefault.
    const upEvent = new KeyboardEvent("keydown", {
      key: "ArrowUp",
      bubbles: true,
      cancelable: true
    });
    act(() => {
      handle.dispatchEvent(upEvent);
    });
    expect(upEvent.defaultPrevented).toBe(false);
    expect(onResize).not.toHaveBeenCalled();

    for (const modifier of ["ctrlKey", "metaKey", "altKey"] as const) {
      const modEvent = new KeyboardEvent("keydown", {
        key: "ArrowRight",
        [modifier]: true,
        bubbles: true,
        cancelable: true
      });
      act(() => {
        handle.dispatchEvent(modEvent);
      });
      expect(modEvent.defaultPrevented).toBe(false);
      expect(onResize).not.toHaveBeenCalled();
    }

    // Already-prevented events are ignored.
    const prevented = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
      cancelable: true
    });
    prevented.preventDefault();
    act(() => {
      handle.dispatchEvent(prevented);
    });
    expect(onResize).not.toHaveBeenCalled();

    // Growing into item b is blocked by preventCollision, while still
    // preventing default scroll and stopping React propagation on the handled key.
    const blockedRight = new KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
      cancelable: true
    });
    act(() => {
      handle.dispatchEvent(blockedRight);
    });
    expect(blockedRight.defaultPrevented).toBe(true);
    expect(onLayoutChange).not.toHaveBeenCalled();
    const itemA = container.querySelector('[data-id="a"]') as HTMLElement;
    expect(itemA.style.width).toBe("200px");
  });

  it("stops React keyDown propagation to ancestor wrappers on handled arrow keys", () => {
    const parentKeyDown = jest.fn();
    const { container } = render(
      <div onKeyDown={parentKeyDown}>
        <GridLayout
          width={1200}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 2 }]}
          gridConfig={{
            cols: 12,
            rowHeight: 100,
            margin: [0, 0],
            containerPadding: [0, 0]
          }}
        >
          <div key="a">a</div>
        </GridLayout>
      </div>
    );
    const handle = container.querySelector(
      ".react-resizable-handle-se"
    ) as HTMLElement;
    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowRight" });
    });
    expect(parentKeyDown).not.toHaveBeenCalled();
  });

  it("ignores arrow keys while a pointer resize is in progress", () => {
    const onResizeStart = jest.fn();
    const onResizeStop = jest.fn();
    const { container } = renderGrid([{ i: "a", x: 0, y: 0, w: 2, h: 2 }], {
      onResizeStart,
      onResizeStop
    });

    const handle = container.querySelector(
      ".react-resizable-handle-se"
    ) as HTMLElement;

    act(() => {
      handle.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 1,
          clientX: 200,
          clientY: 200
        })
      );
    });
    expect(onResizeStart).toHaveBeenCalledTimes(1);

    // Arrow key mid-pointer-resize must not start a nested lifecycle.
    act(() => {
      fireEvent.keyDown(handle, { key: "ArrowRight" });
    });
    expect(onResizeStart).toHaveBeenCalledTimes(1);
    expect(onResizeStop).not.toHaveBeenCalled();

    act(() => {
      document.dispatchEvent(
        new MouseEvent("mouseup", {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 0,
          clientX: 200,
          clientY: 200
        })
      );
    });
    expect(onResizeStop).toHaveBeenCalledTimes(1);
    expect(onResizeStop.mock.calls[0][1]).toMatchObject({ w: 2, h: 2 });
  });

  it("preserves custom resizeConfig.handleComponent unchanged", () => {
    const { container } = renderGrid([{ i: "a", x: 0, y: 0, w: 2, h: 2 }], {
      handleComponent: <button type="button" data-custom-handle="yes" />
    });
    const custom = container.querySelector(
      '[data-custom-handle="yes"]'
    ) as HTMLElement;
    expect(custom).not.toBeNull();
    expect(custom.getAttribute("role")).toBeNull();
  });
});
