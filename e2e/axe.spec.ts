import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('Accessibility audit (axe)', () => {
  test('startup empty-room popup view', async ({ page }) => {
    await page.goto('/');
    await page.waitForSelector('[data-role="room-modal"]');
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test('active workspace view (?room=axe-baseline)', async ({ page }) => {
    await page.goto('/?room=axe-baseline');
    await page.waitForFunction(() => Boolean(window.__syncforge?.scene));
    // Dismiss display name prompt if shown
    const skipBtn = page.locator('[data-action="skip"]');
    if (await skipBtn.isVisible()) {
      await skipBtn.click();
    }
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
