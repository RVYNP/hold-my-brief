import { test, expect, type Locator, type Page } from '@playwright/test';
import { testIcon } from './agent-icon-fixture';
import { mockDesktop } from './desktop-mock';
import { openSettings } from './settings-controls';

// Settings › Agent control › Icons: a row per kind with a live procedural preview (`listening`), symbol & colour overrides, Choose file… and Reset.
const row = (sheet: Locator, name: string) => sheet.getByRole('group', { name, exact: true });
const preview = (sheet: Locator, name: string) => row(sheet, name).locator('.agent-icon');
const chooses = (page: Page, file: string | { error: string }, name = 'recipe.json') => page.evaluate(([picked, label]) => { window.__mockChosenIcon = typeof picked === 'string' ? { name: label, text: picked } : picked; }, [file, name] as const);

async function open(page: Page) {
  await mockDesktop(page);
  await page.setViewportSize({ width: 1080, height: 760 });
  await page.goto('/');
  await expect(page.locator('#library-rail')).toBeVisible();
  return openSettings(page);
}

test('every known kind starts with its built-in procedural Marker Kit recipe, live canvas preview, and disabled Reset', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  const sheet = await open(page);
  await expect(sheet.locator('.agent-icon-row')).toHaveCount(14);
  await expect(sheet.locator('.agent-icon-row .settings-name')).toHaveText([
    'ompBuilt in',
    'Claude CodeBuilt in',
    'CodexBuilt in',
    'CursorBuilt in',
    'Gemini CLIBuilt in',
    'CopilotBuilt in',
    'AmpBuilt in',
    'AiderBuilt in',
    'OpenCodeBuilt in',
    'ClineBuilt in',
    'WindsurfBuilt in',
    'DroidBuilt in',
    'GooseBuilt in',
    'Other agentsBuilt in',
  ]);
  const omp = preview(sheet, 'omp');
  await expect(omp).toHaveAttribute('data-art', 'procedural');
  await expect(omp).toHaveAttribute('data-state', 'listening');
  await expect(omp).toHaveAttribute('data-effects', 'on');
  await expect(omp.locator('canvas')).toBeAttached();
  await expect(omp).toHaveCSS('width', '30px');
  await expect(row(sheet, 'omp').getByRole('button', { name: 'Reset' })).toBeDisabled();
});

test('a chosen Marker Kit recipe JSON applies to the kind and Reset restores built-in', async ({ page }) => {
  const sheet = await open(page);
  await chooses(page, testIcon(), 'omp-custom.json');
  await row(sheet, 'omp').getByRole('button', { name: 'Choose file…' }).click();

  const omp = preview(sheet, 'omp');
  await expect(omp).toHaveAttribute('data-art', 'procedural');
  await expect(omp).toHaveAttribute('data-custom', 'true');
  await expect(row(sheet, 'omp').locator('.agent-icon-source')).toHaveText('Custom recipe');
  await expect(preview(sheet, 'Claude Code')).toHaveAttribute('data-custom', 'false');
  expect(await page.evaluate(() => Object.keys(window.__mockAgentIcons))).toEqual(['omp']);

  await row(sheet, 'omp').getByRole('button', { name: 'Reset' }).click();
  await expect(omp).toHaveAttribute('data-custom', 'false');
  await expect(row(sheet, 'omp').locator('.agent-icon-source')).toHaveText('Built in');
  await expect(row(sheet, 'omp').getByRole('button', { name: 'Reset' })).toBeDisabled();
  expect(await page.evaluate(() => Object.keys(window.__mockAgentIcons))).toEqual([]);
});

test('Agent effects toggle switches previews between effects on and off', async ({ page }) => {
  const sheet = await open(page);
  const effects = sheet.getByRole('switch', { name: 'Agent indicator effects' });
  await expect(effects).toHaveAttribute('aria-checked', 'true');
  await effects.click();
  await expect(effects).toHaveAttribute('aria-checked', 'false');
  await expect(preview(sheet, 'omp')).toHaveAttribute('data-effects', 'off');
  await effects.click();
  await expect(preview(sheet, 'omp')).toHaveAttribute('data-effects', 'on');
});

test('invalid recipe JSON is refused with reasons and nothing is saved', async ({ page }) => {
  const sheet = await open(page);
  const claude = row(sheet, 'Claude Code'), choose = claude.getByRole('button', { name: 'Choose file…' });
  const refusal = sheet.locator('.agent-icon-refusal');

  await chooses(page, testIcon(r => { r.layers = r.layers.filter((l: { type: string }) => l.type !== 'face'); }), 'no-face.json');
  await choose.click();
  await expect(refusal).toContainText('no-face.json: layers: a marker needs a face layer.');

  await chooses(page, '{ not json', 'broken.json');
  await choose.click();
  await expect(refusal).toContainText('broken.json: The file is not valid JSON.');

  await chooses(page, { error: 'The file is 900 KB; an icon recipe may be at most 512 KB.' });
  await choose.click();
  await expect(refusal).toHaveText('The file is 900 KB; an icon recipe may be at most 512 KB.');

  expect(await page.evaluate(() => Object.keys(window.__mockAgentIcons))).toEqual([]);

  await chooses(page, testIcon());
  await choose.click();
  await expect(refusal).toHaveCount(0);
  await expect(preview(sheet, 'Claude Code')).toHaveAttribute('data-custom', 'true');
});

test('recipes assigned earlier load at start, and an extra agent kind gets its own row', async ({ page }) => {
  await mockDesktop(page);
  const stored = testIcon();
  await page.addInitScript(text => { window.__mockAgentIcons.cursor = text; }, stored);
  await page.setViewportSize({ width: 1080, height: 760 });
  await page.goto('/');
  await expect(page.locator('#library-rail')).toBeVisible();
  await page.evaluate(() => window.__mockEmit('control-agents', [{ kind: 'unknown', name: 'Night Shift', firstSeen: 1, lastRequest: 2, listening: false }]));
  const sheet = await openSettings(page);
  await expect(preview(sheet, 'Cursor')).toHaveAttribute('data-custom', 'true');
  await expect(sheet.locator('.agent-icon-row')).toHaveCount(15);
  await expect(preview(sheet, 'Night Shift')).toHaveAttribute('data-art', 'procedural');
});
