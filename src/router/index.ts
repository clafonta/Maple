import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '@/views/HomeView.vue'
import { useAuth } from '@/lib/auth'

declare module 'vue-router' {
  interface RouteMeta {
    /** Only for signed-in users; everyone else goes to the home page to sign in. */
    requiresAuth?: boolean
  }
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  // A new page starts at the top (footer links included); Back returns to where you were.
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  routes: [
    { path: '/', name: 'home', component: HomeView },
    {
      path: '/workspaces',
      name: 'workspaces',
      component: () => import('@/views/WorkspacesView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/workspaces/:id',
      name: 'workspace',
      component: () => import('@/views/WorkspaceView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    {
      path: '/workspaces/:id/decks/:deckId',
      name: 'deck',
      component: () => import('@/views/DeckView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    {
      path: '/workspaces/:id/decks/:deckId/cards/new',
      name: 'note-new',
      component: () => import('@/views/NoteEditorView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    {
      path: '/workspaces/:id/repetition',
      name: 'workspace-repetition',
      component: () => import('@/views/RepetitionView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    {
      path: '/workspaces/:id/export',
      name: 'workspace-export',
      component: () => import('@/views/ExportView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    {
      path: '/workspaces/:id/import',
      name: 'workspace-import',
      component: () => import('@/views/ImportView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    {
      path: '/workspaces/:id/decks/:deckId/export',
      name: 'deck-export',
      component: () => import('@/views/ExportView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    {
      path: '/workspaces/:id/decks/:deckId/cards/:noteId',
      name: 'note-edit',
      component: () => import('@/views/NoteEditorView.vue'),
      props: true,
      meta: { requiresAuth: true },
    },
    {
      path: '/workspaces/:id/decks/:deckId/study',
      name: 'study',
      component: () => import('@/views/StudyView.vue'),
      // ?weak=1: only the cards that need work.
      props: (route) => ({ ...route.params, weak: route.query.weak === '1' }),
      meta: { requiresAuth: true, immersive: true },
    },
    {
      // Practice was merged into Study; old links still work.
      path: '/workspaces/:id/decks/:deckId/practice',
      redirect: (to) => ({ name: 'study', params: to.params, query: to.query }),
    },
    // Ready-made decks, open to everyone.
    { path: '/library', name: 'library', component: () => import('@/views/LibraryView.vue') },
    // One deck, to share: preview every card, then add it.
    {
      path: '/library/:deckId',
      name: 'library-deck',
      component: () => import('@/views/LibraryView.vue'),
      props: true,
    },
    { path: '/settings', name: 'settings', component: () => import('@/views/SettingsView.vue') },
    { path: '/status', name: 'status', component: () => import('@/views/StatusView.vue') },
    { path: '/privacy', name: 'privacy', component: () => import('@/views/PrivacyView.vue') },
    { path: '/terms', name: 'terms', component: () => import('@/views/TermsView.vue') },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('@/views/NotFoundView.vue'),
    },
  ],
})

// The session is read from localStorage synchronously when the app starts, so the
// signed-in state is known before the first navigation finishes.
router.beforeEach((to) => {
  if (to.meta.requiresAuth && useAuth().state.status === 'signed-out') return { name: 'home' }
})

export default router
