/**
 * Decorative HTML labels projected over the canvas. Labels supplement the
 * accessible DOM UI (WP-3 owns every keyboard/status equivalent); the overlay
 * is aria-hidden, pointer-events:none, and uses `bw-render-` prefixes with
 * inline styles so it cannot collide with app styles.
 */

export type LabelKind = 'site' | 'ship' | 'station';

interface LabelEntry {
  element: HTMLDivElement;
  name: HTMLSpanElement;
  status: HTMLSpanElement | null;
  accent: string;
  x: number;
  y: number;
  visible: boolean;
  selected: boolean;
}

export interface LabelOverlay {
  add(key: string, kind: LabelKind, name: string, accent: string, withStatus: boolean): void;
  setStatus(key: string, text: string): void;
  setSelected(key: string, selected: boolean): void;
  place(key: string, x: number, y: number, visible: boolean): void;
  show(visible: boolean): void;
  layout(): void;
  dispose(): void;
}

const LABEL_FONT =
  "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

export function createLabelOverlay(canvas: HTMLCanvasElement): LabelOverlay | null {
  const parent = canvas.parentElement;
  if (parent === null) return null;

  const previousPosition = parent.style.position;
  const computedPosition =
    typeof window.getComputedStyle === 'function'
      ? window.getComputedStyle(parent).position
      : 'relative';
  if (computedPosition === 'static') parent.style.position = 'relative';

  const container = document.createElement('div');
  container.className = 'bw-render-labels';
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText = [
    'position:absolute',
    'left:0',
    'top:0',
    'overflow:hidden',
    'pointer-events:none',
    'z-index:1',
    '--bw-render-label-scale:1',
    `font-family:${LABEL_FONT}`,
  ].join(';');
  parent.appendChild(container);

  const entries = new Map<string, LabelEntry>();

  function applySelected(entry: LabelEntry): void {
    entry.name.style.borderColor = entry.selected ? '#ffffff' : entry.accent;
    entry.name.style.boxShadow = entry.selected
      ? `0 0 0 1px ${entry.accent}, 0 0 14px ${entry.accent}`
      : 'none';
    entry.name.style.color = entry.selected ? '#ffffff' : '#f3f7ff';
  }

  function applyPosition(entry: LabelEntry): void {
    if (!entry.visible) {
      entry.element.style.display = 'none';
      return;
    }
    entry.element.style.display = 'flex';
    entry.element.style.transform = `translate(${entry.x}px, ${entry.y}px) translate(-50%, -100%)`;
  }

  function layout(): void {
    container.style.left = `${canvas.offsetLeft}px`;
    container.style.top = `${canvas.offsetTop}px`;
    container.style.width = `${canvas.clientWidth}px`;
    container.style.height = `${canvas.clientHeight}px`;
    const scale =
      canvas.clientWidth > 0 ? Math.min(1, Math.max(0.78, canvas.clientWidth / 1200)) : 1;
    container.style.setProperty('--bw-render-label-scale', scale.toFixed(3));
  }

  layout();

  return {
    add(key, kind, name, accent, withStatus) {
      const element = document.createElement('div');
      element.className = `bw-render-label bw-render-label--${kind}`;
      element.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        'display:none',
        'flex-direction:column',
        'align-items:center',
        'gap:2px',
        'max-width:240px',
        'text-align:center',
        'white-space:nowrap',
        'user-select:none',
        'will-change:transform',
        'line-height:1.25',
        'letter-spacing:0.02em',
      ].join(';');
      const nameElement = document.createElement('span');
      nameElement.className = 'bw-render-label__name';
      nameElement.textContent = name;
      nameElement.style.cssText = [
        'padding:2px 7px',
        'border-radius:3px',
        'border:1px solid',
        'background:rgba(5,8,15,0.74)',
        'color:#f3f7ff',
        'font-size:calc(12px * var(--bw-render-label-scale))',
        'font-weight:650',
        'text-shadow:0 1px 2px rgba(0,0,0,0.9)',
      ].join(';');
      element.appendChild(nameElement);
      let statusElement: HTMLSpanElement | null = null;
      if (withStatus) {
        statusElement = document.createElement('span');
        statusElement.className = 'bw-render-label__status';
        statusElement.style.cssText = [
          'padding:1px 6px',
          'border-radius:3px',
          'background:rgba(5,8,15,0.64)',
          `color:${accent}`,
          'font-size:calc(11px * var(--bw-render-label-scale))',
          'font-weight:600',
          'letter-spacing:0.04em',
          'text-shadow:0 1px 2px rgba(0,0,0,0.9)',
        ].join(';');
        element.appendChild(statusElement);
      }
      container.appendChild(element);
      const entry: LabelEntry = {
        element,
        name: nameElement,
        status: statusElement,
        accent,
        x: 0,
        y: 0,
        visible: false,
        selected: false,
      };
      entries.set(key, entry);
      applySelected(entry);
    },
    setStatus(key, text) {
      const entry = entries.get(key);
      if (entry?.status) entry.status.textContent = text;
    },
    setSelected(key, selected) {
      const entry = entries.get(key);
      if (!entry || entry.selected === selected) return;
      entry.selected = selected;
      applySelected(entry);
    },
    place(key, x, y, visible) {
      const entry = entries.get(key);
      if (!entry) return;
      entry.x = x;
      entry.y = y;
      entry.visible = visible;
      applyPosition(entry);
    },
    show(visible) {
      container.style.display = visible ? 'block' : 'none';
    },
    layout,
    dispose() {
      container.remove();
      entries.clear();
      if (computedPosition === 'static') parent.style.position = previousPosition;
    },
  };
}
