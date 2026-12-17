/**
 * Thin frame-clock seam. The app controller owns day speed and accumulation;
 * the browser supplies rAF timestamps. Tests inject a deterministic fake.
 */
export interface FrameClock {
  now(): number;
  requestFrame(callback: (timestamp: number) => void): number;
  cancelFrame(handle: number): void;
}

export function createBrowserClock(): FrameClock {
  return {
    now: () => performance.now(),
    requestFrame: (callback) => window.requestAnimationFrame(callback),
    cancelFrame: (handle) => window.cancelAnimationFrame(handle),
  };
}
