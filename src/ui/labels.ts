import type { ModuleId, ShipPhase, SiteKind, ViewMode } from '../sim';

/** Short visual codes on the 6×4 pad; the full module name stays in titles and labels. */
export const MODULE_SHORT_LABELS: Record<ModuleId, string> = {
  'hab-pod': 'HAB',
  depot: 'DEP',
  'hydro-farm': 'FARM',
  'fuel-still': 'STILL',
  'ore-smelter': 'SMELT',
  'rec-deck': 'REC',
};

export const SITE_KIND_LABELS: Record<SiteKind, string> = {
  'ice-belt': 'Ice belt',
  'ore-shoal': 'Ore shoal',
  'trade-station': 'Trade station',
  derelict: 'Derelict',
};

export const SHIP_PHASE_LABELS: Record<ShipPhase, string> = {
  outbound: 'Outbound',
  working: 'Working',
  returning: 'Returning',
};

export const VIEW_LABELS: Record<ViewMode, string> = {
  station: 'Station view',
  sector: 'Sector view',
};

export const STAGE_HINTS: Record<ViewMode, string> = {
  station: 'Select a module and a pad cell to place it.',
  sector: 'Choose a site, mission, ship, and crew; check the preview before dispatching.',
};
