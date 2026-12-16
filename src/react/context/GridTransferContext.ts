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
  /** Arm pending guard, pre-claim prevLayoutRef, update target state & cache. */
  commitState(): void;
  /** Invoke target's optional `onTransferIn` callback before `onLayoutChange`. */
  fireTransferIn(fromGridId: string): void;
  /** Emit target's `onLayoutChange` directly if the layout changed. */
  fireLayoutChange(): void;
}

/** Internal handle registered by each participating `GridLayout`. */
export interface RegisteredGridTarget extends GridDropTarget {
  readonly hasItem: (itemId: string) => boolean;
  readonly isBusy: () => boolean;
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

export interface OverlaySubscriber {
  onSessionChange(session: GridTransferSession | null): void;
  onMove(x: number, y: number): void;
}

export interface GridTransferCoordinator {
  readonly isSessionOwner: (
    sourceGridId: string,
    gestureId: number | null
  ) => boolean;
  readonly register: (id: string, target: RegisteredGridTarget) => () => void;
  readonly start: (
    sourceGridId: string,
    sourceTarget: RegisteredGridTarget | null,
    item: LayoutItem,
    clientX: number,
    clientY: number,
    draggedNode: HTMLElement | null
  ) => number | null;
  readonly move: (
    sourceGridId: string,
    gestureId: number,
    item: LayoutItem,
    clientX: number,
    clientY: number,
    draggedNode: HTMLElement | null,
    event: Event
  ) => boolean;
  readonly prepareDrop: (
    sourceGridId: string,
    gestureId: number,
    item: LayoutItem,
    clientX: number,
    clientY: number,
    draggedNode: HTMLElement | null,
    event: Event
  ) => PreparedTransferDrop | null;
  readonly fireOnTransfer: (event: GridTransferEvent) => void;
  readonly finish: (sourceGridId: string, gestureId?: number) => void;
  readonly cancel: (sourceGridId: string, gestureId?: number) => void;
  readonly subscribeOverlay: (subscriber: OverlaySubscriber) => () => void;
}

export const GridTransferContext =
  createContext<GridTransferCoordinator | null>(null);

/**
 * Reactive boolean context exposing whether `renderOverlay` is currently
 * provided. Changes only when overlay availability toggles (never per pixel).
 */
export const GridTransferOverlayContext = createContext<boolean>(false);
