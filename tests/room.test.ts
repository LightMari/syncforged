import { describe, expect, it } from 'vitest';
import { createSyncProvider } from '../src/sync/provider.ts';
import { generateRoomCode, parseRoomInput } from '../src/ui/room-modal.ts';

describe('Default empty room and room helpers', () => {
  it('starts in an isolated local empty room when no room id is given', async () => {
    const originalWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'http:', hostname: 'localhost' },
    };

    try {
      const controller = createSyncProvider('');
      await controller.whenLocalReady;

      expect(controller.room).toBe('');
      expect(controller.idb).toBeNull();
      expect(controller.wsProvider).toBeNull();
      expect(controller.getStatus()).toBe('local');

      controller.goOffline();
      expect(controller.getStatus()).toBe('offline');
      controller.goOnline();
      expect(controller.getStatus()).toBe('local');

      controller.destroy();
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });

  it('generates valid room codes and parses room slugs or full URLs', () => {
    const code = generateRoomCode();
    expect(code).toMatch(/^[a-z]+-[a-z0-9]+$/);
    expect(parseRoomInput('  My Sprint Board!  ')).toBe('My-Sprint-Board');
    expect(parseRoomInput('https://example.com/?room=team-alpha')).toBe('team-alpha');
    expect(parseRoomInput('   ')).toBe('');
  });
});
