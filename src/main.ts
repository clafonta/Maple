import './assets/main.css'

import { createApp } from 'vue'
import { polyfillCountryFlagEmojis } from 'country-flag-emoji-polyfill'
import flagFont from 'country-flag-emoji-polyfill/dist/TwemojiCountryFlags.woff2?url'
import App from './App.vue'
import router from './router'
import { useAuth } from './lib/auth'

// Restore the saved session (localStorage), then sync the account from the API. Started
// before the router so its guard sees the saved session on the first navigation.
useAuth().init()

// Windows draws flag emoji as two letters (🇫🇷 as "FR", which gives a flag card away): there,
// and only there, load a font of just the flags, from Maple itself. Its art is Twemoji's
// (CC BY 4.0, credited on the Terms page).
polyfillCountryFlagEmojis('Twemoji Country Flags', flagFont)

const app = createApp(App)

app.use(router)

app.mount('#app')
