import type { CanvasApp } from '../render/app.ts';
import type { SceneController } from '../render/scene.ts';
import type { PerfMetrics } from './perf-monitor.ts';

export type QualityTier = 'Normal' | 'Balanced' | 'Turbo';

export interface QualityGovernor {
  evaluate(metrics: PerfMetrics): QualityTier;
  getTier(): QualityTier;
  reset(): void;
}

export function createQualityGovernor(deps: {
  canvasApp: CanvasApp;
  scene: SceneController;
  onTierChange?: (tier: QualityTier) => void;
}): QualityGovernor {
  const { canvasApp, scene, onTierChange } = deps;
  const baseRes = Math.min((typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1, 2);
  let tier: QualityTier = 'Normal';
  let slowStreak = 0;
  let fastStreak = 0;

  const applyTier = (next: QualityTier): void => {
    if (next === tier) return;
    tier = next;
    const targetRes = next === 'Normal' ? baseRes : 1;
    const { width, height } = canvasApp.app.screen;
    if (Math.abs(canvasApp.app.renderer.resolution - targetRes) > 0.05) {
      canvasApp.app.renderer.resize(width, height, targetRes);
    }
    scene.setLodDetailEnabled(next !== 'Turbo' || scene.getObjectCount() < 250);
    onTierChange?.(tier);
  };

  return {
    evaluate(metrics: PerfMetrics): QualityTier {
      if (metrics.samples < 8) return tier;
      if (metrics.avgFrameMs > 24) {
        slowStreak++;
        fastStreak = 0;
        if (slowStreak >= 2) {
          applyTier(metrics.avgFrameMs > 42 ? 'Turbo' : 'Balanced');
        }
      } else if (metrics.avgFrameMs > 0 && metrics.avgFrameMs < 15) {
        fastStreak++;
        slowStreak = 0;
        if (fastStreak >= 4) applyTier('Normal');
      } else {
        slowStreak = 0;
        fastStreak = 0;
      }
      return tier;
    },
    getTier: () => tier,
    reset: () => applyTier('Normal'),
  };
}
