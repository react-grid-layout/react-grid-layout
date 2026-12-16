/**
 * `GridTransferProvider` coordinates drag-and-drop item transfers across
 * multiple `GridLayout` / `ResponsiveGridLayout` instances.
 *
 * The coordinator lives in a stable ref (Context value never changes across
 * pointer moves), so unrelated grids experience zero re-renders during drag.
 * When `renderOverlay` is supplied, a dedicated internal child portals the
 * overlay into `document.body` and updates its `transform` imperatively.
 */

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type {
  GridTransferEvent,
  GridTransferSession,
  LayoutItem,
  PickTargetFn
} from "../../core/types.js";
import { devWarn } from "../../core/dev.js";
import { getDragGrabInfo } from "../components/GridItem.js";
import {
  GridTransferContext,
  type GridTransferCoordinator,
  type OverlaySubscriber,
  type PreparedTransferDrop,
  type RegisteredGridTarget
} from "./GridTransferContext.js";
import { pickTarget as defaultPickTarget } from "./pickTarget.js";

export interface GridTransferProviderProps {
  children: React.ReactNode;
  /**
   * Primary atomic callback fired once per committed transfer, before either
   * grid's `onLayoutChange`. Update both grids' items/layouts in one state
   * update here to avoid split-brain updates.
   */
  onTransfer?: (event: GridTransferEvent) => void;
  /** Optional custom hit-testing override (defaults to `pickTarget`). */
  pickTarget?: PickTargetFn;
  /**
   * Optional portal drag overlay rendered into `document.body`
   * (`position: fixed; pointer-events: none`) on drag start and moved
   * imperatively via DOM transform (zero React re-renders per pixel).
   */
  renderOverlay?: (session: GridTransferSession) => React.ReactNode;
}

interface ActiveTransfer {
  sourceGridId: string;
  item: LayoutItem;
  overGridId: string | null;
  width: number;
  height: number;
  grabOffsetX: number;
  grabOffsetY: number;
}

interface TransferOverlayPortalProps {
  coordinator: GridTransferCoordinator;
  renderOverlay: (session: GridTransferSession) => React.ReactNode;
}

