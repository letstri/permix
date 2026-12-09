# docs

Documentation site for Permix, built with [Fumadocs](https://fumadocs.dev) on [TanStack Start](https://tanstack.com/start).

| Path | Purpose |
| --- | --- |
| `content/docs/` | MDX pages and `meta.json` navigation |
| `source.config.ts` | Global MDX options: Twoslash, Mermaid, Shiki themes |
| `src/lib/source.ts` | Docs collection (`fumadocs-mdx/macro`), loader, LLM text |
| `src/styles/app.css` | Fumadocs theme tokens and overrides |
| `src/routes/-code/` | Homepage code samples |

## Development

```bash
pnpm dev
```

Runs at http://localhost:3000.

## Build

```bash
pnpm build
pnpm preview
```
