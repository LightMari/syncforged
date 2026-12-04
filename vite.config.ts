import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/yjs') ||
            id.includes('node_modules/y-') ||
            id.includes('node_modules/lib0')
          ) {
            return 'vendor-yjs';
          }
          return undefined;
        },
      },
    },
  },
});
