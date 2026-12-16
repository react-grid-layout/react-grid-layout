/**
 * Unit tests for the edge auto-scroll controller (#2232).
 *
 * Verifies:
 * - getNearestScrollable picks the nearest overflow:auto/scroll element.
 * - The rAF loop scrolls the container when the pointer is near an edge.
 * - It stops scrolling when the pointer leaves the threshold.
 * - stop() cancels the loop and is idempotent.
 * - No scroll when the container can't scroll further.
 */

import { createEdgeScrollController } from "../../src/react/components/edgeScroll";

// Track rAF callbacks and scrollTop/scrollLeft mutations.
let rafCallback: (() => void) | null = null;
const originalRAF = globalThis.requestAnimationFrame;
const originalCancel = globalThis.cancelAnimationFrame;

function installRafMock() {
  rafCallback = null;
  (globalThis as any).requestAnimationFrame = (cb: () => void) => {
    rafCallback = cb;
    return 1;
  };
  (globalThis as any).cancelAnimationFrame = (id: number) => {
    if (id === 1) rafCallback = null;
  };
}

function restoreRafMock() {
  (globalThis as any).requestAnimationFrame = originalRAF;
  (globalThis as any).cancelAnimationFrame = originalCancel;
}

/** A fake scrollable element with controllable geometry. */
function makeContainer(
  overrides: Partial<{
    scrollTop: number;
    scrollLeft: number;
    scrollHeight: number;
    scrollWidth: number;
    clientHeight: number;
    clientWidth: number;
    rect: { top: number; bottom: number; left: number; right: number };
    overflowY: string;
  }> = {}
) {
  const state = {
    scrollTop: 0,
    scrollLeft: 0,
    scrollHeight: 1000,
    scrollWidth: 1000,
    clientHeight: 200,
    clientWidth: 200,
    rect: { top: 0, bottom: 200, left: 0, right: 200 },
    overflowY: "auto",
    ...overrides
  };
  return {
    scrollTop: state.scrollTop,
    scrollLeft: state.scrollLeft,
    scrollHeight: state.scrollHeight,
    scrollWidth: state.scrollWidth,
    clientHeight: state.clientHeight,
    clientWidth: state.clientWidth,
    getBoundingClientRect: () => state.rect,
    parentElement: null,
    style: {} as CSSStyleDeclaration
  } as unknown as HTMLElement;
}

function mockComputedStyle(
  overflowY: string,
  overflowX = "auto",
  direction = "ltr"
) {
  const orig = globalThis.getComputedStyle;
  (globalThis as any).getComputedStyle = () =>
    ({ overflowY, overflowX, direction }) as CSSStyleDeclaration;
  return () => {
    (globalThis as any).getComputedStyle = orig;
  };
}

