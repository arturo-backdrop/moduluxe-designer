import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { DEPLOY } from './deploy.config.js';

const build = (() => { try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'unknown'; } })();   // shown by ?diag=1

export default defineConfig({
  plugins: [react()],
  define: { __BUILD__: JSON.stringify(build) },
  // VITE_BASE overrides the base for the /dev/ preview build (see deploy-dev.yml)
  base: process.env.VITE_BASE || DEPLOY.base,
  ...(DEPLOY.assetsDir ? { build: { assetsDir: DEPLOY.assetsDir } } : {}),
});
