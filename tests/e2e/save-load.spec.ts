import { expect, test } from '@playwright/test';
import type { SaveFileV1 } from '../../src/sim';
import {
  attachDiagnostics,
  expectCleanDiagnostics,
  isInsideInert,
  readStoredSave,
  skipOnboarding,
  writeStoredSave,
} from './helpers';

test.describe('explicit save and load', () => {
  test('saves, confirms overwrite, reloads, restores state/UI, and pauses', async ({ page }) => {
    const diagnostics = attachDiagnostics(page);
    await page.goto('/');
    await skipOnboarding(page);

    await page.getByTestId('build-hydro-farm').click();
    await page.getByTestId('cell-0').click();
    await page.getByTestId('build-submit').click();
    await page.getByTestId('view-sector').click();
    await page.getByTestId('site-ice-belt').click();
    await page.getByTestId('speed-2').click();
    await page.getByTestId('step-day').click();
    await expect(page.getByTestId('day')).toHaveText('2');

    await page.getByTestId('save-button').click();
    await expect(page.getByTestId('save-confirm-dialog')).toBeHidden();
    await expect(page.getByTestId('save-status')).toContainText('Saved day 2');
    const first = (await readStoredSave(page)) as SaveFileV1;
    expect(first.kind).toBe('beltwright-save');
    expect(first.saveVersion).toBe(1);
    expect(first.state.day).toBe(2);
    expect(first.state.station.grid.cells[0]?.moduleId).toBe('hydro-farm');
    expect(first.ui).toMatchObject({ speed: 2, view: 'sector', selectedSiteId: 'ice-belt' });
    expect(first.ui.onboarding).toEqual({ step: 0, skipped: true });

    await page.getByTestId('step-day').click();
    await expect(page.getByTestId('day')).toHaveText('3');
    await page.getByTestId('save-button').click();
    const dialog = page.getByTestId('save-confirm-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(page.getByTestId('save-confirm')).toBeFocused();
    expect(await isInsideInert(page, 'day')).toBe(true);
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('save-cancel')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('save-confirm')).toBeFocused();

    await page.getByTestId('save-cancel').click();
    await expect(dialog).toBeHidden();
    expect(((await readStoredSave(page)) as SaveFileV1).state.day).toBe(2);

    await page.getByTestId('save-button').click();
    await expect(dialog).toBeVisible();
    await page.getByTestId('save-confirm').click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('save-status')).toContainText('Saved day 3');
    expect(((await readStoredSave(page)) as SaveFileV1).state.day).toBe(3);

    await page.reload();
    await expect(page.getByTestId('onboarding-overlay')).toBeVisible();
    await page.getByTestId('pause-toggle').click();
    await expect(page.getByTestId('pause-badge')).toHaveText('RUNNING');
    await page.getByTestId('load-button').click();
    await expect(page.getByTestId('pause-badge')).toHaveText('PAUSED');
    await expect(page.getByTestId('pause-toggle')).toHaveAttribute('aria-label', 'Resume simulation');
    await expect(page.getByTestId('onboarding-overlay')).toBeHidden();
    await expect(page.getByTestId('save-error')).toBeHidden();
    await expect(page.getByTestId('day')).toHaveText('3');
    await expect(page.getByTestId('resource-parts')).toContainText('9/50');
    await expect(page.locator('[data-ref="app"]')).toHaveAttribute('data-view', 'sector');
    await expect(page.getByTestId('site-ice-belt')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('speed-2')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('cell-0')).toHaveAttribute('aria-label', /Hydro-Farm/);
    await expect(page.getByTestId('event-log')).toContainText('No events yet.');

    await page.getByTestId('step-day').click();
    await expect(page.getByTestId('day')).toHaveText('4');
    await expect(page.getByTestId('event-log')).toContainText('Production');
    await page.getByTestId('load-button').click();
    await expect(page.getByTestId('day')).toHaveText('3');
    await expect(page.getByTestId('event-log')).toContainText('No events yet.');
    await expect(page.getByTestId('pause-badge')).toHaveText('PAUSED');
    expectCleanDiagnostics(diagnostics);
  });

  test('refuses corrupt, malformed, and newer saves while preserving the live game', async ({
    page,
  }) => {
    const diagnostics = attachDiagnostics(page);
    await page.goto('/');
    await skipOnboarding(page);
    await page.getByTestId('build-hydro-farm').click();
    await page.getByTestId('cell-0').click();
    await page.getByTestId('build-submit').click();
    await page.getByTestId('step-day').click();
    await expect(page.getByTestId('day')).toHaveText('2');
    await expect(page.locator('[data-ref="res-val-parts"]')).toHaveText('9');

    const liveState = async (): Promise<{ day: string | null; parts: string | null; cell0: string | null }> => ({
      day: await page.getByTestId('day').textContent(),
      parts: await page.locator('[data-ref="res-val-parts"]').textContent(),
      cell0: await page.getByTestId('cell-0').getAttribute('aria-label'),
    });
    const before = await liveState();

    await writeStoredSave(page, '{ not valid json');
    await page.getByTestId('load-button').click();
    await expect(page.getByTestId('save-error')).toBeVisible();
    await expect(page.getByTestId('save-error')).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('save-error')).toContainText('not valid JSON');
    expect(await liveState()).toEqual(before);

    await writeStoredSave(page, JSON.stringify({ kind: 'not-beltwright', saveVersion: 1 }));
    await page.getByTestId('load-button').click();
    await expect(page.getByTestId('save-error')).toContainText('Not a Beltwright save');
    expect(await liveState()).toEqual(before);

    await writeStoredSave(page, JSON.stringify({ kind: 'beltwright-save', saveVersion: 2 }));
    await page.getByTestId('load-button').click();
    await expect(page.getByTestId('save-error')).toContainText(
      'newer than the supported version 1',
    );
    expect(await liveState()).toEqual(before);

    await page.getByTestId('step-day').click();
    await expect(page.getByTestId('day')).toHaveText('3');
    await expect(page.locator('[data-ref="res-val-parts"]')).toHaveText('9');
    await expect(page.getByTestId('cell-0')).toHaveAccessibleName(/Hydro-Farm/);
    expectCleanDiagnostics(diagnostics);
  });
});
