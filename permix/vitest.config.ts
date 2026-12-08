import solid from '@solidjs/vite-plugin'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import react from '@vitejs/plugin-react'
import solidV1 from 'vite-plugin-solid'
import type { Plugin } from 'vitest/config'
import { defineConfig } from 'vitest/config'

const exclude = ['**/node_modules/**', '**/dist/**', '**/.svelte-kit/**']
const svelteSsrTests = ['src/svelte/*.ssr.test.ts']
const solidV1Tests = ['src/solid/v1/*.test.tsx']
const solidSsrTests = ['src/solid/*.ssr.test.ts', 'src/solid/v1/*.ssr.test.ts']

// Solid 1 tests run against the `solid-js-v1` alias. Redirect bare `solid-js`
// imports (from `solid-testing-library-v1`) to it as well.
const solidV1Alias: Plugin = {
  name: 'permix:solid-v1-alias',
  enforce: 'pre',
  resolveId(id) {
    const match = /^solid-js(\/.*)?$/.exec(id)
    if (!match) {
      return null
    }
    return this.resolve(`solid-js-v1${match[1] ?? ''}`, import.meta.filename, {
      skipSelf: true,
    })
  },
}

export default defineConfig({
  plugins: [
    react({
      include: [
        '**/src/react/*.ts?(x)',
        '**/src/next/*.ts?(x)',
        '**/src/tanstack-start/*.ts?(x)',
        '**/src/react-router/*.ts?(x)',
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
          exclude: [
            ...exclude,
            ...svelteSsrTests,
            ...solidV1Tests,
            ...solidSsrTests,
          ],
        },
      },
      {
        extends: false,
        plugins: [
          solidV1Alias,
          solidV1({
            include: ['**/src/solid/v1/*.ts?(x)'],
            solid: { moduleName: 'solid-js-v1/web' },
          }),
        ],
        test: {
          name: 'solid-v1',
          environment: 'happy-dom',
          include: solidV1Tests,
          server: { deps: { inline: [/solid-testing-library-v1/] } },
        },
      },
      {
        // No Solid compiler: the adapter must work as published, on the
        // server builds of `solid-js` and `@solidjs/web`.
        extends: false,
        test: {
          name: 'solid-ssr',
          environment: 'node',
          include: solidSsrTests,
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
