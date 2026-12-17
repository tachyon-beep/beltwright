import { expect, type Page } from '@playwright/test';
import { SAVE_STORAGE_KEY } from '../../src/app/storage';

/**
 * The Chromium headless shell on WSL renders WebGL with SwiftShader. Its GL
 * driver emits this performance warning on canvas readback; it is the only
 * console warning the suite filters, and only when it carries the ReadPixels
 * text. Everything else (console errors/warnings, page errors) fails a test.
 */
const KNOWN_SWIFTSHADER_READPIXELS = /GL Driver Message .*GPU stall due to ReadPixels/;

export interface CapturedRequest {
  url: string;
  resourceType: string;
}

export interface PageDiagnostics {
  consoleErrors: string[];
  consoleWarnings: string[];
  pageErrors: string[];
  requests: CapturedRequest[];
}

export function attachDiagnostics(page: Page): PageDiagnostics {
  const diagnostics: PageDiagnostics = {
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    requests: [],
  };
  page.on('console', (message) => {
    if (message.type() === 'error') {
      diagnostics.consoleErrors.push(message.text());
    } else if (
      message.type() === 'warning' &&
      !KNOWN_SWIFTSHADER_READPIXELS.test(message.text())
    ) {
      diagnostics.consoleWarnings.push(message.text());
    }
  });
  page.on('pageerror', (error) => diagnostics.pageErrors.push(error.message));
  page.on('request', (request) => {
    diagnostics.requests.push({
      url: request.url(),
      resourceType: request.resourceType(),
    });
  });
  return diagnostics;
}

export function expectCleanDiagnostics(diagnostics: PageDiagnostics): void {
  expect(diagnostics.pageErrors, 'page errors').toEqual([]);
  expect(diagnostics.consoleErrors, 'console errors').toEqual([]);
  expect(diagnostics.consoleWarnings, 'console warnings').toEqual([]);
}

/** The built app must stay offline: only the preview origin may be requested. */
export function expectLocalOnlyRequests(diagnostics: PageDiagnostics, page: Page): void {
  const origin = new URL(page.url()).origin;
  const external = diagnostics.requests.filter((request) => {
    const url = new URL(request.url);
    return url.protocol !== 'data:' && url.protocol !== 'blob:' && url.origin !== origin;
  });
  expect(external, 'requests outside the preview origin').toEqual([]);
  const dataRequests = diagnostics.requests.filter(
    (request) => request.resourceType === 'fetch' || request.resourceType === 'xhr',
  );
  expect(dataRequests, 'fetch/XHR requests').toEqual([]);
}

export async function focusedTestId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return null;
    return active.dataset.testid ?? null;
  });
}

/** Tab until the expected control is focused; used for keyboard-only flows. */
export async function focusByTab(page: Page, testId: string, limit = 40): Promise<void> {
  for (let step = 0; step < limit; step += 1) {
    if ((await focusedTestId(page)) === testId) return;
    await page.keyboard.press('Tab');
  }
  expect(await focusedTestId(page), `Tab did not reach ${testId}`).toBe(testId);
}

export async function skipOnboarding(page: Page): Promise<void> {
  const overlay = page.getByTestId('onboarding-overlay');
  if (await overlay.isVisible()) {
    await page.getByTestId('onboarding-skip').click();
  }
  await expect(overlay).toBeHidden();
}

export async function writeStoredSave(page: Page, value: unknown): Promise<void> {
  const payload = typeof value === 'string' ? value : JSON.stringify(value);
  await page.evaluate(
    ({ key, raw }) => window.localStorage.setItem(key, raw),
    { key: SAVE_STORAGE_KEY, raw: payload },
  );
}

export async function readStoredSave(page: Page): Promise<unknown> {
  const raw = await page.evaluate((key) => window.localStorage.getItem(key), SAVE_STORAGE_KEY);
  return raw === null ? null : (JSON.parse(raw) as unknown);
}

export async function isInsideInert(page: Page, testId: string): Promise<boolean> {
  return page
    .getByTestId(testId)
    .evaluate((element) => element.closest('[inert]') !== null);
}