describe("edgeScroll (#2232)", () => {
  beforeEach(() => {
    installRafMock();
  });

  afterEach(() => {
    restoreRafMock();
  });

  describe("getNearestScrollable", () => {
    it("returns the node itself when it is scrollable", () => {
      const restore = mockComputedStyle("auto");
      const container = makeContainer();
      const controller = createEdgeScrollController(container);
      // feed starts a loop if a scrollable is found (no crash).
      controller.feed(100, 100);
      expect(rafCallback).toBeDefined();
      controller.stop();
      restore();
    });

    it("does not scroll when no scrollable element exists", () => {
      const restore = mockComputedStyle("visible", "visible");
      const leaf = makeContainer();
      leaf.parentElement = null;
      const controller = createEdgeScrollController(leaf);
      controller.feed(190, 190); // near bottom edge, but nothing scrollable
      if (rafCallback) rafCallback();
      // No ancestor allows scrolling on either axis.
      expect(leaf.scrollTop).toBe(0);
      expect(leaf.scrollLeft).toBe(0);
      controller.stop();
      restore();
    });
  });

  describe("scroll loop behavior", () => {
    it("scrolls down when the pointer is near the bottom edge", () => {
      const restore = mockComputedStyle("auto");
      const container = makeContainer({
        scrollTop: 0,
        scrollHeight: 1000,
        clientHeight: 200,
        rect: { top: 0, bottom: 200, left: 0, right: 200 }
      });
      const controller = createEdgeScrollController(container);

      // Pointer near the bottom edge (bottom=200, threshold 50 -> >150).
      controller.feed(100, 190);
      const step = rafCallback!;
      step();
      expect(container.scrollTop).toBe(12); // SCROLL_STEP

      controller.stop();
      restore();
    });

    it("scrolls up when near the top edge and scrollTop > 0", () => {
      const restore = mockComputedStyle("auto");
      const container = makeContainer({
        scrollTop: 100,
        scrollHeight: 1000,
        clientHeight: 200,
        rect: { top: 0, bottom: 200, left: 0, right: 200 }
      });
      const controller = createEdgeScrollController(container);

      controller.feed(100, 10); // near top edge
      rafCallback!();
      expect(container.scrollTop).toBe(100 - 12);

      controller.stop();
      restore();
    });

    it("does not scroll up when already at the top (scrollTop=0)", () => {
      const restore = mockComputedStyle("auto");
      const container = makeContainer({ scrollTop: 0 });
      const controller = createEdgeScrollController(container);

      controller.feed(100, 10); // near top but can't scroll up
      rafCallback!();
      expect(container.scrollTop).toBe(0);

      controller.stop();
      restore();
    });

    it("scrolls a container with horizontal overflow only", () => {
      const restore = mockComputedStyle("hidden");
      try {
        const container = makeContainer({
          scrollHeight: 200,
          clientHeight: 200
        });
        const controller = createEdgeScrollController(container);
        controller.feed(190, 100);
        rafCallback!();
        expect(container.scrollLeft).toBe(12);
        controller.stop();
      } finally {
        restore();
      }
    });

    it("starts scrolling when horizontal overflow appears during a drag", () => {
      const restore = mockComputedStyle("hidden");
      const container = makeContainer({ scrollWidth: 200, scrollHeight: 200 });
      const controller = createEdgeScrollController(container);
      try {
        controller.feed(190, 100);
        rafCallback!();
        expect(container.scrollLeft).toBe(0);

        Object.defineProperty(container, "scrollWidth", { value: 400 });
        rafCallback!();
        expect(container.scrollLeft).toBe(12);
      } finally {
        controller.stop();
        restore();
      }
    });

    it("finds a scroll container for each axis", () => {
      const restore = mockComputedStyle("auto");
      try {
        const vertical = makeContainer({ scrollWidth: 200, clientWidth: 200 });
        const horizontal = makeContainer({
          scrollHeight: 200,
          clientHeight: 200
        });
        Object.defineProperty(horizontal, "parentElement", { value: vertical });
        const controller = createEdgeScrollController(horizontal);
        controller.feed(190, 190);
        rafCallback!();
        expect(horizontal.scrollLeft).toBe(12);
        expect(vertical.scrollTop).toBe(12);
        controller.stop();
      } finally {
        restore();
      }
    });

    it("scrolls left/right when near the horizontal edges", () => {
      const restore = mockComputedStyle("auto");
      const container = makeContainer({
        scrollLeft: 100,
        scrollTop: 0,
        scrollHeight: 300,
        clientHeight: 200,
        scrollWidth: 1000,
        clientWidth: 200,
        rect: { top: 0, bottom: 300, left: 0, right: 300 }
      });
      const controller = createEdgeScrollController(container);

      controller.feed(290, 150); // near right edge (rect.right=300, threshold 50)
      rafCallback!();
      expect(container.scrollLeft).toBe(100 + 12);

      controller.stop();
      restore();
    });

    it("does not scroll when the pointer is in the middle", () => {
      const restore = mockComputedStyle("auto");
      const container = makeContainer();
      const controller = createEdgeScrollController(container);

      controller.feed(100, 100); // center
      rafCallback!();
      expect(container.scrollTop).toBe(0);
      expect(container.scrollLeft).toBe(0);

      controller.stop();
      restore();
    });

    it("scrolls horizontally in RTL containers using negative scrollLeft bounds", () => {
      const restore = mockComputedStyle("visible", "auto", "rtl");
      // scrollWidth=1000, clientWidth=200 => RTL scrollLeft range is [-800, 0].
      const container = makeContainer({
        scrollLeft: 0,
        scrollWidth: 1000,
        clientWidth: 200,
        rect: { top: 0, bottom: 200, left: 0, right: 200 }
      });
      const controller = createEdgeScrollController(container);

      // Near left edge from scrollLeft=0: scrolls negatively toward hidden left content.
      controller.feed(10, 100);
      rafCallback!();
      expect(container.scrollLeft).toBe(-12);

      // Near right edge from scrollLeft=-12: scrolls positively back toward 0.
      controller.feed(190, 100);
      rafCallback!();
      expect(container.scrollLeft).toBe(0);

      // Already at physical right limit (0): does not scroll past 0.
      rafCallback!();
      expect(container.scrollLeft).toBe(0);

      // Already at physical left limit (-800): does not scroll past -800.
      container.scrollLeft = -800;
      controller.feed(10, 100);
      rafCallback!();
      expect(container.scrollLeft).toBe(-800);

      controller.stop();
      restore();
    });
  });

  describe("stop()", () => {
    it("cancels the rAF loop and is idempotent", () => {
      const restore = mockComputedStyle("auto");
      const container = makeContainer();
      const controller = createEdgeScrollController(container);

      controller.feed(100, 190);
      expect(rafCallback).toBeDefined();

      controller.stop();
      expect(rafCallback).toBeNull();

      // Calling stop again is safe.
      controller.stop();

      // After stop, no further scroll happens.
      controller.feed(100, 190);
      // feed restarts the loop, so rafCallback is set again.
      expect(rafCallback).toBeDefined();
      controller.stop();

      restore();
    });
  });
});
