import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // In-tree tests only — never scan agent worktrees under .claude/.
    include: ['tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '.claude/**'],
  },
});
