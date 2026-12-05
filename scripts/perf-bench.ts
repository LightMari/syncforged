import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';

interface ScenarioResult {
  objects: number;
  remoteUsers: number;
  targetRemoteRate: number;
  cpuThrottleRate: number;
  avgFps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  p99FrameMs: number;
  maxFrameMs: number;
  longTasks: number;
  observedRemoteOpsPerSec: number;
  visible: number;
  samples: number;
}

interface BenchCli {
  out: string;
  durationMs: number;
  cpuRate: number;
  counts: number[];
}

function parseArgs(): BenchCli {
  const args = process.argv.slice(2);
  const read = (flag: string, fallback: string): string => {
    const prefix = `${flag}=`;
    const found = args.find((a) => a.startsWith(prefix));
    return found ? found.slice(prefix.length) : fallback;
  };
  const rawCounts = read('--counts', '100,500,1000');
  const counts = rawCounts
    .split(',')
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  return {
    out: read('--out', 'reports/perf-report.json'),
    durationMs: Math.max(2000, Number.parseInt(read('--durationMs', '10000'), 10)),
    cpuRate: Math.max(1, Number.parseInt(read('--cpu', '1'), 10)),
    counts: counts.length > 0 ? counts : [100, 500, 1000],
  };
}

function waitMs(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHttpReady(url: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server still starting
    }
    await waitMs(150);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

interface PerfWindowApi {
  canvasApp: {
    getCamera(): { x: number; y: number; zoom: number };
    setCamera(x: number, y: number, zoom: number): void;
  };
  scene: {
    getCullingStats(): { total: number; visible: number };
  };
  proofPanel: {
    spawnObjects(count: number): void;
    resetPerfMetrics(): void;
    getPerfMetrics(): {
      fps: number;
      avgFrameMs: number;
      p95FrameMs: number;
      p99FrameMs: number;
      maxFrameMs: number;
      longTaskCount: number;
      remoteUpdatesPerSec: number;
      samples: number;
    };
  };
  sync: {
    getStatus(): string;
  };
}

async function drivePanAndCollect(page: Page, durationMs: number) {
  return await page.evaluate(async (durMs: number) => {
    const api = (window as unknown as { __syncforge?: PerfWindowApi }).__syncforge;
    if (!api) throw new Error('__syncforge missing');
    const baseCam = api.canvasApp.getCamera();
    api.proofPanel.resetPerfMetrics();

    const deltas: number[] = [];
    const rateSamples: number[] = [];
    const start = performance.now();
    let prev = 0;
    let step = 0;

    while (performance.now() - start < durMs) {
      step++;
      const angle = step * 0.18;
      api.canvasApp.setCamera(
        baseCam.x + Math.cos(angle) * 280,
        baseCam.y + Math.sin(angle) * 190,
        baseCam.zoom
      );
      const now = await new Promise<number>((res) => requestAnimationFrame(res));
      if (prev > 0) deltas.push(now - prev);
      prev = now;
      if (step % 15 === 0) rateSamples.push(api.proofPanel.getPerfMetrics().remoteUpdatesPerSec);
    }

    api.canvasApp.setCamera(baseCam.x, baseCam.y, baseCam.zoom);
    const sorted = [...deltas].sort((a, b) => a - b);
    const len = sorted.length;
    const sum = deltas.reduce((a, b) => a + b, 0);
    const avgMs = len > 0 ? sum / len : 0;
    const p95Ms = len > 0 ? (sorted[Math.min(len - 1, Math.ceil(len * 0.95) - 1)] ?? 0) : 0;
    const p99Ms = len > 0 ? (sorted[Math.min(len - 1, Math.ceil(len * 0.99) - 1)] ?? 0) : 0;
    const maxMs = len > 0 ? (sorted[len - 1] ?? 0) : 0;
    const metrics = api.proofPanel.getPerfMetrics();
    const cull = api.scene.getCullingStats();
    const avgRate =
      rateSamples.length > 0
        ? Math.round(rateSamples.reduce((a, b) => a + b, 0) / rateSamples.length)
        : metrics.remoteUpdatesPerSec;

    return {
      avgFps: avgMs > 0 ? Math.round((1000 / avgMs) * 10) / 10 : 0,
      avgFrameMs: Math.round(avgMs * 100) / 100,
      p95FrameMs: Math.round(p95Ms * 100) / 100,
      p99FrameMs: Math.round(p99Ms * 100) / 100,
      maxFrameMs: Math.round(maxMs * 100) / 100,
      longTasks: metrics.longTaskCount,
      observedRemoteOpsPerSec: avgRate,
      visible: cull.visible,
      samples: len,
    };
  }, durationMs);
}

async function runSingleScenario(opts: {
  browser: Browser;
  appUrl: string;
  wsUrl: string;
  objectCount: number;
  withRemoteLoad: boolean;
  durationMs: number;
  cpuRate: number;
}): Promise<ScenarioResult> {
  const { browser, appUrl, wsUrl, objectCount, withRemoteLoad, durationMs, cpuRate } = opts;
  const room = `perf-${objectCount}-${withRemoteLoad ? 'load' : 'solo'}-${Date.now()}`;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  if (cpuRate > 1) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
  }

  let loadProc: ChildProcess | null = null;
  try {
    await page.goto(`${appUrl}/?room=${room}`);
    await page.waitForFunction(() => {
      const api = (window as unknown as { __syncforge?: PerfWindowApi }).__syncforge;
      return Boolean(api && api.sync.getStatus() === 'online');
    });
    const skipBtn = page.locator('[data-action="skip"]');
    if (await skipBtn.isVisible()) await skipBtn.click();

    await page.evaluate((n) => {
      const api = (window as unknown as { __syncforge?: PerfWindowApi }).__syncforge;
      api?.proofPanel.spawnObjects(n);
    }, objectCount);
    await waitMs(400);

    if (withRemoteLoad) {
      loadProc = spawn(
        'npx',
        [
          'tsx',
          'scripts/loadtest.ts',
          `--url=${wsUrl}`,
          `--room=${room}`,
          '--clients=10',
          '--rate=15',
          '--duration=60',
        ],
        { stdio: 'ignore' }
      );
      await waitMs(1500);
    }

    const res = await drivePanAndCollect(page, durationMs);
    return {
      objects: objectCount,
      remoteUsers: withRemoteLoad ? 10 : 0,
      targetRemoteRate: withRemoteLoad ? 150 : 0,
      cpuThrottleRate: cpuRate,
      ...res,
    };
  } finally {
    loadProc?.kill('SIGTERM');
    await context.close();
  }
}

