import { expect, test } from '@playwright/test';
import type { SaveFileV1 } from '../../src/sim';
import {
  attachDiagnostics,
  expectCleanDiagnostics,
  expectLocalOnlyRequests,
  focusedTestId,
  isInsideInert,
  readStoredSave,
  skipOnboarding,
} from './helpers';

test.describe('fresh boot and onboarding', () => {
  test('boots paused with onboarding, a real canvas, and no diagnostics', async ({ page }) => {
    const diagnostics = attachDiagnostics(page);
    await page.goto('/');

    await expect(page.getByTestId('onboarding-overlay')).toBeVisible();
    await expect(page.getByTestId('onboarding-overlay')).toHaveAttribute('role', 'dialog');
    await expect(page.getByTestId('onboarding-overlay')).toHaveAttribute('aria-modal', 'false');
    await expect(page.locator('[data-ref="onboardingProgress"]')).toHaveText('Step 1 of 4');
    await expect(page.getByTestId('pause-badge')).toHaveText('PAUSED');
    await expect(page.getByTestId('pause-toggle')).toHaveAttribute('aria-label', 'Resume simulation');
    await expect(page.getByTestId('pause-toggle')).toContainText('Resume');
    await expect(page.getByTestId('speed-1')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('day')).toHaveText('1');
    await expect(page.getByTestId('renderer-fallback')).toBeHidden();
    expect(await isInsideInert(page, 'save-button')).toBe(false);

    const canvasState = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="stage-canvas"]');
      if (canvas === null) return null;
      return {
        visible: !canvas.hidden && canvas.getClientRects().length > 0,
        width: canvas.clientWidth,
        height: canvas.clientHeight,
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
        hasWebgl2: canvas.getContext('webgl2') !== null,
      };
    });
    expect(canvasState).not.toBeNull();
    expect(canvasState).toMatchObject({ visible: true, hasWebgl2: true });
    expect(canvasState?.width ?? 0).toBeGreaterThan(100);
    expect(canvasState?.height ?? 0).toBeGreaterThan(100);
    expect(canvasState?.pixelWidth ?? 0).toBeGreaterThan(100);

    expectLocalOnlyRequests(diagnostics, page);
    expectCleanDiagnostics(diagnostics);
  });

  test('steps through every onboarding step and stays finished through save/load', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    await page.goto('/');

    const title = page.locator('[data-ref="onboardingTitle"]');
    const progress = page.locator('[data-ref="onboardingProgress"]');
    await expect(title).toHaveText('Resources & caps');
    await page.getByTestId('onboarding-next').click();
    await expect(progress).toHaveText('Step 2 of 4');
    await expect(title).toHaveText('Build a module');
    await page.getByTestId('onboarding-next').click();
    await expect(progress).toHaveText('Step 3 of 4');
    await expect(title).toHaveText('Dispatch a mission');
    await page.getByTestId('onboarding-next').click();
    await expect(progress).toHaveText('Step 4 of 4');
    await expect(title).toHaveText('Objectives & victory');
    await expect(page.getByTestId('onboarding-next')).toHaveText('Finish tour');
    await page.getByTestId('onboarding-next').click();
    await expect(page.getByTestId('onboarding-overlay')).toBeHidden();
    expect(await focusedTestId(page)).toBe('pause-toggle');

    await page.getByTestId('save-button').click();
    await expect(page.getByTestId('save-status')).toContainText('Saved day 1');
    const first = (await readStoredSave(page)) as SaveFileV1;
    expect(first.ui.onboarding).toEqual({ step: 4, skipped: false });

    await page.reload();
    await expect(page.getByTestId('onboarding-overlay')).toBeVisible();
    await page.getByTestId('load-button').click();
    await expect(page.getByTestId('onboarding-overlay')).toBeHidden();
    await expect(page.getByTestId('save-error')).toBeHidden();
    expectLocalOnlyRequests(diagnostics, page);
    expectCleanDiagnostics(diagnostics);
  });

  test('skips onboarding and stays skipped through save/load', async ({ page }) => {
    const diagnostics = attachDiagnostics(page);
    await page.goto('/');

    await expect(page.getByTestId('onboarding-overlay')).toBeVisible();
    await page.getByTestId('onboarding-skip').click();
    await expect(page.getByTestId('onboarding-overlay')).toBeHidden();
    expect(await focusedTestId(page)).toBe('pause-toggle');

    await page.getByTestId('save-button').click();
    await expect(page.getByTestId('save-status')).toBeVisible();
    const first = (await readStoredSave(page)) as SaveFileV1;
    expect(first.ui.onboarding).toEqual({ step: 0, skipped: true });

    await page.reload();
    await expect(page.getByTestId('onboarding-overlay')).toBeVisible();
    await page.getByTestId('load-button').click();
    await expect(page.getByTestId('onboarding-overlay')).toBeHidden();
    await expect(page.getByTestId('save-error')).toBeHidden();
    expectCleanDiagnostics(diagnostics);
  });

  test('pause/resume, speed controls, and manual step-day move time deterministically', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    await page.goto('/');
    await skipOnboarding(page);

    await expect(page.getByTestId('pause-badge')).toHaveText('PAUSED');
    await page.getByTestId('pause-toggle').click();
    await expect(page.getByTestId('pause-badge')).toHaveText('RUNNING');
    await expect(page.getByTestId('pause-toggle')).toHaveAttribute('aria-label', 'Pause simulation');
    await page.getByTestId('pause-toggle').click();
    await expect(page.getByTestId('pause-badge')).toHaveText('PAUSED');
    await expect(page.getByTestId('pause-toggle')).toHaveAttribute('aria-label', 'Resume simulation');

    await page.getByTestId('speed-2').click();
    await expect(page.getByTestId('speed-2')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('speed-1')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('speed-4').click();
    await expect(page.getByTestId('speed-4')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('1');
    await expect(page.getByTestId('speed-1')).toHaveAttribute('aria-pressed', 'true');

    await expect(page.getByTestId('day')).toHaveText('1');
    await page.getByTestId('step-day').click();
    await expect(page.getByTestId('day')).toHaveText('2');
    await expect(page.getByTestId('pause-badge')).toHaveText('PAUSED');
    await page.getByTestId('step-day').click();
    await expect(page.getByTestId('day')).toHaveText('3');
    await expect(page.getByTestId('pause-badge')).toHaveText('PAUSED');
    await expect(page.getByTestId('sim-alert')).toHaveText('Advanced to day 3.');
    expectCleanDiagnostics(diagnostics);
  });
});
