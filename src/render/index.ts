import type { Content } from '../sim';
import { RenderInitError } from './types';
import type { GameRenderer, RenderCallbacks } from './types';

export * from './types';

/**
 * Throwing stub authored in WP-1. Package WP-2 replaces this implementation
 * with the Three.js renderer; the contract in `./types.ts` is frozen.
 */
export function createRenderer(
  _canvas: HTMLCanvasElement,
  _content: Content,
  _callbacks: RenderCallbacks,
): GameRenderer {
  throw new RenderInitError(
    'The Beltwright renderer is not implemented yet; package WP-2 replaces this stub.',
  );
}
