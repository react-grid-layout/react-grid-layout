import {
  MIN_INDEXED_ITEMS,
  indexable
} from "../../src/core/compaction/cellIndex";
import { classicCompactor } from "../../src/core/compaction/classic";
import type { LayoutItem } from "../../src/core/types";
import { HORIZONTAL, VERTICAL } from "../../src/core/geometry/axis";
import { outcome, seededLayouts } from "./helpers/loopRewrite";
import { legacyClassicCompactor } from "./oracles/legacyClassicCompactor";

describe("classic compaction retains the pre-jump finite-input contract", () => {
  it.each([VERTICAL, HORIZONTAL])(
    "matches output, mutation, identity and error names in 2,000 seeded cases ($pos)",
    axis => {
      // Intake clamps w/h to >= 1. Non-positive sizes are unsupported direct
      // core inputs, so compare only sizes >= 1, including fractions.
      const generate = seededLayouts(20_261_102, true);
      let bothThrew = 0;
      for (let index = 0; index < 2000; index++) {
        const args = generate(index);
        const result = outcome(args, classicCompactor(axis).compact);
        expect({
          index,
          result
        }).toEqual({
          index,
          result: outcome(args, legacyClassicCompactor(axis).compact)
        });
        if (JSON.parse(result).threw) bothThrew++;
      }
      console.info(`classic ${axis.pos}: 2000 cases; both threw: ${bothThrew}`);
    }
  );

  it.each([VERTICAL, HORIZONTAL])(
    "terminates with finite coordinates for unsupported non-positive sizes ($pos)",
    axis => {
      const layout = [
        { i: "static", x: -1, y: 1, w: 2, h: 0.1, static: true },
        { i: "movable", x: -1, y: -3, w: 0.5, h: 8 },
        { i: "negative", x: 0.5, y: 256, w: -1, h: -0 },
        { i: "zero", x: 2, y: 4, w: 0, h: -2 }
      ];
      const output = classicCompactor(axis).compact(layout, 2);
      expect(output).toHaveLength(layout.length);
      for (const item of output) {
        expect(Number.isFinite(item.x)).toBe(true);
        expect(Number.isFinite(item.y)).toBe(true);
      }
    }
  );
});

describe("classic compaction on the indexed path", () => {
  // Integer layouts with unique ids take the spatial indexes in cellIndex.ts.
  // The generic seeds above are mostly fractional, so they rarely reach them.
  function integerLayout(seed: number): { layout: LayoutItem[]; cols: number } {
    let state = seed;
    const random = () => {
      state = (state * 1_103_515_245 + 12_345) & 2_147_483_647;
      return state / 2_147_483_647;
    };
    const int = (n: number) => Math.floor(random() * n);
    const cols = 1 + int(12);
    const n = MIN_INDEXED_ITEMS + int(random() < 0.2 ? 70 : 20);
    const statics = random() < 0.4 ? 0 : random() * 0.25;
    const tall = random() < 0.25;
    const layout = Array.from({ length: n }, (_, index) => {
      const w = 1 + int(Math.min(cols, 4));
      return {
        i: String(index),
        x: int(cols - w + 1),
        y: int(n),
        w,
        h: 1 + int(tall ? 12 : 3),
        ...(random() < statics ? { static: true } : {})
      };
    });
    return { layout, cols };
  }

  it.each([VERTICAL, HORIZONTAL])(
    "matches output, mutation and identity in 1,000 integer layouts ($pos)",
    axis => {
      for (let index = 0; index < 1000; index++) {
        const args = integerLayout(index + 1);
        expect(indexable(args.layout, args.cols)).toBe(true);
        expect({
          index,
          result: outcome(args, classicCompactor(axis).compact)
        }).toEqual({
          index,
          result: outcome(args, legacyClassicCompactor(axis).compact)
        });
      }
    }
  );
});

/** Map.get calls made by `run`. A counter, not a spy, so a regression that
 * makes millions of calls fails on the bound instead of exhausting the heap. */
function countMapLookups<T>(run: () => T): { result: T; lookups: number } {
  const original = Map.prototype.get;
  let lookups = 0;
  Map.prototype.get = function (this: Map<unknown, unknown>, key: unknown) {
    lookups++;
    return original.call(this, key);
  };
  try {
    return { result: run(), lookups };
  } finally {
    Map.prototype.get = original;
  }
}

/** Unique, valid items that clear the minimum size on their own. */
function padding(cols: number): LayoutItem[] {
  return Array.from({ length: MIN_INDEXED_ITEMS }, (_, k) => ({
    i: `pad${k}`,
    x: k % cols,
    y: 10 + Math.floor(k / cols),
    w: 1,
    h: 1
  }));
}

