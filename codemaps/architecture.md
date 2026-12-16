# Architecture Codemap

> Generated: 2026-12-16 | Base commit: 9fda329e | Token-lean format for LLM context

## Module Boundaries

```
src/
├── core/          # Pure TS layout algorithms, compaction/ & interaction/ (no React)
├── react/         # React components, hooks, utils.ts (depends on core)
├── extras/        # Optional fast compactors, wrapCompactor, GridBackground (depends on core)
└── index.ts       # Main entry: re-exports react + core
```

## Package Exports (tsup, 5 entry points)

| Import Path                        | Entry               | Contents                              |
| ---------------------------------- | ------------------- | ------------------------------------- |
| `react-grid-layout`                | src/index.ts        | Components + hooks + core types       |
| `react-grid-layout/core`           | src/core/index.ts   | Pure layout algorithms                |
| `react-grid-layout/react`          | src/react/index.ts  | React bindings only                   |
| `react-grid-layout/extras`         | src/extras/index.ts | Fast compactors, wrap, GridBackground |
| `react-grid-layout/css/styles.css` | css/styles.css      | Grid styles                           |

## Build & Tooling

- **Builder**: tsup (ESM + CJS + DTS, splitting + treeshake)
- **Dev server**: webpack-dev-server (port 4002, `RGL_PORT`-configurable)
- **Unit tests**: Jest + @testing-library/react (jsdom)
- **Op-count budgets**: `yarn bench:ops` (`test/bench/baseline.json`, gated on Node 20 in CI)
- **E2E**: Playwright against static harness (`make e2e-build` -> `yarn playwright test`)
- **Lint**: oxlint (`.oxlintrc.json`) + Prettier (`yarn fmt:check`)
- **Package manager**: Yarn 4 (Corepack, `nodeLinker: node-modules`, `.yarnrc.yml` preapproves sibling v5 packages)

## Key Architectural Patterns

- **Composable interfaces**: `GridConfig`, `DragConfig`, `ResizeConfig`, `DropConfig`
- **Pluggable strategies**: `Compactor`, `PositionStrategy`, `LayoutConstraint`
- **Immutable layouts**: `type Layout = readonly LayoutItem[]` with copy-on-write `moveWithoutMutation`
- **Two-layer constraints**: pixel preview (`react-resizable@^5.0.0`) + grid-unit validation (`core`)
- **Hot-path performance (v3)**: direct-DOM `GridItem` drag/resize paint, fixpoint-gated sub-cell cache (`0` React renders on sub-cell repeats), memoized `Map<string, LayoutItem>` O(1) lookup, spatial `LaneIndex` (`>= 32` items), blocker-jumping `wrapOverflow`
- **Edge auto-scroll**: `createEdgeScrollController` rAF loop in `GridItem` (independent horizontal + vertical axes, stops on `touchcancel`)
- **Touch external-drop adapter**: document-level touch listeners on `GridLayout`; reads `Touch` prototype getters explicitly; shares `computeDropPosition` (`dropMath.ts`)

## Dependency Flow

```
extras ──→ core
react  ──→ core
index  ──→ react ──→ core
```

## External Dependencies

- **Runtime**: `react-draggable@^5.0.0`, `react-resizable@^5.0.0` (peer: `react`, `react-dom`; `clsx`, `fast-equals`, `prop-types`, and `src/legacy/` removed in v3.0.0)
- **Dev**: `@playwright/test` (e2e), `jest`, `webpack`, `tsup`, `typescript`, `oxlint`, `fast-equals` (tests only)

## Subsystem Maps

- Core & extras: [backend.md](./backend.md)
- Data types & interfaces: [data.md](./data.md)
- React components & hooks: [frontend.md](./frontend.md)
