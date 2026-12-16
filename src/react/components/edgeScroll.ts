/**
 * Auto-scroll the nearest scrollable ancestor on each axis while a drag pointer
 * nears its edge (#2232). One rAF loop per drag: feed() on every move, stop()
 * on drag stop, unmount, or the cancel of the dragging touch.
 */

export interface EdgeScrollController {
  feed(clientX: number, clientY: number): void;
  stop(): void;
}

const EDGE_THRESHOLD = 50;
const SCROLL_STEP = 12;

const scrolls = (overflow: string) =>
  overflow === "auto" || overflow === "scroll";

/** Ancestors, node first, whose overflow allows scrolling along each axis. */
function scrollCandidates(node: HTMLElement | null) {
  const x: { el: HTMLElement; rtl: boolean }[] = [];
  const y: HTMLElement[] = [];
  for (let el = node; el; el = el.parentElement) {
    const { overflowX, overflowY, direction } = window.getComputedStyle(el);
    if (scrolls(overflowX)) x.push({ el, rtl: direction === "rtl" });
    if (scrolls(overflowY)) y.push(el);
  }
  return { x, y };
}

/** Scroll step along one axis: toward whichever edge the pointer is near. */
function axisStep(
  pointer: number,
  start: number,
  end: number,
  scroll: number,
  minScroll: number,
  maxScroll: number
): number {
  if (pointer < start + EDGE_THRESHOLD && scroll > minScroll)
    return -SCROLL_STEP;
  if (pointer > end - EDGE_THRESHOLD && scroll < maxScroll) return SCROLL_STEP;
  return 0;
}

export function createEdgeScrollController(
  node: HTMLElement | null,
  touchId?: number
): EdgeScrollController {
  const candidates = scrollCandidates(node);
  const document = node?.ownerDocument;
  let rafId: number | null = null;
  let lastX = 0;
  let lastY = 0;
  let running = false;

  function step() {
    // Overflow can appear mid-drag, so look for it on every frame.
    const xEntry = candidates.x.find(
      ({ el }) => el.scrollWidth > el.clientWidth
    );
    const y = candidates.y.find(el => el.scrollHeight > el.clientHeight);
    if (y) {
      const rect = y.getBoundingClientRect();
      const dy = axisStep(
        lastY,
        rect.top,
        rect.bottom,
        y.scrollTop,
        0,
        y.scrollHeight - y.clientHeight
      );
      if (dy !== 0) y.scrollTop += dy;
    }
    if (xEntry) {
      const { el: x, rtl } = xEntry;
      const rect = x.getBoundingClientRect();
      const range = x.scrollWidth - x.clientWidth;
      const dx = axisStep(
        lastX,
        rect.left,
        rect.right,
        x.scrollLeft,
        rtl ? -range : 0,
        rtl ? 0 : range
      );
      if (dx !== 0) x.scrollLeft += dx;
    }
    if (running) rafId = requestAnimationFrame(step);
  }

  // DraggableCore stops on touchend but not when the browser cancels a touch.
  function onTouchCancel(event: TouchEvent) {
    const cancelled = Array.from(event.changedTouches);
    if (cancelled.some(touch => touch.identifier === touchId)) stop();
  }

  function stop() {
    running = false;
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
    if (touchId !== undefined) {
      document?.removeEventListener("touchcancel", onTouchCancel, true);
    }
  }

  if (touchId !== undefined) {
    document?.addEventListener("touchcancel", onTouchCancel, true);
  }

  return {
    feed(clientX, clientY) {
      lastX = clientX;
      lastY = clientY;
      if (running || candidates.x.length + candidates.y.length === 0) return;
      running = true;
      rafId = requestAnimationFrame(step);
    },
    stop
  };
}
