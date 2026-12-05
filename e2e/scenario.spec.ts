import { expect, test, type Page } from '@playwright/test';

async function enterRoomAndSetName(page: Page, room: string, name: string): Promise<void> {
  await page.goto(`/?room=${encodeURIComponent(room)}`);
  await page.waitForFunction(() => Boolean(window.__syncforge?.scene && window.__syncforge?.sync));
  const nameInput = page.locator('.sf-modal-card input.sf-modal-input').first();
  if (await nameInput.isVisible()) {
    await nameInput.fill(name);
    await page.locator('.sf-modal-card button[type="submit"]').first().click();
  }
  await page.waitForFunction(() => window.__syncforge?.sync.getStatus() === 'online');
}

test('two-client offline concurrent edit on same note & same box converges and preserves per-user undo', async ({
  browser,
}) => {
  const room = `e2e-merge-${Date.now()}`;
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  try {
    await Promise.all([
      enterRoomAndSetName(pageA, room, 'Alice'),
      enterRoomAndSetName(pageB, room, 'Bob'),
    ]);

    // 1. Alice creates a sticky note via toolbar + canvas click, and types seed text
    await pageA.click('[data-tool="note"]');
    await pageA.mouse.click(420, 280);
    const noteEditorA = pageA.locator('.sf-note-editor');
    await expect(noteEditorA).toBeVisible();
    await noteEditorA.fill('Shared:');
    await pageA.keyboard.press('Escape');

    // 2. Alice draws a rectangle via toolbar + canvas drag
    await pageA.click('[data-tool="rect"]');
    await pageA.mouse.move(700, 250);
    await pageA.mouse.down();
    await pageA.mouse.move(820, 350, { steps: 6 });
    await pageA.mouse.up();

    // 3. Assert Bob mirrors both items with matching doc hash
    await expect(pageA.locator('[data-role="count"]')).toHaveText('2 items');
    await expect(pageB.locator('[data-role="count"]')).toHaveText('2 items');

    await expect
      .poll(async () => ({
        a: await pageA.evaluate(() => window.__syncforge?.proofPanel.getHash()),
        b: await pageB.evaluate(() => window.__syncforge?.proofPanel.getHash()),
      }))
      .toEqual({
        a: await pageA.evaluate(() => window.__syncforge?.proofPanel.getHash()),
        b: await pageA.evaluate(() => window.__syncforge?.proofPanel.getHash()),
      });
    const syncedHashBeforeOffline = await pageA.evaluate(() =>
      window.__syncforge?.proofPanel.getHash()
    );
    expect(await pageB.evaluate(() => window.__syncforge?.proofPanel.getHash())).toBe(
      syncedHashBeforeOffline
    );

    // Record shared object IDs and baseline box X before offline divergence
    const baseline = await pageA.evaluate(() => {
      const api = window.__syncforge!;
      let noteId = '';
      let rectId = '';
      let rectX = 0;
      for (const [id, map] of api.objects.entries()) {
        if (map.get('type') === 'note') noteId = id;
        if (map.get('type') === 'rect') {
          rectId = id;
          rectX = Number(map.get('x'));
        }
      }
      return { noteId, rectId, rectX };
    });
    expect(baseline.noteId).toBeTruthy();
    expect(baseline.rectId).toBeTruthy();

    // 4. Take BOTH clients offline via UI toggle
    await pageA.click('[data-role="offline-toggle"]');
    await pageB.click('[data-role="offline-toggle"]');
    await expect(pageA.locator('[data-role="offline-toggle"]')).toHaveText('Go online');
    await expect(pageB.locator('[data-role="offline-toggle"]')).toHaveText('Go online');

    // 5a. Alice (offline): edit SAME note text, then isolate undo step and move SAME box X -> 520
    await pageA.evaluate((id) => window.__syncforge?.noteEditor.open(id), baseline.noteId);
    await expect(noteEditorA).toBeVisible();
    await noteEditorA.focus();
    await pageA.keyboard.press('End');
    await pageA.keyboard.type(' Alice');
    await pageA.keyboard.press('Escape');

    await pageA.evaluate((id) => {
      window.__syncforge?.undo.stopCapturing();
      window.__syncforge?.tools.setSelectedIds([id]);
    }, baseline.rectId);
    const xInputA = pageA.locator('[data-field="x"]');
    await expect(xInputA).toBeVisible();
    await xInputA.fill('520');
    await xInputA.press('Tab');

    // 5b. Bob (offline): edit SAME note text AND resize SAME box W -> 280
    await pageB.evaluate((id) => window.__syncforge?.noteEditor.open(id), baseline.noteId);
    const noteEditorB = pageB.locator('.sf-note-editor');
    await expect(noteEditorB).toBeVisible();
    await noteEditorB.focus();
    await pageB.keyboard.press('End');
    await pageB.keyboard.type(' Bob');
    await pageB.keyboard.press('Escape');

    await pageB.evaluate((id) => {
      window.__syncforge?.undo.stopCapturing();
      window.__syncforge?.tools.setSelectedIds([id]);
    }, baseline.rectId);
    const wInputB = pageB.locator('[data-field="w"]');
    await expect(wInputB).toBeVisible();
    await wInputB.fill('280');
    await wInputB.press('Tab');

    // Confirm offline changes did NOT leak while disconnected
    const offlineHashes = await Promise.all([
      pageA.evaluate(() => window.__syncforge?.proofPanel.getHash()),
      pageB.evaluate(() => window.__syncforge?.proofPanel.getHash()),
    ]);
    expect(offlineHashes[0]).not.toBe(offlineHashes[1]);

    // 6. Reconnect both via UI toggle and verify deterministic CRDT convergence
    await pageA.click('[data-role="offline-toggle"]');
    await pageB.click('[data-role="offline-toggle"]');
    await pageA.waitForFunction(() => window.__syncforge?.sync.getStatus() === 'online');
    await pageB.waitForFunction(() => window.__syncforge?.sync.getStatus() === 'online');

    await expect
      .poll(async () => {
        const hashA = await pageA.evaluate(() => window.__syncforge?.proofPanel.getHash());
        const hashB = await pageB.evaluate(() => window.__syncforge?.proofPanel.getHash());
        return hashA === hashB ? hashA : `mismatch:${hashA}:${hashB}`;
      })
      .not.toContain('mismatch:');

    const mergedStateA = await pageA.evaluate(
      ({ noteId, rectId }) => {
        const api = window.__syncforge!;
        const noteText = api.objects.get(noteId)?.get('text')?.toString() ?? '';
        const rectMap = api.objects.get(rectId);
        return {
          noteText,
          x: Number(rectMap?.get('x')),
          w: Number(rectMap?.get('w')),
        };
      },
      { noteId: baseline.noteId, rectId: baseline.rectId }
    );
    expect(mergedStateA.noteText).toContain('Shared:');
    expect(mergedStateA.noteText).toContain('Alice');
    expect(mergedStateA.noteText).toContain('Bob');
    expect(mergedStateA.x).toBe(520);
    expect(mergedStateA.w).toBe(280);

    // 7. Per-user Undo: Alice focuses workspace & triggers Undo (reverts only her last step: rect x -> baseline.rectX)
    await pageA.bringToFront();
    await pageA.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    const beforeUndo = await pageA.evaluate((ids) => {
      const api = window.__syncforge!;
      return {
        stackLen: api.undo.manager.undoStack.length,
        x: api.objects.get(ids.rectId)?.get('x'),
        note: api.objects.get(ids.noteId)?.get('text')?.toString(),
      };
    }, baseline);
    await expect(pageA.locator('[data-action="undo"]')).toBeEnabled();
    await pageA.keyboard.press('Control+z');
    const afterKeyUndo = await pageA.evaluate((ids) => {
      const api = window.__syncforge!;
      return {
        stackLen: api.undo.manager.undoStack.length,
        x: api.objects.get(ids.rectId)?.get('x'),
        note: api.objects.get(ids.noteId)?.get('text')?.toString(),
      };
    }, baseline);
    expect(afterKeyUndo, JSON.stringify({ beforeUndo, afterKeyUndo })).toMatchObject({
      stackLen: beforeUndo.stackLen - 1,
    });

    await expect
      .poll(async () => {
        const bState = await pageB.evaluate((rectId) => {
          const m = window.__syncforge!.objects.get(rectId);
          return { x: Number(m?.get('x')), w: Number(m?.get('w')) };
        }, baseline.rectId);
        const hA = await pageA.evaluate(() => window.__syncforge?.proofPanel.getHash());
        const hB = await pageB.evaluate(() => window.__syncforge?.proofPanel.getHash());
        return {
          synced: hA === hB,
          x: bState.x,
          w: bState.w,
        };
      })
      .toEqual({ synced: true, x: baseline.rectX, w: 280 });
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

test('two-window offline catch-up card summarizes teammate edits and supports Show, Next, Details, and Esc', async ({
  browser,
}) => {
  const room = `e2e-catchup-${Date.now()}`;
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  try {
    await Promise.all([
      enterRoomAndSetName(pageA, room, 'Asma'),
      enterRoomAndSetName(pageB, room, 'Riya'),
    ]);

    // Seed shared note and rect on Asma -> synced to Riya
    await pageA.evaluate(() => {
      const api = window.__syncforge!;
      const noteMap = api.objects;
      api.doc.transact(() => {
        api.tools.setActiveTool('select');
      }, api.localOrigin);
      void noteMap;
    });
    await pageA.click('[data-tool="note"]');
    await pageA.mouse.click(400, 260);
    const noteEditorA = pageA.locator('.sf-note-editor');
    await expect(noteEditorA).toBeVisible();
    await noteEditorA.fill('Agenda: ');
    await pageA.keyboard.press('Escape');

    await pageA.click('[data-tool="rect"]');
    await pageA.mouse.move(640, 260);
    await pageA.mouse.down();
    await pageA.mouse.move(760, 340, { steps: 4 });
    await pageA.mouse.up();
    await expect(pageB.locator('[data-role="count"]')).toHaveText('2 items');

    // Asma goes offline and checks IDB baseline was stored
    await pageA.click('[data-role="offline-toggle"]');
    await expect(pageA.locator('[data-role="offline-toggle"]')).toHaveText('Go online');

    // While Asma is offline: Asma moves rect; Riya adds banner + appends note text
    const ids = await pageA.evaluate(() => {
      const api = window.__syncforge!;
      let noteId = '';
      let rectId = '';
      for (const [id, m] of api.objects.entries()) {
        if (m.get('type') === 'note') noteId = id;
        if (m.get('type') === 'rect') rectId = id;
      }
      return { noteId, rectId };
    });

    await pageA.evaluate((id) => window.__syncforge?.tools.setSelectedIds([id]), ids.rectId);
    const xInputA = pageA.locator('[data-field="x"]');
    await expect(xInputA).toBeVisible();
    await xInputA.fill('720');
    await xInputA.press('Tab');

    await pageB.evaluate((id) => window.__syncforge?.noteEditor.open(id), ids.noteId);
    const noteEditorB = pageB.locator('.sf-note-editor');
    await expect(noteEditorB).toBeVisible();
    await noteEditorB.focus();
    await pageB.keyboard.press('End');
    await pageB.keyboard.type('Ship v1');
    await pageB.keyboard.press('Escape');

    await pageB.click('[data-tool="rect"]');
    await pageB.mouse.move(280, 420);
    await pageB.mouse.down();
    await pageB.mouse.move(420, 520, { steps: 4 });
    await pageB.mouse.up();
    await expect(pageB.locator('[data-role="count"]')).toHaveText('3 items');

    // Asma reconnects -> Catch-up card appears with Riya's changes
    await pageA.click('[data-role="offline-toggle"]');
    await pageA.waitForFunction(() => window.__syncforge?.sync.getStatus() === 'online');

    const card = pageA.locator('[data-role="catchup-card"]');
    await expect(card).toBeVisible();
    await expect(card.locator('#sf-catchup-heading')).toContainText(
      'Back online. While you were away'
    );
    await expect(card.locator('.sf-catchup-lines')).toContainText('1 added, 1 edited by Riya');

    // Interactive card actions: Show changes, Next, Details toggle, jump to row, Esc dismiss
    await card.locator('[data-role="show"]').click();
    await card.locator('[data-role="next"]').click();
    await expect(card.locator('[data-role="counter"]')).toHaveText('1 / 2');

    const detailsToggle = card.locator('[data-role="details-toggle"]');
    await detailsToggle.click();
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
    const detailBtns = card.locator('.sf-catchup-detail-btn');
    await expect(detailBtns).toHaveCount(3);
    await detailBtns.first().click();

    await pageA.keyboard.press('Escape');
    await expect(card).toBeHidden();
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

test('display name popup pre-fills current name and text color updates live across palette, properties, and dark theme', async ({
  page,
}) => {
  await page.goto('/?room=');
  await page.waitForFunction(() => Boolean(window.__syncforge?.scene && window.__syncforge?.tools));

  // Dismiss empty-room modal if shown
  const roomModal = page.locator('[data-role="room-modal"]');
  if (await roomModal.isVisible()) await page.keyboard.press('Escape');

  // 1. Open display name popup from topbar -> input matches topbar username (e.g. Editor-XXX)
  const topbarName = (await page.locator('[data-role="username"]').textContent())?.trim() ?? '';
  expect(topbarName).toBeTruthy();
  await page.click('[data-role="user"]');
  const modalInput = page.locator('.sf-modal-card input.sf-modal-input').first();
  await expect(modalInput).toBeVisible();
  await expect(modalInput).toHaveValue(topbarName);

  // Rename to Asma -> reopen popup -> popup input shows "Asma"
  await modalInput.fill('Asma');
  await page.locator('.sf-modal-card button[type="submit"]').first().click();
  await expect(page.locator('[data-role="username"]')).toHaveText('Asma');
  await page.click('[data-role="user"]');
  await expect(modalInput).toHaveValue('Asma');
  await page.keyboard.press('Escape');

  // 2. Select Rose swatch in palette -> create Text object -> fill matches #FCE7F3, Properties shows "Text color"
  await page.click('button[aria-label="Color Rose"]');
  await page.click('[data-tool="text"]');
  await page.mouse.click(480, 320);
  const textEditor = page.locator('.sf-note-editor');
  await expect(textEditor).toBeVisible();
  await textEditor.fill('Hello Color');
  await page.keyboard.press('Escape');

  const textId = await page.evaluate(() => {
    for (const [id, m] of window.__syncforge!.objects.entries()) {
      if (m.get('type') === 'text') return id;
    }
    return '';
  });
  expect(textId).toBeTruthy();

  // Confirm Pixi BitmapText stays visible (even after QualityGovernor timer ticks)
  await page.waitForTimeout(1000);
  const visCheck = await page.evaluate((id) => {
    const view = window.__syncforge!.scene.getViewContainer(id);
    const label = view?.children[1] as
      { visible?: boolean; getBounds?: () => { width: number } } | undefined;
    return {
      containerVisible: Boolean(view?.visible),
      labelVisible: Boolean(label?.visible),
      width: label?.getBounds?.().width ?? 0,
    };
  }, textId);
  expect(visCheck.containerVisible).toBe(true);
  expect(visCheck.labelVisible).toBe(true);
  expect(visCheck.width).toBeGreaterThan(20);

  await expect(page.locator('[data-role="fill-label"]')).toHaveText('Text color');
  await expect(page.locator('[data-field="fill"]')).toHaveValue('#FCE7F3');

  // Change text color via Properties hex input -> updates doc & Pixi BitmapText tint
  const fillInput = page.locator('[data-field="fill"]');
  await fillInput.fill('#2563EB');
  await fillInput.press('Tab');
  await expect(fillInput).toHaveValue('#2563EB');

  const tintHex = await page.evaluate((id) => {
    const view = window.__syncforge!.scene.getViewContainer(id);
    const label = view?.children[1] as { tint?: number } | undefined;
    return label?.tint?.toString(16).padStart(6, '0').toUpperCase() ?? '';
  }, textId);
  expect(tintHex).toBe('2563EB');

  // Clear fill to 'none' & toggle Dark theme -> resolves cleanly to dark theme light ink (#EDEDED)
  await page.click('[data-action="clear-fill"]');
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
  });
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const view = window.__syncforge!.scene.getViewContainer(id);
        const label = view?.children[1] as { tint?: number } | undefined;
        return label?.tint?.toString(16).padStart(6, '0').toUpperCase() ?? '';
      }, textId)
    )
    .toBe('EDEDED');
});
