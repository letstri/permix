import { glob, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { defineConfig } from 'tsdown'

export default defineConfig({
  name: 'permix',
  entry: [
    './src/core/index.ts',
    './src/react/index.ts',
    './src/vue/index.ts',
    './src/trpc/index.ts',
    './src/orpc/index.ts',
    './src/express/index.ts',
    './src/hono/index.ts',
    './src/node/index.ts',
    './src/server/index.ts',
    './src/elysia/index.ts',
    './src/fastify/index.ts',
    './src/solid/index.ts',
    './src/solid/v1/index.ts',
    './src/effect/index.ts',
    './src/effect/v3/index.ts',
    './src/drizzle/index.ts',
    './src/drizzle/legacy/index.ts',
    './src/better-auth/index.ts',
    './src/next/index.ts',
    './src/tanstack-start/index.ts',
    './src/react-router/index.ts',
    './src/nest/index.ts',
    './src/nuxt/index.ts',
    './src/nuxt/define.ts',
    // Nuxt runtime: loaded by path, transpiled by Nuxt/Nitro (provide `#imports`, `#permix/*`).
    './src/nuxt/runtime/app/plugin.ts',
    './src/nuxt/runtime/app/composables.ts',
    './src/nuxt/runtime/app/components.ts',
    './src/nuxt/runtime/app/middleware.ts',
    './src/nuxt/runtime/server/plugin.ts',
    './src/nuxt/runtime/server/handler.ts',
    './src/nuxt/runtime/server/utils.ts',
  ],
  // `effect-v3`/`solid-js-v1`: dev-only aliases (consumers import `effect`/`solid-js`).
  // `#…`: Nuxt/Nitro virtual modules, resolved in the app.
  deps: { neverBundle: ['effect-v3', /^solid-js-v1(\/|$)/, /^#/] },
  outputOptions: {
    // Nuxt runtime chunks import `#imports`: keep them in `dist/nuxt/runtime` (transpiled by Nuxt).
    chunkFileNames: (chunk) =>
      chunk.moduleIds.some((id) =>
        id.replaceAll('\\', '/').includes('/src/nuxt/runtime/')
      )
        ? 'nuxt/runtime/_chunks/[name]-[hash].mjs'
        : '[name]-[hash].mjs',
    paths: (id) =>
      id === 'effect-v3'
        ? 'effect'
        : id.replace(/^solid-js-v1(?=\/|$)/, 'solid-js'),
  },
  dts: {
    build: true,
  },
  hooks: {
    'build:done': async () => {
      const file = await readFile('./dist/react/index.mjs', 'utf-8')
      await writeFile('./dist/react/index.mjs', `'use client';\n\n${file}`)

      // Nuxt auto-import types use extensionless paths; TS resolves `.d.ts`, never `.d.mts`.
      for await (const dts of glob('./dist/nuxt/runtime/**/*.d.mts')) {
        const name = path.basename(dts, '.d.mts')
        const source = await readFile(dts, 'utf-8')
        // `export *` skips default exports (plugin, middleware, handler).
        const hasDefault = /\bexport default\b|\bas default\b/.test(source)
        await writeFile(
          dts.replace(/\.d\.mts$/, '.d.ts'),
          `export * from './${name}.mjs'\n${
            hasDefault ? `export { default } from './${name}.mjs'\n` : ''
          }`
        )
      }
    },
  },
})
