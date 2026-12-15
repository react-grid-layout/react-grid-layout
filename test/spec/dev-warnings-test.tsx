import React from "react";
import { act, render } from "@testing-library/react";
import { devWarn, reportOnce, resetDevWarnings } from "../../src/core/dev";
import {
  assertLayoutStructure,
  validateLayout,
  validateLayoutInput,
  verticalCompactor
} from "../../src/core";
import * as root from "../../src/index";
import type { DropConfig, Layout, LayoutItem } from "../../src/core/types";
import { GridLayout } from "../../src/react/components/GridLayout";
import { ResponsiveGridLayout } from "../../src/react/components/ResponsiveGridLayout";
import { dropExternal } from "../golden-react/drop";

let warn: jest.SpyInstance;
let error: jest.SpyInstance;
beforeEach(() => {
  resetDevWarnings();
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  error = jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
  error.mockRestore();
});

function inProduction(run: () => void) {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    run();
  } finally {
    process.env.NODE_ENV = previous;
  }
}

/** The codes in console.warn calls, in order. */
const warnedCodes = () =>
  warn.mock.calls.map(
    call => /\((RGL_W\d{3})\)$/.exec(String(call[0]))?.[1] ?? "uncoded"
  );

describe("devWarn", () => {
  test("warns once per scope and code, and ends the message with the code", () => {
    const a = {};
    const b = {};
    devWarn(a, "RGL_W002", "first");
    devWarn(a, "RGL_W002", "again");
    devWarn(a, "RGL_W007", "other code");
    devWarn(b, "RGL_W002", "other scope");
    expect(warn.mock.calls.map(call => call[0])).toEqual([
      "first (RGL_W002)",
      "other code (RGL_W007)",
      "other scope (RGL_W002)"
    ]);
  });
  test("a null scope warns on every call", () => {
    devWarn(null, "RGL_W002", "x");
    devWarn(null, "RGL_W002", "x");
    expect(warn).toHaveBeenCalledTimes(2);
  });
  test("is silent in production and does not use up the scope", () => {
    const scope = {};
    inProduction(() => devWarn(scope, "RGL_W002", "x"));
    expect(warn).not.toHaveBeenCalled();
    devWarn(scope, "RGL_W002", "x");
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("reportOnce", () => {
  test("reports through console.error once per scope, in production too", () => {
    const scope = {};
    inProduction(() => {
      reportOnce(scope, "RGL_W005", "bad result");
      reportOnce(scope, "RGL_W005", "bad result");
    });
    expect(error.mock.calls).toEqual([["bad result (RGL_W005)"]]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("intake codes", () => {
  const hostile = { i: "a", x: -5, y: 0, w: 1, h: 1 };
  test("RGL_W002: a clamp warns once per call with the code", () => {
    validateLayoutInput([hostile], { cols: 4 });
    validateLayoutInput([hostile], { cols: 4 });
    expect(warn.mock.calls.map(call => call[0])).toEqual([
      "ReactGridLayout: layout input was clamped to grid bounds. (RGL_W002)",
      "ReactGridLayout: layout input was clamped to grid bounds. (RGL_W002)"
    ]);
  });
  test("RGL_W007: duplicate ids warn and the layout is kept as is", () => {
    const layout: Layout = [
      { i: "a", x: 0, y: 0, w: 1, h: 1 },
      { i: "a", x: 0, y: 3, w: 1, h: 1 },
      { i: "b", x: 1, y: 0, w: 1, h: 1 }
    ];
    expect(validateLayoutInput(layout, { cols: 4 })).toBe(layout);
    expect(warnedCodes()).toEqual(["RGL_W007"]);
    expect(warn.mock.calls[0]![0]).toContain('"a"');
  });
  test("unique ids in bounds are silent", () => {
    validateLayoutInput(
      [
        { i: "a", x: 0, y: 0, w: 1, h: 1 },
        { i: "b", x: 1, y: 0, w: 1, h: 1 }
      ],
      { cols: 4 }
    );
    expect(warn).not.toHaveBeenCalled();
  });
  test("both are silent in production", () => {
    inProduction(() =>
      validateLayoutInput([hostile, hostile], { cols: 4, maxRows: 20 })
    );
    expect(warn).not.toHaveBeenCalled();
  });
  test("a grid with a duplicate id in its layout prop warns RGL_W007", () => {
    render(
      <GridLayout
        width={400}
        layout={[
          { i: "a", x: 0, y: 0, w: 1, h: 1 },
          { i: "a", x: 0, y: 3, w: 1, h: 1 }
        ]}
      >
        <div key="a" />
      </GridLayout>
    );
    expect(warnedCodes()).toContain("RGL_W007");
  });
});

describe("props that v2 deprecated", () => {
  const onDropDragOver = () => {};
  const grid = (Grid: React.ElementType, width = 1200): React.ReactElement => (
    <Grid
      width={width}
      droppingItem={{ i: "drop", x: 0, y: 0, w: 1, h: 1 }}
      onDropDragOver={onDropDragOver}
    >
      <div key="a" data-grid={{ x: 0, y: 0, w: 1, h: 1 }} />
    </Grid>
  );

  test.each([
    ["GridLayout", GridLayout],
    ["ResponsiveGridLayout", ResponsiveGridLayout]
  ] as const)(
    "<%s> takes droppingItem, onDropDragOver and data-grid without warning",
    (_name, Grid) => {
      const view = render(grid(Grid));
      view.rerender(grid(Grid, 500));
      render(<React.StrictMode>{grid(Grid)}</React.StrictMode>);
      expect(warn).not.toHaveBeenCalled();
    }
  );

  test("the replacements are silent", () => {
    render(
      <GridLayout
        width={1200}
        layout={[{ i: "a", x: 0, y: 0, w: 1, h: 1 }]}
        dropConfig={{
          enabled: true,
          defaultItem: { i: "drop", w: 1, h: 1 },
          onDragOver: () => {}
        }}
      >
        <div key="a" />
      </GridLayout>
    );
    expect(warn).not.toHaveBeenCalled();
  });

  test("a falsy data-grid, which the grid ignores, is silent", () => {
    render(
      <GridLayout width={1200} layout={[{ i: "a", x: 0, y: 0, w: 1, h: 1 }]}>
        <div key="a" data-grid={false} />
      </GridLayout>
    );
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("GridLayout items", () => {
  test("a drag, with its placeholder item, warns nothing", () => {
    const view = render(
      <GridLayout width={1200} layout={[{ i: "a", x: 0, y: 0, w: 1, h: 1 }]}>
        <div key="a" />
      </GridLayout>
    );
    const mouse = (node: Element | Document, type: string, x: number) =>
      act(() => {
        node.dispatchEvent(
          new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            button: 0,
            buttons: type === "mouseup" ? 0 : 1,
            clientX: x,
            clientY: 5
          })
        );
      });
    const item = view.container.querySelector(".react-grid-item")!;
    mouse(item, "mousedown", 5);
    mouse(document, "mousemove", 200);
    expect(
      view.container.querySelector(".react-grid-placeholder")
    ).not.toBeNull();
    mouse(document, "mouseup", 200);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("assertLayoutStructure (RGL_W013 replacement)", () => {
  test("is exported from /core and the root next to validateLayout", () => {
    expect(typeof assertLayoutStructure).toBe("function");
    expect(root.assertLayoutStructure).toBe(assertLayoutStructure);
    expect(root.validateLayout).toBe(validateLayout);
  });

  const rejected: Array<[string, unknown, string | undefined, string]> = [
    ["a non-array", { length: 0 }, undefined, "Layout must be an array!"],
    [
      "a missing x",
      [{ i: "a", y: 0, w: 1, h: 1 }],
      undefined,
      "ReactGridLayout: Layout[0].x must be a number! Received: undefined (undefined)"
    ],
    [
      "a NaN h with a context name",
      [{ i: "a", x: 0, y: 0, w: 1, h: Number.NaN }],
      "layouts.lg",
      "ReactGridLayout: layouts.lg[0].h must be a number! Received: NaN (number)"
    ],
    [
      "a numeric i",
      [{ i: 7, x: 0, y: 0, w: 1, h: 1 }],
      undefined,
      "ReactGridLayout: Layout[0].i must be a string! Received: 7 (number)"
    ]
  ];
  test.each(rejected)(
    "rejects %s with validateLayout's message",
    (_name, input, contextName, message) => {
      expect(() => assertLayoutStructure(input as Layout, contextName)).toThrow(
        message
      );
      expect(() => validateLayout(input as Layout, contextName)).toThrow(
        message
      );
    }
  );

  test("accepts what validateLayout accepts, Infinity and out-of-bounds included, and never changes input", () => {
    const input: Layout = Object.freeze([
      Object.freeze({ i: "a", x: -50, y: Infinity, w: 1e9, h: 1 })
    ]);
    expect(assertLayoutStructure(input)).toBeUndefined();
    expect(() => validateLayout(input)).not.toThrow();
    expect(input[0]).toEqual({ i: "a", x: -50, y: Infinity, w: 1e9, h: 1 });
  });
});

describe("dropConfig.defaultItem.i", () => {
  function dropWith(defaultItem: DropConfig["defaultItem"]) {
    const onDrop = jest.fn();
    const view = render(
      <GridLayout
        width={1200}
        layout={[{ i: "a", x: 0, y: 0, w: 2, h: 2 }]}
        gridConfig={{ cols: 12, rowHeight: 30 }}
        compactor={verticalCompactor}
        dropConfig={{ enabled: true, defaultItem }}
        onDrop={onDrop}
      >
        <div key="a" />
      </GridLayout>
    );
    const drop = dropExternal(view.container);
    try {
      drop.enter({ x: 400, y: 15 });
      drop.over({ x: 400, y: 15 });
      drop.drop();
    } finally {
      drop.uninstall();
    }
    return onDrop.mock.calls[0] as [Layout, LayoutItem];
  }

  test("names the dropped item", () => {
    const [final, item] = dropWith({ i: "new", w: 2, h: 1 });
    expect(item).toMatchObject({ i: "new", w: 2, h: 1 });
    expect(final.map(l => l.i).sort()).toEqual(["a", "new"]);
    expect(warn).not.toHaveBeenCalled();
  });

  test("an undefined defaultItem falls back to the default item", () => {
    expect(() =>
      render(
        <GridLayout width={1200} dropConfig={{ defaultItem: undefined }}>
          <div key="a" />
        </GridLayout>
      )
    ).not.toThrow();
  });

  test("carries the rest of a droppingItem, such as minW", () => {
    const [, item] = dropWith({ i: "new", w: 2, h: 1, minW: 2 });
    expect(item).toMatchObject({ i: "new", w: 2, minW: 2 });
  });

  test("RGL_W018: an item that uses the dropping id warns once per grid", () => {
    const grid = (width: number) => (
      <GridLayout
        width={width}
        layout={[{ i: "new", x: 0, y: 0, w: 1, h: 1 }]}
        dropConfig={{ enabled: true, defaultItem: { i: "new", w: 1, h: 1 } }}
      >
        <div key="new" />
      </GridLayout>
    );
    const view = render(grid(1200));
    view.rerender(grid(1100));
    expect(warnedCodes()).toEqual(["RGL_W018"]);
    expect(String(warn.mock.calls[0]![0])).toContain('"new"');
  });

  test("RGL_W018 is silent when dropping is off or the ids differ", () => {
    render(
      <GridLayout
        width={1200}
        layout={[{ i: "new", x: 0, y: 0, w: 1, h: 1 }]}
        dropConfig={{ enabled: false, defaultItem: { i: "new", w: 1, h: 1 } }}
      >
        <div key="new" />
      </GridLayout>
    );
    render(
      <GridLayout
        width={1200}
        layout={[{ i: "a", x: 0, y: 0, w: 1, h: 1 }]}
        dropConfig={{ enabled: true, defaultItem: { i: "new", w: 1, h: 1 } }}
      >
        <div key="a" />
      </GridLayout>
    );
    expect(warn).not.toHaveBeenCalled();
  });

  test("an explicit i: undefined keeps the default id", () => {
    const [, item] = dropWith({ i: undefined, w: 1, h: 1 });
    expect(item.i).toBe("__dropping-elem__");
  });
});
