import { createGetUrl } from 'fumadocs-core/source'

export const appName = 'Permix'
export const appDescription =
  'A lightweight, framework-agnostic, type-safe permissions management library for client-side and server-side JavaScript applications.'
export const siteUrl = 'https://permix.letstri.dev'
export const docsRoute = '/docs'
export const docsImageRoute = '/og/docs'

export const gitConfig = {
  user: 'letstri',
  repo: 'permix',
  branch: 'main',
}

export const githubUrl = `https://github.com/${gitConfig.user}/${gitConfig.repo}`

const getImageUrl = createGetUrl(docsImageRoute)

export function getPageImageUrl(page: { slugs: string[] }) {
  return getImageUrl([...page.slugs, 'image.webp'])
}
