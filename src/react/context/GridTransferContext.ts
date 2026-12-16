/**
 * Internal React context for `GridTransferProvider`.
 *
 * The context value is a referentially stable imperative coordinator so
 * mousemove frames never broadcast React state through Context (0 re-renders
 * on unrelated grids).
 */

import { createContext } from "react";
import type {
  Breakpoint,
  GridDropTarget,
  GridTransferEvent,
  GridTransferSession,
  Layout,
  LayoutItem
} from "../../core/types.js";

/** Result prepared by a target grid before committing a cross-grid drop. */
export interface PreparedTransferDrop {
  readonly targetGridId: string;
  readonly placedItem: LayoutItem;
  readonly finalTargetLayout: Layout;
  readonly targetBreakpoint?: Breakpoint;
  readonly targetChanged: boolean;
  /** Step 3: arm pending guard, pre-claim prevLayoutRef, update state/cache. */
  commitState(): void;
  /** Step 4: invoke target's optional `onTransferIn` callback. */
  fireTransferIn(fromGridId: string): void;
  /** Step 5: emit target's `onLayoutChange` directly if `targetChanged`. */
  fireLayoutChange(): void;
}

/** Internal handle registered by each participating `GridLayout`. */
export interface RegisteredGridTarget extends GridDropTarget {
  readonly hasItem: (itemId: string) => boolean;
  readonly getBreakpoint: () => Breakpoint | undefined;
  readonly hover: (
    item: LayoutItem,
    clientX: number,
    clientY: number,
    draggedNode: HTMLElement | null,
    event: Event
  ) => void;
  readonly leave: () => void;
  readonly clearSourceOverPeer: () => void;
  readonly prepareDrop: (
    item: LayoutItem,
    clientX: number,
    clientY: number,
    draggedNode: HTMLElement | null,
    event: Event
  ) => PreparedTransferDrop | null;
}

export interface OverlayFrame {
  readonly session: GridTransferSession | null;
  readonly x: number;
  readonly y: number;
}

export interface OverlaySubscriber {
  onSessionChange(session: GridTransferSession | null): void;
  onMove(x: number, y: number): void;
}

export interface GridTransferCoordinator {
  readonly hasOverlay: () => boolean;
  readonly register: (id: string, target: RegisteredGridTarget) => () => void;
  readonly start: (
    sourceGridId: string,
    item: LayoutItem,
    clientX: number,
    clientY: number,
    draggedNode: HTMLElement | null
  ) => void;
  readonly move: (
    sourceGridId: string,
    item: LayoutItem,
    clientX: number,
    clientY: number,
    draggedNode: HTMLElement | null,
    event: Event
  ) => boolean;
  readonly prepareDrop: (
    sourceGridId: string,
    item: LayoutItem,
    clientX: number,
    clientY: number,
    draggedNode: HTMLElement | null,
    event: Event
  ) => PreparedTransferDrop | null;
  readonly fireOnTransfer: (event: GridTransferEvent) => void;
  readonly finish: (sourceGridId: string) => void;
  readonly cancel: (sourceGridId: string) => void;
  readonly subscribeOverlay: (subscriber: OverlaySubscriber) => () => void;
}

export const GridTransferContext =
  createContext<GridTransferCoordinator | null>(null);
