import { defineConfig } from 'vitest/config';

// The Pages workflow passes the repository path in BASE_PATH. Without it the build uses
// relative URLs, so a local preview works from any folder.
export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 },
});
