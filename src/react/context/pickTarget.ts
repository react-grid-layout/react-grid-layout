/**
 * Pure hit-testing for cross-grid drag transfers (`GridTransferProvider`).
 *
 * Evaluates ALL registered targets (including the source grid) so nested and
 * overlapping grids resolve cleanly by topmost visual layer. The coordinator
 * applies source-topmost and `canAccept` checks to the single winner.
 */

import type { GridDropTarget, PickTargetFn } from "../../core/types.js";

function containsPoint(rect: DOMRect, x: number, y: number): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    x >= rect.left &&
    x <= rect.right &&
    y >= rect.top &&
    y <= rect.bottom
  );
}

function deepestContaining(
  candidates: readonly GridDropTarget[],
  el: Element
): GridDropTarget | null {
  let best: GridDropTarget | null = null;
  for (const candidate of candidates) {
    const targetEl = candidate.element;
    if (!targetEl) continue;
    if (
      (targetEl === el || targetEl.contains(el)) &&
      (!best || (best.element && best.element.contains(targetEl)))
    ) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Pick the single topmost `GridDropTarget` under `(clientX, clientY)`.
 *
 * - Excludes any target whose element is a descendant of `draggedNode`
 *   (cannot drop an item into a nested grid inside itself).
 * - In browsers supporting `document.elementsFromPoint`, inspects only the
 *   topmost element outside `draggedNode` so modals/overlays occlude grids
 *   underneath and nested inner grids win over their outer containers.
 * - Falls back to DOM-containment then smallest rect area when `elementsFromPoint`
 *   is unavailable or returns empty (e.g. jsdom or pure non-DOM targets).
 */
export const pickTarget: PickTargetFn = (
  targets,
  clientX,
  clientY,
  options
): GridDropTarget | null => {
  const draggedNode = options?.draggedNode ?? null;
  const matching: Array<{ target: GridDropTarget; rect: DOMRect }> = [];

  for (const target of targets) {
    if (draggedNode && target.element && draggedNode.contains(target.element)) {
      continue;
    }
    const rect = target.getRect();
    if (!rect || !containsPoint(rect, clientX, clientY)) continue;
    matching.push({ target, rect });
  }

  if (matching.length === 0) return null;

  const hasElements = matching.some(m => m.target.element != null);
  if (
    hasElements &&
    typeof document !== "undefined" &&
    typeof document.elementsFromPoint === "function"
  ) {
    const els = document.elementsFromPoint(clientX, clientY);
    if (els.length > 0) {
      const topEl = els.find(el => !draggedNode || !draggedNode.contains(el));
      if (!topEl) return null;
      return deepestContaining(
        matching.map(m => m.target),
        topEl
      );
    }
  }

  // Fallback (jsdom / pure rect-only targets): eliminate any matching ancestor
  // of another matching target before comparing rectangle areas (ties prefer
  // later registration order).
  const candidates = matching.filter(entry => {
    const el = entry.target.element;
    if (!el) return true;
    return !matching.some(
      other =>
        other !== entry &&
        other.target.element != null &&
        other.target.element !== el &&
        el.contains(other.target.element)
    );
  });

  let winner = candidates[0]!;
  for (let idx = 1; idx < candidates.length; idx++) {
    const candidate = candidates[idx]!;
    const candArea = candidate.rect.width * candidate.rect.height;
    const winArea = winner.rect.width * winner.rect.height;
    if (candArea <= winArea) {
      winner = candidate;
    }
  }

  return winner.target;
};
