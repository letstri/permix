# Permix

[![npm version](https://badge.fury.io/js/permix.svg)](https://npmjs.com/package/permix) ![You need Permix](https://img.shields.io/badge/You_need-Permix-purple)

Permix is a lightweight, framework-agnostic, type-safe permissions library for JavaScript on the client and server.

## Documentation

[permix.letstri.dev](https://permix.letstri.dev)

## Example

```ts
import { createPermix } from 'permix'

const permix = createPermix<{
  post: ['read']
}>()

permix.setup({
  post: {
    read: true,
  },
})

permix.check('post.read') // true
```

More in the [docs](https://permix.letstri.dev/docs) and [examples](https://github.com/letstri/permix/tree/main/examples).

## AI agents

The whole permission model lives in one typed `createPermix<...>` schema, so any permission an agent invents, misspells or forgets is a TypeScript error.

- [Agent skills](permix/skills/README.md) ship in the npm package: `npx skills add letstri/permix`, or copy them from `node_modules/permix/skills/` to match your installed version.
- LLM-friendly docs: [`llms.txt`](https://permix.letstri.dev/llms.txt), [`llms-full.txt`](https://permix.letstri.dev/llms-full.txt), or any docs page as Markdown by appending `.md` to its URL.
- Prompts, `AGENTS.md` conventions, and gating in-app AI tools: [AI Agents guide](https://permix.letstri.dev/docs/agents).

## License

MIT. See [LICENSE](https://github.com/letstri/permix/blob/main/LICENSE).
