import { PermixProvider } from 'permix/vue'
import { createApp, h } from 'vue'

import App from './App.vue'
import { permix } from './lib/permix'

import './style.css'

// Vite's `vue` is runtime-only: use a render function, not a `template` string.
createApp({
  render: () => h(PermixProvider, { permix }, () => h(App)),
}).mount('#app')
