import { readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCANNED_ROOTS = ['sim', 'content'] as const;

function collectProductionFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectProductionFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Strip comments so prose about determinism does not trip the guard. */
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

const projectFiles = readdirSync(SRC_ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && (SCANNED_ROOTS as readonly string[]).includes(entry.name))
  .flatMap((entry) => collectProductionFiles(join(SRC_ROOT, entry.name)));

describe('sim/content purity', () => {
  it('scans production files under src/sim and src/content only', () => {
    expect(projectFiles.length).toBeGreaterThanOrEqual(10);
    expect(projectFiles.every((file) => !file.endsWith('.test.ts'))).toBe(true);
    expect(projectFiles.some((file) => file.includes(`${join('src', 'sim')}`))).toBe(true);
    expect(projectFiles.some((file) => file.includes(`${join('src', 'content')}`))).toBe(true);
  });

  it('imports only local modules inside the content/sim boundary', () => {
    const violations: string[] = [];
    for (const file of projectFiles) {
      const source = readFileSync(file, 'utf8');
      const fileDir = dirname(file);
      const fileInContent = fileDir === join(SRC_ROOT, 'content') || isInside(join(SRC_ROOT, 'content'), file);
      const allowedRoots = fileInContent
        ? [join(SRC_ROOT, 'content')]
        : [join(SRC_ROOT, 'sim'), join(SRC_ROOT, 'content')];
      for (const specifier of moduleSpecifiers(source)) {
        if (!specifier.startsWith('.')) {
          violations.push(`${relative(SRC_ROOT, file)} imports external module "${specifier}"`);
          continue;
        }
        const target = resolve(fileDir, specifier);
        if (!allowedRoots.some((root) => isInside(root, target))) {
          violations.push(
            `${relative(SRC_ROOT, file)} imports "${specifier}" outside its allowed layer`,
          );
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('uses no DOM, storage, network, clock, randomness, timers, or Node globals', () => {
    const forbidden: { label: string; pattern: RegExp }[] = [
      { label: 'three', pattern: /\bthree\b/ },
      { label: 'Date', pattern: /\bDate\b/ },
      { label: 'Math.random', pattern: /\bMath\s*\.\s*random\b/ },
      { label: 'performance', pattern: /\bperformance\b/ },
      {
        label: 'timer',
        pattern:
          /\b(?:setTimeout|setInterval|clearTimeout|clearInterval|setImmediate|requestAnimationFrame|cancelAnimationFrame|queueMicrotask)\b/,
      },
      { label: 'window', pattern: /\bwindow\b/ },
      { label: 'document', pattern: /\bdocument\b/ },
      { label: 'storage', pattern: /\b(?:localStorage|sessionStorage|indexedDB|caches)\b/ },
      {
        label: 'network',
        pattern: /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|navigator)\b/,
      },
      { label: 'console', pattern: /\bconsole\b/ },
      {
        label: 'Node global',
        pattern:
          /\b(?:process|Buffer|__dirname|__filename|require\s*\(|module\s*\.\s*exports|exports\s*\.)/,
      },
      { label: 'random API', pattern: /\b(?:crypto|getRandomValues|randomUUID)\b/ },
    ];
    const violations: string[] = [];
    for (const file of projectFiles) {
      const source = stripComments(readFileSync(file, 'utf8'));
      for (const { label, pattern } of forbidden) {
        if (pattern.test(source)) {
          violations.push(`${relative(SRC_ROOT, file)} uses forbidden ${label}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
