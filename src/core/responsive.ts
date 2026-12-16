/** Breakpoint selection and layout generation. */

import type {
  Breakpoint,
  Breakpoints,
  Compactor,
  CompactType,
  Layout,
  ResponsiveLayouts
} from "./types.js";
import { cloneLayout, correctBounds } from "./layout.js";
import { validateLayoutInput } from "./validation.js";
import { compactorFor } from "./compactors.js";

/** Breakpoint names, narrowest first. */
export function sortBreakpoints<B extends Breakpoint>(
  breakpoints: Breakpoints<B>
): B[] {
  const keys = Object.keys(breakpoints) as B[];
  return keys.sort((a, b) => breakpoints[a] - breakpoints[b]);
}

/** The widest breakpoint below `width`, else the narrowest. */
export function getBreakpointFromWidth<B extends Breakpoint>(
  breakpoints: Breakpoints<B>,
  width: number
): B {
  const [narrowest, ...wider] = sortBreakpoints(breakpoints);
  if (narrowest === undefined) throw new Error("No breakpoints defined");
  let matching = narrowest;
  for (const name of wider) {
    if (width > breakpoints[name]) matching = name;
  }
  return matching;
}

/** @throws Error if `cols` has no entry for the breakpoint */
export function getColsFromBreakpoint<B extends Breakpoint>(
  breakpoint: B,
  cols: Breakpoints<B>
): number {
  const colCount = cols[breakpoint];
  if (colCount === undefined) {
    throw new Error(
      `ResponsiveReactGridLayout: \`cols\` entry for breakpoint ${String(breakpoint)} is missing!`
    );
  }
  return colCount;
}

/**
 * A clone of the breakpoint's layout, or one generated from the nearest larger
 * breakpoint's (else `lastBreakpoint`'s), bounded to `cols` and compacted.
 *
 * @param compactTypeOrCompactor - A compactor object. The string form is
 *   deprecated (RGL_W008) and removed in 3.0.
 */
export function findOrGenerateResponsiveLayout<B extends Breakpoint>(
  layouts: ResponsiveLayouts<B>,
  breakpoints: Breakpoints<B>,
  breakpoint: B,
  lastBreakpoint: B,
  cols: number,
  compactTypeOrCompactor: CompactType | Compactor,
  colsConfig?: Breakpoints<B>
): Layout {
  // Layouts have already crossed the caller's intake boundary. Cached and
  // generated rows can exceed input limits after collision resolution.
  const existing = layouts[breakpoint];
  if (existing) return cloneLayout(existing);

  const sorted = sortBreakpoints(breakpoints);
  const source =
    sorted.slice(sorted.indexOf(breakpoint)).find(b => layouts[b]) ??
    (layouts[lastBreakpoint] === undefined ? undefined : lastBreakpoint);

  // A saved layout for a breakpoint with no configured cols skipped intake
  // validation (it is kept as authored). Bound it to the target cols before
  // generating from it, as 2.x generated from it before intake bounds.
  let layout = source === undefined ? undefined : layouts[source];
  if (layout && colsConfig && source !== undefined && !(source in colsConfig))
    layout = validateLayoutInput(layout, { cols });

  const corrected = correctBounds(cloneLayout(layout || []), { cols });
  const compactor =
    typeof compactTypeOrCompactor === "object" &&
    compactTypeOrCompactor !== null
      ? compactTypeOrCompactor
      : compactorFor(compactTypeOrCompactor);
  return compactor.compact(corrected, cols);
}

/**
 * A margin or padding tuple: `value` itself, or its entry for `breakpoint`,
 * else its first entry, else [10, 10].
 */
export function getIndentationValue<B extends Breakpoint>(
  value:
    | readonly [number, number]
    | Partial<Record<B, readonly [number, number]>>,
  breakpoint: B
): readonly [number, number] {
  if (Array.isArray(value)) return value as readonly [number, number];
  const map = value as Partial<Record<B, readonly [number, number]>>;
  if (breakpoint in map && map[breakpoint] !== undefined) {
    return map[breakpoint] as readonly [number, number];
  }
  return (
    (Object.keys(map) as B[])
      .map(key => map[key])
      .find(v => v !== undefined) ?? [10, 10]
  );
}
