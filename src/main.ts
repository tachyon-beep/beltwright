import { CONTENT } from './sim';
import { createBrowserClock } from './app/clock';
import { createAppController, type AppController } from './app/controller';
import { createBrowserStorage } from './app/storage';
import { createRenderer, RenderInitError } from './render';
import type { GameRenderer, RenderCallbacks } from './render/types';
import { focusTestId } from './ui/dom';
import { createAppShell } from './ui/shell';
import { bindApp } from './ui/app';
import './styles/tokens.css';
import './styles/app.css';

const root = document.querySelector<HTMLElement>('#app');

if (root === null) {
  throw new Error('Missing #app mount point');
}

const shell = createAppShell(root, CONTENT);

let controller: AppController | null = null;
let renderer: GameRenderer | null = null;

const callbacks: RenderCallbacks = {
  onSelectShip(shipId) {
    if (controller === null) return;
    controller.setView('sector');
    controller.selectShip(shipId);
    if (!focusTestId(document, `ship-${shipId}`)) {
      const siteId = controller.getSnapshot().ui.selectedSiteId;
      if (siteId === null || !focusTestId(document, `site-${siteId}`)) {
        focusTestId(document, 'view-sector');
      }
    }
  },
  onSelectSite(siteId) {
    if (controller === null) return;
    controller.setView('sector');
    controller.selectSite(siteId);
    focusTestId(document, `site-${siteId}`);
  },
  onSelectCell(cell) {
    if (controller === null) return;
    controller.setView('station');
    controller.selectCell(cell);
    focusTestId(document, `cell-${cell}`);
  },
};

try {
  renderer = createRenderer(shell.canvas, CONTENT, callbacks);
} catch (error) {
  if (!(error instanceof RenderInitError)) throw error;
  shell.canvas.hidden = true;
  shell.stage.classList.add('is-fallback');
  shell.fallback.hidden = false;
  const detail = error.message.trim();
  shell.fallbackDetail.textContent = detail === '' ? '' : `Renderer detail: ${detail}`;
  renderer = null;
}

controller = createAppController({
  content: CONTENT,
  renderer,
  clock: createBrowserClock(),
  storage: createBrowserStorage(),
});
const appController = controller;
const bindings = bindApp(shell, appController, CONTENT);

const teardown = (): void => {
  bindings.destroy();
  appController.dispose();
  renderer?.dispose();
};

window.addEventListener('pagehide', teardown, { once: true });
