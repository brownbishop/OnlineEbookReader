import path from 'path';
import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts, which creates an HTTPS certificate with the dotnet CLI
export default defineConfig({
    resolve: { alias: { '@': path.resolve(__dirname, './src') } },
    test: { environment: 'jsdom', globals: true },
});
