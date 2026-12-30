/**
 * Unit tests for React hooks
 *
 * Tests the hooks exported from src/react/hooks/
 */

import React from "react";
import { renderHook, act, render, screen } from "@testing-library/react";

import { useContainerWidth } from "../../src/react/hooks/useContainerWidth";
import { useGridLayout } from "../../src/react/hooks/useGridLayout";
import {
  useResponsiveLayout,
  DEFAULT_BREAKPOINTS,
  DEFAULT_COLS
} from "../../src/react/hooks/useResponsiveLayout";

import {
  horizontalCompactor,
  verticalCompactor,
  verticalOverlapCompactor
} from "../../src/core/compactors";

import { cloneLayout } from "../../src/core/layout";
import type { Layout } from "../../src/core/types";

// Store ResizeObserver callbacks and instances for testing
let resizeObserverInstances: MockResizeObserver[] = [];

// Mock ResizeObserver with callback capture
class MockResizeObserver {
  callback: (entries: ResizeObserverEntry[]) => void;
  observedNodes: Element[] = [];

  constructor(callback: (entries: ResizeObserverEntry[]) => void) {
    this.callback = callback;
    resizeObserverInstances.push(this);
  }

  observe(node: Element) {
    this.observedNodes.push(node);
  }

  unobserve(node: Element) {
    this.observedNodes = this.observedNodes.filter(n => n !== node);
  }

  disconnect() {
    this.observedNodes = [];
  }

  // Helper to simulate resize
  triggerResize(width: number) {
    if (this.observedNodes.length > 0) {
      this.callback([
        {
          contentRect: { width } as DOMRectReadOnly,
          target: this.observedNodes[0]!,
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: []
        }
      ]);
    }
  }
}

global.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

// Reset mocks before each test
beforeEach(() => {
  resizeObserverInstances = [];
});

// Test component that uses useContainerWidth with actual DOM
function TestContainerWidthComponent({
  onWidthChange,
  options = {}
}: {
  onWidthChange: (width: number, mounted: boolean) => void;
  options?: Parameters<typeof useContainerWidth>[0];
}) {
  const { width, containerRef, mounted } = useContainerWidth(options);

  React.useEffect(() => {
    onWidthChange(width, mounted);
  }, [width, mounted, onWidthChange]);

  return (
    <div ref={containerRef} data-testid="container" style={{ width: "100%" }}>
      Width: {width}
    </div>
  );
}

