import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../sim';
import { createRenderer, RenderInitError, type RenderCallbacks } from './index';

const RENDER_ROOT = dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = resolve(RENDER_ROOT, '..');
const ALLOWED_ROOTS = [
  RENDER_ROOT,
  join(SRC_ROOT, 'sim'),
  join(SRC_ROOT, 'content'),
];

function collectProductionFiles(): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(RENDER_ROOT, { withFileTypes: true })) {
    const fullPath = join(RENDER_ROOT, entry.name);
    if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      files.push(fullPath);
    }
  }
  return files.sort();
}

function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Strip comments so prose about the no-rAF rule does not trip the guard. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function moduleSpecifiers(source: string): string[] {
  const stripped = stripComments(source);
  const specifiers: string[] = [];
  for (const match of stripped.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) specifiers.push(match[1]);
  for (const match of stripped.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    specifiers.push(match[1]);
  }
  for (const match of stripped.matchAll(/\bimport\s+['"]([^'"]+)['"]/g)) specifiers.push(match[1]);
  return specifiers;
}

function callbacks(): RenderCallbacks {
  return {
    onSelectShip: () => undefined,
    onSelectSite: () => undefined,
    onSelectCell: () => undefined,
  };
}

describe('renderer init', () => {
  it('throws the typed RenderInitError when WebGL2 is unavailable', () => {
    const canvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    let caught: unknown;
    try {
      createRenderer(canvas, CONTENT, callbacks());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(RenderInitError);
    expect((caught as Error).name).toBe('RenderInitError');
    expect((caught as Error).message).toMatch(/WebGL/);
  });

  it('normalises a throwing getContext into RenderInitError', () => {
    const canvas = {
      getContext: () => {
        throw new Error('WebGL disabled by policy');
      },
    } as unknown as HTMLCanvasElement;
    expect(() => createRenderer(canvas, CONTENT, callbacks())).toThrow(RenderInitError);
  });
});

describe('renderer boundaries', () => {
  const productionFiles = collectProductionFiles();
  const previewFile = join(RENDER_ROOT, 'preview.ts');
  const runtimeFiles = productionFiles.filter((file) => file !== previewFile);

  it('scans renderer production files, including the dev preview', () => {
    expect(productionFiles.length).toBeGreaterThanOrEqual(8);
    expect(productionFiles).toContain(previewFile);
    expect(productionFiles.every((file) => file.endsWith('.ts'))).toBe(true);
    expect(productionFiles.some((file) => file.endsWith('index.ts'))).toBe(true);
  });

  it('imports only three and the sim/content layers', () => {
    const violations: string[] = [];
    for (const file of productionFiles) {
      for (const specifier of moduleSpecifiers(readFileSync(file, 'utf8'))) {
        if (specifier === 'three') continue;
        if (!specifier.startsWith('.')) {
          violations.push(`${relative(SRC_ROOT, file)} imports external module "${specifier}"`);
          continue;
        }
        const target = resolve(dirname(file), specifier);
        if (!ALLOWED_ROOTS.some((root) => isInside(root, target))) {
          violations.push(
            `${relative(SRC_ROOT, file)} imports "${specifier}" outside the renderer boundary`,
          );
        }
        if (specifier.includes('preview')) {
          violations.push(`${relative(SRC_ROOT, file)} imports preview code`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('has no renderer-owned rAF, timers, wall clock, or randomness in runtime files', () => {
    const forbidden: { label: string; pattern: RegExp }[] = [
      {
        label: 'animation timer',
        pattern:
          /\b(?:requestAnimationFrame|cancelAnimationFrame|setTimeout|setInterval|clearTimeout|clearInterval|setImmediate|queueMicrotask|setAnimationLoop)\b/,
      },
      { label: 'wall clock', pattern: /\bDate\b|\bperformance\s*\./ },
      { label: 'randomness', pattern: /\bMath\s*\.\s*random\b/ },
    ];
    const violations: string[] = [];
    for (const file of runtimeFiles) {
      const source = stripComments(readFileSync(file, 'utf8'));
      for (const { label, pattern } of forbidden) {
        if (pattern.test(source)) {
          violations.push(`${relative(SRC_ROOT, file)} uses forbidden ${label}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('ships the dev preview page and script', () => {
    const htmlPath = join(RENDER_ROOT, 'preview.html');
    expect(statSync(htmlPath).isFile()).toBe(true);
    const html = readFileSync(htmlPath, 'utf8');
    expect(html).toContain('bw-preview-station');
    expect(html).toContain('bw-preview-sector');
    expect(html).toContain('src="./preview.ts"');
    const script = readFileSync(previewFile, 'utf8');
    expect(script).toContain('createRenderer');
    expect(script).toContain('requestAnimationFrame');
  });
});
