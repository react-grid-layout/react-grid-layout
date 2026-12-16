# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

React-Grid-Layout is a draggable and resizable grid layout system for React with responsive breakpoints. It's a pure React implementation (no jQuery) used in production by BitMEX, Grafana, Metabase, HubSpot, and many others.

**Version 3** builds on the v2 TypeScript hooks/config API while removing `react-grid-layout/legacy`, `WidthProvider`, `clsx`, and runtime `fast-equals`, upgrading to `react-draggable@^5.0.0` and `react-resizable@^5.0.0`, and adding direct-DOM `GridItem` drag/resize paint, O(1) `layoutMap` lookup, and spatial `LaneIndex` compaction.

## Package Manager

**Always use `yarn`** instead of `npm` for all commands in this project. It is Yarn 4, pinned in `package.json` and run through Corepack: run `corepack enable` once, then `yarn install`.

## Development Commands

### Testing

```bash
# Run all tests with coverage
make test
yarn test

# Watch mode for development
make test-watch

# Run specific test file
NODE_ENV=test npx jest --testPathPatterns="compactors"
```

### Building

```bash
# Build the library (ESM, CJS, and TypeScript declarations)
make build
yarn build

# Clean build artifacts
make clean
```

### Development Server

```bash
# Start development server with hot reload (port 4002)
make dev
yarn dev
```

### Linting & Formatting

```bash
# Run oxlint
yarn lint

# Format code with Prettier (run before committing!)
yarn fmt
```

**Important**: Always run `yarn fmt` before committing. The CI will fail if code is not formatted.

### Releasing

```bash
# Patch release (bug fixes) - bumps version, builds, publishes to npm
make release-patch

# Minor release (new features, backwards compatible)
make release-minor

# Major release (breaking changes)
make release-major
```

**Important**: Always use `make release-*` commands, never `npm version` directly. The Makefile handles building, version bumping, and publishing correctly.

## Architecture (v3)

The module structure, public API surface, and data models are documented in the generated maps in `codemaps/` (loaded at session start). Key notes not captured there:

- `src/core/` is pure TypeScript with no React dependencies (includes `compaction/` spatial `LaneIndex` and `interaction/` drag resolver)
- `src/react/` holds `GridLayout`, `ResponsiveGridLayout`, internal `GridItem`, hooks (`useContainerWidth`, `useGridLayout`, `useResponsiveLayout`), and `utils.ts`
- `src/extras/` holds optional compactors (`fastVerticalCompactor`, `fastHorizontalCompactor`, `wrapCompactor`) and `GridBackground`
- `src/legacy/` and `WidthProvider` were removed in v3.0.0

### Entry Points

```typescript
// Main React API
import ReactGridLayout, {
  Responsive,
  useContainerWidth,
  verticalCompactor,
  horizontalCompactor
} from "react-grid-layout";

// With composable interfaces
<ReactGridLayout
  width={width}
  layout={layout}
  gridConfig={{ cols: 12, rowHeight: 30 }}
  dragConfig={{ enabled: true, handle: '.handle' }}
  resizeConfig={{ enabled: true, handles: ['se'] }}
  compactor={verticalCompactor}
/>

// Core utilities (framework-agnostic)
import {
  moveElement,
  collides,
  transformStrategy,
  absoluteStrategy,
  createScaledStrategy,
  getCompactor,
  verticalCompactor,
  horizontalCompactor
} from "react-grid-layout/core";
// Note: compact() is not exported. Use compactor.compact() instead.
```

### Core Components

**GridLayout** (`src/react/components/GridLayout.tsx`)

- Main grid layout component (functional, hooks-based)
- Manages layout state, drag/drop, and resize operations
- Handles compaction (vertical, horizontal, or none)
- All grid items must have a unique `key` prop matching `i` in layout

**ResponsiveGridLayout** (`src/react/components/ResponsiveGridLayout.tsx`)

- Wraps GridLayout with responsive breakpoint support
- Manages multiple layouts keyed by breakpoint
- Automatically generates missing breakpoint layouts

**GridItem** (`src/react/components/GridItem.tsx`)

- Individual grid item wrapper
- Integrates with react-draggable and react-resizable
- Handles positioning via CSS transforms (default)

### Core Algorithms

**Compaction** (`src/core/compactors.ts`)

- `verticalCompactor`: Items float up (default)
- `horizontalCompactor`: Items float left
- `noCompactor`: Free positioning
- All implement the `Compactor` interface

**Collision Detection** (`src/core/collision.ts`)

- `collides()`: Check if two items overlap
- `getFirstCollision()`: Find first collision
- `getAllCollisions()`: Find all collisions

**Layout Utilities** (`src/core/layout.ts`)

- `moveElement()`: Move item with collision handling
- `cloneLayout()`: Deep copy layout array
- `validateLayout()`: Validate layout structure

### Key Concepts

**Layout Structure**

