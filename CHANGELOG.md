# Changelog

## 3.1.0 (Dec 16, 2026)

No breaking changes. Adds cross-grid drag transfer, keyboard-accessible resize handles, RTL layout direction, and reversible horizontal drag previews.

### New Features

- **Cross-grid drag transfer (`GridTransferProvider` + `transferConfig`)**: Drag items between multiple `GridLayout` or `ResponsiveGridLayout` instances through an imperative, ref-backed coordinator (0 re-renders on unrelated grids), pure hit-testing (`pickTarget`), reversible WYSIWYG hover previews across all compactors, atomic `onTransfer` callback, and optional portal drag overlays (`renderOverlay`). Adds Demo 22 (`22-cross-grid-drag`) and dev warnings `RGL_W019`-`RGL_W021`. ([#2381](https://github.com/react-grid-layout/react-grid-layout/pull/2381), supersedes [#2260](https://github.com/react-grid-layout/react-grid-layout/pull/2260) by @ynfinite)
- **Keyboard-accessible resize handles**: Resize handles are keyboard-focusable (`tabIndex={0}`) with `role="slider"`, `aria-label`, and `aria-valuetext`. Arrow keys resize by 1 grid cell (`Shift` + Arrow for 5 cells) while enforcing collisions, constraints, and bounds. ([#2379](https://github.com/react-grid-layout/react-grid-layout/pull/2379), closes [#1907](https://github.com/react-grid-layout/react-grid-layout/issues/1907))
- **RTL layout direction**: New `gridConfig.direction` (`"ltr" | "rtl"`) on `GridLayout` and `direction` prop on `ResponsiveGridLayout` mirror horizontal column placement, pointer drag deltas, external drops, and west/east resize handles while keeping `x: 0` anchored at the inline-start edge. ([#2379](https://github.com/react-grid-layout/react-grid-layout/pull/2379), closes [#1794](https://github.com/react-grid-layout/react-grid-layout/issues/1794))

### Bug Fixes

- **Horizontal drag reversibility**: Keep horizontal drag previews reversible across row wraps so moving an item back restores neighbors cleanly instead of stranding them on wrapped rows. ([#2380](https://github.com/react-grid-layout/react-grid-layout/pull/2380), closes [#2156](https://github.com/react-grid-layout/react-grid-layout/issues/2156))

### Internal Changes

- Dev-dependency updates (`cross-spawn`, `webpack-dev-middleware`, `terser`, `semver`) and refreshed v3 codemaps and docs. ([#2372](https://github.com/react-grid-layout/react-grid-layout/pull/2372), [#2373](https://github.com/react-grid-layout/react-grid-layout/pull/2373), [#2376](https://github.com/react-grid-layout/react-grid-layout/pull/2376), [#2378](https://github.com/react-grid-layout/react-grid-layout/pull/2378))

## 3.0.0 (Dec 15, 2026)

Cuts `src/` by 43% (11,797 -> 6,674 lines), drops legacy wrappers and third-party runtime dependencies (`clsx`, runtime `fast-equals`), eliminates React renders on sub-cell drags, and cuts wrap-heavy horizontal compaction collision checks by 102x. ([#2377](https://github.com/react-grid-layout/react-grid-layout/pull/2377))

### Breaking Changes

- **Removed `react-grid-layout/legacy` (`src/legacy/`)**: Migrate to `GridLayout` / `Responsive` with v2/v3 config props (`gridConfig`, `dragConfig`, `resizeConfig`, `dropConfig`, `compactor`, `positionStrategy`).
- **Removed `WidthProvider` HOC**: Use the `useContainerWidth` hook instead.
- **Removed `GridItem` public export** and runtime `deprecations.ts` warnings.
- **Removed runtime `clsx` and `fast-equals` dependencies**; bumped `react-draggable` and `react-resizable` dependencies to `^5.0.0`.

### Performance

- **Zero-render sub-cell drags**: `GridItem` paints drag/resize coordinates directly onto the DOM node and reconciles back to React on stop; `GridLayout` gates sub-cell repeats on a layout fixpoint (`samePositions`), dropping 2,000-item sub-cell drag renders from `10/10/10` to `0/0/0`.
- **O(1) item lookup**: Replaced per-item `getLayoutItem()` linear scans with a memoized `Map<string, LayoutItem>` (`20,010,020 -> 0` loop iterations on 2,000-item drags, `2,001,000 -> 0` on parent re-renders).
- **Spatial compaction & copy-on-write drag**: `LaneIndex` (for layouts of 32+ items, with plain scan below 32 items), blocker-jumping `wrapOverflow` (102x fewer collides on wrap-heavy horizontal compaction), and copy-on-write `moveWithoutMutation`. (supersedes [#2353](https://github.com/react-grid-layout/react-grid-layout/pull/2353), [#2365](https://github.com/react-grid-layout/react-grid-layout/pull/2365))

### New Features & Bug Fixes

- **placeholderProps**: Support `data-*` and `aria-*` attributes on the drag and resize placeholder (filtered at runtime). (supersedes [#2368](https://github.com/react-grid-layout/react-grid-layout/pull/2368), closes [#2366](https://github.com/react-grid-layout/react-grid-layout/issues/2366))
- **Touch drag & external drop**: Follow the active finger across drag threshold, scaled positioning, and edge auto-scroll; stop auto-scroll on document `touchcancel`; read `Touch` prototype getters explicitly in `placeAt`. (supersedes [#2375](https://github.com/react-grid-layout/react-grid-layout/pull/2375), closes [#2374](https://github.com/react-grid-layout/react-grid-layout/issues/2374))
- **Drag threshold**: Preserve sub-threshold pointer movement and keep pressed item size until threshold is crossed. (supersedes [#2363](https://github.com/react-grid-layout/react-grid-layout/pull/2363), [#2369](https://github.com/react-grid-layout/react-grid-layout/pull/2369), closes [#2354](https://github.com/react-grid-layout/react-grid-layout/issues/2354))
- **Parent borders**: Exclude offset parent borders (`clientLeft`/`clientTop`) from drag start coordinates. (supersedes [#2356](https://github.com/react-grid-layout/react-grid-layout/pull/2356))
- **Edge auto-scroll**: Support horizontally scrollable containers independently per axis. (supersedes [#2361](https://github.com/react-grid-layout/react-grid-layout/pull/2361))
- **useResponsiveLayout**: Recalculate breakpoint/cols and reflow cached layouts when `breakpoints` or `cols` props change. (supersedes [#2360](https://github.com/react-grid-layout/react-grid-layout/pull/2360))
- **useContainerWidth**: Measure content width on `box-sizing: border-box` containers (requiring `px` computed widths). (supersedes [#2359](https://github.com/react-grid-layout/react-grid-layout/pull/2359))
- **Scaled external drops**: Unscale pointer offsets before resolving grid cell and placeholder coordinates. (supersedes [#2358](https://github.com/react-grid-layout/react-grid-layout/pull/2358))
- **Responsive padding**: Preserve `null` entries in per-breakpoint `containerPadding` maps so they fall back to `margin`.

## 2.4.0 (Dec 1, 2026)

No breaking changes. If you save layouts, read the first item under Bug Fixes: an item saved outside the current `cols` now moves inside the grid when it loads, and `onLayoutChange` reports it.

### New Features

- **DragConfig / ResizeConfig**: New `enableUserSelectHack` option on both configs. react-draggable adds a class to `<body>` during a drag or resize, and its `::selection` rule makes the browser restyle the whole page at pick-up and again at drop. On a production dashboard (about 3,400 elements, CPU throttled 4x), pick-up cost a 59ms style recalculation. Set it to `false` and both frames stayed under 17.6ms. Unset, react-draggable's default (`true`) applies. A grid that opts out should prevent selection itself, for example with `user-select: none`. [#1630](https://github.com/react-grid-layout/react-grid-layout/issues/1630), [#2311](https://github.com/react-grid-layout/react-grid-layout/pull/2311)
- **Core**: `validateLayoutInput` and `MAX_GRID_ROWS` are exported from `react-grid-layout/core`. If you call the core compactors directly on a saved layout, run `validateLayoutInput` first; the components already do. [#2328](https://github.com/react-grid-layout/react-grid-layout/pull/2328)

- **Warning codes**: Development warnings now end with a code such as `(RGL_W002)`, listed with its fix in [`docs/warnings.md`](docs/warnings.md). The one exception is `fastHorizontalCompactor`'s row-limit warning, which has no code and prints in production too, as before. Deprecation warnings and the intake warning `RGL_W002` fire once per grid instead of on every render or dragover, and none fire in production. `RGL_W002` fires only for out-of-bounds `x`, `y`, `w` or `h`, so feeding a responsive layout back from `onLayoutChange` stays quiet. A layout with two items that share an `i` now warns `RGL_W007`; collision checks treat them as one item, so both can land in the same cell. A droppable grid with an item whose id equals the dropping item's id warns `RGL_W018`: the drop pipeline removes that item whenever an external drag enters or leaves. [#2341](https://github.com/react-grid-layout/react-grid-layout/pull/2341)
- **Core**: `assertLayoutStructure(layout, contextName?)` is exported from `react-grid-layout/core` and the root. It is `validateLayout` under a clearer name: the same checks, the same messages, and it throws. [#2341](https://github.com/react-grid-layout/react-grid-layout/pull/2341)
- **DropConfig**: `dropConfig.defaultItem` accepts an optional `i`, the id of the dropped item, and any other layout field such as `minW`. With it, `dropConfig.defaultItem` covers everything `droppingItem` did. [#2341](https://github.com/react-grid-layout/react-grid-layout/pull/2341)

### Deprecations

Nothing is removed in 2.4; each of these keeps working through 2.4.x and is removed in 3.0. [`docs/warnings.md`](docs/warnings.md) has the migration for each code. [#2341](https://github.com/react-grid-layout/react-grid-layout/pull/2341)

| Deprecated                                                                       | Use instead                                                         | Code       | How you see it              |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------- | --------------------------- |
| `droppingItem` on `GridLayout` / `ResponsiveGridLayout`                          | `dropConfig.defaultItem` (with `i`)                                 | `RGL_W017` | dev warning, once/grid      |
| `onDropDragOver` on `GridLayout` / `ResponsiveGridLayout`                        | `dropConfig.onDragOver` (native `DragEvent`)                        | `RGL_W014` | dev warning, once/grid      |
| `data-grid` children on `GridLayout` / `ResponsiveGridLayout`                    | an explicit `layout` / `layouts`                                    | `RGL_W015` | dev warning, once/grid      |
| `useCSSTransforms` / `usePercentages` on a `GridItem` you render yourself        | `positionStrategy` (`transformStrategy`, `absoluteStrategy`)        | `RGL_W009` | dev warning, once/page      |
| `validateLayout`                                                                 | `assertLayoutStructure`                                             | `RGL_W013` | JSDoc                       |
| `verticalOverlapCompactor`, `horizontalOverlapCompactor`, `wrapOverlapCompactor` | `noOverlapCompactor`                                                | `RGL_W016` | JSDoc                       |
| `fastVerticalOverlapCompactor`, `fastHorizontalOverlapCompactor`                 | migrate by hand; no export keeps their compaction                   | `RGL_W016` | JSDoc                       |
| A compaction type string passed to `findOrGenerateResponsiveLayout`              | a compactor object                                                  | `RGL_W008` | JSDoc                       |
| `getCompactor` (warns at runtime for `"wrap"`, which returns `noCompactor`)      | a compactor object; `wrapCompactor` from `react-grid-layout/extras` | `RGL_W008` | JSDoc; runtime for `"wrap"` |

The `/legacy` entry keeps `droppingItem`, `onDropDragOver` and `data-grid` and does not warn. Its `verticalCompact={false}` warning now carries `RGL_W010` and prints once per grid. `moveElement`, `moveElementAwayFromCollision`, `compactItemVertical`, `compactItemHorizontal`, `resolveCompactionCollision` and the `GridItem` export get a JSDoc notice that 3.0 removes them; they have no 2.4 replacement.

### Security

- **Layout input bounds**: A crafted saved layout could freeze the tab. Apps that render layouts other users saved (Grafana-style sharing) passed them straight to compaction, and three loops scaled with the numbers in the layout, not with the item count. `y: 1e9` ran past 200,000 ops before the probe aborted it. It now takes 32. Every layout entry point bounds its input first: the `layout` prop, responsive `layouts`, `data-grid`, the hooks and their setters, the dropping item, and the legacy wrappers. [#2328](https://github.com/react-grid-layout/react-grid-layout/pull/2328), [#2337](https://github.com/react-grid-layout/react-grid-layout/pull/2337)

  | Field                   | Bound                                                                                                                                            |
  | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
  | `w`, `h`                | zero, negative, `NaN` and `-Infinity` become `1`; `Infinity` becomes the upper bound below; a positive fraction such as `0.5` is kept, as before |
  | `w`, `minW`             | at most `cols`                                                                                                                                   |
  | `x`                     | `[0, cols - w]`                                                                                                                                  |
  | `h`, `minH`, finite `y` | at most 10,000 rows (`MAX_GRID_ROWS`), or a smaller finite `maxRows`                                                                             |
  | `minW`, `minH`          | `0` is kept (no minimum)                                                                                                                         |
  | `maxW`, `maxH`          | raised to the minimum and kept positive; `Infinity` and values above the grid are kept                                                           |
  | `y: Infinity`           | unchanged, so "place at the bottom" still works                                                                                                  |

  A layout that needs no change comes back as the same array, so there is no extra render. A clamp logs one `RGL_W002` warning in development.

- Compaction work no longer scales with the coordinates it is given: classic compaction jumps to the next gap instead of stepping one row at a time, `correctBounds` sweeps overlapping statics once, `fastHorizontalCompactor` stores its tide as row ranges (a static `h: 1e9` allocated a billion-entry array), and every exported compactor normalizes non-finite geometry before arithmetic (`wrapCompactor.compact` with `w: NaN` looped forever). `fastVerticalCompactor` called directly with `x: -1e9` hung; it now returns in under 1s. [#2328](https://github.com/react-grid-layout/react-grid-layout/pull/2328), [#2335](https://github.com/react-grid-layout/react-grid-layout/pull/2335)

### Bug Fixes

- **cols**: Shrinking `cols` used to leave an item past the right edge until you dragged it. Shrink from 12 to 3 with an item at `x: 5`, and it now moves to `x: 2` and `onLayoutChange` reports the new position. `useGridLayout` and `GridLayout` now agree on this. [#2328](https://github.com/react-grid-layout/react-grid-layout/pull/2328)
- **compactor**: Swapping to a compactor of the same `type` (for example `verticalOverlapCompactor` to `verticalCompactor`) now re-compacts the grid. GridLayout compared only `type`; it now compares `type`, `allowOverlap`, `preventCollision` and the `compact` function. A new object with the same four, such as an inline `{ ...verticalCompactor, preventCollision: true }`, still causes no re-sync.
- **onLayoutChange**: Fires once per drag, resize or Responsive compactor swap. Every changed drag or resize stop called it twice with the same layout: once from the stop handler and again a render later. A drag that ends where it started now reports nothing, in free-form grids too, and a compactor swap that leaves every item in place reports nothing. [#1984](https://github.com/react-grid-layout/react-grid-layout/issues/1984)
- **onDrag**: The `placeholder` argument and the rendered placeholder now show where this event lands the item. They lagged one event behind.
- **Responsive**: A breakpoint with `cols` but no saved layout is still generated from the nearest saved one (`md` from `lg`), and the copy is now bounded to the target breakpoint's `cols`. [#2337](https://github.com/react-grid-layout/react-grid-layout/pull/2337)
- **dragConfig.allowMobileScroll**: Changing it after mount now reaches items already on screen. They kept the first-render value until something else re-rendered the grid.
- **Drag and resize rendering**: The active item only moved on screen when it crossed a grid cell, so it jumped from step to step instead of tracking the pointer. It now renders between steps. Idle items stay memoized. [#2303](https://github.com/react-grid-layout/react-grid-layout/issues/2303), [#2304](https://github.com/react-grid-layout/react-grid-layout/pull/2304)
- **Scaled containers**: Dragging inside a container with `transform: scale()` and `createScaledStrategy` placed the item away from the cursor. The scaled drag position ignored the parent's offset; it is now relative to the parent, matching the unscaled path. [#2231](https://github.com/react-grid-layout/react-grid-layout/issues/2231), [#2253](https://github.com/react-grid-layout/react-grid-layout/pull/2253)
- **Drop from outside**: An item dragged in from outside landed below the item it was dropped on instead of pushing it down, so you couldn't drop a new item above the topmost one. Since 2.3.0 every `dragover` wrote the dropping item's position straight into the layout, so the collision step found it already in place and pushed nothing. `dragover` now goes through the same move and compaction step as an internal drag. [#2313](https://github.com/react-grid-layout/react-grid-layout/issues/2313), [#2334](https://github.com/react-grid-layout/react-grid-layout/pull/2334)
- **Drop from outside**: Edge auto-scroll kept scrolling the container after an external drop. The dropping placeholder unmounts without an `onDragStop`, so the `requestAnimationFrame` loop was never stopped. It now stops when the item unmounts. [#2312](https://github.com/react-grid-layout/react-grid-layout/issues/2312), [#2314](https://github.com/react-grid-layout/react-grid-layout/pull/2314)
- **Drop from outside**: Leaving the grid and re-entering before a render could bring back a stale dropping placeholder. `removeDroppingPlaceholder` now updates the internal layout right away instead of on the next render. Ported from [#2248](https://github.com/react-grid-layout/react-grid-layout/pull/2248) by @WhiteMinds, with a regression test from [#2265](https://github.com/react-grid-layout/react-grid-layout/pull/2265) by @Unn4m3DD. [#2339](https://github.com/react-grid-layout/react-grid-layout/pull/2339)
- **Drag baseline**: The grid and `useGridLayout` now move copies of the layout during a drag. They used to move the live state items, and the grid kept those same objects as its drag-start baseline, so `onLayoutChange` compared the layout against itself. A drag that changed the layout could report no change, and `useGridLayout` could report the same layout twice or miss a move. The public `moveElement` is unchanged: it still moves the items you pass it in place, as documented. [#2342](https://github.com/react-grid-layout/react-grid-layout/pull/2342)

### Performance

- **Drag**: `moveElement` sorts once per call instead of once per collision step. In a 2,000-item grid one `moveElement` call went from 958 sorts to 1, and from 1,916,977 `collides` calls to 9,967. [#2327](https://github.com/react-grid-layout/react-grid-layout/pull/2327)
- **Compaction**: `verticalCompactor` and `horizontalCompactor` share one implementation and drop three O(n²) bookkeeping scans (`indexOf`, `findIndex`, `getStatics`). Output is byte-identical. [#2326](https://github.com/react-grid-layout/react-grid-layout/pull/2326)
- **Compaction**: `verticalCompactor` and `horizontalCompactor` look up collisions in spatial indexes instead of rescanning the layout, on layouts with integer geometry and unique ids. 3,000-item vertical layouts compact 16-43x faster and 1,000-item horizontal layouts 10-15x faster. Output is byte-identical; other layouts take the old path. [#2351](https://github.com/react-grid-layout/react-grid-layout/pull/2351)

### Dependencies

- `prop-types` and `resize-observer-polyfill` are no longer dependencies. Nothing imported either one. Ported from [#2251](https://github.com/react-grid-layout/react-grid-layout/pull/2251) by @henryqdineen. [#2338](https://github.com/react-grid-layout/react-grid-layout/pull/2338)

### Internal Changes

- Golden-master fixtures for every core algorithm and React interaction trace, plus a deterministic op-count gate in CI. Refactors must keep them byte-identical or list each diff. [#2320](https://github.com/react-grid-layout/react-grid-layout/pull/2320), [#2321](https://github.com/react-grid-layout/react-grid-layout/pull/2321), [#2323](https://github.com/react-grid-layout/react-grid-layout/pull/2323)
- A scenario-driven Playwright suite records each item's box on every frame of a drag or resize, in a real browser. [#2332](https://github.com/react-grid-layout/react-grid-layout/pull/2332)
- `src/core/compact-compat.ts` is deleted; nothing imported it. [#2322](https://github.com/react-grid-layout/react-grid-layout/pull/2322)
- Yarn 4 through Corepack. Run `corepack enable` once. [#2299](https://github.com/react-grid-layout/react-grid-layout/pull/2299)
- Dev-toolchain security advisories fixed with lockfile upgrades; nothing under `dependencies` changed. [#2325](https://github.com/react-grid-layout/react-grid-layout/pull/2325), [#2307](https://github.com/react-grid-layout/react-grid-layout/pull/2307)
- RFC 0003 plans the 3.0 engine and extension points. [`rfcs/0003-v2.1-engine-and-extension-points.md`](rfcs/0003-v2.1-engine-and-extension-points.md)

## 2.3.0 (Oct 5, 2026)

### New Features

- **useContainerWidth**: New optional `debounceTimeout` (ms). While the container keeps resizing, the reported width holds. Once it has been steady for `debounceTimeout` ms, the latest width commits once per burst. Leave it unset or `0` to keep the immediate behavior. [#2254](https://github.com/react-grid-layout/react-grid-layout/issues/2254), [#2290](https://github.com/react-grid-layout/react-grid-layout/pull/2290)
- **DropConfig**: Drop-from-outside now works on touch devices (iOS Safari, Android Chrome), where `dragover` and `drop` never fire. Mark a source element with `data-rgl-draggable` and touch events drive the same drop pipeline as the mouse. New options: `dropConfig.touchEnabled` (default `true`) and `dropConfig.touchDragSource` (default `[data-rgl-draggable]`). [#2281](https://github.com/react-grid-layout/react-grid-layout/issues/2281)
- **DragConfig**: New `dragConfig.allowMobileScroll`. react-draggable calls `preventDefault` on `touchstart` unless this is set, which suppressed child `onClick` on touch devices. The v1 flat `allowMobileScroll` prop works too, and `ResponsiveReactGridLayout` now forwards it. It used to drop the prop silently. [#1793](https://github.com/react-grid-layout/react-grid-layout/issues/1793), [#2289](https://github.com/react-grid-layout/react-grid-layout/pull/2289)
- **Edge auto-scroll**: Dragging near the edge of a scrollable ancestor, or of the grid itself, now scrolls it from a `requestAnimationFrame` loop. Desktop browsers already scrolled near the edge on their own since 2.1.0. This covers fixed-height grids and touch. The scroll container is found by walking up from the dragged node, so an unpositioned `overflow: auto` wrapper works. [#2232](https://github.com/react-grid-layout/react-grid-layout/issues/2232)

### Performance

- **GridItem**: Now wrapped in `React.memo` with a shallow comparison of geometry and config, so a drag or resize no longer re-renders every item. You need to memoize the `children` you pass to the grid. [#2240](https://github.com/react-grid-layout/react-grid-layout/issues/2240)

### Bug Fixes

- **Drag**: Fix a drag that never ended when you released the mouse before the drag-start render committed. `onDragStop` now fires and the placeholder is removed. It checked the `activeDrag` state, which was still `null` at that point. It now checks the drag item saved at drag start. [#2291](https://github.com/react-grid-layout/react-grid-layout/issues/2291), [#2292](https://github.com/react-grid-layout/react-grid-layout/pull/2292)
- **onLayoutChange**: No longer fires during external drags (HTML5 or touch). The dropping placeholder entered and left the layout on every drag-enter and drag-leave without setting `activeDrag`, so the layout-change effect fired each time. [#2219](https://github.com/react-grid-layout/react-grid-layout/issues/2219)
- **isBounded**: Resizing an item in a bounded grid could push its bottom or right edge past the container. `GridItem` passed a container height of 0 to the constraint context, so `containerBounds` never clamped. It now measures the container, and `containerBounds` gains a `constrainSize`. [#1779](https://github.com/react-grid-layout/react-grid-layout/issues/1779)
- **Responsive**: An item added at a smaller breakpoint through `data-grid` kept its small width when the container grew to a larger breakpoint. The generated layout cloned the smaller one and never re-read the size. The size now re-seeds from `data-grid` for generated layouts. Stored layouts and `x`/`y` positions are untouched. [#2110](https://github.com/react-grid-layout/react-grid-layout/issues/2110)
- **Legacy API**: `Responsive` and `ResponsiveGridLayout` forward refs again. v1's `Responsive` was a class that accepted a `ref`, and the v2 function component dropped it. The ref goes to `innerRef`. [#2244](https://github.com/react-grid-layout/react-grid-layout/issues/2244)
- **Collisions**: In free-form (no compaction) grids, a swap on a partial overlap pushed the lower item a full item height. It now sits at the dragged item's bottom. [#1982](https://github.com/react-grid-layout/react-grid-layout/issues/1982). In wrap mode, dragging left onto an occupied cell left items overlapping. Wrap now resolves collisions like horizontal (push right), and the final wrap compactor reflows to reading order. [#2252](https://github.com/react-grid-layout/react-grid-layout/issues/2252)
- **Drop position**: A scrolled grid placed an external drop above the cursor by `scrollTop`. The drop position now adds the grid's `scrollLeft` and `scrollTop`. [#2143](https://github.com/react-grid-layout/react-grid-layout/issues/2143)
- **correctBounds**: A new item with `y: Infinity` was only clamped under the vertical compactor. Horizontal and no compaction let it into the render math, and it overlapped the top-left. It now clamps to the layout bottom. [#2161](https://github.com/react-grid-layout/react-grid-layout/issues/2161)
- **Resize**: Bump `react-resizable` to `^3.2.0`, which fixes resize handle drift under load (stale props between renders). The API is unchanged. [#2233](https://github.com/react-grid-layout/react-grid-layout/issues/2233)

### Internal Changes

- Deterministic Playwright e2e harness, with expanded CI.
- The mouse and touch drop paths share one position calculation (`dropMath.ts`).
- Architecture docs moved to `codemaps/`, which Prettier now ignores. [#2293](https://github.com/react-grid-layout/react-grid-layout/pull/2293)
- Lockfile bumps: `follow-redirects` 1.16.1 ([#2261](https://github.com/react-grid-layout/react-grid-layout/pull/2261)) and `flatted` 3.4.4 ([#2257](https://github.com/react-grid-layout/react-grid-layout/pull/2257)).

## 2.2.4 (Jul 29, 2026)

### Bug Fixes

- **useContainerWidth**: Fix `Maximum update depth exceeded` at fractional zoom (DevTools device toolbar at 75% or 50%, OS display scaling). `ResizeObserver` reports a fractional `contentRect.width` there. Each report was a new width, so React never bailed out: the grid re-rendered, its height changed, and the next report followed. Widths are now rounded to whole pixels in `useContainerWidth` and `WidthProvider`. [#2271](https://github.com/react-grid-layout/react-grid-layout/issues/2271)
- **useContainerWidth**: `measureWidth` read `offsetWidth`, the border box, while `ResizeObserver` reads the content box. A wrapper with padding or a border measured too wide at mount. It now reads the computed content-box width. That keeps sub-pixel precision and ignores CSS transforms, so `transformScale` still measures the true layout width.
- **Resize callbacks**: `onResizeStart`, `onResize` and `onResizeStop` received `undefined` in place of the event. react-resizable forwards a native event with no `nativeEvent` property, and `GridItem` read `e.nativeEvent` unconditionally. The callbacks now get the native event. [#2264](https://github.com/react-grid-layout/react-grid-layout/issues/2264)

### Internal Changes

- `make publish` runs `scripts/check-release.cjs` first. It requires a clean tree, a non-detached `master`, a tag at HEAD, an origin that fast-forwards, and a version that is not yet on npm.

## 2.2.3 (Mar 24, 2026)

### Bug Fixes

- **Drag from outside**: Fix an infinite recursion in `resolveCompactionCollision`. When `handleDragOver` and `handleDragLeave` fired in quick succession, a race left duplicate `__dropping-elem__` items in the layout.
- **Resize preview**: The preview stretched without limit during a resize, even with `minW`, `maxW`, `minH` or `maxH` set, and only snapped to the constraint on release. `GridItem` passed `[Infinity, Infinity]` as the max constraints to react-resizable regardless of those props. It now honors them. [#2235](https://github.com/react-grid-layout/react-grid-layout/issues/2235)
- **ResizeObserver**: Fix the `ResizeObserver loop` error by deferring state updates. [#1959](https://github.com/react-grid-layout/react-grid-layout/issues/1959), [#2229](https://github.com/react-grid-layout/react-grid-layout/issues/2229)
- **Types**: Remove a duplicate `EventCallback` definition that caused a type conflict. [#2227](https://github.com/react-grid-layout/react-grid-layout/issues/2227)

### Internal Changes

- Source maps no longer ship in the npm package, which cuts it from 232 kB to 94 kB.
- Dependency bumps: `qs` 6.14.1 ([#2226](https://github.com/react-grid-layout/react-grid-layout/issues/2226)) and dev `lodash` 4.17.23 ([#2234](https://github.com/react-grid-layout/react-grid-layout/issues/2234)).

## 2.2.2 (Dec 30, 2025)

### Bug Fixes

- **Drag from outside**: Fix an infinite loop when you drag an external item into a grid with controlled state (children derived from the layout) and move it outside without dropping. The dropping placeholder was included in `onLayoutChange`, so your state held the transient item. [#2210](https://github.com/react-grid-layout/react-grid-layout/issues/2210), [#2225](https://github.com/react-grid-layout/react-grid-layout/issues/2225)

## 2.2.1 (Dec 30, 2025)

### Bug Fixes

- **Drag position**: Fix items jumping half a screen down when drag starts on a grid container offset from the page top. Removed `calcDragPosition` from default position strategies since react-draggable handles parent-relative coordinates correctly. [#2223](https://github.com/react-grid-layout/react-grid-layout/pull/2223)
- **Compactor**: Ensure all internal v2 code uses `compactor.compact()` instead of the legacy `compact()` function. Added optional `compactor` prop to hooks (`useGridLayout`, `useResponsiveLayout`) that takes precedence over `compactType`/`allowOverlap`. Fixed negative coordinate handling in compactors. [#2222](https://github.com/react-grid-layout/react-grid-layout/pull/2222), fixes [#2213](https://github.com/react-grid-layout/react-grid-layout/issues/2213)
- **Drag-from-outside**: Add defensive guards for edge cases with drag enter/leave counter synchronization. Made `removeDroppingPlaceholder` idempotent and prevented negative counter values. [#2220](https://github.com/react-grid-layout/react-grid-layout/pull/2220), fixes [#2210](https://github.com/react-grid-layout/react-grid-layout/issues/2210)

### Internal Changes

- Removed never-exported compat layers (`utils-compat.ts`, `responsive-compat.ts`, `calculate-compat.ts`). These were internal implementation details and were never part of the public API.
- Removed `onMove()` method from `Compactor` interface. Custom compactors should implement only `compact()`.

## 2.2.0 (Dec 29, 2025)

### Bug Fixes

- **GridItem**: Fix infinite loop when dragging from outside then leaving the grid without releasing the mouse. Applied the same `layoutRef` pattern from GridLayout to GridItem's constraint context. [#2214](https://github.com/react-grid-layout/react-grid-layout/pull/2214), fixes [#2210](https://github.com/react-grid-layout/react-grid-layout/issues/2210)
- **DropConfig**: Fix `dropConfig.onDragOver` being ignored. The v2 API's `onDragOver` callback is now properly called when provided. [#2215](https://github.com/react-grid-layout/react-grid-layout/pull/2215), fixes [#2212](https://github.com/react-grid-layout/react-grid-layout/issues/2212)
- **Compactor**: Fix custom compactor's `compact()` method never being called. GridLayout was extracting properties but ignoring the method implementations. [#2216](https://github.com/react-grid-layout/react-grid-layout/pull/2216), fixes [#2213](https://github.com/react-grid-layout/react-grid-layout/issues/2213)
- **PositionStrategy**: Fix custom `calcStyle()` and `calcDragPosition()` methods never being called. Custom position strategies can now fully override positioning behavior. [#2217](https://github.com/react-grid-layout/react-grid-layout/pull/2217)
- **DragConfig**: Implement `threshold` property (default 3px for v2 API). Drag callbacks now wait until mouse moves the threshold distance before firing, preventing accidental drags on click. Legacy API uses threshold=0 for backwards compatibility. [#2217](https://github.com/react-grid-layout/react-grid-layout/pull/2217), fixes [#1341](https://github.com/react-grid-layout/react-grid-layout/issues/1341), [#1401](https://github.com/react-grid-layout/react-grid-layout/issues/1401)

## 2.1.1 (Dec 21, 2025)

### Bug Fixes

- **Legacy API**: Fix `allowOverlap` not working in legacy mode. Added `noOverlapCompactor` for when `compactType=null` and `allowOverlap=true`. [#2207](https://github.com/react-grid-layout/react-grid-layout/pull/2207)
- **GridLayout**: Fix "Maximum update depth exceeded" during drag/resize/drop operations. Used `layoutRef` pattern to prevent callbacks from being recreated on every layout change. [#2208](https://github.com/react-grid-layout/react-grid-layout/pull/2208)
- **useResponsiveLayout**: Fix infinite re-render loop when passing inline objects as `layouts` prop. Added separate ref to track props vs state changes. [#2209](https://github.com/react-grid-layout/react-grid-layout/pull/2209)

## 2.1.0 (Dec 14, 2025)

### New Features

#### Pluggable Layout Constraints System

A new constraints system allows custom validation and transformation of layout items during drag and resize operations. [#2190](https://github.com/react-grid-layout/react-grid-layout/pull/2190)

```typescript
import { createConstraintEnforcer, aspectRatioConstraint, positionConstraint } from "react-grid-layout/core";

const enforcer = createConstraintEnforcer([
  aspectRatioConstraint(16 / 9),
  positionConstraint({ minX: 0, maxX: 10 })
]);

<GridLayout constraintEnforcer={enforcer} />
```

#### Fast Compactors for Large Layouts

New O(n log n) compactors in `react-grid-layout/extras` for layouts with 200+ items:

- **`fastVerticalCompactor`** - Up to 45x faster than standard vertical compaction. [#2184](https://github.com/react-grid-layout/react-grid-layout/pull/2184)
- **`fastHorizontalCompactor`** - Up to 74x faster than standard horizontal compaction. [#2189](https://github.com/react-grid-layout/react-grid-layout/pull/2189), [#2193](https://github.com/react-grid-layout/react-grid-layout/pull/2193)

```typescript
import { fastVerticalCompactor, fastHorizontalCompactor } from "react-grid-layout/extras";

<GridLayout compactor={fastVerticalCompactor} />
```

#### Wrap Compactor

New `wrapCompactor` for paragraph-style layouts where items flow left-to-right and wrap to the next row. [#2186](https://github.com/react-grid-layout/react-grid-layout/pull/2186)

```typescript
import { wrapCompactor } from "react-grid-layout/extras";

<GridLayout compactor={wrapCompactor} />
```

#### Improved Examples

- Added navigable sidebar to examples for easier exploration
- New grid matrix panel for visualizing layout state. [#2197](https://github.com/react-grid-layout/react-grid-layout/pull/2197)

### Bug Fixes

- **WidthProvider**: Re-observe element after `measureBeforeMount` switches from placeholder. [#2198](https://github.com/react-grid-layout/react-grid-layout/pull/2198)
- **Drop positioning**: Center dropped items on cursor position instead of top-left corner. [#2196](https://github.com/react-grid-layout/react-grid-layout/pull/2196)
- **Margin calculation**: Ensure consistent margins between grid items. [#2195](https://github.com/react-grid-layout/react-grid-layout/pull/2195)
- **Compaction**: Disable early break optimization when static items are present, fixing incorrect layouts. [#2194](https://github.com/react-grid-layout/react-grid-layout/pull/2194)
- **Responsive layouts**: Prevent infinite layout oscillation in toolbox pattern. [#2192](https://github.com/react-grid-layout/react-grid-layout/pull/2192)
- **CSS**: Remove `user-select: none` from grid items to restore auto-scroll behavior. [#2188](https://github.com/react-grid-layout/react-grid-layout/pull/2188)

### Tests

- Added maxRows enforcement tests for `calcXY` and `calcWH`. [#2185](https://github.com/react-grid-layout/react-grid-layout/pull/2185)

### Internal Changes

- Improved changelog action for better automated release notes. [#2199](https://github.com/react-grid-layout/react-grid-layout/pull/2199)

## 2.0.0 (Dec 9, 2025)

Version 2 is a complete TypeScript rewrite with a modernized hooks-based API. See the [RFC](./rfcs/0001-v2-typescript-rewrite.md) for the full design document.

### Highlights

- **Full TypeScript support** - First-class types, no more `@types/react-grid-layout` needed
- **React Hooks API** - New `useContainerWidth`, `useGridLayout`, and `useResponsiveLayout` hooks
- **Composable Configuration** - Group related props into focused interfaces (`gridConfig`, `dragConfig`, `resizeConfig`, `positionStrategy`, `compactor`)
- **Modular Architecture** - Tree-shakeable ESM and CJS builds with multiple entry points
- **Legacy Compatibility** - 100% backwards compatible via `react-grid-layout/legacy`

### Breaking Changes

See the [migration section in the README](./README.md#migrating-from-v1) for detailed examples.

#### `width` Prop Required

The grid no longer auto-measures width. Use the new `useContainerWidth` hook:

```tsx
import ReactGridLayout, { useContainerWidth } from "react-grid-layout";

function MyGrid() {
  const { width, containerRef, mounted } = useContainerWidth();
  return (
    <div ref={containerRef}>
      {mounted && <ReactGridLayout width={width} ... />}
    </div>
  );
}
```

Or use the legacy wrapper for backwards compatibility:

```tsx
import ReactGridLayout, { WidthProvider } from "react-grid-layout/legacy";
const GridLayoutWithWidth = WidthProvider(ReactGridLayout);
```

#### `onDragStart` Threshold

`onDragStart` now fires after 3px of mouse movement, not on `mousedown`. This fixes [#1341](https://github.com/react-grid-layout/react-grid-layout/issues/1341) and [#1401](https://github.com/react-grid-layout/react-grid-layout/issues/1401). Use `onMouseDown` directly on grid items if you need immediate response.

#### Immutable Callback Parameters

Callback parameters (`layoutItem`, `placeholder`) are now read-only. Mutating them in `onResize`/`onDrag` callbacks no longer works. Use `onLayoutChange` or item constraints (`minW`, `maxW`, etc.) instead.

#### `data-grid` Prop in Legacy Only

The v2 API requires explicit `layout` prop. The `data-grid` pattern is only available via the legacy wrapper (`react-grid-layout/legacy`).

#### Pluggable Compaction Algorithms

Compaction is now pluggable via the `Compactor` interface. The default compaction algorithm remains the same as v1 for backwards compatibility. For large layouts (200+ items), an optional O(n log n) fast compactor is available in `react-grid-layout/extras`:

```typescript
import { fastVerticalCompactor } from 'react-grid-layout/extras';
<GridLayout compactor={fastVerticalCompactor} />
```

#### Other Breaking Changes

- **UMD bundle removed** - Use a bundler (Vite, webpack, esbuild)
- **`verticalCompact` prop removed** - Use `compactType={null}` or `compactor={noCompactor}`
- **React 18+ required** - React 16/17 support is available only via the legacy wrapper

### New Features

#### Entry Points

```typescript
// v2 API (recommended)
import ReactGridLayout, {
  Responsive,
  useContainerWidth
} from "react-grid-layout";

// Core utilities (framework-agnostic, no React)
import { compact, moveElement, collides } from "react-grid-layout/core";

// Legacy v1 API (100% backwards compatible)
import ReactGridLayout, {
  WidthProvider,
  Responsive
} from "react-grid-layout/legacy";

// Optional extras
import { GridBackground } from "react-grid-layout/extras";
```

#### Hooks

- `useContainerWidth()` - Reactive container width measurement with ResizeObserver
- `useGridLayout()` - Core layout state management for custom implementations
- `useResponsiveLayout()` - Responsive breakpoint management

#### Composable Configuration Interfaces

```tsx
<ReactGridLayout
  width={width}
  layout={layout}
  gridConfig={{ cols: 12, rowHeight: 30, margin: [10, 10] }}
  dragConfig={{ enabled: true, handle: ".handle", bounded: true }}
  resizeConfig={{ enabled: true, handles: ["se", "sw"] }}
  positionStrategy={transformStrategy}
  compactor={verticalCompactor}
/>
```

#### Pluggable Compactors

Create custom compaction algorithms by implementing the `Compactor` interface:

```typescript
import {
  verticalCompactor,
  horizontalCompactor,
  noCompactor
} from "react-grid-layout/core";

// Or create custom compactors
const myCompactor: Compactor = {
  type: "custom",
  allowOverlap: false,
  compact(layout, cols) {
    /* ... */
  },
  onMove(layout, item, x, y, cols) {
    /* ... */
  }
};
```

#### Position Strategies

Control CSS positioning with the `PositionStrategy` interface:

```typescript
import { transformStrategy, absoluteStrategy, createScaledStrategy } from "react-grid-layout/core";

// For scaled containers
<div style={{ transform: "scale(0.5)" }}>
  <ReactGridLayout positionStrategy={createScaledStrategy(0.5)} />
</div>
```

#### GridBackground Component

New optional component to visualize the grid structure:

```tsx
import { GridBackground } from "react-grid-layout/extras";

<GridBackground
  width={width}
  cols={12}
  rowHeight={30}
  rows={10}
  color="#f0f0f0"
/>;
```

#### Core Utilities

New `calcGridCellDimensions` utility for building custom grid overlays:

```typescript
import { calcGridCellDimensions } from "react-grid-layout/core";

const dims = calcGridCellDimensions({
  width: 1200,
  cols: 12,
  rowHeight: 30,
  margin: [10, 10]
});
// { cellWidth, cellHeight, offsetX, offsetY, gapX, gapY, cols, containerWidth }
```

### React 18 Compatibility

- **Full React 18 support.** The library now works seamlessly with React 18's automatic batching without any `flushSync` warnings.
- Removed `flushSync` usage from drag and resize handlers.

### Bugfixes

- Fixed operator precedence bug in `moveDroppingItem` where `shouldDrag` would incorrectly evaluate to `true` when only the `top` position changed.
- Fixed resize position calculation when `node` is falsy in `onResizeHandler`.

### Internal Changes

- **Complete TypeScript rewrite** - All code is now TypeScript with full type coverage
- **Migrated from Flow to TypeScript** - Removed all Flow annotations
- **Modular package structure** - `src/core/` (pure TS), `src/react/` (React bindings), `src/legacy/` (v1 compatibility)
- **Build system** - Now uses tsup for ESM, CJS, and declaration file generation
- **Migrated test suite from Enzyme to React Testing Library**
- **ESLint 9** with flat config
- Removed `lib/` folder and Flow configuration
- Removed snapshot tests in favor of behavioral tests

### Migration Guide

**Quick migration** (no code changes):

```diff
- import GridLayout from 'react-grid-layout';
+ import GridLayout from 'react-grid-layout/legacy';
```

**Full migration** (recommended for new features):

1. Replace `WidthProvider` HOC with `useContainerWidth` hook
2. Replace `data-grid` props with explicit `layout` prop
3. Use configuration interfaces (`gridConfig`, `dragConfig`, etc.) for cleaner props
4. Update any code that mutates callback parameters to use `onLayoutChange` instead

See the [README](./README.md#migrating-from-v1) for detailed examples

## 1.5.3 (Dec 5, 2025)

- Fix collision detection y-coordinate offset. [#2173](https://github.com/react-grid-layout/react-grid-layout/pull/2173)
- Memoize bottom computation in compact for performance. [#2115](https://github.com/react-grid-layout/react-grid-layout/pull/2115)
- Make `b` param in `compactItem` optional. [#2165](https://github.com/react-grid-layout/react-grid-layout/pull/2165)
- Fix example animations and rework example styles.
- Various devDependency updates and security fixes. [#2179](https://github.com/react-grid-layout/react-grid-layout/pull/2179)

## 1.5.2 (Jun 25, 2025)

- Fix `calcXY` when `isBounded=true` moving items incorrectly. Likely related to #2059. Thanks @wanpan11. [#2102](https://github.com/react-grid-layout/react-grid-layout/pull/2102)

## 1.5.1 (Mar 11, 2025)

- Fix for React 18: wrap state calls in `flushSync`. Thanks @ashharrison90. [#2043](https://github.com/react-grid-layout/react-grid-layout/pull/2043)

## 1.5.0 (Oct 9, 2024)

- Fix `calcXY` moving grid items slightly above and to the left of where they should be. Thanks @MaxMusing. [#2059](https://github.com/react-grid-layout/react-grid-layout/pull/2059)
- Change `onBreakpointChange`/`onLayoutChange` event order. `onBreakpointChange` now fires first. This should make managing responsive layouts easier, as you can set the current breakpoint in storage, then save the new layout to it.

## 1.4.4 (Nov 28, 2023)

### Bugfixes

- Fix position logic when draggable item is dragged into the grid. We no longer use the deprecated / non-standard `e.nativeEvent.layer{X,Y}` properties. [#1915](https://github.com/react-grid-layout/react-grid-layout/pull/1915)
- Fix drag values according to containerPadding. Previously, when dragging an item, the intuited position within the grid was _not_ modified by `containerPadding`, causing it to off by that value. On most grids, this is only set to `[10, 10]`, so this may not have been noticeable, but for higher values it was very obvious. Thanks @hywlss9. [#1323](https://github.com/react-grid-layout/react-grid-layout/pull/1323)
- Various lint/dependency fixes.

## 1.4.3 (Nov 8, 2023)

### Bugfixes

- Set `activeDrag` in `onDragStart`. Fixes issues where, if no drag is performed, the `onDragStop` handler would error out and the drag would freeze. [#1923](https://github.com/react-grid-layout/react-grid-layout/pull/1923)
  - THis fixes some broader issues with React 18 but testing library support is still not complete.

## 1.4.2 (Sep 22, 2023)

### Bugfixes

- Resizing in every directionnow obeys preventCollision restrictions [#1937](https://github.com/react-grid-layout/react-grid-layout/pull/1937)

## 1.4.1 (Sep 12, 2023)

### Bugfixes

- Fixed bug where height/width could not be resized if `h = 0` or `w = 0` and 0 `containerPadding`. [#1931](https://github.com/react-grid-layout/react-grid-layout/pull/1931)
- Revert `fast-equals` to @4. Fixes incompatibility with `Create-React-App@5`.

## 1.4.0 (Sep 11, 2023)

Hey, it's been a long time! Taking a year and a half off is a pretty "open-source" thing to do, thanks for bearing with me.

### New Features

- **Grid items can now be resized left and up!** Thanks to @ludovic and @dseif for all the hard work they did on this. [#1917](https://github.com/react-grid-layout/react-grid-layout/pull/1917)
  - To use, specify `resizeHandles` directions on your `<GridItem>`s. See [the example](/test/examples/17-resizable-handles.jsx) for more on how to do this.
  - See also [the demo](https://react-grid-layout.github.io/react-grid-layout/examples/17-resizable-handles.html).
- `<WidthProvider>` now uses a `ResizeObserver` instead of hooking into the window's `'resize'` event. [#1839](https://github.com/react-grid-layout/react-grid-layout/pull/1839)
  - This should not be breaking for any users but introduces a new dependency, [resize-observer-polyfill](https://www.npmjs.com/package/resize-observer-polyfill). It will not be imported unless you use `<WidthProvider>`.

### Bugfixes

- Fixed `horizontal` compact not always moving grid elements as far left as possible. [#1822](https://github.com/react-grid-layout/react-grid-layout/pull/1822)
- Fixed a bug when `allowOverlap={true}` and `compactType={null}`, where collisions would still be processed. [#1782](https://github.com/react-grid-layout/react-grid-layout/pull/1782)
- Fixed `onResizeStop` and `onDragStop` callbacks not returning updated layout. [#1613](https://github.com/react-grid-layout/react-grid-layout/pull/1613)
- An item will now rerender when `data-grid` props change. [#718](https://github.com/react-grid-layout/react-grid-layout/issues/718)
- Corrected draggableHandle configuration in static elements example [#1826](https://github.com/react-grid-layout/react-grid-layout/pull/1826)

### Internal Changes

- Various dependency upgrades and upgraded tests.
- Removed long-deprecated `_grid` property.
- Various doc updates.

## 1.3.4 (Feb 21, 2022)

### Bugfixes

- Add `e.stopPropagation()` on drag events to better support nested grids. Thanks @rogerfar [#1494](https://github.com/react-grid-layout/react-grid-layout/pull/1494).

### Internal Changes

- Various dependency upgrades.

## 1.3.3 (Jan 24, 2022)

This was a quick release to improve package size and dependency use. Thanks @salvoravida [#1655](https://github.com/react-grid-layout/react-grid-layout/pull/1655)

### Bugfixes

- Removed `coverage/` folder from npm package to save size
- Moved eslint parser to `devDependencies`

## 1.3.2 (Jan 24, 2022)

### Internal Changes

- Package size reduced by ~30% by removing source in `dist/` source maps.
- Various tests added (thanks @imagineLife!)
- New GitHub Actions flow for PRs

## 1.3.1 (Nov 29, 2021)

### Bugfixes

- Fix `allowOverlap` not firing `onLayoutChange()`. [#1620](https://github.com/react-grid-layout/react-grid-layout/pull/1620)
  - This was due to a short-circuiting of internal logic that did not properly clone the `layout` prop.

### Internal Changes

- Replace `classnames` with `clsx` for smaller package size. (#1543)

## 1.3.0 (Aug 27, 2021)

### New Features

- `allowOverlap` prop, when `true`, allows overlapping grid items. [#1470](https://github.com/react-grid-layout/react-grid-layout/pull/1470)
- Add `onDropDragOver` callback. [#1395](https://github.com/react-grid-layout/react-grid-layout/pull/1395)
  - Use this callback to dynamically adjust the `droppingItem` based on what is being dragged over. Return `w` and `h` to adjust the item. It is then [spread into the dropping placeholder](https://github.com/react-grid-layout/react-grid-layout/pull/1395/files#diff-83ab569936bfd4bf0460a4f23653ecbe8bc88509062c95e75c9402218b2b8733R609).
  - This callback has the type:
    - `onDragOver: (e: DragOverEvent) => { w: number, h: number } | false;`
    - Return `false` to short-circuit the dragover.

### Bugfixes

- Remove sorting when `compactType` is `null`. [#1474](https://github.com/react-grid-layout/react-grid-layout/pull/1474)
- Droppable fixes for Chrome behavior. [#1442](https://github.com/react-grid-layout/react-grid-layout/issues/1442) [#1448](https://github.com/react-grid-layout/react-grid-layout/issues/1442)
- Allow `null` children as a convenience so that inline expressions don't break the library. [#1296](https://github.com/react-grid-layout/react-grid-layout/pull/1296)
- Various dependency upgrades.

### Documentation

- Add docs on using custom components as grid children.
- Note required class on resizable handles for proper styling.

## 1.2.5 (May 10, 2021)

### Bugfixes

- Ensure no negative positions are possible when compacting
  - Thanks @DonnyLi [#829](https://github.com/react-grid-layout/react-grid-layout/pull/829)
  - Fixes [#535](https://github.com/react-grid-layout/react-grid-layout/issues/535)
- Fix resizing on mobile. This was caused by the `ref` refactor to remove ReactDOM in 1.2.3.
  - Fixes #[1458](https://github.com/react-grid-layout/react-grid-layout/issues/1458)
  - Note: this upgrades `react-resizable` to `3.0.1`, which like our other deps, is only compatible with `React@>=16.3`.

### Documentation

- Document new arity of `resizeHandle` (`(axis: ResizeHandleAxis, ref: ReactRef<HTMLElement>) => React$Element`)
- Remove references to the deprecated `verticalCompact` prop

## 1.2.4 (Mar 18, 2021)

_This version fixes a serious render bug in `<WidthProvider>`. 1.2.3 should not be used._

### Bugfixes

- Fix failure to mount when layout is WidthProvider-wrapped and `measureBeforeMount` is `true`.
  - Ref: [#1428](https://github.com/react-grid-layout/react-grid-layout/issues/1428)
- `<WidthProvider>` no longer updates grid with if it has been set to 0. This prevents unnecessary updates
  if the grid is set to `display: none;`. Thanks @405go [#1427](https://github.com/react-grid-layout/react-grid-layout/pull/1427)

## 1.2.3 (Mar 16, 2021)

### New Features

- React-Grid-Layout is now fully compatible with `<React.StrictMode>`.
  - Usage of `ReactDOM` has been removed by using `React.createRef()` inside RGL, and the new [`nodeRef` prop](https://github.com/react-grid-layout/react-draggable/blob/master/CHANGELOG.md#440-may-12-2020) in `react-draggable`.

## 1.2.2 (Mar 1, 2021)

### Bugfixes

- `onResize` as changed in 1.2.1 did not correctly save the layout. This is now fixed.
  - As you might guess, we need more test coverage! PRs are very welcome, I'll buy you beers on Cashapp or Patreon or whatever you like.

## 1.2.1 (Mar 1, 2021)

## Organization Changes

We have created the [React-Grid-Layout Organization](https://github.com/react-grid-layout)! Therefore the repository
[has moved](https://github.com/react-grid-layout/react-grid-layout).

This organization will grow as time goes on, and also contains the dependencies of RGL.

### Bugfixes

- Use `classList` in Firefox onDragOver hack. [#1310](https://github.com/STRML/react-grid-layout/pull/1310)
- Fix `scale` property. As `scale` support was added to dependencies, this caused double-compensation for scale, causing the dragged element not to follow the cursor. [#1393](https://github.com/STRML/react-grid-layout/pull/1393)
- Fix horizontal compact mode issue where it inadventently would compact the bottom of the grid. This is not useful nor intended. Thanks @s4m3. [#1390](https://github.com/STRML/react-grid-layout/pull/1390)
- Fix `onLayoutChange` sometimes not triggering on resize. We weren't cloning the layout item before modifying it. Thanks @xcqwan. [#1289](https://github.com/react-grid-layout/react-grid-layout/pull/1289)

### Internal Refactors

- Updated to the latest versions of all dependencies (enzyme, webpack, jest, flow).
- Held back React@17 as enzyme is [not yet ready](https://github.com/enzymejs/enzyme/issues/2429).

## 1.2.0 (Nov 17, 2020)

### New Features

- You can now customize your resizable handle component as supported by [`react-resizable`](https://github.com/STRML/react-resizable/blob/09fd865c0e1cc570caa8d67e44a2e56172d3d816/examples/ExampleLayout.js#L72). For example:

```js
<ReactGridLayout
  resizeHandle={<span className="custom-handle custom-handle-se" />}
  {...props}
/>
```

Thanks @typeetfunc [#1303](https://github.com/STRML/react-grid-layout/pull/1303)

### Bugfixes

- Fix `onDrop` handler not firing on Firefox if you drop over the placeholder.
  - Thanks @Charles-Lamoureux [#1333](https://github.com/STRML/react-grid-layout/pull/1333)
- Various example style fixes [#1283](https://github.com/STRML/react-grid-layout/pull/1283) [#1299](https://github.com/STRML/react-grid-layout/pull/1299)

## 1.1.1 (Sep 10, 2020)

Republish to add `dist/` folder for unpkg use.

## 1.1.0 (Sep 3, 2020)

### New Features

- You can now place resizable handles on all corners. Use the `resizeHandles` prop, which is default `['se']` (for 'southeast').
  - Allowable values are:
    - 's' - South handle (bottom-center)
    - 'w' - West handle (left-center)
    - 'e' - East handle (right-center)
    - 'n' - North handle (top-center)
    - 'sw' - Southwest handle (bottom-left)
    - 'nw' - Northwest handle (top-left)
    - 'se' - Southeast handle (bottom-right)
    - 'ne' - Northeast handle (top-right)
  - These values may be combined, e.g. `['s', 'se', 'e']`, to place three handles on the bottom side, bottom-right corner, and right side.

### Bugfixes

- Revert `containerPadding` change in #1138. This change was meant to be types-only, but it caused a behavioral change where the default value of `containerPadding` became `[0, 0]`, not `margin`, which is default `[10, 10]`.
- Add a few more files to `npmignore` to improve package size.

## 1.0.0 (July 20, 2020)

React-Grid-Layout has been in `0.x` status for far too long. With the addition of some new features in this version and a breaking change, I thought it was time to move to a stable semver.

### Breaking Changes

- `onDrop` callback now has a form more consistent with other callbacks.
  - Previous type: `(elemParams: { x: number, y: number, w: number, h: number, e: Event }) => void`
  - New type: `(layout: Layout, item: ?LayoutItem, e: Event) => void`
  - Thanks @ceberhar [#1169](https://github.com/STRML/react-grid-layout/pull/1169)
- Dropping Node 8 compatibility and testing due to devDep incompatibilities

### New Features

- Add `innerRef: React.Ref<'div'>` prop to expose a ref for the grid layout's outer div. Thanks @paul-sachs [#1176](https://github.com/STRML/react-grid-layout/pull/1176)
- Add `isBounded` property to prevent dragging items outside of the grid. Thanks @artembykov [#1248](https://github.com/STRML/react-grid-layout/pull/1248)

### Bugfixes

- Fix grid items stuck using percentages on first render. Thanks @rhbg [#1246](https://github.com/STRML/react-grid-layout/pull/1246)

## 0.18.3 (Mar 16, 2020)

### Bugfixes

- Fix `shouldComponentUpdate` interfering with droppability ([#1152](https://github.com/STRML/react-grid-layout/issues/1152))

### Internal Changes

- New Enzyme test suite added to prevent regression. If you have time, we could really use more test cases that reflect your use cases!

## 0.18.2 (Feb 26, 2020)

### Bugfixes

- `shouldComponentUpdate`:
  - A too-aggressive implementation of `shouldComponentUpdate` was shipped in 0.18.0-0.18.1 ([#1123](https://github.com/STRML/react-grid-layout/pull/1123)), which did not compare the `children` object. While this works well in many simple implementations of RGL, it breaks in more complex applications.
  - Reference equality of `props.children` and `nextProps.children` is now added to `<ReactGridLayout>` and `<GridItem>`. If you wish to take advantage of the performance improvements from the `shouldComponentUpdate` work, memoize your children.
  - A section has been added to the [README](/README.md#Performance) explaining how this works.
  - Fixed [#1150](https://github.com/STRML/react-grid-layout/issues/1150), [#1151](https://github.com/STRML/react-grid-layout/issues/1151).

## 0.18.1 (Feb 25, 2020)

This release contains typedef changes only.

### Bugfixes

- Flow types:
  - Make Props to `<ReactGridLayout>` and `<ResponsiveReactGridLayout>` exact.
  - Fix loss of props refinement when passing through `WidthProvider`.
  - Fix Flow errors as surfaced in [#1138](https://github.com/STRML/react-grid-layout/pull/1138).
  - Modify examples to use types so that the above type error can't resurface

## 0.18.0 (Feb 25, 2020)

Thanks to all of our maintainers for this big release. 0.18.0 contains a large number of bugfixes that users have been asking for. Please read the full list so you know what to expect. Some of the biggest improvements include fixing changes of `isResizable`/`isDraggable` without a remount ([#892](https://github.com/STRML/react-grid-layout/pull/892)), fixes to prop changes on `ResponsiveReactGridLayout` ([#1090](https://github.com/STRML/react-grid-layout/pull/1090)), `shouldComponentUpdate` improvements for speed ([#1123](https://github.com/STRML/react-grid-layout/pull/1123)), improvements to droppability ([#1127](https://github.com/STRML/react-grid-layout/pull/1127)), and much more.

### (Potentially) Breaking Changes

- You can now locally set `isDraggable`/`isResizable` on a `static` item and it will have that property. This could be useful, but be sure to check your layouts if you use `static`. Relates to [#1060](https://github.com/STRML/react-grid-layout/pull/1060).
- `shouldComponentUpdate` is now implemented on major components to improve render speed while you manipulate the layout. In our testing there are no issues. If you encounter one, please open an issue asap and we'll get it fixed. See [#1123](https://github.com/STRML/react-grid-layout/pull/1123).

### New Features

- You can now manipulate `isDraggable`/`isResizable` without the child component remounting. We do this by always rendering the child `<Resizable>` and `<Draggable>` wrappers, optionally in a `disabled` state. This feature has been heavily requested. [#892](https://github.com/STRML/react-grid-layout/pull/892)
- The event is now passed as `e` on the `onDrop` callback. [#1065](https://github.com/STRML/react-grid-layout/pull/1065)
- Pass `transformScale` to `Resizable`. [#1075](https://github.com/STRML/react-grid-layout/pull/1075)

### Bugfixes

- Fix handling of width changes in `ResponsiveReactGridLayout`. [#1090](https://github.com/STRML/react-grid-layout/pull/1090)
  - Fixes ignored changes of breakpoints and columns. See also [issue #1083](https://github.com/STRML/react-grid-layout/issues/1083).
- Forbid layout change on click without drag. [#1044](https://github.com/STRML/react-grid-layout/pull/1044)
- Do not mutate `layouts` prop. [#1064](https://github.com/STRML/react-grid-layout/pull/1064)
- Ensure locally set `isDraggable`/`isResizable` on a `GridItem` overrides the global setting on the layout. [#1060](https://github.com/STRML/react-grid-layout/pull/1060)
- Avoid additional element jumping when an item is dropped. [#1127](https://github.com/STRML/react-grid-layout/issues/1127)
- Don't use `String#includes` for Firefox test. [#1096](https://github.com/STRML/react-grid-layout/pull/1096)

### Internal Refactors

- Added `shouldComponentUpdate` to major elements for speed. Significant [performance improvements](https://github.com/STRML/react-grid-layout/pull/1032#issuecomment-541604763) while dragging. Started in [#1032](https://github.com/STRML/react-grid-layout/pull/1032) and finished in [#1123](https://github.com/STRML/react-grid-layout/pull/1123).
  - A [fun trick for the curious](https://github.com/STRML/react-grid-layout/blob/44e200067b3640c3230f5511e8624a7c629d2f9a/lib/fastRGLPropsEqual.js).
- Internal refactor of dropping capability. It is now more predictable and uses similar unit labels (`left`, `top`) to other features. [#1128](https://github.com/STRML/react-grid-layout/issues/1128)
- Upgrade devDependencies.
- Remove ESPower from test suite (not useful with Jest).

  0.17.1 (Oct 29, 2019)

---

### Bugfixes

- Surround `navigator` check in `try/catch` to avoid problems with mocked navigators [#1057](https://github.com/STRML/react-grid-layout/pull/1054)
- TransformScale is not applied properly while dragging an element [#1046](https://github.com/STRML/react-grid-layout/pull/1054)

  0.17.0 (Oct 24, 2019)

---

It's been 18 months since the last release, and this is a pretty large one! For references on the items below, see https://github.com/STRML/react-grid-layout/milestone/1?closed=1.

Thanks to @daynin and @n1ghtmare for taking an active role in maintaining RGL, and for giving it a much-needed shot in the arm, and thanks to the rest of our contributors.

### New Features

- Added ability to drag items into the grid from outside. [#980](https://github.com/STRML/react-grid-layout/pull/980). See [the example](https://react-grid-layout.github.io/react-grid-layout/examples/12-drag-from-outside.html).
  - This is especially exciting as it opens up new "widget toolbox" use cases such as [Example 11](https://react-grid-layout.github.io/react-grid-layout/examples/11-toolbox.html) with more intuitive interaction. Thanks @daynin.
- `transformScale` prop [#987](https://github.com/STRML/react-grid-layout/pull/987)
- `<ResponsiveReactGridLayout>` now supports margin-per-breakpoint [#1016](https://github.com/STRML/react-grid-layout/pull/1016)

### Bugfixes

- `onWidthChange` only called on breakpoint changes [#770](https://github.com/STRML/react-grid-layout/pull/770)
- Various movement bugs when compaction is off [#766](https://github.com/STRML/react-grid-layout/pull/766)
- Don't fire `onDragStop` if an item is only clicked, not dragged [#1023](https://github.com/STRML/react-grid-layout/pull/1023)
- Fix infinite loop when dragging over a static element. [#1019](https://github.com/STRML/react-grid-layout/pull/1019)

### Internal Refactors

- Both `react-draggable` and `react-resizable` dependencies are now React 16.9 compatible, as is now `react-grid-layout`.
  - [RGL PR #990](https://github.com/STRML/react-grid-layout/pull/990)
  - [react-resizable](https://github.com/STRML/react-resizable/pull/112/commits/541dee69b8e45d91a533855609472b481634edee)
  - [react-draggable](https://github.com/mzabriskie/react-draggable/commit/fea778c8e89db2a4e1a35e563b65634f8146e7e4)
- Webpack 4 [#907](https://github.com/STRML/react-grid-layout/pull/907)
- Babel 7 [#1013](https://github.com/STRML/react-grid-layout/pull/1013)
- Flow 0.110 [#995](https://github.com/STRML/react-grid-layout/pull/995)
- Jest [#774](https://github.com/STRML/react-grid-layout/pull/774)
- Various build simplifications [#773](https://github.com/STRML/react-grid-layout/pull/773)
- Various PR bots - thanks @daynin

  0.16.6 (Mar 8, 2018)

---

- Fixed collision issue where items below could rearrange on a move.
  - The root cause was "teleportation", or practically the same bug that leads to Pac-Man going through
    ghosts now and then. If a large element moves up by a few grid units, the space it vacates can suddenly
    become occupiable by an element below it. Rather than the collision happening properly, they exchange spaces
    atomically. The fix is to move items down one grid unit at a time to ensure
    this rearrangement does not happen.
  - Thanks @torkelo for your hard work on this for Grafana 5, which I very unfortunately managed to break
    when refactoring for 0.16.1.
  - Ref: #650, #739
- Added a "Toolbox" demo (thanks @jhob)

  0.16.5 (Feb 26, 2018)

---

- Minor fix to `isUserAction` on certain types of compaction cascades (#714, #720, #729)

  0.16.4 (Feb 15, 2018)

---

- Skip null items in processGridItem (#578)
- Resize is broken for grids with preventCollision: true, fixes #655 (#656)
- Minor refactoring

  0.16.3 (Jan 31, 2018)

---

- Fix overriding of `onStart` behaviour (#707, thanks @ersel)
- Fixed Flow type of WidthProvider
- Devdep updates

  0.16.2 (Dec 17, 2017)

---

- Fix `onLayoutChange` not firing properly due to regression introduced in 0.16.1
  - Ref: https://github.com/STRML/react-grid-layout/issues/683
- Simpler resize corner CSS (thanks @TrySound)
- Reformat code with Prettier & simplify lint configs (thanks @TrySound)

  0.16.1 (Dec 10, 2017)

---

- Flow def upgrades (thanks @TrySound)
- DevDep upgrades
- Fixed WebpackBin demo
- Addl test cases (thanks @torkelo)

  0.16.0 (Oct 6, 2017)

---

- Added horizontal compaction option, `compactType` (thanks @Rhjulskov)
- Added `preventCollision` option for static grids (thanks @EmrysMyrddin)

  0.15.2 (Sep 5, 2017)

---

- Fix missed `import *`
- Dependency updates

  0.15.1 (Sep 5, 2017)

---

- Fix React PropTypes & createClass warnings
  - See https://github.com/facebook/react/issues/10583

    0.15.0 (Aug 21, 2017)

---

- Package upgrades, including Webpack 3
- Flow typedef upgrades for the 0.53 rework
- Add faulty key value in duplicate key error message (#602)

  0.14.7 (Jul 14, 2017)

---

- Fixed a dragging bug when the grid container is scrollable. Thanks @chultquist.
  - Ref: https://github.com/STRML/react-grid-layout/pull/555

    0.14.6 (Apr 19, 2017)

---

- Fixed a bad publish (connectivity issue).

  0.14.5 (Apr 19, 2017)

---

- Moved to `prop-types` package to avoid React.PropTypes deprecation in 15.5. Thanks @inverts!

  0.14.4 (Mar 9, 2017)

---

#### Fixes:

- Typecheck in `WidthProvider` to satisfy Flow (and technically, this could be a Text node)

##### Dev:

- Update Flow

  0.14.3 (Feb 22, 2017)

---

#### Fixes:

- Reverted #499; `msTransform` is indeed correct. See [discussion](https://github.com/STRML/react-grid-layout/pull/499#issuecomment-281703069).

  0.14.2 (Feb 22, 2017)

---

#### Fixes:

- Fixed use of `MSTranform` for IE. Thanks @dvoaviarison (#499)
- Fix generation of source maps, which was temporarily broken by the webpack 2 upgrade.

#### Internal:

- Update development dependencies and babel version.

  0.14.1 (Feb 20, 2017)

---

#### Fixes:

- Fixed a minor Flow type issue when a `classnames` typedef is present.
- Fixed a scoping issue when running `make build-example`.

  0.14.0 (Feb 13, 2017)

---

#### Features:

- New test suite - thanks @nikolas
- Dev Dependency updates
- Committed yarn.lock
- Added `react-draggable` classname to draggable grid items.

  0.13.9 (Oct 13, 2016)

---

#### Fixes:

- Fixed sorting of layout items, which could be different in IE if two items have the same x & y coordinate.
  - See [#369](https://github.com/STRML/react-grid-layout/issues/369).

    0.13.8 (Oct 13, 2016)

---

#### Fixes:

- Fixed breakage introduced in `0.13.7` when items are added without a layout or `data-grid` property.
  - See [#368](https://github.com/STRML/react-grid-layout/issues/368).

    0.13.7 (Oct 3, 2016)

---

#### Fixes:

- Fixed an error during layout sync if children was a keyed fragment or had nested arrays.
- Fixed `onLayoutChange` being called when layout didn't change.
- Fixed some issues with input layout items being modified in-place rather than cloned.
- Minor typos.

  0.13.6 (Sep 26, 2016)

---

#### Fixes:

- Fixed missing HTMLElement in `onResize*` callbacks.

  0.13.5 (Sep 9, 2016)

---

#### Fixes:

- Fixed a few Flow typing errors in `WidthProvider`.

  0.13.4 (Sep 9, 2016)

---

#### Fixes:

- Fixed potential call to `ReactDOM.findDOMNode(this)` after unmount of `WidthProvider`.
- Fixed an issue where layout items using `data-grid` could rearrange on mount depending on how they were ordered.
  - See [#342](https://github.com/STRML/react-grid-layout/pull/342) for reference.

    0.13.3 (Aug 31, 2016)

---

#### Fixes:

- Fixed `lodash.isequal` import, which was ruined by case-insensitive HFS+ _shakes fist_

  0.13.2 (Aug 31, 2016)

---

#### Fixes:

- Diffing children in order to regenerate the layout now diffs the `key` props and their order.
  - This will catch more changes, such as sorting, addition, and removal.
- Only pass `className` and `style` to WidthProvider. Other props were not intended to be supported.
  - I'm aware this could be a breaking change if you were relying on this bad behavior. If so, please
    use your own `WidthProvider`-style HOC.
- `babel-plugin-transform-flow-comments` had limited support for defining types like transpiled classes.
  - This has been updated to instead copy source to `.js.flow` files, which preserves all type information.

    0.13.1 (Aug 16, 2016)

---

#### Fixes:

- Fix remaining `propTypes` warnings.

  0.13.0 (Aug 3, 2016)

---

#### Changed:

- Due to a change in React 15.2, passing the `_grid` property on DOM children generates an error.
  To compensate, we now error on the same and suggest using `data-grid` instead. Simply change any use of
  `_grid` to `data-grid`, or add your properties to the layout.

#### Fixes:

- Fix React 15.3 warning re: propTypes.

  0.12.7 (Jun 29, 2016)

---

- Prevent extraenous rerenders in `<ResponsiveReactGridLayout>` by using deep equality on layouts.

  0.12.6 (Jun 5, 2016)

---

- Fix blindingly obvious bug where mounted isn't set to true. Smack forehead.

  0.12.5 (Jun 3, 2016)

---

- Fixes for server rendering checksum failures.

  0.12.4 (May 22, 2016)

---

- Update to React-Draggable v2. Fixes: #241, #239, #24
  - v2 contains a number of bugfixes & enhancements for touchscreens, multitouch, and scrolling containers.

    0.12.3 (May 3, 2016)

---

- Bugfix: Rendering with new `breakpoints`/`cols` does not refresh the layout.
  Fixes #208 - thanks @damienleroux

  0.12.2 (May 1, 2016)

---

- Bugfix: Fix warning about undefined `useCSSTransforms` when server-rendering.

  0.12.1 (Apr 19, 2016)

---

- Bugfix: Don't set `layout` twice on width change. See #217 - thanks @damienleroux
- Enhancement: Add Flow type comments

  0.12.0 (Apr 14, 2016)

---

- `<ReactGridLayout>` will no longer animate so severely on mount. See #212.
  - If you are using `<WidthProvider>`, you may notice that the container's width still shunts on mount.
    If you like, you may delay mounting by setting `measureBeforeMount={true}` on the wrapped element. This
    will eliminate the mounting animation completely.
  - If you enjoyed the old animation, set `useCSSTransforms={this.state.mounted}` and toggle the mounting
    flag. See `0-showcase.jsx` for an example.
- Set more permissive version ranges for `<Draggable>` and `<Resizable>` dependencies, as they are now stable
  and will only introduce breaking changes on major version ticks.

  0.11.3 (Apr 8, 2016)

---

- Officially support React v15.

  0.11.2 (Apr 6, 2016)

---

- Bugfix: Draggable cancel selectors, see #203 - thanks @RiiD
- README fixes, thanks @bravo-kernel & @ro-savage

  0.11.1

---

- Bugfix: `<ResponsiveReactGridLayout>` was using stale data when synchronizing children with the layout
  on a breakpoint change.

  0.11.0

---

This release contains potentially breaking changes so I have updated the minor version (as per semver).

**Breaking Changes**:

- Layout items now have a fixed set of properties. Other properties will _not_ be merged into the `<GridItem>`, such
  as `className`. To set a `className` on a child, set it on the child directly and it will be merged.
  This allows us to make better assumptions about the layout and use a faster cloning mechanism.
- Setting individual `handle` and `cancel` selectors per item is no longer supported. If you need this, please
  open a ticket and let me know your use case.

Other changes:

- Bugfix: `<ResponsiveReactGridLayout>` `onLayoutChange` callback data could still be stale.
- Bugfix: Range error when building layout solely from `_grid` properties.
  - This broke a lot of usage and thus `0.10.11` and `0.10.10` have been unpublished.
- Removed redundant `isPlaceholder` property from `<GridItem>`.
- README updates to clarify layout/\_grid usage.

  0.10.11

---

- Bugfix: `layouts` param on `<ResponsiveReactGridLayout>`'s `onLayoutChange` could have stale data
  for the current breakpoint.

  0.10.10

---

- Performance: Prevent V8 deopt in a few methods and add fast layout item cloning.

  0.10.9

---

- Bugfix: Typo in children comparison in CWRP. See #169.
- Bugfix: Missing babel-preset-es2015 in dev.

  0.10.8

---

- Rebuild using [ES2015 Loose Mode](https://babeljs.algolia.com/docs/advanced/loose/).

  0.10.7

---

- Bugfix: `className` and `style` props on grid children were being incorrectly dropped, a holdover
  from when `cloneWithProps()` used to do this merging for us. They are now merged.

  0.10.6

---

- Bugfix: If both `props.layout` and `props.children.length` change in the same tick,
  props.layout would be clobbered. See #162

  0.10.5

---

- Bugfix/Enhancement: Margins were causing subtle error in some of the positioning calculations. This has
  been fixed.

  0.10.4

---

- Bugfix: Container height was calculated as less than expected due to improper addition of margin.

  0.10.3

---

- Bugfix: Round item positions even if they're currently resizing or dragging (#158, regression of #141)
- Bugfix: Fix a positioning bug when margins are 0 (#160)

  0.10.2

---

- Bugfix: <RGL> would synchronize children with layout if the layout in props didn't match the state;
  this was meant to be a hook for the developer to supply a new layout. The incorrect check could cause the
  layout to reset if the parent rerendered. The check is now between the layout in nextProps and props.
- Bugfix: Fixed a lot of resizing layout bugs; most of the fixes are in react-resizable.
- Bugfix: Fixed incorrect typecheck on LayoutItem.i.
- Bugfix: Make onLayoutChange fire appropriately (#155).
- Bugfix: Fix `<ResponsiveGridLayout>` not properly reverting when sizing the page up (#154).
- Remove unused `offsetX` and `offsetY` from layouts.
- Dependency updates.

  0.10.1

---

- Hotfix for default export incompatibility caused by Babel 6.

  0.10.0

---

This long-awaited release provides React 0.14 compatibility and a rewrite of the underlying
`<Draggable>` functionality.

**Breaking changes:**

- `ListensToWidth` replaced with `WidthProvider` which must wrap
  `<ResponsiveReactGridLayout>` and `<ReactGridLayout>` to provide width data. See doc for example.
- Prop `initialWidth` renamed to `width`.
- Grid Layout keys must be type of string now.

Other changes:

- _Finally_ compatible with React 0.14! Big thanks to @menelike for his help.
- Upgraded to Babel 6.
- Full typechecking via Flow.
- Lots of misc bugfixes.
  - See beta releases below for more details.

    0.10.0-beta1

---

- Fixed a React import bug on ListensToWidth.jsx (#130; thanks @mrblueblue)

  0.10.0-beta0

---

_This release is unstable!_

- React 0.14 compatibility.
- This release includes a rewrite of much of the project in ES6/7 style with Flow typing.
- This release brings us onto mainline (1.x) react-draggable and react-resizable, eliminating
  the previous github dependency.
- 0.10.0 is not yet complete. Use this release at your own risk.

Known bugs:

- The placeholder box does not properly follow the mouse and stays pinned to the active drag.

## 0.9.2

- Update `react-draggable` to `v0.8.0` to fix IE11 issues (#29).

  0.9.1

---

- Update `react-draggable` to `v0.7.3` to fix a bounds bug (#56).

  0.9.0

---

- Move off `react-draggable` fork to mainline `v0.7.2`. Incremented minor (major in the case of
  npm's `^`, since we are pre-v1) version in case of unforeseen conflicts.

  0.8.3

---

- Add `verticalCompact` toggle.

  0.8.2

---

- Fix a crash when initializing with no children.

  0.8.1

---

- Fixed React 0.13 warning about `isMounted()`.
- Update to babel 5.
- Added browser build for use with a `<script>` tag or in RequireJS builds.
- Pinned react-draggable version in anticipation of React 0.13 update.

  0.8.0

---

- Changed signature on resize/drag callbacks to allow dynamic max/min W/H per item.
- Fixed bug in `useCSSTransforms`.
- Documentation and example fixes.

  0.7.1

---

- Added callbacks for resize and drag start/active/stop.

  0.7.0

---

**Breaking changes:**

- `ReactGridLayout.props.handle` renamed to `ReactGridLayout.props.draggableHandle`.

> This version contains a CSS update. This fixes a visual bug where you may see items quickly reset position
> and animate back to their original position on load, when you are using CSS transforms. To fix this bug,
> copy the rules from css/styles.css into your stylesheet.

Other changes:

- Fixed #19 (bad new item placement with css transforms).
- Fixed some placement inconsistencies while RGL is mounting, with css transforms and percentages.
- Fixed a duplicate className bug.

  0.6.2

---

- Fix #21 (error when passing only a single child).
- Add GridItem.props.cancel.
- Use React addons directly to save file size.
- Allow setting draggable/resizable per grid item, as well as existing `static` property.
- Use object.assign to set `_grid` properties so we can more easily merge PRs in the future.

  0.6.1

---

- Fixed #8 (current layout was not properly being stored when provided via \_grid props).

  0.6.0

---

- Optionally use CSS transforms for placement, fallback on position top/left.
- Allow parent to set responsive breakpoint directly.

  0.5.2

---

- Fix Responsive import for node users

  0.5.1

---

- Add support for min/max dimension attributes.
- Example tweak

  0.5.0

---

- Refactoring and demo tweaks. Update README with new params.
- Add showcase example, tweak template
- Refactor: Responsive Grid Layout is a separate element
- Auto-generate examples from template rather than edit them individually.

  0.4.0

---

- Force lodash into commons chunk
- More tweaks to grid collisions. This should fix bad swaps once and for all.
- Set unused:"vars" in lint.
- Add responsive localstorage example and `initialLayouts` support.
- Fix localstorage example comment.
- Rework responsive layouts, identify child elements by key rather than index. Added 2 new examples.
- Fixup GridItem resizing feel a bit.

## < 0.4.0

- Early development versions, too many changes to list.
