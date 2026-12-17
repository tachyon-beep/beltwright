import { expect, test } from '@playwright/test';
import {
  attachDiagnostics,
  expectCleanDiagnostics,
  focusedTestId,
  focusByTab,
  skipOnboarding,
} from './helpers';

test.describe('build and dispatch loops', () => {
  test('builds a depot with the mouse and updates resources, caps, pad, log, and canvas', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    await page.goto('/');
    await skipOnboarding(page);

    await expect(page.getByTestId('module-list')).toBeVisible();
    await expect(page.getByTestId('build-depot')).toBeVisible();
    await page.getByTestId('build-depot').click();
    await expect(page.getByTestId('build-depot')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('build-feedback')).toHaveText('Choose a pad cell for Depot.');
    await expect(page.getByTestId('build-submit')).toBeDisabled();

    await page.getByTestId('cell-0').click();
    await expect(page.getByTestId('build-feedback')).toHaveText(
      'Ready: Depot at cell 0 (6 parts).',
    );
    await expect(page.getByTestId('build-submit')).toBeEnabled();
    await page.getByTestId('build-submit').click();

    await expect(page.locator('[data-ref="res-val-parts"]')).toHaveText('8');
    await expect(page.getByTestId('resource-ore')).toHaveAttribute(
      'title',
      /Ore: 10 of 80 storage cap/,
    );
    await expect(page.getByTestId('resource-ore')).toContainText('10/80');
    await expect(page.getByTestId('cell-0')).toHaveAccessibleName(
      /Cell 0, row 1, column 1: Depot/,
    );
    await expect(page.getByTestId('cell-0')).toHaveAttribute('title', 'Depot — built day 1');
    await expect(page.getByTestId('event-log')).toContainText('Depot built at cell 0 (6 parts).');
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    await expect(page.getByTestId('renderer-fallback')).toBeHidden();
    expectCleanDiagnostics(diagnostics);
  });

  test('builds keyboard-only from the B shortcut through the pad to submit', async ({ page }) => {
    const diagnostics = attachDiagnostics(page);
    await page.goto('/');

    await expect(page.getByTestId('onboarding-overlay')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('onboarding-overlay')).toBeHidden();

    await page.keyboard.press('b');
    await expect(page.getByTestId('build-hab-pod')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('build-hab-pod')).toHaveAttribute('aria-pressed', 'true');

    await focusByTab(page, 'cell-0');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('cell-0')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('build-feedback')).toHaveText(
      'Ready: Hab-Pod at cell 0 (4 parts).',
    );

    await focusByTab(page, 'build-submit');
    await expect(page.getByTestId('build-submit')).toBeEnabled();
    await page.keyboard.press('Enter');

    await expect(page.locator('[data-ref="res-val-parts"]')).toHaveText('10');
    await expect(page.getByTestId('cell-0')).toHaveAccessibleName(
      /Cell 0, row 1, column 1: Hab-Pod/,
    );
    await expect(page.getByTestId('event-log')).toContainText('Hab-Pod built at cell 0 (4 parts).');
    expect(await focusedTestId(page)).toBe('cell-1');
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    expectCleanDiagnostics(diagnostics);
  });

  test('dispatches an ice run with explicit crew and returns on day 6 with updated state', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    await page.goto('/');
    await skipOnboarding(page);

    await page.getByTestId('view-sector').click();
    await expect(page.locator('[data-ref="app"]')).toHaveAttribute('data-view', 'sector');
    await expect(page.getByTestId('build-hab-pod')).toBeHidden();
    await expect(page.getByTestId('site-ice-belt')).toBeVisible();

    await page.getByTestId('site-ice-belt').click();
    await expect(page.getByTestId('site-ice-belt')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('mission-ice-run')).toBeVisible();
    await expect(page.getByTestId('mission-ore-haul')).toBeHidden();
    await page.getByTestId('mission-ice-run').click();
    await expect(page.getByTestId('dispatch-reason')).toHaveText('Choose a ship.');

    await page.getByTestId('ship-sparrow').click();
    await expect(page.getByTestId('dispatch-submit')).toBeDisabled();
    await expect(page.getByTestId('dispatch-reason')).toContainText(
      'cannot fill every required role',
    );

    await page.getByTestId('crew-mara-okafor').check();
    await expect(page.getByTestId('dispatch-reason')).toContainText(
      'cannot fill every required role',
    );
    await page.getByTestId('crew-idris-vale').check();
    await expect(page.getByTestId('dispatch-reason')).toHaveText('Ready to launch.');
    await expect(page.getByTestId('dispatch-submit')).toBeEnabled();
    await expect(page.getByTestId('dispatch-preview')).toContainText(
      'Sparrow → Kessler Ice Run at Kessler Ice Belt',
    );
    await expect(page.getByTestId('dispatch-preview')).toContainText('Mara Okafor, Idris Vale');

    await page.getByTestId('dispatch-submit').click();
    await expect(page.getByTestId('event-log')).toContainText(
      'Sparrow dispatched to Kessler Ice Belt on Kessler Ice Run with Mara Okafor, Idris Vale (5 days, 2 fuel).',
    );
    await expect(page.locator('[data-ref="res-val-fuel"]')).toHaveText('22');
    await expect(page.getByTestId('ship-sparrow')).toBeDisabled();
    await expect(page.getByTestId('ship-sparrow')).toContainText('Away');
    await expect(page.getByTestId('crew-mara-okafor')).toBeDisabled();
    await expect(page.locator('[data-ref="crew-status-text-mara-okafor"]')).toHaveText(
      'Aboard Sparrow — Kessler Ice Run',
    );
    expect(await focusedTestId(page)).toBe('ship-bulwark');

    for (let index = 0; index < 5; index += 1) {
      await page.getByTestId('step-day').click();
    }
    await expect(page.getByTestId('day')).toHaveText('6');
    await expect(page.locator('[data-ref="res-val-ice"]')).toHaveText('34');
    await expect(page.getByTestId('resource-ice')).toContainText('34/60');
    await expect(page.getByTestId('event-log')).toContainText(
      'Sparrow returned from Kessler Ice Belt on Kessler Ice Run: gained 10 ice; morale +1.',
    );
    await expect(page.getByTestId('ship-sparrow')).toBeEnabled();
    await expect(page.getByTestId('ship-sparrow')).toContainText('Docked — ready for dispatch.');
    await expect(page.getByTestId('crew-mara-okafor')).toBeEnabled();
    await expect(page.locator('[data-ref="crew-status-text-mara-okafor"]')).toHaveText(
      'At station',
    );
    await expect(page.locator('[data-ref="crew-status-text-idris-vale"]')).toHaveText(
      'At station',
    );
    await expect(page.getByTestId('stage-canvas')).toBeVisible();
    expectCleanDiagnostics(diagnostics);
  });
});