function formatTable(rows: ScenarioResult[]): string {
  const lines = [
    '| Objects | Remote Load | CPU | Avg FPS | Avg ms | p95 ms | p99 ms | Long Tasks | Visible | Remote ops/s |',
    '|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of rows) {
    const loadLabel = r.remoteUsers > 0 ? `${r.remoteUsers}u @ ${r.targetRemoteRate}/s` : 'None';
    lines.push(
      `| ${r.objects} | ${loadLabel} | ${r.cpuThrottleRate}x | ${r.avgFps} | ${r.avgFrameMs} | ${r.p95FrameMs} | ${r.p99FrameMs} | ${r.longTasks} | ${r.visible} | ${r.observedRemoteOpsPerSec} |`
    );
  }
  return lines.join('\n');
}

async function main(): Promise<void> {
  const cli = parseArgs();
  const wsPort = 2255;
  const webPort = 4195;
  const wsUrl = `ws://127.0.0.1:${wsPort}`;
  const appUrl = `http://127.0.0.1:${webPort}`;

  const wsServer = spawn('npx', ['tsx', 'server/index.ts'], {
    env: { ...process.env, PORT: String(wsPort), HOST: '127.0.0.1' },
    stdio: 'ignore',
  });
  const webServer = spawn(
    'npx',
    ['vite', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort', '--bypass-lock'],
    {
      env: { ...process.env, VITE_WS_URL: wsUrl },
      stdio: 'ignore',
    }
  );

  let browser: Browser | null = null;
  try {
    await Promise.all([
      waitForHttpReady(`http://127.0.0.1:${wsPort}/health`),
      waitForHttpReady(appUrl),
    ]);

    const execPath = fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
    browser = await chromium.launch({
      executablePath: execPath,
      headless: true,
      args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
    });

    const results: ScenarioResult[] = [];
    for (const count of cli.counts) {
      for (const withRemoteLoad of [false, true]) {
        const res = await runSingleScenario({
          browser,
          appUrl,
          wsUrl,
          objectCount: count,
          withRemoteLoad,
          durationMs: cli.durationMs,
          cpuRate: cli.cpuRate,
        });
        results.push(res);
      }
    }

    const outPath = path.resolve(cli.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(
      outPath,
      JSON.stringify({ timestamp: new Date().toISOString(), results }, null, 2)
    );
    console.log(formatTable(results));
    console.log(`\nReport written to ${outPath}`);
  } finally {
    await browser?.close();
    wsServer.kill('SIGTERM');
    webServer.kill('SIGTERM');
  }
}

void main().catch((err: unknown) => {
  console.error('[perf-bench] Failed:', err);
  process.exit(1);
});
