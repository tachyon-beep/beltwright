import { expect, test } from '@playwright/test';
import {
  attachDiagnostics,
  expectCleanDiagnostics,
  focusedTestId,
  isInsideInert,
  skipOnboarding,
  writeStoredSave,
} from './helpers';
import { nearVictorySave } from './fixtures';

test('loads a near-victory fixture, completes the run, and handles the victory overlay', async ({
  page,
}) => {
  const diagnostics = attachDiagnostics(page);
  await page.goto('/');
  await writeStoredSave(page, nearVictorySave());
  await page.getByTestId('load-button').click();
  await expect(page.getByTestId('onboarding-overlay')).toBeHidden();
  await expect(page.getByTestId('save-error')).toBeHidden();
  await expect(page.getByTestId('day')).toHaveText('30');
  await expect(page.getByTestId('pause-badge')).toHaveText('PAUSED');
  await expect(page.locator('[data-ref="objectivesProgress"]')).toHaveText('3 / 4 complete');
  await expect(page.getByTestId('objective-obj-foundry')).toContainText('Open');
  await expect(page.getByTestId('victory-overlay')).toBeHidden();

  await page.getByTestId('step-day').click();
  const victory = page.getByTestId('victory-overlay');
  await expect(victory).toBeVisible();
  await expect(victory).toHaveAttribute('role', 'dialog');
  await expect(victory).toHaveAttribute('aria-modal', 'true');
  await expect(page.locator('#victory-title')).toHaveText('Kestrel Station secured');
  await expect(victory).toContainText('4 of 4 objectives complete');
  await expect(page.getByTestId('day')).toHaveText('31');
  await expect(page.getByTestId('pause-badge')).toHaveText('VICTORY');
  await expect(page.getByTestId('victory-dismiss')).toBeFocused();
  await expect(page.getByTestId('event-log')).toContainText('Objective complete: Foundry.');
  await expect(page.getByTestId('event-log')).toContainText(
    'Victory — every objective is complete.',
  );
  await expect(page.locator('[data-ref="objectivesProgress"]')).toHaveText('4 / 4 complete');
  expect(await isInsideInert(page, 'save-button')).toBe(true);
  await page.keyboard.press('Tab');
  expect(await focusedTestId(page)).toBe('victory-dismiss');
  await page.keyboard.press('Shift+Tab');
  expect(await focusedTestId(page)).toBe('victory-dismiss');

  await page.keyboard.press('Escape');
  await expect(victory).toBeHidden();
  expect(await focusedTestId(page)).toBe('victory-reopen');
  expect(await isInsideInert(page, 'save-button')).toBe(false);

  await expect(page.getByTestId('pause-toggle')).toBeDisabled();
  await expect(page.getByTestId('pause-toggle')).toContainText('Run complete');
  await expect(page.getByTestId('pause-toggle')).toHaveAttribute(
    'aria-label',
    'Run complete — station secured',
  );
  await expect(page.getByTestId('pause-toggle')).toHaveAttribute('title', /Run complete/);
  await expect(page.getByTestId('speed-2')).toBeDisabled();
  await expect(page.getByTestId('speed-2')).toHaveAttribute('title', /Run complete/);
  await expect(page.getByTestId('step-day')).toBeDisabled();
  await expect(page.getByTestId('step-day')).toHaveAttribute('title', /Run complete/);
  await expect(page.getByTestId('build-hab-pod')).toBeDisabled();
  await expect(page.getByTestId('build-hab-pod')).toHaveAttribute('title', 'The run is complete.');
  await expect(page.getByTestId('build-feedback')).toHaveText('The run is complete.');
  await expect(page.locator('body')).not.toContainText(/game (is )?over/i);

  await page.keyboard.press('Enter');
  await expect(victory).toBeVisible();
  await expect(page.getByTestId('victory-dismiss')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(victory).toBeHidden();
  expect(await focusedTestId(page)).toBe('victory-reopen');

  await page.getByTestId('view-sector').click();
  await expect(page.locator('[data-ref="app"]')).toHaveAttribute('data-view', 'sector');
  await expect(page.getByTestId('dispatch-reason')).toHaveText('The run is complete.');
  await page.getByTestId('view-station').click();
  await expect(page.locator('[data-ref="app"]')).toHaveAttribute('data-view', 'station');

  await page.getByTestId('victory-reopen').click();
  await expect(victory).toBeVisible();
  await expect(page.getByTestId('victory-dismiss')).toBeFocused();
  await page.getByTestId('victory-dismiss').click();
  await expect(victory).toBeHidden();
  expect(await focusedTestId(page)).toBe('victory-reopen');
  expectCleanDiagnostics(diagnostics);
});

test('help is a modal dialog, traps focus, and closes with Esc; view and shortcut keys work', async ({
  page,
}) => {
  const diagnostics = attachDiagnostics(page);
  await page.goto('/');
  await skipOnboarding(page);

  await page.keyboard.press('h');
  const help = page.getByTestId('help-overlay');
  await expect(help).toBeVisible();
  await expect(help).toHaveAttribute('role', 'dialog');
  await expect(help).toHaveAttribute('aria-modal', 'true');
  await expect(page.getByTestId('help-close')).toBeFocused();
  expect(await isInsideInert(page, 'save-button')).toBe(true);
  await page.keyboard.press('Tab');
  expect(await focusedTestId(page)).toBe('help-close');
  await page.keyboard.press('Shift+Tab');
  expect(await focusedTestId(page)).toBe('help-close');
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await expect(page.getByTestId('help-button')).toBeFocused();
  expect(await isInsideInert(page, 'save-button')).toBe(false);

  await page.getByTestId('view-sector').click();
  await expect(page.locator('[data-ref="app"]')).toHaveAttribute('data-view', 'sector');
  await expect(page.getByTestId('site-ice-belt')).toBeVisible();
  await expect(page.getByTestId('build-hab-pod')).toBeHidden();
  await page.getByTestId('view-station').click();
  await expect(page.locator('[data-ref="app"]')).toHaveAttribute('data-view', 'station');
  await expect(page.getByTestId('build-hab-pod')).toBeVisible();

  await page.getByTestId('view-sector').click();
  await page.keyboard.press('b');
  await expect(page.locator('[data-ref="app"]')).toHaveAttribute('data-view', 'station');
  await expect(page.getByTestId('build-hab-pod')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('build-hab-pod')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('build-hab-pod')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('build-hab-pod')).toBeFocused();
  expectCleanDiagnostics(diagnostics);
});
