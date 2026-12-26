import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Storybook and Vitest both read this file. It has React Compiler because the app does, so a story
// shows the component as it ships; the app's Cloudflare and TanStack Start plugins stay out, because
// the catalogue runs without the Worker.
export default defineConfig({
  plugins: [tailwindcss(), react(), babel({ presets: [reactCompilerPreset()] })],
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
  },
});
