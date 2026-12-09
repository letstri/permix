# Permix agent skills

Teach AI assistants to integrate [Permix](https://permix.letstri.dev) in **your** app — not to work on the Permix monorepo.

**Permix v4**: action tuples (`post: ['read', { name: 'edit', type: Post }]`), not v3 `{ action, dataType }`. Upgrading: [migration guide](https://permix.letstri.dev/docs/migration-v3-to-v4).

Shipped in the `permix` npm package, versioned per release. `sources` metadata points at docs/source files so maintainers can detect drift.

## Install

Copy skill folders into your agent's skills dir (`.agents/skills/`, `.claude/skills/`, …):

```bash
pnpm add permix
cp -r node_modules/permix/skills/permix .agents/skills/
cp -r node_modules/permix/skills/permix-getting-started .agents/skills/
```

Restart editor / new agent chat to pick up. Re-copy after `pnpm update permix` — knowledge travels via npm, not model training cutoffs.

## Skills

| Skill | When to use |
| --- | --- |
| [permix-getting-started](./permix-getting-started/SKILL.md) | New project, schema, `setup`, roles/templates |
| [permix](./permix/SKILL.md) | Past setup: `check`/ReBAC (`references/check.md`); React/Vue/Nuxt/Solid/Svelte + SSR for Next.js/TanStack Start/React Router (`references/frontend.md`); server protection for Express/Hono/Fastify/NestJS/tRPC/oRPC/Node/`permix/server`/Elysia/TanStack Start/Next.js/Nuxt, Drizzle definitions, Better Auth roles (`references/server.md`) |

## Without skills

- Docs: https://permix.letstri.dev/docs
- AI agents guide (prompts, `AGENTS.md` conventions, in-app agent tools): https://permix.letstri.dev/docs/agents
- LLM exports: https://permix.letstri.dev/llms.txt, https://permix.letstri.dev/llms-full.txt

## Optional integrations (docs only)

| Topic | Docs |
| --- | --- |
| Effect | https://permix.letstri.dev/docs/integrations/effect |
| Drizzle ORM | https://permix.letstri.dev/docs/integrations/drizzle |
| Events (`hook`, `hookOnce`) | https://permix.letstri.dev/docs/guide/events |

Examples: https://github.com/letstri/permix/tree/main/examples

## Maintainer workflow (this repo)

Public API change → align `permix/skills/` with `docs/content/docs/` and `examples/`. Release → bump `library_version` in SKILL frontmatter.
