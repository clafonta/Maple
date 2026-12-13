import './assets/main.css'

import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { useAuth } from './lib/auth'

const app = createApp(App)

app.use(router)

app.mount('#app')

// Restore the saved session (localStorage), then sync the account from the API.
useAuth().init()
