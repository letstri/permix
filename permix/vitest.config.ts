import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import react from '@vitejs/plugin-react'
import solid from 'vite-plugin-solid'
import { defineConfig } from 'vitest/config'

const exclude = ['**/node_modules/**', '**/dist/**', '**/.svelte-kit/**']
const svelteSsrTests = ['src/svelte/*.ssr.test.ts']

export default defineConfig({
  plugins: [
    react({
      include: [
        '**/src/react/*.ts?(x)',
        '**/src/next/*.ts?(x)',
        '**/src/tanstack-start/*.ts?(x)',
      ],
    }),
    solid({
      include: ['**/src/solid/*.ts?(x)'],
    }),
    svelte(),
    svelteTesting(),
  ],
  test: {
    projects: [
      {
        test: {
          name: 'dom',
          environment: 'happy-dom',
          exclude: [...exclude, ...svelteSsrTests],
        },
      },
      {
        // `svelteTesting` forces browser builds of Svelte; SSR needs the server ones.
        extends: false,
        plugins: [svelte()],
        test: {
          name: 'svelte-ssr',
          environment: 'node',
          include: svelteSsrTests,
        },
      },
    ],
  },
})
