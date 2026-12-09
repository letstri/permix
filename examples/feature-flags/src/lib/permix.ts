import { createPermix } from 'permix'
import { createComponents } from 'permix/react'

import { getUser } from './user'

export const permix = createPermix<{
  darkMode: ['enabled']
  betaFeatures: ['newUI', 'experimentalAPI']
}>()

// Optional: components for checks
export const { Check } = createComponents(permix)

export const betaUserFeatures = permix.template({
  darkMode: {
    enabled: true,
  },
  betaFeatures: {
    newUI: true,
    experimentalAPI: true,
  },
})

export const regularUserFeatures = permix.template({
  darkMode: {
    enabled: true,
  },
  betaFeatures: {
    newUI: false,
    experimentalAPI: false,
  },
})

export async function setupFeatureFlags() {
  const user = await getUser()

  const featureConfig = user.isBetaUser
    ? betaUserFeatures()
    : regularUserFeatures()

  permix.setup(featureConfig)
}