```typescript
interface LayoutItem {
  i: string; // Unique identifier
  x: number; // X position in grid units
  y: number; // Y position in grid units
  w: number; // Width in grid units
  h: number; // Height in grid units
  minW?: number; // Min width
  maxW?: number; // Max width
  minH?: number; // Min height
  maxH?: number; // Max height
  static?: boolean; // Cannot be moved/resized
  isDraggable?: boolean;
  isResizable?: boolean;
}

type Layout = LayoutItem[];
```

**Width Handling**

```typescript
const { width, containerRef, mounted } = useContainerWidth();
return (
  <div ref={containerRef}>
    {mounted && <GridLayout width={width} ... />}
  </div>
);
```

## Technology Stack

- **Language**: TypeScript
- **Build**: tsup (ESM + CJS + DTS)
- **Testing**: Jest with @testing-library/react
- **Linting**: oxlint (`.oxlintrc.json`)
- **Formatting**: Prettier

## Examples

Interactive examples are located in `test/examples/`. When adding major features, always create corresponding examples.

### Example Structure

```
test/examples/
├── 00-showcase.jsx      # Main showcase demo
├── 01-basic.jsx         # Basic usage
├── ...
└── 24-custom-constraints.jsx
```

### Adding New Examples

1. **Create the example file**: `test/examples/NN-feature-name.jsx`
   - Hook into test-hook.jsx at the end of the file
   - Use the v2 API with `useContainerWidth` hook (see examples 19+)
   - Export a functional component as default

2. **Register in vars.js**: Add entry to `examples/util/vars.js`:

   ```js
   {
     title: "Feature Name",
     source: "feature-name",  // matches filename without number prefix
     paragraphs: ["Description of the example..."]
   }
   ```

3. **Update README.md**: Add link to the examples list

4. **Generate HTML**: Run `env CONTENT_BASE="/react-grid-layout/examples/" node ./examples/util/generate.js`

### Running Examples

```bash
yarn dev  # Start dev server at http://localhost:4002
```

## Testing Guidelines

- Tests are in `test/spec/`
- Use `@testing-library/react` for component testing
- Run single test: `NODE_ENV=test npx jest --testPathPatterns="pattern"` (note: must use `--testPathPatterns` plural, not `--testPathPattern`)
- **Operation-count baseline (`yarn bench:ops`)**: CI runs `yarn bench:ops` on **Node 20**, and V8's `arrayIterator` count for array spreads (`[...a, ...b]` inside `react-resizable@5`) differs between Node 20 and Node 24 (`+1` per rendered item in Node 20). Always run `yarn bench:ops:update` under Node 20 so `test/bench/baseline.json` matches CI.

## Important Implementation Notes

### Performance

- Memoize the `children` array passed to GridLayout
- GridLayout compares children by reference for optimization
- Without memoization, every parent re-render will re-render the entire grid

### Custom Components as Grid Items

Custom React components used as grid children must:

1. Forward refs to an underlying DOM node
2. Forward these props: `style`, `className`, `onMouseDown`, `onMouseUp`, `onTouchEnd`
3. Include `{children}` to render the resize handle

```typescript
const CustomItem = forwardRef<HTMLDivElement, Props>(
  ({ style, className, onMouseDown, onMouseUp, onTouchEnd, children, ...props }, ref) => (
    <div ref={ref} style={style} className={className}
         onMouseDown={onMouseDown} onMouseUp={onMouseUp} onTouchEnd={onTouchEnd}>
      {children}
    </div>
  )
);
```

### Common Pitfalls

- **Forgetting unique keys**: Each grid item needs a unique `key` matching the `i` in layout
- **Layout/children mismatch**: Number of layout items must match number of children
- **Missing width**: GridLayout requires a `width` prop (use `useContainerWidth` hook)

## Build Output

```
dist/
├── index.js           # CJS main entry
├── index.mjs          # ESM main entry
├── index.d.ts         # TypeScript declarations
├── core.js/mjs/d.ts   # Core-only (no React)
├── react.js/mjs/d.ts  # React components
└── extras.js/mjs/d.ts # Optional compactors & GridBackground
```

## Bug Reporting

Users should reproduce bugs in CodeSandbox: https://codesandbox.io/p/sandbox/5ywf7c

## Custom Skills

### `/fix-issue <number>`

Automated bug fixing workflow. Usage:

```
/fix-issue 2203
```

This skill will:

1. Fetch and analyze the GitHub issue
2. Investigate the codebase to find the root cause
3. Write a failing test that reproduces the bug
4. Implement the fix
5. Verify all tests pass
6. Create a PR and wait for CI
7. Merge when green

The skill enforces test-driven development: the test must fail before the fix is applied.

## RFC & Design Document

**Important**: See `rfcs/0001-v2-typescript-rewrite.md` for the complete design document. This RFC defines:

- Breaking changes (drag threshold, immutable callbacks, data-grid deprecation)
- Composable configuration interfaces (GridConfig, DragConfig, ResizeConfig, DropConfig)
- PositionStrategy interface (transform vs absolute positioning)
- Compactor interface (pluggable compaction algorithms)
- Fast compaction algorithms (rising tide - O(n log n))
- Migration guide from v1 to v2

The v2 implementation follows the RFC with composable interfaces now fully implemented.
