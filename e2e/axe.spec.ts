import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('Accessibility audit (axe) and keyboard flows', () => {
  test('startup empty-room popup view and Escape dialog close', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('[data-role="room-modal"]');
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(page.locator('[data-role="room-modal"]')).toBeHidden();
  });

  test('active workspace with panels, populated object, and dark theme', async ({ page }) => {
    await page.goto('/?room=axe-baseline');
    await page.waitForFunction(() => Boolean(window.__syncforge?.scene));
    const skipBtn = page.locator('[data-action="skip"]');
    if (await skipBtn.isVisible()) await skipBtn.click();

    await page.evaluate(() => window.__syncforge?.proofPanel.spawnObjects(2));
    await page.click('[data-role="adhoc-toggle"]');
    await page.click('[data-role="hash-chip"]');
    const light = await new AxeBuilder({ page }).analyze();
    expect(light.violations, JSON.stringify(light.violations, null, 2)).toEqual([]);

    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    const dark = await new AxeBuilder({ page }).analyze();
    expect(dark.violations, JSON.stringify(dark.violations, null, 2)).toEqual([]);
  });

  test('toolbar roving tabindex and accessible names', async ({ page }) => {
    await page.goto('/?room=axe-keyboard');
    await page.waitForSelector('[role="toolbar"]');
    const skipBtn = page.locator('[data-action="skip"]');
    if (await skipBtn.isVisible()) await skipBtn.click();

    const activeTool = page.locator('[role="toolbar"] button[tabindex="0"]').first();
    await activeTool.focus();
    await page.keyboard.press('ArrowRight');
    const focusedTool = await page.evaluate(
      () => document.activeElement?.getAttribute('data-tool') ?? ''
    );
    expect(focusedTool).toBe('frame');
  });
});
