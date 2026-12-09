import {
  createRouter as createTanStackRouter,
  lazyRouteComponent,
} from '@tanstack/react-router'

import { routeTree } from './routeTree.gen'

export function getRouter() {
  return createTanStackRouter({
    routeTree,
    defaultPreload: 'intent',
    scrollRestoration: true,
    defaultNotFoundComponent: lazyRouteComponent(
      () => import('@/components/not-found'),
      'NotFound'
    ),
  })
}
