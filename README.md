# Permix

[![npm version](https://badge.fury.io/js/permix.svg)](https://npmjs.com/package/permix) ![You need Permix](https://img.shields.io/badge/You_need-Permix-purple)

Permix is a lightweight, framework-agnostic, type-safe permissions library for JavaScript on the client and server.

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

More in the [docs](https://permix.letstri.dev/docs), [examples](https://github.com/letstri/permix/tree/main/examples), and the [AI agents guide](https://permix.letstri.dev/docs/agents) (skills, `llms.txt`, prompts).

## License

MIT. See [LICENSE](https://github.com/letstri/permix/blob/main/LICENSE).
