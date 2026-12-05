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

  test('catch-up card region and details meet WCAG contrast & keyboard dismiss (light & dark)', async ({
    page,
  }) => {
    await page.goto('/?room=axe-catchup');
    await page.waitForFunction(() => Boolean(window.__syncforge?.catchupCard));
    const skipBtn = page.locator('[data-action="skip"]');
    if (await skipBtn.isVisible()) await skipBtn.click();

    await page.evaluate(() => {
      const api = window.__syncforge!;
      api.proofPanel.spawnObjects(3);
      const ids = Array.from(api.objects.keys());
      const firstId = ids[0] ?? '';
      const sig = {
        id: firstId,
        type: 'rect' as const,
        label: 'Hero Box',
        x: 100,
        y: 100,
        w: 140,
        h: 90,
        rotation: 0,
        fill: '#2563EB',
        stroke: '#1E40AF',
        radius: 8,
        opacity: 1,
        parentId: null,
        text: '',
        z: 0,
        lastEditedBy: 'Asma',
      };
      const base = new Map([[firstId, sig]]);
      const moved = new Map([[firstId, { ...sig, x: 260 }]]);
      api.catchupCard.presentCycle({
        source: 'reconnect',
        baseline: base,
        preMerge: base,
        merged: moved,
        offlineAt: Date.now() - 120_000,
        reconnectedAt: Date.now(),
      });
    });

    const card = page.locator('[data-role="catchup-card"]');
    await expect(card).toBeVisible();
    await card.locator('[data-role="details-toggle"]').click();

    const light = await new AxeBuilder({ page }).analyze();
    expect(light.violations, JSON.stringify(light.violations, null, 2)).toEqual([]);

    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    const dark = await new AxeBuilder({ page }).analyze();
    expect(dark.violations, JSON.stringify(dark.violations, null, 2)).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
  });
});
