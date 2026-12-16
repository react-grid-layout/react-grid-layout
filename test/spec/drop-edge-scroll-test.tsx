/**
 * #2312: the edge auto-scroll loop started by an external drag must stop once
 * the drop is committed. The dropping placeholder is unmounted on drop without
 * ever going through onDragStop, so the loop has to be stopped on unmount.
 */

import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { GridLayout } from "../../src/react/components/GridLayout";

// Queue rAF callbacks instead of running them synchronously (the global test
// setup runs them inline, which would recurse forever in the scroll loop).
let rafQueue = new Map<number, FrameRequestCallback>();
let nextRafId = 0;
const originalRAF = globalThis.requestAnimationFrame;
const originalCancel = globalThis.cancelAnimationFrame;

function flushFrame() {
  const callbacks = [...rafQueue.values()];
  rafQueue = new Map();
  callbacks.forEach(cb => cb(performance.now()));
}

function dispatchDragEvent(
  target: Element,
  type: "dragover" | "drop",
  clientX: number,
  clientY: number
) {
  act(() => {
    target.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY
      })
    );
  });
}

describe("edge auto-scroll during drag and drop", () => {
  beforeEach(() => {
    rafQueue = new Map();
    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
      const id = ++nextRafId;
      rafQueue.set(id, cb);
      return id;
    };
    globalThis.cancelAnimationFrame = (id: number) => {
      rafQueue.delete(id);
    };
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = originalRAF;
    globalThis.cancelAnimationFrame = originalCancel;
  });

  it.each(["touchEnd", "touchCancel"] as const)(
    "follows the dragged touch until %s (#2374)",
    end => {
      const onDragStart = jest.fn();
      const { container } = render(
        <div style={{ height: 200, overflowY: "auto" }}>
          <GridLayout
            width={1200}
            layout={[{ i: "a", x: 0, y: 0, w: 2, h: 2 }]}
            onDragStart={onDragStart}
          >
            <div key="a">a</div>
          </GridLayout>
        </div>
      );
      const scroller = container.firstElementChild!;
      jest.spyOn(scroller, "getBoundingClientRect").mockReturnValue({
        ...scroller.getBoundingClientRect(),
        top: 0,
        bottom: 200
      });
      Object.defineProperties(scroller, {
        clientHeight: { value: 200 },
        scrollHeight: { value: 1000 }
      });
      const item = container.querySelector(".react-grid-item")!;
      const finger = { identifier: 0, clientX: 100, clientY: 100 };
      const other = { identifier: 1, clientX: 100, clientY: 0 };
      fireEvent.touchStart(item, {
        targetTouches: [finger],
        changedTouches: [finger]
      });

      // A second finger must not trigger the threshold or steer the scroll.
      const near = { ...finger, clientY: 101 };
      fireEvent.touchMove(item, {
        targetTouches: [other, near],
        changedTouches: [near]
      });
      const startsBelowThreshold = onDragStart.mock.calls.length;

      const edge = { ...finger, clientY: 190 };
      fireEvent.touchMove(item, {
        targetTouches: [other, edge],
        changedTouches: [edge]
      });
      flushFrame();
      const beforeCancel = scroller.scrollTop;
      fireEvent.touchCancel(item, {
        targetTouches: [edge],
        changedTouches: [other]
      });
      flushFrame();
      const scrolled = scroller.scrollTop;
      fireEvent[end](item, { targetTouches: [], changedTouches: [edge] });
      flushFrame();

      expect(startsBelowThreshold).toBe(0);
      expect(onDragStart).toHaveBeenCalledTimes(1);
      expect(beforeCancel).toBeGreaterThan(0);
      expect(scrolled).toBeGreaterThan(beforeCancel);
      expect(scroller.scrollTop).toBe(scrolled);
    }
  );

  it("stops scrolling when the cancel of the dragged touch hits the document", () => {
    const { container } = render(
      <div style={{ height: 200, overflowY: "auto" }}>
        <GridLayout width={1200} layout={[{ i: "a", x: 0, y: 0, w: 2, h: 2 }]}>
          <div key="a">a</div>
        </GridLayout>
      </div>
    );
    const scroller = container.firstElementChild!;
    jest.spyOn(scroller, "getBoundingClientRect").mockReturnValue({
      ...scroller.getBoundingClientRect(),
      top: 0,
      bottom: 200
    });
    Object.defineProperties(scroller, {
      clientHeight: { value: 200 },
      scrollHeight: { value: 1000 }
    });
    const item = container.querySelector(".react-grid-item")!;
    const finger = { identifier: 0, clientX: 100, clientY: 100 };
    const edge = { ...finger, clientY: 190 };
    fireEvent.touchStart(item, {
      targetTouches: [finger],
      changedTouches: [finger]
    });
    fireEvent.touchMove(item, {
      targetTouches: [edge],
      changedTouches: [edge]
    });
    flushFrame();
    const scrolled = scroller.scrollTop;
    expect(scrolled).toBeGreaterThan(0);

    fireEvent.touchCancel(document, { changedTouches: [edge] });
    flushFrame();
    expect(scroller.scrollTop).toBe(scrolled);
  });

  it("reads touches from array-like touch lists", () => {
    const onDragStart = jest.fn();
    const { container } = render(
      <GridLayout
        width={1200}
        layout={[{ i: "a", x: 0, y: 0, w: 2, h: 2 }]}
        onDragStart={onDragStart}
      >
        <div key="a">a</div>
      </GridLayout>
    );
    const item = container.querySelector(".react-grid-item")!;
    const list = (touch: object) => ({
      0: touch,
      length: 1,
      item: () => touch
    });
    const start = { identifier: 0, clientX: 10, clientY: 10 };
    const moved = { ...start, clientX: 60 };
    const touch = (type: string, point: object) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        targetTouches: { value: list(point) },
        changedTouches: { value: list(point) }
      });
      act(() => {
        item.dispatchEvent(event);
      });
    };
    touch("touchstart", start);
    touch("touchmove", moved);
    expect(onDragStart).toHaveBeenCalledTimes(1);
  });

  it("stops scrolling the container once the item is dropped", () => {
    const onDrop = jest.fn();
    const { container } = render(
      <div className="scroller" style={{ height: 200, overflowY: "auto" }}>
        <GridLayout
          width={1200}
          layout={[{ i: "a", x: 0, y: 0, w: 2, h: 2 }]}
          gridConfig={{ cols: 12, rowHeight: 30 }}
          dropConfig={{ enabled: true }}
          onDrop={onDrop}
        >
          <div key="a">a</div>
        </GridLayout>
      </div>
    );

    // jsdom has no layout, so give the wrapper a scrollable geometry.
    const scroller = container.querySelector(".scroller") as HTMLElement;
    let scrollTop = 0;
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, value: 200 },
      scrollHeight: { configurable: true, value: 1000 },
      scrollTop: {
        configurable: true,
        get: () => scrollTop,
        set: (value: number) => {
          scrollTop = value;
        }
      }
    });

    const grid = container.querySelector(".react-grid-layout")!;
    // The first dragover mounts the placeholder, the second one moves it and
    // starts the edge scroll (the pointer is within the bottom edge zone).
    dispatchDragEvent(grid, "dragover", 100, 100);
    dispatchDragEvent(grid, "dragover", 100, 190);
    flushFrame();
    expect(scrollTop).toBeGreaterThan(0);

    dispatchDragEvent(grid, "drop", 100, 190);
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".react-grid-placeholder")).toBeNull();

    const scrollTopAfterDrop = scrollTop;
    flushFrame();
    flushFrame();
    expect(scrollTop).toBe(scrollTopAfterDrop);
    expect(rafQueue.size).toBe(0);
  });
});