function TransferOverlayPortal({
  coordinator,
  renderOverlay
}: TransferOverlayPortalProps): React.ReactPortal | null {
  const [session, setSession] = useState<GridTransferSession | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    const subscriber: OverlaySubscriber = {
      onSessionChange(next) {
        setSession(next);
      },
      onMove(x, y) {
        posRef.current = { x, y };
        const el = wrapperRef.current;
        if (el) {
          el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        }
      }
    };
    return coordinator.subscribeOverlay(subscriber);
  }, [coordinator]);

  if (!session) {
    return null;
  }

  return createPortal(
    <div
      ref={wrapperRef}
      className="react-grid-transfer-overlay"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: session.width > 0 ? `${session.width}px` : undefined,
        height: session.height > 0 ? `${session.height}px` : undefined,
        transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`,
        pointerEvents: "none",
        zIndex: 9999,
        willChange: "transform"
      }}
    >
      {renderOverlay(session)}
    </div>,
    document.body
  );
}

export function GridTransferProvider({
  children,
  onTransfer,
  pickTarget = defaultPickTarget,
  renderOverlay
}: GridTransferProviderProps): React.ReactElement {
  const warnScope = useRef({}).current;
  const propsRef = useRef({ onTransfer, pickTarget, renderOverlay });
  propsRef.current = { onTransfer, pickTarget, renderOverlay };

  const coordinatorRef = useRef<GridTransferCoordinator | null>(null);
  if (!coordinatorRef.current) {
    const targets = new Map<string, RegisteredGridTarget>();
    const overlaySubscribers = new Set<OverlaySubscriber>();
    let active: ActiveTransfer | null = null;

    const toSession = (a: ActiveTransfer): GridTransferSession => ({
      item: a.item,
      sourceGridId: a.sourceGridId,
      overGridId: a.overGridId,
      width: a.width,
      height: a.height
    });

    const emitOverlaySession = (session: GridTransferSession | null) => {
      for (const sub of overlaySubscribers) sub.onSessionChange(session);
    };

    const emitOverlayMove = (x: number, y: number) => {
      for (const sub of overlaySubscribers) sub.onMove(x, y);
    };

    const pickValidPeer = (
      sourceGridId: string,
      item: LayoutItem,
      clientX: number,
      clientY: number,
      draggedNode: HTMLElement | null
    ): RegisteredGridTarget | null => {
      if (targets.size <= 1) return null;
      const allTargets = Array.from(targets.values());
      const picked = propsRef.current.pickTarget(allTargets, clientX, clientY, {
        draggedNode
      });
      if (!picked || picked.id === sourceGridId) return null;
      const registered = targets.get(picked.id);
      if (!registered) return null;
      // Reject duplicate item ids and explicit canAccept rejections without
      // dropping through to an occluded grid underneath.
      if (registered.hasItem(item.i)) return null;
      if (registered.canAccept?.(item, sourceGridId) === false) return null;
      return registered;
    };

    const endSession = () => {
      if (!active) return;
      active = null;
      emitOverlaySession(null);
    };

    coordinatorRef.current = {
      hasOverlay: () => Boolean(propsRef.current.renderOverlay),

      register(id, target) {
        if (targets.has(id)) {
          devWarn(
            warnScope,
            "RGL_W020",
            `GridTransferProvider: duplicate gridId ${JSON.stringify(id)}. ` +
              "Each grid inside a GridTransferProvider must have a unique gridId; " +
              "keeping the first registered grid."
          );
          return () => {};
        }
        targets.set(id, target);
        return () => {
          if (targets.get(id) !== target) return;
          targets.delete(id);
          if (!active) return;
          if (active.sourceGridId === id) {
            const hovered = active.overGridId
              ? targets.get(active.overGridId)
              : null;
            hovered?.leave();
            endSession();
          } else if (active.overGridId === id) {
            active.overGridId = null;
            targets.get(active.sourceGridId)?.clearSourceOverPeer();
            emitOverlaySession(toSession(active));
          }
        };
      },

      start(sourceGridId, item, clientX, clientY, draggedNode) {
        // First active transfer owns the coordinator until it finishes/cancels.
        if (active && active.sourceGridId !== sourceGridId) return;
        const grab = draggedNode ? getDragGrabInfo(draggedNode) : undefined;
        const rect = grab ? undefined : draggedNode?.getBoundingClientRect();
        const width = grab?.width ?? rect?.width ?? 0;
        const height = grab?.height ?? rect?.height ?? 0;
        const grabOffsetX =
          grab !== undefined
            ? grab.offsetX
            : rect && width > 0
              ? clientX - rect.left
              : width / 2;
        const grabOffsetY =
          grab !== undefined
            ? grab.offsetY
            : rect && height > 0
              ? clientY - rect.top
              : height / 2;

        active = {
          sourceGridId,
          item,
          overGridId: null,
          width,
          height,
          grabOffsetX,
          grabOffsetY
        };
        if (propsRef.current.renderOverlay) {
          emitOverlayMove(clientX - grabOffsetX, clientY - grabOffsetY);
          emitOverlaySession(toSession(active));
        }
      },

      move(sourceGridId, item, clientX, clientY, draggedNode, event) {
        if (active && active.sourceGridId !== sourceGridId) return false;
        if (!active) {
          this.start(sourceGridId, item, clientX, clientY, draggedNode);
        }
        const current = active!;
        current.item = item;

        if (propsRef.current.renderOverlay) {
          emitOverlayMove(
            clientX - current.grabOffsetX,
            clientY - current.grabOffsetY
          );
        }

        const peer = pickValidPeer(
          sourceGridId,
          item,
          clientX,
          clientY,
          draggedNode
        );
        const nextOverId = peer ? peer.id : null;

        if (current.overGridId !== nextOverId) {
          if (current.overGridId) {
            targets.get(current.overGridId)?.leave();
          }
          current.overGridId = nextOverId;
          if (propsRef.current.renderOverlay) {
            emitOverlaySession(toSession(current));
          }
        }

        if (peer) {
          peer.hover(item, clientX, clientY, draggedNode, event);
          return true;
        }
        return false;
      },

      prepareDrop(
        sourceGridId,
        item,
        clientX,
        clientY,
        draggedNode,
        event
      ): PreparedTransferDrop | null {
        if (active && active.sourceGridId !== sourceGridId) return null;
        const peer = pickValidPeer(
          sourceGridId,
          item,
          clientX,
          clientY,
          draggedNode
        );
        if (!peer) {
          if (active?.sourceGridId === sourceGridId && active.overGridId) {
            targets.get(active.overGridId)?.leave();
          }
          return null;
        }
        if (
          active?.sourceGridId === sourceGridId &&
          active.overGridId &&
          active.overGridId !== peer.id
        ) {
          targets.get(active.overGridId)?.leave();
        }
        const prepared = peer.prepareDrop(
          item,
          clientX,
          clientY,
          draggedNode,
          event
        );
        if (!prepared) {
          peer.leave();
          return null;
        }
        return prepared;
      },

      fireOnTransfer(event) {
        propsRef.current.onTransfer?.(event);
      },

      finish(sourceGridId) {
        if (active?.sourceGridId === sourceGridId) {
          endSession();
        }
      },

      cancel(sourceGridId) {
        if (!active || active.sourceGridId !== sourceGridId) return;
        const hovered = active.overGridId
          ? targets.get(active.overGridId)
          : null;
        hovered?.leave();
        endSession();
      },

      subscribeOverlay(subscriber) {
        overlaySubscribers.add(subscriber);
        if (active && propsRef.current.renderOverlay) {
          subscriber.onSessionChange(toSession(active));
        }
        return () => {
          overlaySubscribers.delete(subscriber);
        };
      }
    };
  }

  return (
    <GridTransferContext.Provider value={coordinatorRef.current}>
      {children}
      {renderOverlay && (
        <TransferOverlayPortal
          coordinator={coordinatorRef.current}
          renderOverlay={renderOverlay}
        />
      )}
    </GridTransferContext.Provider>
  );
}
