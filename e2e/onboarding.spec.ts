import { expect, test } from '@playwright/test';
import { mockDesktop } from './desktop-mock';
import { openSettings, runFromPalette } from './settings-controls';

test('fresh launch welcome leads through the 3-step onboarding flow and opens a live sample brief', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 700 });
  await page.goto('/');

  // Entry A: quiet welcome splash with 3 summary rows and two actions.
  await expect(page.getByRole('heading', { name: 'Hand it over.' })).toBeVisible();
  await expect(page.locator('.welcome-row')).toHaveCount(3);
  await expect(page.locator('#empty-open')).toContainText('Set up Hold My Brief');
  await expect(page.locator('#empty-skip-open')).toHaveText('Open a file right away');

  // Step 1: Library
  await page.locator('#empty-open').click();
  const guide = page.locator('#onboarding');
  await expect(guide).toBeVisible();
  await expect(guide.getByRole('heading', { name: 'Your library' })).toBeVisible();
  await expect(guide.locator('.onboarding-tab')).toHaveText(['Library', 'Agents', 'Look']);
  await expect(guide.locator('.onboarding-counter')).toHaveText('1 / 3');
  const intakeSwitch = guide.getByRole('switch', { name: 'Review new arrivals in Intake' });
  await expect(intakeSwitch).toHaveAttribute('aria-checked', 'true');
  await intakeSwitch.click();
  await expect(intakeSwitch).toHaveAttribute('aria-checked', 'false');

  // Step 2: Local agents (no Built-in Assistant step)
  await guide.getByRole('button', { name: 'Continue →' }).click();
  await expect(guide.getByRole('heading', { name: 'Local agents' })).toBeVisible();
  await expect(guide.locator('.onboarding-counter')).toHaveText('2 / 3');
  const spotlight = guide.getByRole('radiogroup', { name: 'ARRIVAL' }).getByRole('radio', { name: 'Spotlight' });
  await spotlight.click();
  await expect(spotlight).toHaveAttribute('aria-checked', 'true');
  const askFirst = guide.getByRole('radiogroup', { name: 'YOUR PLACE' }).getByRole('radio', { name: 'Ask first' });
  await askFirst.click();
  await expect(askFirst).toHaveAttribute('aria-checked', 'true');

  // Step 3: Look & window posture
  await guide.getByRole('button', { name: 'Continue →' }).click();
  await expect(guide.getByRole('heading', { name: 'Look & window posture' })).toBeVisible();
  await expect(guide.locator('.onboarding-counter')).toHaveText('3 / 3');

  // Clicking a glow theme disables MODE choices and saves the palette.
  await guide.getByRole('radio', { name: 'Aurora' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'aurora');
  await expect(guide.getByRole('radiogroup', { name: 'MODE' }).getByRole('radio', { name: 'System' })).toBeDisabled();

  // Choosing a regular theme re-enables MODE.
  await guide.getByRole('radio', { name: 'Birch' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'birch');
  await expect(guide.getByRole('radiogroup', { name: 'MODE' }).getByRole('radio', { name: 'System' })).toBeEnabled();

  // Try a sample brief finishes onboarding and renders the ephemeral Welcome brief with diagram + metrics.
  await guide.getByRole('button', { name: 'Try a sample brief' }).click();
  await expect(guide).toBeHidden();
  await expect(page.locator('#filename')).toHaveText('Welcome brief');
  await expect(page.locator('.reader-host')).toContainText('Welcome to Hold My Brief');
  await expect(page.locator('.reader-host svg')).toBeVisible();
});

