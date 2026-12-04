import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'src/constants.ts',
        'src/doc/**/*.ts',
        'src/render/culling.ts',
        'src/render/shapes/utils.ts',
        'src/tools/select-math.ts',
        'src/tools/snapping.ts',
        'src/sync/adhocProvider.ts',
        'src/sync/transport/types.ts',
        'server/ws-*.ts',
      ],
      exclude: ['**/*.d.ts'],
      thresholds: {
        lines: 90,
        functions: 90,
        statements: 90,
        branches: 85,
      },
    },
  },
});