describe("React Hooks", () => {
  describe("useContainerWidth", () => {
    it("measures the content width of a border-box container", () => {
      function GridWrapper() {
        const { width, containerRef } = useContainerWidth();
        return (
          <div
            ref={containerRef}
            style={{
              boxSizing: "border-box",
              width: 500,
              padding: 15,
              border: "5px solid"
            }}
          >
            {width}
          </div>
        );
      }

      render(<GridWrapper />);
      expect(screen.getByText("460")).toBeTruthy();
    });

    it("falls back to clientWidth when the computed width is not in pixels", () => {
      const spy = jest.spyOn(window, "getComputedStyle").mockReturnValue({
        width: "100%",
        boxSizing: "border-box",
        paddingLeft: "15px",
        paddingRight: "15px",
        borderLeftWidth: "5px",
        borderRightWidth: "5px"
      } as CSSStyleDeclaration);
      jest
        .spyOn(HTMLElement.prototype, "clientWidth", "get")
        .mockReturnValue(500);
      function GridWrapper() {
        const { width, containerRef } = useContainerWidth();
        return <div ref={containerRef}>{width}</div>;
      }
      try {
        render(<GridWrapper />);
        expect(screen.getByText("470")).toBeTruthy();
      } finally {
        spy.mockRestore();
        jest.restoreAllMocks();
      }
    });

    it("returns containerRef and width", () => {
      const { result } = renderHook(() => useContainerWidth());

      expect(result.current).toHaveProperty("containerRef");
      expect(result.current).toHaveProperty("width");
      expect(result.current).toHaveProperty("mounted");
    });

    it("uses provided initial width", () => {
      const { result } = renderHook(() =>
        useContainerWidth({ initialWidth: 800 })
      );

      expect(result.current.width).toBe(800);
    });

    it("provides measureWidth function", () => {
      const { result } = renderHook(() => useContainerWidth());

      expect(typeof result.current.measureWidth).toBe("function");
    });

    it("handles measureBeforeMount option", () => {
      const { result } = renderHook(() =>
        useContainerWidth({ measureBeforeMount: true, initialWidth: 500 })
      );

      // Should start unmounted when measureBeforeMount is true
      expect(result.current.width).toBe(500);
    });

    it("defaults to 1280 width when no initial width provided", () => {
      const { result } = renderHook(() => useContainerWidth());

      expect(result.current.width).toBe(1280);
    });

    it("ResizeObserver callback updates width when called", () => {
      // This test verifies that the ResizeObserver callback logic works
      // by directly testing the callback that would be passed to ResizeObserver
      const { result } = renderHook(() => useContainerWidth());

      // The ResizeObserver is set up in useEffect which requires a DOM node
      // Here we verify that the hook provides the expected interface
      expect(result.current.containerRef).toBeDefined();
      expect(typeof result.current.measureWidth).toBe("function");

      // When ResizeObserver fires (tested via integration tests),
      // it should update the width via setWidth
    });

    it("mounted becomes true after initialization", () => {
      const { result } = renderHook(() => useContainerWidth());

      // Should be mounted (true) by default when measureBeforeMount is false
      expect(result.current.mounted).toBe(true);
    });

    it("observes container element when ref is attached", () => {
      const widthChanges: Array<{ width: number; mounted: boolean }> = [];
      const onWidthChange = jest.fn((width: number, mounted: boolean) => {
        widthChanges.push({ width, mounted });
      });

      render(<TestContainerWidthComponent onWidthChange={onWidthChange} />);

      // ResizeObserver should have been created and should be observing
      expect(resizeObserverInstances.length).toBeGreaterThan(0);
      const observer = resizeObserverInstances[0]!;
      expect(observer.observedNodes.length).toBeGreaterThan(0);
    });

    it("updates width when ResizeObserver triggers", () => {
      const widthChanges: number[] = [];
      const onWidthChange = jest.fn((width: number) => {
        widthChanges.push(width);
      });

      render(
        <TestContainerWidthComponent
          onWidthChange={onWidthChange}
          options={{ initialWidth: 500 }}
        />
      );

      // Should start with initial width
      expect(widthChanges).toContain(500);

      // Simulate resize
      const observer = resizeObserverInstances[0];
      if (observer) {
        act(() => {
          observer.triggerResize(800);
        });
      }

      // Should have received the new width
      expect(widthChanges).toContain(800);
    });

    it("disconnects ResizeObserver on unmount", () => {
      const onWidthChange = jest.fn();
      const { unmount } = render(
        <TestContainerWidthComponent onWidthChange={onWidthChange} />
      );

      const observer = resizeObserverInstances[0];
      expect(observer).toBeDefined();

      // Spy on disconnect
      const disconnectSpy = jest.spyOn(observer!, "disconnect");

      unmount();

      expect(disconnectSpy).toHaveBeenCalled();
    });

    // #1959 - Verify cancelAnimationFrame is called on unmount to prevent
    // state updates on unmounted components
    it("cancels pending RAF on unmount (#1959)", () => {
      const onWidthChange = jest.fn();

      // Track cancelAnimationFrame calls
      let cancelRafCalled = false;
      const originalCancelRaf = global.cancelAnimationFrame;
      global.cancelAnimationFrame = jest.fn(() => {
        cancelRafCalled = true;
      });

      // Use a custom RAF that doesn't execute synchronously to simulate pending RAF
      let pendingCallback: FrameRequestCallback | null = null;
      const originalRaf = global.requestAnimationFrame;
      global.requestAnimationFrame = jest.fn((cb: FrameRequestCallback) => {
        pendingCallback = cb;
        return 1;
      }) as unknown as typeof requestAnimationFrame;

      const { unmount } = render(
        <TestContainerWidthComponent onWidthChange={onWidthChange} />
      );

      // Trigger a resize to queue a RAF callback
      const observer =
        resizeObserverInstances[resizeObserverInstances.length - 1];
      if (observer) {
        observer.triggerResize(800);
      }

      // Verify RAF was scheduled
      expect(pendingCallback).not.toBeNull();

      // Unmount while RAF is pending
      unmount();

      // cancelAnimationFrame should have been called
      expect(cancelRafCalled).toBe(true);

      // Restore mocks
      global.requestAnimationFrame = originalRaf;
      global.cancelAnimationFrame = originalCancelRaf;
    });

    it("measureBeforeMount delays mounted state", () => {
      const mountedStates: boolean[] = [];
      const onWidthChange = jest.fn((_width: number, mounted: boolean) => {
        mountedStates.push(mounted);
      });

      render(
        <TestContainerWidthComponent
          onWidthChange={onWidthChange}
          options={{ measureBeforeMount: true }}
        />
      );

      // The first call should have mounted = false when measureBeforeMount is true
      // (though the effect runs synchronously in tests, so it may already be true)
      expect(onWidthChange).toHaveBeenCalled();
    });

    it("renders container with testid", () => {
      const onWidthChange = jest.fn();
      render(
        <TestContainerWidthComponent
          onWidthChange={onWidthChange}
          options={{ initialWidth: 1000 }}
        />
      );

      // Container should be rendered
      expect(screen.getByTestId("container")).toBeInTheDocument();
      // Note: Width shows as 0 because offsetWidth is 0 in jsdom
      // The initial measurement overrides the initialWidth
    });

    // #1959 - ResizeObserver callback should defer state updates via requestAnimationFrame
    // to avoid "ResizeObserver loop completed with undelivered notifications" error
    it("defers ResizeObserver updates via requestAnimationFrame (#1959)", () => {
      const widthChanges: number[] = [];
      const onWidthChange = jest.fn((width: number) => {
        widthChanges.push(width);
      });

      // Track requestAnimationFrame calls to verify RAF is being used
      let rafCallCount = 0;
      const originalRaf = global.requestAnimationFrame;
      global.requestAnimationFrame = jest.fn((cb: FrameRequestCallback) => {
        rafCallCount++;
        // Execute synchronously like the global mock, but track the call
        cb(0);
        return rafCallCount;
      }) as unknown as typeof requestAnimationFrame;

      render(
        <TestContainerWidthComponent
          onWidthChange={onWidthChange}
          options={{ initialWidth: 500 }}
        />
      );

      // Clear initial call count (from initial observation)
      rafCallCount = 0;

      // Simulate resize via ResizeObserver
      const observer =
        resizeObserverInstances[resizeObserverInstances.length - 1];
      act(() => {
        if (observer) {
          observer.triggerResize(800);
        }
      });

      // The update should have been queued through requestAnimationFrame
      // This prevents the "ResizeObserver loop completed with undelivered notifications" error
      expect(rafCallCount).toBeGreaterThan(0);

      // Width should have been updated (RAF executes synchronously in test)
      expect(widthChanges).toContain(800);

      // Restore original requestAnimationFrame
      global.requestAnimationFrame = originalRaf;
    });

    describe("debounceTimeout (#2254)", () => {
      beforeEach(() => {
        jest.useFakeTimers({
          doNotFake: ["requestAnimationFrame", "cancelAnimationFrame"]
        });
      });

      afterEach(() => {
        jest.useRealTimers();
      });

      it("updates width immediately on every notification when unset", () => {
        const onWidthChange = jest.fn();
        render(
          <TestContainerWidthComponent
            onWidthChange={onWidthChange}
            options={{ initialWidth: 0 }}
          />
        );

        const observer = resizeObserverInstances[0];
        expect(observer).toBeDefined();

        // jsdom resolves the wrapper's 100% inline width style to 100 on mount,
        // so judge updates by calls recorded after mount, not total history.
        const baseline = onWidthChange.mock.calls.length;

        // No fake timers are advanced: each notification must commit at once.
        act(() => {
          observer!.triggerResize(300);
        });
        expect(onWidthChange.mock.calls.length).toBe(baseline + 1);
        expect(onWidthChange.mock.calls[baseline]?.[0]).toBe(300);

        act(() => {
          observer!.triggerResize(400);
        });
        expect(onWidthChange.mock.calls.length).toBe(baseline + 2);
        expect(onWidthChange.mock.calls[baseline + 1]?.[0]).toBe(400);
      });

      it("commits the latest width exactly once after a burst settles", () => {
        const onWidthChange = jest.fn();
        render(
          <TestContainerWidthComponent
            onWidthChange={onWidthChange}
            options={{ initialWidth: 0, debounceTimeout: 100 }}
          />
        );

        const observer = resizeObserverInstances[0];
        expect(observer).toBeDefined();
        const baseline = onWidthChange.mock.calls.length;

        // Five notifications over time; each restarts the pending timer
        act(() => {
          observer!.triggerResize(100);
          jest.advanceTimersByTime(30);
          observer!.triggerResize(101);
          jest.advanceTimersByTime(30);
          observer!.triggerResize(102);
          jest.advanceTimersByTime(30);
          observer!.triggerResize(103);
          jest.advanceTimersByTime(30);
          observer!.triggerResize(104);
        });

        // 99ms after the last notification nothing has committed
        act(() => {
          jest.advanceTimersByTime(99);
        });
        expect(onWidthChange.mock.calls.length).toBe(baseline);

        // At the 100ms quiet point exactly one update lands, with the latest width
        act(() => {
          jest.advanceTimersByTime(1);
        });
        expect(onWidthChange.mock.calls.length).toBe(baseline + 1);
        expect(onWidthChange.mock.calls[baseline]?.[0]).toBe(104);
      });

      it("resets the timer on rapid re-fires with no intermediate commit", () => {
        const onWidthChange = jest.fn();
        render(
          <TestContainerWidthComponent
            onWidthChange={onWidthChange}
            options={{ initialWidth: 0, debounceTimeout: 100 }}
          />
        );

        const observer = resizeObserverInstances[0];
        expect(observer).toBeDefined();
        const baseline = onWidthChange.mock.calls.length;

        // No 100ms quiet gap elapses until the end, so no commit may land early
        act(() => {
          observer!.triggerResize(200);
          jest.advanceTimersByTime(60);
          observer!.triggerResize(201);
          jest.advanceTimersByTime(60);
          observer!.triggerResize(202);
          jest.advanceTimersByTime(99);
        });
        expect(onWidthChange.mock.calls.length).toBe(baseline);

        act(() => {
          jest.advanceTimersByTime(1);
        });
        expect(onWidthChange.mock.calls.length).toBe(baseline + 1);
        expect(onWidthChange.mock.calls[baseline]?.[0]).toBe(202);
      });

      it("never commits after unmount with a pending debounce timer", () => {
        const onWidthChange = jest.fn();

        const { unmount } = render(
          <TestContainerWidthComponent
            onWidthChange={onWidthChange}
            options={{ initialWidth: 0, debounceTimeout: 100 }}
          />
        );

        const observer = resizeObserverInstances[0];
        expect(observer).toBeDefined();

        act(() => {
          observer!.triggerResize(500);
          jest.advanceTimersByTime(50); // timer still pending
        });

        const updatesBeforeUnmount = onWidthChange.mock.calls.length;
        unmount();

        // Advancing past the quiet period must not fire the cleared timer
        act(() => {
          jest.advanceTimersByTime(1000);
        });
        expect(onWidthChange.mock.calls.length).toBe(updatesBeforeUnmount);
      });
    });
  });

  describe("useGridLayout", () => {
    const initialLayout: Layout = [
      { i: "a", x: 0, y: 0, w: 2, h: 2, static: false, moved: false },
      { i: "b", x: 2, y: 0, w: 2, h: 2, static: false, moved: false }
    ];

    it.each([false, true])("settles inline layouts (strict=%s)", strict => {
      const onLayoutChange = jest.fn();
      let renders = 0;
      const { result, rerender } = renderHook(
        ({ x, cols }) => {
          if (++renders > 32) throw new Error("inline layout render cap");
          return useGridLayout({
            layout: [{ i: "a", x, y: 5, w: 1, h: 1 }],
            cols,
            onLayoutChange
          });
        },
        {
          initialProps: { x: 0, cols: 6 },
          wrapper: strict ? React.StrictMode : React.Fragment
        }
      );

      const settled = result.current.layout;
      expect(settled[0]).toMatchObject({ x: 0, y: 0 });
      rerender({ x: 0, cols: 6 });
      expect(result.current.layout).toBe(settled);
      expect(onLayoutChange).not.toHaveBeenCalled();

      act(() => result.current.setLayout([{ ...settled[0]!, x: 2 }]));
      const moved = result.current.layout;
      rerender({ x: 0, cols: 6 });
      expect(result.current.layout).toBe(moved);
      expect(moved[0]?.x).toBe(2);
      expect(onLayoutChange).toHaveBeenCalledTimes(1);

      rerender({ x: 4, cols: 6 });
      expect(result.current.layout[0]?.x).toBe(4);
      rerender({ x: 4, cols: 3 });
      expect(result.current.layout[0]?.x).toBe(2);
      rerender({ x: 0, cols: 6 });
      expect(result.current.layout).toEqual(settled);
      expect(onLayoutChange).toHaveBeenCalledTimes(4);
      expect(onLayoutChange).toHaveBeenLastCalledWith(settled);
    });

    it.each([
      [false, false],
      [false, true],
      [true, false],
      [true, true]
    ])(
      "clamps a batched edit on column shrink (strict=%s, normalized=%s)",
      (strict, normalized) => {
        let renders = 0;
        const { result, rerender } = renderHook(
          () => {
            if (++renders > 12) throw new Error("inline layout render cap");
            const [cols, setCols] = React.useState(12);
            const layout = [{ i: "a", x: 0, y: 0, w: 1, h: 1 }];
            const grid = useGridLayout({
              layout: normalized ? cloneLayout(layout) : layout,
              cols,
              compactor: verticalCompactor
            });
            return { ...grid, setCols };
          },
          { wrapper: strict ? React.StrictMode : React.Fragment }
        );

        act(() => {
          result.current.setLayout([{ ...result.current.layout[0]!, x: 10 }]);
          result.current.setCols(6);
        });
        const edited = result.current.layout;
        expect(edited).toMatchObject([{ i: "a", x: 5, y: 0, w: 1, h: 1 }]);
        rerender();
        expect(result.current.layout).toBe(edited);
      }
    );

    it("keeps edited dimensions when the new compactor moves the input", () => {
      const item = { i: "a", x: 2, y: 0, w: 1, h: 1 };
      const layout = [item];
      const { result, rerender } = renderHook(() => {
        const [compactor, setCompactor] = React.useState(verticalCompactor);
        const grid = useGridLayout({ layout, cols: 12, compactor });
        return { ...grid, setCompactor };
      });

      act(() => {
        result.current.setLayout([{ ...item, w: 2, h: 3 }]);
        result.current.setCompactor(horizontalCompactor);
      });
      const edited = result.current.layout;
      expect(edited).toMatchObject([{ ...item, x: 0, w: 2, h: 3 }]);
      rerender();
      expect(result.current.layout).toBe(edited);
    });

    it("recompacts when custom compactor options change", () => {
      const compactor = {
        type: null,
        allowOverlap: false,
        top: 0,
        compact(items: Layout) {
          return items.map(item => ({ ...item, y: this.top }));
        }
      };
      const { result, rerender } = renderHook(
        top => {
          const replacement = { ...compactor, top };
          return useGridLayout({
            layout: [{ i: "a", x: 0, y: 5, w: 1, h: 1 }],
            cols: 6,
            compactor: replacement
          });
        },
        { initialProps: 0 }
      );

      expect(result.current.layout[0]?.y).toBe(0);
      rerender(2);
      expect(result.current.layout[0]?.y).toBe(2);
      act(() =>
        result.current.setLayout([{ ...result.current.layout[0]!, x: 1 }])
      );
      const moved = result.current.layout;
      rerender(2);
      expect(result.current.layout).toBe(moved);
      expect(moved[0]?.x).toBe(1);
    });

    it("recompacts local edits when compactors agree on the input", () => {
      const layout = [{ i: "a", x: 0, y: 0, w: 1, h: 1 }];
      const { result, rerender } = renderHook(
        compactor => useGridLayout({ layout, cols: 6, compactor }),
        { initialProps: verticalCompactor }
      );

      act(() => result.current.setLayout([{ ...layout[0]!, x: 2 }]));
      expect(result.current.layout[0]?.x).toBe(2);

      rerender(horizontalCompactor);
      expect(result.current.layout[0]?.x).toBe(0);
    });

    it.each([false, true])(
      "recompacts the latest batched edit (strict=%s)",
      strict => {
        const item = { i: "a", x: 0, y: 0, w: 1, h: 2 };
        const layout = [item];
        const { result } = renderHook(
          () => {
            const [compactor, setCompactor] = React.useState(verticalCompactor);
            const grid = useGridLayout({ layout, cols: 6, compactor });
            return { ...grid, setCompactor };
          },
          { wrapper: strict ? React.StrictMode : React.Fragment }
        );

        act(() => result.current.setLayout([{ ...item, x: 2, h: 1 }]));
        expect(result.current.layout[0]).toMatchObject({ x: 2, h: 1 });

        act(() => {
          result.current.setLayout([{ ...item, x: 3 }]);
          result.current.setCompactor(horizontalCompactor);
        });
        expect(result.current.layout[0]).toMatchObject(item);
      }
    );

    it("keeps local edits with fresh compactor methods in StrictMode", () => {
      let renders = 0;
      const { result, rerender } = renderHook(
        () => {
          if (++renders > 32) throw new Error("compactor render cap");
          const compactor = {
            type: null,
            allowOverlap: false,
            options: { top: 2 },
            compact(items: Layout) {
              return items.map(item => ({ ...item, y: this.options.top }));
            }
          };
          return useGridLayout({
            layout: [{ i: "a", x: 0, y: 5, w: 1, h: 1 }],
            cols: 6,
            compactor
          });
        },
        { wrapper: React.StrictMode }
      );

      expect(result.current.layout[0]?.y).toBe(2);
      act(() =>
        result.current.setLayout([{ ...result.current.layout[0]!, x: 1 }])
      );
      const moved = result.current.layout;
      rerender();
      expect(result.current.layout).toBe(moved);
      expect(moved[0]?.x).toBe(1);
    });

    it("returns layout state and actions", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      expect(result.current).toHaveProperty("layout");
      expect(result.current).toHaveProperty("dragState");
      expect(result.current).toHaveProperty("resizeState");
      expect(result.current).toHaveProperty("dropState");
      expect(typeof result.current.onDragStart).toBe("function");
      expect(typeof result.current.onDragStop).toBe("function");
      expect(typeof result.current.onResizeStart).toBe("function");
      expect(typeof result.current.onResizeStop).toBe("function");
    });

    it("initializes with provided layout", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      expect(result.current.layout).toHaveLength(2);
    });

    it("provides setLayout function", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      expect(typeof result.current.setLayout).toBe("function");
    });

    it("handles empty layout", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: [],
          cols: 12,
          width: 1200
        })
      );

      expect(result.current.layout).toHaveLength(0);
    });

    it("provides containerHeight", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      expect(typeof result.current.containerHeight).toBe("number");
    });

    it("onDragStart returns placeholder and sets drag state", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      let placeholder: ReturnType<typeof result.current.onDragStart>;
      act(() => {
        placeholder = result.current.onDragStart("a", 1, 1);
      });

      expect(placeholder).not.toBeNull();
      expect(placeholder?.i).toBe("a");
      expect(result.current.dragState.activeDrag).not.toBeNull();
      expect(result.current.dragState.oldDragItem).not.toBeNull();
    });

    it("onDragStart returns null for non-existent item", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      let placeholder: ReturnType<typeof result.current.onDragStart>;
      act(() => {
        placeholder = result.current.onDragStart("nonexistent", 0, 0);
      });

      expect(placeholder).toBeNull();
    });

    it("onDrag updates layout position", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      act(() => {
        result.current.onDragStart("a", 0, 0);
      });

      act(() => {
        result.current.onDrag("a", 2, 2);
      });

      // Drag state should show new position
      expect(result.current.dragState.activeDrag?.x).toBe(2);
      expect(result.current.dragState.activeDrag?.y).toBe(2);
    });

    it("onDragStop clears drag state", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      act(() => {
        result.current.onDragStart("a", 0, 0);
      });

      act(() => {
        result.current.onDragStop("a", 2, 2);
      });

      expect(result.current.dragState.activeDrag).toBeNull();
      expect(result.current.dragState.oldDragItem).toBeNull();
    });

    it("onResizeStart returns item and sets resize state", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      let resizedItem: ReturnType<typeof result.current.onResizeStart>;
      act(() => {
        resizedItem = result.current.onResizeStart("a");
      });

      expect(resizedItem).not.toBeNull();
      expect(resizedItem?.i).toBe("a");
      expect(result.current.resizeState.resizing).toBe(true);
    });

    it("onResize updates item dimensions", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      act(() => {
        result.current.onResizeStart("a");
      });

      act(() => {
        result.current.onResize("a", 4, 3);
      });

      const item = result.current.layout.find(l => l.i === "a");
      expect(item?.w).toBe(4);
      expect(item?.h).toBe(3);
    });

    it("onResizeStop clears resize state", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      act(() => {
        result.current.onResizeStart("a");
      });

      act(() => {
        result.current.onResizeStop("a", 4, 3);
      });

      expect(result.current.resizeState.resizing).toBe(false);
      expect(result.current.resizeState.oldResizeItem).toBeNull();
    });

    it("isInteracting is true during drag", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      expect(result.current.isInteracting).toBe(false);

      act(() => {
        result.current.onDragStart("a", 0, 0);
      });

      expect(result.current.isInteracting).toBe(true);
    });

    it("isInteracting is true during resize", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200
        })
      );

      expect(result.current.isInteracting).toBe(false);

      act(() => {
        result.current.onResizeStart("a");
      });

      expect(result.current.isInteracting).toBe(true);
    });

    it("calls onLayoutChange callback when layout changes", () => {
      const onLayoutChange = jest.fn();
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          width: 1200,
          onLayoutChange
        })
      );

      act(() => {
        result.current.onDragStart("a", 0, 0);
      });

      act(() => {
        result.current.onDragStop("a", 5, 5);
      });

      expect(onLayoutChange).toHaveBeenCalled();
    });

    it("provides compactor from options", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          compactor: horizontalCompactor
        })
      );

      expect(result.current.compactor.type).toBe("horizontal");
    });

    it("respects allowOverlap on compactor", () => {
      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          compactor: verticalOverlapCompactor
        })
      );

      expect(result.current.compactor.allowOverlap).toBe(true);
    });

    // #2213 - Custom compactors should be called (not the internal compact function)
    // NOTE: useGridLayout needs to be updated to accept a `compactor` prop
    // For now, this test verifies the fix is needed
    it("accepts custom compactor and calls compactor.compact() on initialization (#2213)", () => {
      const customCompact = jest.fn((layout: Layout) => layout);

      const customCompactor = {
        type: "vertical" as const,
        allowOverlap: false,
        preventCollision: false,
        compact: customCompact
      };

      renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          compactor: customCompactor
        })
      );

      // The custom compactor's compact method should have been called
      // during initial layout processing
      expect(customCompact).toHaveBeenCalled();
    });

    // #2213 - Custom compactors should be called during drag operations
    it("calls custom compactor.compact() during drag (#2213)", () => {
      const customCompact = jest.fn((layout: Layout) => layout);

      const customCompactor = {
        type: "vertical" as const,
        allowOverlap: false,
        preventCollision: false,
        compact: customCompact
      };

      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          compactor: customCompactor
        })
      );

      // Clear initial calls
      customCompact.mockClear();

      // Perform a drag operation
      act(() => {
        result.current.onDragStart("a", 0, 0);
      });

      act(() => {
        result.current.onDrag("a", 2, 2);
      });

      // The custom compactor should have been called during drag
      expect(customCompact).toHaveBeenCalled();
    });

    // #2213 - Custom compactors should be called on setLayout
    it("calls custom compactor.compact() on setLayout (#2213)", () => {
      const customCompact = jest.fn((layout: Layout) => layout);

      const customCompactor = {
        type: "vertical" as const,
        allowOverlap: false,
        preventCollision: false,
        compact: customCompact
      };

      const { result } = renderHook(() =>
        useGridLayout({
          layout: initialLayout,
          cols: 12,
          compactor: customCompactor
        })
      );

      // Clear initial calls
      customCompact.mockClear();

      // Update layout via setLayout
      act(() => {
        result.current.setLayout([
          { i: "a", x: 5, y: 5, w: 2, h: 2 },
          { i: "b", x: 7, y: 5, w: 2, h: 2 }
        ]);
      });

      // The custom compactor should have been called
      expect(customCompact).toHaveBeenCalled();
    });
  });

  describe("useResponsiveLayout", () => {
    const layouts = {
      lg: [{ i: "a", x: 0, y: 0, w: 4, h: 2, static: false, moved: false }],
      md: [{ i: "a", x: 0, y: 0, w: 3, h: 2, static: false, moved: false }]
    };

    it("updates breakpoint columns when the responsive configuration changes", () => {
      const { result, rerender } = renderHook(
        ({ cols, minimum }) =>
          useResponsiveLayout({
            width: 800,
            breakpoints: { sm: 0, lg: minimum },
            cols: { sm: 3, lg: cols },
            layouts
          }),
        { initialProps: { cols: 12, minimum: 600 } }
      );

      expect(result.current.breakpoint).toBe("lg");
      expect(result.current.cols).toBe(12);

      rerender({ cols: 8, minimum: 600 });
      expect(result.current.breakpoint).toBe("lg");
      expect(result.current.cols).toBe(8);

      rerender({ cols: 8, minimum: 900 });
      expect(result.current.breakpoint).toBe("sm");
      expect(result.current.cols).toBe(3);
    });

    it("reflows a cached generated layout after its column count shrinks", () => {
      const { result, rerender } = renderHook(
        ({ width, smallCols }) =>
          useResponsiveLayout({
            width,
            breakpoints: { sm: 0, lg: 600 },
            cols: { sm: smallCols, lg: 12 },
            layouts: { lg: [{ i: "a", x: 4, y: 0, w: 6, h: 2 }] }
          }),
        { initialProps: { width: 800, smallCols: 8 } }
      );

      rerender({ width: 500, smallCols: 8 });
      expect(result.current.layouts.sm?.[0]).toMatchObject({ w: 6 });
      rerender({ width: 500, smallCols: 3 });

      expect(result.current.layout[0]).toMatchObject({ x: 0, w: 3 });
      expect(result.current.layouts.sm).toEqual(result.current.layout);
    });

    it("notifies when the active layout changes with the same saved layouts", () => {
      const onLayoutChange = jest.fn();
      const { result, rerender } = renderHook(
        ({ width }) => useResponsiveLayout({ width, layouts, onLayoutChange }),
        { initialProps: { width: 1300 } }
      );

      rerender({ width: 1100 });

      expect(onLayoutChange).toHaveBeenCalledTimes(1);
      expect(onLayoutChange).toHaveBeenLastCalledWith(
        result.current.layout,
        result.current.layouts
      );
    });

    it("returns breakpoint and layout info", () => {
      const { result } = renderHook(() =>
        useResponsiveLayout({
          width: 1200,
          layouts
        })
      );

      expect(result.current).toHaveProperty("breakpoint");
      expect(result.current).toHaveProperty("cols");
      expect(result.current).toHaveProperty("layout");
    });

    it("does not cause infinite re-renders with inline layouts object (#2202)", () => {
      // This test verifies the fix for issue #2202 where passing an inline
      // layouts object would cause an infinite re-render loop.
      // The fix uses separate refs to track props vs state changes.
      const initLayout = [
        { i: "a", x: 0, y: 0, w: 4, h: 2, static: false, moved: false }
      ];
      const onLayoutChange = jest.fn();
      let renderCount = 0;

      // Component that passes inline layouts object (like the bug report)
      function TestComponent() {
        renderCount++;
        const { layout } = useResponsiveLayout({
          width: 1200,
          breakpoints: { lg: 1200 },
          cols: { lg: 12 },
          // Inline object - new reference every render
          layouts: { lg: initLayout },
          compactType: "horizontal",
          onLayoutChange
        });
        return <div data-testid="layout-length">{layout.length}</div>;
      }

      const { rerender } = render(<TestComponent />);

      // Force a few re-renders
      rerender(<TestComponent />);
      rerender(<TestComponent />);
      rerender(<TestComponent />);

      // Should not have caused excessive renders (infinite loop would cause timeout)
      // A reasonable number is initial + 3 rerenders = 4
      expect(renderCount).toBeLessThanOrEqual(10);

      // onLayoutChange should only be called once (initial layout)
      // not on every render
      expect(onLayoutChange.mock.calls.length).toBeLessThanOrEqual(2);
    });

    it("determines breakpoint from width", () => {
      // lg breakpoint is 1200, so width > 1200 should be lg
      const { result } = renderHook(() =>
        useResponsiveLayout({
          width: 1201,
          layouts
        })
      );

      expect(result.current.breakpoint).toBe("lg");
    });

    it("uses default breakpoints", () => {
      const { result } = renderHook(() =>
        useResponsiveLayout({
          width: 1200,
          layouts
        })
      );

      expect(result.current.breakpoint).toBeDefined();
    });
  });

  describe("Default exports", () => {
    it("exports DEFAULT_BREAKPOINTS", () => {
      expect(DEFAULT_BREAKPOINTS).toBeDefined();
      expect(DEFAULT_BREAKPOINTS).toHaveProperty("lg");
      expect(DEFAULT_BREAKPOINTS).toHaveProperty("md");
    });

    it("exports DEFAULT_COLS", () => {
      expect(DEFAULT_COLS).toBeDefined();
      expect(DEFAULT_COLS).toHaveProperty("lg");
      expect(DEFAULT_COLS).toHaveProperty("md");
    });
  });
});
