import { classicCompactor } from "../../src/core/compaction/classic";
import { HORIZONTAL } from "../../src/core/geometry/axis";
import type { LayoutItem } from "../../src/core/types";
import { mulberry32 } from "../golden/rng";
import { outcome } from "./helpers/loopRewrite";
import { legacyClassicCompactor } from "./oracles/legacyClassicCompactor";

// Horizontal compaction skips the rows where a wrapped item is still blocked and
// can push nothing. Tall items make those runs long; later items in the right
// hand columns are the ones a wrong skip would fail to push.
function tallLayouts(seed: number, fractions: readonly number[]) {
  const next = mulberry32(seed);
  const int = (n: number) => Math.floor(next() * n);
  const fraction = () => fractions[int(fractions.length)]!;
  return (): { layout: LayoutItem[]; cols: number } => {
    const cols = 2 + int(7);
    const statics = next() < 0.5 ? 0 : 0.2;
    const layout = Array.from({ length: 2 + int(24) }, (_, i) => {
      const w = 1 + int(Math.min(cols, 3));
      return {
        i: String(i),
        x: int(cols - w + 1) + fraction(),
        y: int(40) + fraction(),
        w,
        h: 1 + int(next() < 0.2 ? 60 : 4) + fraction(),
        ...(next() < statics ? { static: true } : {})
      };
    });
    return { layout, cols };
  };
}

it.each([
  ["integer", [0]],
  ["fractional", [0, 0, 0.1, 0.5, 0.7]]
])(
  "matches the row-by-row result on %s layouts with tall items",
  (_, fractions) => {
    const generate = tallLayouts(2027, fractions);
    for (let index = 0; index < 3000; index++) {
      const args = generate();
      expect({
        index,
        result: outcome(args, classicCompactor(HORIZONTAL).compact)
      }).toEqual({
        index,
        result: outcome(args, legacyClassicCompactor(HORIZONTAL).compact)
      });
    }
  }
);

it("wraps past a billion-row static without visiting each row", () => {
  const output = classicCompactor(HORIZONTAL).compact(
    [
      { i: "wall", x: 0, y: 0, w: 2, h: 1e9, static: true },
      { i: "a", x: 0, y: 0, w: 1, h: 1 }
    ],
    2
  );
  expect(output[1]).toMatchObject({ x: 0, y: 1e9 });
});

it("terminates when colliding items approach Number.MAX_SAFE_INTEGER", () => {
  const nearMax = Number.MAX_SAFE_INTEGER - 2;
  const output = classicCompactor(HORIZONTAL).compact(
    [
      { i: "a", x: 0, y: nearMax, w: 2, h: 2 },
      { i: "b", x: 0, y: nearMax, w: 2, h: 2 },
      { i: "c", x: 0, y: nearMax, w: 2, h: 2 }
    ],
    2
  );
  expect(output).toHaveLength(3);
});

it("terminates on heights past 2^53 where steps - 1 === steps", () => {
  const huge = classicCompactor(HORIZONTAL).compact(
    [
      { i: "wall", x: 0, y: 0, w: 2, h: 1e17, static: true },
      { i: "a", x: 0, y: 0, w: 2, h: 1 }
    ],
    2
  );
  expect(huge[1]!.y).toBeGreaterThanOrEqual(1e17);

  // Fractional blocker + y: Infinity pushing stop into the 2^53+ dead zone.
  const fractional = classicCompactor(HORIZONTAL).compact(
    [
      { i: "0", x: 0, y: 8, w: 1.38, h: 2 ** 53, static: true },
      { i: "5", x: 1.7, y: Infinity, w: 2.9, h: 1 },
      { i: "6", x: 0, y: 7, w: 2, h: 2.91 }
    ],
    3
  );
  expect(fractional).toHaveLength(3);
  expect(fractional[2]!.y).toBeGreaterThanOrEqual(2 ** 53 + 8);
});
