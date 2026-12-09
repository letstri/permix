import { PermixProvider } from 'permix/vue'
import { createApp, h } from 'vue'

import App from './App.vue'
import { permix } from './lib/permix'

import './style.css'

// Vite resolves `vue` to the runtime-only build, so use a render function
// instead of a `template` string for the root component.
createApp({
  render: () => h(PermixProvider, { permix }, () => h(App)),
}).mount('#app')
