// Types shared by the app and the build (vite.config.ts writes the Library's link preview
// pages), kept apart from api.ts, which uses the browser's import.meta.env.

export type CardStyle = 'basic' | 'basic_reversed' | 'cloze'

/** A deck an admin published to the Library: [front, back] cards, with a style when not basic. */
export interface PublishedDeck {
  id: string
  topic: string
  name: string
  description: string
  cards: [front: string, back: string, style?: CardStyle][]
  publishedAt: string
  updatedAt: string
}
