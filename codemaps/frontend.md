# Frontend Codemap (React Bindings)

> Generated: 2026-12-16 | Base commit: 9fda329e | Token-lean format for LLM context

## src/react/

### utils.ts
- Shallow layout/item comparison helpers (`samePositions`, `indexById` skipping sparse holes, internal class/style helpers replacing `clsx` and runtime `fast-equals`)

## src/react/components/

### GridItem.tsx (internal, not exported from package root in v3)

Individual grid item. Integrates `react-draggable@^5.0.0` + `react-resizable@^5.0.0`.

**Key behavior (v3):**
- Wrapped in `React.memo` with shallow geometry/config comparator — consumers must memoize children
- **Direct-DOM live paint**: paints drag/resize `style` directly onto the DOM node (tracking mutated style keys via `paintedRef`) and reconciles back to React on stop
- Preserves sub-threshold pointer movement and pressed item dimensions until `dragConfig.threshold` is crossed; excludes offset parent border widths (`clientLeft`/`clientTop`) from drag start coordinates
- Tracks active touch finger across drag threshold, scaled positioning, and edge auto-scroll; stops auto-scroll on document `touchcancel`
- `getConstraintContext(containerHeight?)` measures container height for `containerBounds.constrainSize`

### edgeScroll.ts

Auto-scroll rAF loop for drag near container edges.
- **Exports:** `EdgeScrollController`, `createEdgeScrollController(node)`
- Walks up from the dragged node to find scrollable ancestors independently per axis (horizontal + vertical)
- `feed(clientX, clientY)` starts/feeds the loop; `stop()` cancels

### dropMath.ts

Drop-position computation shared between desktop drag-over and touch adapter.
- **Exports:** `computeDropPosition(input): { newDroppingPosition, calculatedXY }`
- Unscales pointer offsets for scaled grids (`transformScale`), applies scroll offset, clamps, and runs `calcXY`

### GridLayout.tsx

Main grid component.
- **Props:** `GridLayoutProps` (`width`, `children`, `gridConfig?`, `dragConfig?`, `resizeConfig?`, `dropConfig?`, `positionStrategy?`, `compactor?`, `constraints?`, `layout?`, `placeholderProps?`, `innerRef?`, callbacks)
- **O(1) lookup**: builds a memoized `Map<string, LayoutItem>` (`layoutMap`) per layout instead of scanning per child
- **Fixpoint-gated sub-cell cache**: suppresses redundant React commits when sub-cell drags do not change compacted positions (`samePositions`)
- **`placeholderProps`**: forwards filtered `data-*` and `aria-*` attributes to the drag/resize placeholder
- **Shared drop pipeline**: `placeDroppingItem()` + `commitDrop()` shared by desktop drag-over and document-level touch adapter (`placeAt` reads `Touch.clientX`/`clientY` prototype getters explicitly)
- Suppresses `onLayoutChange` while a dropping placeholder is active; fires once on committed drop

### ResponsiveGridLayout.tsx

Wraps `GridLayout` with responsive breakpoint support (`forwardRef` -> `innerRef`).
- Defaults: `breakpoints={lg:1200, md:996, sm:768, xs:480, xxs:0}`, `cols={lg:12, md:10, sm:6, xs:4, xxs:2}`
- Preserves `null` entries in per-breakpoint `containerPadding` maps so they fall back to `margin`
- `findOrGenerateResponsiveLayout` clones nearest layout and compacts

## src/react/hooks/

### useContainerWidth.ts
- Options: `measureBeforeMount?`, `initialWidth?`, `debounceTimeout?`
- Returns: `{width, mounted, containerRef, measureWidth}`
- Uses `ResizeObserver` with rAF defer, `Math.round`, and subtracts padding/borders on `box-sizing: border-box` containers (requiring `px` computed widths)

### useGridLayout.ts
- Core grid state management hook (layout, drag/resize/drop state, immutable updates)

### useResponsiveLayout.ts
- Responsive breakpoint management hook; recalculates breakpoint/cols and reflows cached layouts when `breakpoints` or `cols` props change
