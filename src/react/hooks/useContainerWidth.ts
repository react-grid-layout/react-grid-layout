import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type RefObject
} from "react";

export interface UseContainerWidthOptions {
  /** Delay `mounted` until the width is measured. */
  measureBeforeMount?: boolean;
  /** Width before the first measurement. Defaults to 1280. */
  initialWidth?: number;
  /**
   * Trailing debounce in ms for ResizeObserver updates (#2254): the width
   * freezes while resizing and commits once it holds steady. 0 or absent
   * updates on every notification.
   */
  debounceTimeout?: number;
}

export interface UseContainerWidthResult {
  width: number;
  mounted: boolean;
  containerRef: RefObject<HTMLDivElement | null>;
  measureWidth: () => void;
}

const px = (value: string): number => Number.parseFloat(value) || 0;

/**
 * The node's content-box width, the box ResizeObserver reports as
 * `contentRect.width`. The computed `width` is preferred: it is fractional and
 * ignores CSS transforms, so a scaled grid measures its true layout width. A
 * border-box node reports padding and border inside it, so those come off. The
 * `clientWidth` fallback is only approximate (already rounded).
 */
function getContentWidth(node: HTMLElement): number {
  if (typeof globalThis.getComputedStyle !== "function") {
    return node.clientWidth;
  }
  const style = globalThis.getComputedStyle(node);
  const padding = px(style.paddingLeft) + px(style.paddingRight);
  const computed = Number.parseFloat(style.width);
  if (style.width.endsWith("px") && Number.isFinite(computed)) {
    const border = px(style.borderLeftWidth) + px(style.borderRightWidth);
    const chrome = style.boxSizing === "border-box" ? padding + border : 0;
    return Math.max(0, computed - chrome);
  }
  return Math.max(0, node.clientWidth - padding);
}

export function useContainerWidth({
  measureBeforeMount = false,
  initialWidth = 1280,
  debounceTimeout
}: UseContainerWidthOptions = {}): UseContainerWidthResult {
  const [width, setWidth] = useState(initialWidth);
  const [mounted, setMounted] = useState(!measureBeforeMount);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const commit = useCallback(
    (next: number) => setWidth(prev => (prev === next ? prev : next)),
    []
  );

  // Same box as the observer path, or mount and resize disagree (#2271).
  const measureWidth = useCallback(() => {
    const node = containerRef.current;
    if (!node) return;
    commit(Math.round(getContentWidth(node)));
    setMounted(true);
  }, [commit]);

  const observed = useRef<HTMLDivElement | null>(null);
  const stop = useRef<(() => void) | null>(null);

  // Drop pending work on unmount or before changing the debounce policy.
  useEffect(() => {
    return () => {
      stop.current?.();
      stop.current = null;
      observed.current = null;
    };
  }, [debounceTimeout]);

  // React assigns object refs during commit. Check after every render, but
  // keep the observer (and any pending debounce) while the node is unchanged.
  useEffect(() => {
    const node = containerRef.current;
    if (node === observed.current) return;
    stop.current?.();
    stop.current = null;
    observed.current = node;
    if (!node) return;
    measureWidth();
    if (typeof ResizeObserver === "undefined") return;

    let rafId: number | null = null;
    let timer: number | undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      // Whole pixels: a fractional devicePixelRatio drifts sub-pixel between
      // notifications and would re-render the grid in a loop (#2271).
      const next = Math.round(entry.contentRect.width);
      if (debounceTimeout && debounceTimeout > 0) {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => commit(next), debounceTimeout);
        return;
      }
      // Defer to the next frame to avoid "ResizeObserver loop completed with
      // undelivered notifications" (#1959).
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        commit(next);
      });
    });
    observer.observe(node);

    stop.current = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
      observer.disconnect();
    };
  });

  return { width, mounted, containerRef, measureWidth };
}

export default useContainerWidth;
