import './assets/main.css'

import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { useAuth } from './lib/auth'

// Restore the saved session (localStorage), then sync the account from the API. Started
// before the router so its guard sees the saved session on the first navigation.
useAuth().init()

const app = createApp(App)

app.use(router)

app.mount('#app')
