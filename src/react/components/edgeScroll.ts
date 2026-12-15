/**
 * Auto-scroll the nearest scrollable ancestor while a drag pointer nears its
 * edge (#2232). One rAF loop per drag: feed() on every move, stop() on drag
 * stop or unmount.
 */

export interface EdgeScrollController {
  feed(clientX: number, clientY: number): void;
  stop(): void;
}

const EDGE_THRESHOLD = 50;
const SCROLL_STEP = 12;

function getNearestScrollable(node: HTMLElement | null): HTMLElement | null {
  for (let el = node; el; el = el.parentElement) {
    const { overflowY } = window.getComputedStyle(el);
    const scrolls = overflowY === "auto" || overflowY === "scroll";
    if (scrolls && el.scrollHeight > el.clientHeight) return el;
  }
  return null;
}

/** Scroll step along one axis: toward whichever edge the pointer is near. */
function axisStep(
  pointer: number,
  start: number,
  end: number,
  scroll: number,
  client: number,
  total: number
): number {
  if (pointer < start + EDGE_THRESHOLD && scroll > 0) return -SCROLL_STEP;
  if (pointer > end - EDGE_THRESHOLD && scroll + client < total)
    return SCROLL_STEP;
  return 0;
}

export function createEdgeScrollController(
  node: HTMLElement | null
): EdgeScrollController {
  const container = getNearestScrollable(node);
  let rafId: number | null = null;
  let lastX = 0;
  let lastY = 0;
  let running = false;

  function step() {
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const dy = axisStep(
      lastY,
      rect.top,
      rect.bottom,
      container.scrollTop,
      container.clientHeight,
      container.scrollHeight
    );
    const dx = axisStep(
      lastX,
      rect.left,
      rect.right,
      container.scrollLeft,
      container.clientWidth,
      container.scrollWidth
    );
    if (dy !== 0 || dx !== 0) {
      container.scrollTop += dy;
      container.scrollLeft += dx;
    }
    if (running) rafId = requestAnimationFrame(step);
  }

  return {
    feed(clientX, clientY) {
      lastX = clientX;
      lastY = clientY;
      if (running) return;
      running = true;
      rafId = requestAnimationFrame(step);
    },
    stop() {
      running = false;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
    }
  };
}
