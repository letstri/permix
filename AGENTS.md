# Agent guide (Permix repository)

**Permix** monorepo: library v4, docs site, examples. Most agents here are **maintainers** (package, docs, examples).

## Consumer skills (for app developers)

Skills for teams **using** Permix ship in the npm package at [`permix/skills/`](permix/skills/README.md); consumers copy from `node_modules/permix/skills/`. Repo-root [`skills/permix`](skills/permix) = symlink alias (pattern from [redux-toolkit/skills](https://github.com/reduxjs/redux-toolkit/tree/master/skills)) so CI and GitHub resolve skills from monorepo root.

Changing public API behavior, docs examples or integration patterns → keep `permix/skills/` aligned with `docs/content/docs/` and `examples/`. On release, bump `library_version` in SKILL frontmatter.

## Repository layout

| Path | Purpose |
| --- | --- |
| `permix/` | Published npm package (`permix`); build inside this folder |
| `permix/src/core/` | Core API (`createPermix`, `setup`, `check`, `template`, `merge`, events) |
| `permix/src/<framework>/` | Adapters (`react`, `vue`, `express`, `trpc`, `next`, …) |
| `docs/` | Docs site (Fumadocs + TanStack Start) |
| `docs/content/docs/` | MDX doc pages |
| `docs/src/routes/` | App routes; homepage code samples in `docs/src/routes/-code/` |
| `examples/` | Runnable sample apps; reference when validating integrations |
| `permix/skills/` | Agent skills shipped in the npm package |
| `skills/permix` | Symlink → `permix/skills/` for monorepo-root discovery and CI |

Docs site: https://permix.letstri.dev; machine-readable `/llms.txt`, `/llms-full.txt`.

## Maintainer commands

From repo root (pnpm workspace: `permix`, `docs`, `examples/*`):

```bash
pnpm install
pnpm test && pnpm run check-types
pnpm run lint
pnpm run format
pnpm run format:check
cd permix && pnpm run build
cd docs && pnpm dev          # http://localhost:3000
cd docs && pnpm check-types  # fumadocs-mdx + tsc for docs only
```

Don't commit unless the user asks.

## Commits and releases

Commit messages and PR titles: [Conventional Commits](https://www.conventionalcommits.org) (`feat(react): …`, `fix: …`, `docs: …`, `chore: release v4.6.0`), enforced by commitlint via husky `commit-msg` hook and the Conventional Commits workflow.

GitHub release notes come from these messages: `Build and publish` workflow tags `v<version>` after `npm publish`, then changelogithub lists `feat`, `fix`, `perf` commits since previous tag. Breaking changes → `!` (`feat!: …`) for their own section.