test('desktop onboarding installs hmb CLI, links agent skills, toggles posture, and persists completion', async ({ page }) => {
  await mockDesktop(page, { control: { enabled: true, running: true }, cliInstalled: false });
  await page.setViewportSize({ width: 960, height: 700 });
  await page.goto('/');

  await page.locator('#empty-open').click();
  const guide = page.locator('#onboarding');
  await guide.locator('.onboarding-tab[data-step="agents"]').click();

  await expect(guide.getByRole('button', { name: 'Install hmb to PATH' })).toBeVisible();
  await guide.getByRole('button', { name: 'Install hmb to PATH' }).click();
  await expect(guide).toContainText('On PATH · Private socket ready');

  const installButtons = guide.getByRole('button', { name: 'Install skill' });
  await expect(installButtons).toHaveCount(2);
  await installButtons.first().click();
  await expect(guide).toContainText('✓ Skill linked');

  await guide.locator('.onboarding-tab[data-step="look"]').click();
  const pin = guide.getByRole('switch', { name: 'Keep on top' });
  await expect(pin).toHaveAttribute('aria-checked', 'false');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => window.__mockWindow.pinned)).toBe(true);

  await guide.getByRole('radio', { name: 'Reading 760 × 900' }).click();
  await expect.poll(() => page.evaluate(() => window.__mockWindow.width)).toBe(760);

  await guide.getByRole('button', { name: 'Open Home →' }).click();
  await expect(guide).toBeHidden();
  expect(await page.evaluate(() => window.__mockOnboarding.completed)).toBe(true);
});

test('Entry B: launching directly with a file shows the quiet non-blocking setup notice and remembers dismissal', async ({ page }) => {
  await mockDesktop(page, {
    control: { enabled: true, running: true },
    pendingOpen: ['/tmp/spec.md'],
  });
  await page.addInitScript(() => {
    window.__mockFiles['/tmp/spec.md'] = { name: 'spec.md', format: 'md', text: '# Architecture Spec\n\nBody text.' };
  });
  await page.setViewportSize({ width: 960, height: 700 });
  await page.goto('/');

  // Document opens immediately with no modal wall, and the quiet notice appears under the toolbar.
  await expect(page.locator('#onboarding')).toBeHidden();
  await expect(page.locator('.reader-host')).toContainText('Architecture Spec');
  const notice = page.locator('#setup-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('New here? Connect folders & local agents.');

  // Dismissing the notice hides it and persists across reload.
  await notice.getByRole('button', { name: 'Dismiss setup notice' }).click();
  await expect(notice).toBeHidden();
  await page.reload();
  await expect(page.locator('.reader-host')).toContainText('Architecture Spec');
  await expect(notice).toBeHidden();
});

test('Entry B: clicking Set up in the setup notice opens onboarding over the document and Escape returns cleanly', async ({ page }) => {
  await mockDesktop(page, {
    control: { enabled: true, running: true },
    pendingOpen: ['/tmp/spec.md'],
  });
  await page.addInitScript(() => {
    window.__mockFiles['/tmp/spec.md'] = { name: 'spec.md', format: 'md', text: '# Architecture Spec\n\nBody text.' };
  });
  await page.setViewportSize({ width: 960, height: 700 });
  await page.goto('/');

  const notice = page.locator('#setup-notice');
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Set up' }).click();
  await expect(page.locator('#onboarding')).toBeVisible();
  await expect(notice).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#onboarding')).toBeHidden();
  await expect(page.locator('.reader-host')).toContainText('Architecture Spec');
});

test('re-entry via Settings › More and Command Palette, and zero horizontal overflow at 420 × 620', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 620 });
  await page.goto('/');

  // Open via Settings › More
  const sheet = await openSettings(page);
  await sheet.getByRole('button', { name: 'Setup guide…' }).click();
  const guide = page.locator('#onboarding');
  await expect(guide).toBeVisible();

  // Verify every step fits inside 420 × 620 without horizontal overflow.
  for (const step of ['library', 'agents', 'look'] as const) {
    await guide.locator(`.onboarding-tab[data-step="${step}"]`).click();
    const overflow = await guide.evaluate(el => el.scrollWidth > el.clientWidth);
    expect(overflow, `step ${step} fits without horizontal overflow`).toBe(false);
  }

  // Close with Skip setup, then re-open via Command Palette (Ctrl+K).
  await guide.getByRole('button', { name: 'Skip setup' }).click();
  await expect(guide).toBeHidden();

  await runFromPalette(page, 'Setup guide');
  await expect(guide).toBeVisible();
});