describe("classic compaction index gate", () => {
  it.each([
    ["a fractional x", { x: 0.5 }, 4],
    ["a fractional height", { h: 1.5 }, 4],
    ["a negative x", { x: -1 }, 4],
    ["a negative y", { y: -1 }, 4],
    ["a zero width", { w: 0 }, 4],
    ["a width past cols", { w: 5 }, 4],
    ["a right edge past 48 columns", { x: 47, w: 2 }, 48],
    ["a bottom edge past the safe integers", { y: Number.MAX_SAFE_INTEGER }, 4]
  ])("rejects %s in a layout past the minimum size", (_, bad, cols) => {
    const layout = [
      { i: "bad", x: 0, y: 0, w: 1, h: 1, ...bad },
      ...padding(cols)
    ];
    expect(indexable(layout, cols)).toBe(false);
    expect(indexable(padding(cols), cols)).toBe(true);
  });

  it("keeps grids under the minimum size on the scan path", () => {
    const layout = Array.from({ length: MIN_INDEXED_ITEMS }, (_, k) => ({
      i: String(k),
      x: k % 12,
      y: Math.floor(k / 12),
      w: 1,
      h: 1
    }));
    expect(indexable(layout.slice(1), 12)).toBe(false);
    expect(indexable(layout, 12)).toBe(true);
  });

  it.each([VERTICAL, HORIZONTAL])(
    "keeps repeated-id integer layouts on the scan path ($pos)",
    axis => {
      const args = {
        layout: [
          { i: "dup", x: 0, y: 0, w: 2, h: 2 },
          { i: "dup", x: 1, y: 1, w: 2, h: 2 },
          { i: "a", x: 0, y: 3, w: 1, h: 1, static: true },
          ...padding(4)
        ],
        cols: 4
      };
      expect(args.layout.length).toBeGreaterThanOrEqual(MIN_INDEXED_ITEMS);
      expect(indexable(args.layout, args.cols)).toBe(false);
      expect(outcome(args, classicCompactor(axis).compact)).toEqual(
        outcome(args, legacyClassicCompactor(axis).compact)
      );
    }
  );

  it.each([VERTICAL, HORIZONTAL])(
    "keeps a 1024-column grid on the scan path and matches the oracle ($pos)",
    axis => {
      const args = {
        layout: Array.from({ length: 40 }, (_, k) => ({
          i: `k${k}`,
          x: 0,
          y: k % 3,
          w: 1024,
          h: 1 + (k % 2),
          ...(k % 13 === 5 ? { static: true } : {})
        })),
        cols: 1024
      };
      expect(indexable(args.layout, args.cols)).toBe(false);
      expect(outcome(args, classicCompactor(axis).compact)).toEqual(
        outcome(args, legacyClassicCompactor(axis).compact)
      );
    }
  );

  it.each([VERTICAL, HORIZONTAL])(
    "falls back to the scan for full-width items on a 48-column grid ($pos)",
    axis => {
      // Without the wide-query fallbacks this fixture makes 279,128 (y) and
      // 413,888 (x) lookups; with them, about 5,000 and 15,000.
      const args = {
        layout: Array.from({ length: 60 }, (_, k) => ({
          i: `k${k}`,
          x: 0,
          y: k % 3,
          w: 48,
          h: 1 + (k % 2),
          ...(k % 13 === 5 ? { static: true } : {})
        })),
        cols: 48
      };
      expect(indexable(args.layout, args.cols)).toBe(true);
      const { lookups } = countMapLookups(() =>
        classicCompactor(axis).compact(
          args.layout.map(item => ({ ...item })),
          args.cols
        )
      );
      expect(lookups).toBeLessThan(40_000);
      expect(outcome(args, classicCompactor(axis).compact)).toEqual(
        outcome(args, legacyClassicCompactor(axis).compact)
      );
    }
  );

  it("does not index huge statics when nothing can move", () => {
    // 2,000 statics of 48 x 680 cells would be about 8 million cell writes.
    const layout = Array.from({ length: 2000 }, (_, k) => ({
      i: `s${k}`,
      x: 0,
      y: k * 680,
      w: 48,
      h: 680,
      static: true
    }));
    expect(indexable(layout, 48)).toBe(true);
    const { lookups } = countMapLookups(() =>
      classicCompactor(VERTICAL).compact(layout, 48)
    );
    expect(lookups).toBeLessThan(10_000);
  });

  it("walks only occupied bands for items a billion rows down", () => {
    // A column with no placed cells used to cost one Map lookup per empty
    // 8-row band between the item and row 0.
    const args = {
      layout: [
        { i: "static", x: 0, y: 1_000_000_000, w: 1, h: 1, static: true },
        { i: "far", x: 1, y: 1_000_000_000, w: 1, h: 1 },
        // Padding so the layout clears the index's minimum size.
        ...Array.from({ length: MIN_INDEXED_ITEMS }, (_, k) => ({
          i: `pad${k}`,
          x: 1,
          y: 1_000_000_001 + k,
          w: 1,
          h: 1
        }))
      ],
      cols: 2
    };
    expect(indexable(args.layout, args.cols)).toBe(true);
    // Count cell lookups, not milliseconds: the empty-band walk made about
    // 125 million Map.get calls at this y.
    const { result: output, lookups } = countMapLookups(() =>
      classicCompactor(VERTICAL).compact(args.layout, args.cols)
    );
    expect(lookups).toBeLessThan(10_000);
    // The frozen oracle steps one row at a time here, so it is not run.
    expect(output.find(item => item.i === "far")?.y).toBe(0);
    expect(output.find(item => item.i === "static")?.y).toBe(1_000_000_000);
  });
});

it("horizontal wrap on decimal geometry matches the pre-jump result", () => {
  // Found by the review gate after #2328: the wrap jump left a one-row gap.
  const layout = () => [
    { i: "0", x: 0, y: 1, w: 1.7, h: 1.7 },
    { i: "1", x: 12, y: 1.1, w: 1.1, h: 3 },
    { i: "2", x: 3, y: 0.7, w: 2, h: 3 }
  ];
  const actual = classicCompactor(HORIZONTAL).compact(layout(), 2);
  const expected = legacyClassicCompactor(HORIZONTAL).compact(layout(), 2);
  expect(actual.map(l => [l.x, l.y])).toEqual(expected.map(l => [l.x, l.y]));
});
