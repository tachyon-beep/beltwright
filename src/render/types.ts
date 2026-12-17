/**
 * Renderer contract authored in package WP-1 and owned by WP-2 after landing.
 * The renderer reads sim state but never mutates it and never imports app/UI
 * code. `sync` draws exactly one frame from a snapshot; no autonomous loop.
 */
import type { Content, GameState, ModuleId, ShipId, SiteId, ViewMode } from '../sim';

export type { ViewMode };

export interface RenderCallbacks {
  onSelectShip(shipId: ShipId): void;
  onSelectSite(siteId: SiteId): void;
  onSelectCell(cell: number): void;
}

export interface RenderSnapshot {
  /** Read-only; the renderer must never mutate it. */
  state: GameState;
  view: ViewMode;
  /** Progress through the current sim day in [0, 1); visual only. */
  dayFraction: number;
  selectedShipId: ShipId | null;
  selectedSiteId: SiteId | null;
  selectedCell: number | null;
  /** Build preview on the station view. */
  ghostModuleId: ModuleId | null;
}

export interface GameRenderer {
  /** Draw one frame; no autonomous rAF or main loop. */
  sync(snapshot: RenderSnapshot): void;
  /** Re-read canvas CSS size and DPR (cap 2). */
  resize(): void;
  /** Remove listeners/observers, dispose GPU resources, leave the canvas element. */
  dispose(): void;
}

export type CreateRenderer = (
  canvas: HTMLCanvasElement,
  content: Content,
  callbacks: RenderCallbacks,
) => GameRenderer;

/** Typed error thrown when WebGL cannot be initialised. */
export class RenderInitError extends Error {
  constructor(message = 'WebGL is not available.') {
    super(message);
    this.name = 'RenderInitError';
  }
}
