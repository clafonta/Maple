// The Library: ready-made decks anyone can browse and copy into a workspace. They belong to no
// one, and a copy is the user's own to change. Two kinds: the decks built into the app (here,
// with the starter decks) and the decks admins published from their workspaces (GET /library,
// api/src/maple_api/library.py), which the Library page adds with withPublished().

import type { CardStyle, PublishedDeck } from './api'
import { STARTER } from './device/starter'
import { rubyBase } from './furigana'

export type Topic = 'Languages' | 'Geography' | 'Science' | 'Math' | 'History' | 'Technology'
export const TOPICS: Topic[] = [
  'Languages',
  'Geography',
  'Science',
  'Math',
  'History',
  'Technology',
]

export interface LibraryDeck {
  /** Stable, for links: /library?deck=<id>. */
  id: string
  topic: Topic
  name: string
  description: string
  /** [front, back], with the card style when it isn't basic (published decks). */
  cards: [front: string, back: string, style?: CardStyle][]
  /** Published by an admin, rather than built into the app. */
  published?: boolean
}

const STARTER_TOPIC: Record<string, Topic> = {
  'English to Spanish': 'Languages',
  'English to Japanese': 'Languages',
  'Organic Chemistry': 'Science',
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

const fromStarter: LibraryDeck[] = STARTER.flatMap((ws) =>
  ws.decks.map((d) => ({
    id: slug(`${ws.name} ${d.name}`),
    topic: STARTER_TOPIC[ws.name] ?? 'Languages',
    name: `${ws.name}: ${d.name}`,
    description: d.description,
    cards: d.cards,
  })),
)

const capital = (pairs: [string, string][]): [string, string][] =>
  pairs.map(([place, city]) => [`Capital of ${place}`, city])

const DECKS: LibraryDeck[] = [
  // ---------------------------------------------------------------- Languages
  {
    id: 'english-to-french-essentials',
    topic: 'Languages',
    name: 'English to French: Essentials',
    description: 'Greetings, courtesies and the first verbs to learn.',
    cards: [
      ['Hello', 'Bonjour'],
      ['Good evening', 'Bonsoir'],
      ['Thank you', 'Merci'],
      ['Please', 'S’il vous plaît'],
      ['Yes', 'Oui'],
      ['No', 'Non'],
      ['Goodbye', 'Au revoir'],
      ['See you soon', 'À bientôt'],
      ['Excuse me', 'Excusez-moi'],
      ['How are you?', 'Comment allez-vous ?'],
      ['I don’t understand.', 'Je ne comprends pas.'],
      ['Where is the station?', 'Où est la gare ?'],
      ['I would like…', 'Je voudrais…'],
      ['Water', 'L’eau'],
      ['Bread', 'Le pain'],
      ['Cheese', 'Le fromage'],
      ['The book', 'Le livre'],
      ['To be', 'Être'],
      ['To have', 'Avoir'],
      ['To go', 'Aller'],
    ],
  },
  {
    id: 'english-to-german-essentials',
    topic: 'Languages',
    name: 'English to German: Essentials',
    description: 'Greetings, courtesies and the first verbs to learn.',
    cards: [
      ['Hello', 'Hallo'],
      ['Good morning', 'Guten Morgen'],
      ['Thank you', 'Danke'],
      ['Please', 'Bitte'],
      ['Yes', 'Ja'],
      ['No', 'Nein'],
      ['Goodbye', 'Auf Wiedersehen'],
      ['Excuse me', 'Entschuldigung'],
      ['How are you? (formal)', 'Wie geht es Ihnen?'],
      ['I don’t understand.', 'Ich verstehe nicht.'],
      ['Where is the train station?', 'Wo ist der Bahnhof?'],
      ['I would like…', 'Ich möchte…'],
      ['Cheers!', 'Prost!'],
      ['The water', 'Das Wasser'],
      ['The bread', 'Das Brot'],
      ['The street', 'Die Straße'],
      ['The house', 'Das Haus'],
      ['To be', 'Sein'],
      ['To have', 'Haben'],
      ['To go', 'Gehen'],
    ],
  },
  {
    id: 'english-to-italian-essentials',
    topic: 'Languages',
    name: 'English to Italian: Essentials',
    description: 'Greetings, courtesies and the first verbs to learn.',
    cards: [
      ['Hello / Bye (informal)', 'Ciao'],
      ['Good morning', 'Buongiorno'],
      ['Thank you', 'Grazie'],
      ['Please', 'Per favore'],
      ['Yes', 'Sì'],
      ['No', 'No'],
      ['Goodbye', 'Arrivederci'],
      ['Excuse me (formal)', 'Mi scusi'],
      ['How are you? (informal)', 'Come stai?'],
      ['I don’t understand.', 'Non capisco.'],
      ['Where is the station?', 'Dov’è la stazione?'],
      ['I would like…', 'Vorrei…'],
      ['The bill, please.', 'Il conto, per favore.'],
      ['The water', 'L’acqua'],
      ['The bread', 'Il pane'],
      ['The house', 'La casa'],
      ['To be', 'Essere'],
      ['To have', 'Avere'],
      ['To go', 'Andare'],
      ['See you later', 'A dopo'],
    ],
  },
  {
    id: 'english-to-mandarin-essentials',
    topic: 'Languages',
    name: 'English to Mandarin: Essentials',
    description: 'Simplified characters with pinyin. Type the characters or the pinyin.',
    cards: [
      ['Hello', '你好 (nǐ hǎo)'],
      ['Thank you', '谢谢 (xièxie)'],
      ['You’re welcome', '不客气 (bú kèqi)'],
      ['Sorry', '对不起 (duìbuqǐ)'],
      ['Goodbye', '再见 (zàijiàn)'],
      ['I', '我 (wǒ)'],
      ['You', '你 (nǐ)'],
      ['He', '他 (tā)'],
      ['Not / no', '不 (bù)'],
      ['Water', '水 (shuǐ)'],
      ['Tea', '茶 (chá)'],
      ['To eat', '吃 (chī)'],
      ['To drink', '喝 (hē)'],
      ['Friend', '朋友 (péngyou)'],
      ['Today', '今天 (jīntiān)'],
      ['Tomorrow', '明天 (míngtiān)'],
      ['China', '中国 (Zhōngguó)'],
      ['How much is it?', '多少钱？ (duōshao qián)'],
      ['I don’t understand.', '我不明白 (wǒ bù míngbai)'],
    ],
  },
  {
    id: 'japanese-hiragana-first-25',
    topic: 'Languages',
    name: 'Japanese: Hiragana, the first 25',
    description: 'あ to の: read each character, type its sound in rōmaji.',
    cards: [
      ['あ', 'a'],
      ['い', 'i'],
      ['う', 'u'],
      ['え', 'e'],
      ['お', 'o'],
      ['か', 'ka'],
      ['き', 'ki'],
      ['く', 'ku'],
      ['け', 'ke'],
      ['こ', 'ko'],
      ['さ', 'sa'],
      ['し', 'shi'],
      ['す', 'su'],
      ['せ', 'se'],
      ['そ', 'so'],
      ['た', 'ta'],
      ['ち', 'chi'],
      ['つ', 'tsu'],
      ['て', 'te'],
      ['と', 'to'],
      ['な', 'na'],
      ['に', 'ni'],
      ['ぬ', 'nu'],
      ['ね', 'ne'],
      ['の', 'no'],
    ],
  },

  // ---------------------------------------------------------------- Geography
  {
    id: 'capitals-of-europe',
    topic: 'Geography',
    name: 'Capitals of Europe',
    description: '25 European countries and their capital cities.',
    cards: capital([
      ['France', 'Paris'],
      ['Germany', 'Berlin'],
      ['Italy', 'Rome'],
      ['Spain', 'Madrid'],
      ['Portugal', 'Lisbon'],
      ['the United Kingdom', 'London'],
      ['Ireland', 'Dublin'],
      ['the Netherlands', 'Amsterdam'],
      ['Belgium', 'Brussels'],
      ['Switzerland', 'Bern'],
      ['Austria', 'Vienna'],
      ['Poland', 'Warsaw'],
      ['Czechia', 'Prague'],
      ['Hungary', 'Budapest'],
      ['Greece', 'Athens'],
      ['Sweden', 'Stockholm'],
      ['Norway', 'Oslo'],
      ['Denmark', 'Copenhagen'],
      ['Finland', 'Helsinki'],
      ['Iceland', 'Reykjavík'],
      ['Romania', 'Bucharest'],
      ['Bulgaria', 'Sofia'],
      ['Croatia', 'Zagreb'],
      ['Serbia', 'Belgrade'],
      ['Ukraine', 'Kyiv'],
    ]),
  },
  {
    id: 'capitals-of-the-americas',
    topic: 'Geography',
    name: 'Capitals of the Americas',
    description: 'North, Central and South America and the Caribbean.',
    cards: capital([
      ['Canada', 'Ottawa'],
      ['the United States', 'Washington, D.C.'],
      ['Mexico', 'Mexico City'],
      ['Guatemala', 'Guatemala City'],
      ['Costa Rica', 'San José'],
      ['Panama', 'Panama City'],
      ['Cuba', 'Havana'],
      ['Jamaica', 'Kingston'],
      ['Haiti', 'Port-au-Prince'],
      ['the Dominican Republic', 'Santo Domingo'],
      ['Colombia', 'Bogotá'],
      ['Venezuela', 'Caracas'],
      ['Ecuador', 'Quito'],
      ['Peru', 'Lima'],
      ['Bolivia', 'Sucre (La Paz is the seat of government)'],
      ['Brazil', 'Brasília'],
      ['Chile', 'Santiago'],
      ['Argentina', 'Buenos Aires'],
      ['Uruguay', 'Montevideo'],
      ['Paraguay', 'Asunción'],
    ]),
  },
  {
    id: 'capitals-of-asia',
    topic: 'Geography',
    name: 'Capitals of Asia',
    description: 'From Turkey to Japan.',
    cards: capital([
      ['Japan', 'Tokyo'],
      ['China', 'Beijing'],
      ['South Korea', 'Seoul'],
      ['North Korea', 'Pyongyang'],
      ['Mongolia', 'Ulaanbaatar'],
      ['India', 'New Delhi'],
      ['Pakistan', 'Islamabad'],
      ['Bangladesh', 'Dhaka'],
      ['Nepal', 'Kathmandu'],
      ['Thailand', 'Bangkok'],
      ['Vietnam', 'Hanoi'],
      ['Cambodia', 'Phnom Penh'],
      ['Laos', 'Vientiane'],
      ['Myanmar', 'Naypyidaw'],
      ['Malaysia', 'Kuala Lumpur'],
      ['the Philippines', 'Manila'],
      ['Afghanistan', 'Kabul'],
      ['Iran', 'Tehran'],
      ['Iraq', 'Baghdad'],
      ['Saudi Arabia', 'Riyadh'],
      ['Turkey', 'Ankara'],
      ['Kazakhstan', 'Astana'],
      ['Uzbekistan', 'Tashkent'],
    ]),
  },
  {
    id: 'us-state-capitals',
    topic: 'Geography',
    name: 'US State Capitals',
    description: 'All 50 states.',
    cards: capital([
      ['Alabama', 'Montgomery'],
      ['Alaska', 'Juneau'],
      ['Arizona', 'Phoenix'],
      ['Arkansas', 'Little Rock'],
      ['California', 'Sacramento'],
      ['Colorado', 'Denver'],
      ['Connecticut', 'Hartford'],
      ['Delaware', 'Dover'],
      ['Florida', 'Tallahassee'],
      ['Georgia', 'Atlanta'],
      ['Hawaii', 'Honolulu'],
      ['Idaho', 'Boise'],
      ['Illinois', 'Springfield'],
      ['Indiana', 'Indianapolis'],
      ['Iowa', 'Des Moines'],
      ['Kansas', 'Topeka'],
      ['Kentucky', 'Frankfort'],
      ['Louisiana', 'Baton Rouge'],
      ['Maine', 'Augusta'],
      ['Maryland', 'Annapolis'],
      ['Massachusetts', 'Boston'],
      ['Michigan', 'Lansing'],
      ['Minnesota', 'Saint Paul'],
      ['Mississippi', 'Jackson'],
      ['Missouri', 'Jefferson City'],
      ['Montana', 'Helena'],
      ['Nebraska', 'Lincoln'],
      ['Nevada', 'Carson City'],
      ['New Hampshire', 'Concord'],
      ['New Jersey', 'Trenton'],
      ['New Mexico', 'Santa Fe'],
      ['New York', 'Albany'],
      ['North Carolina', 'Raleigh'],
      ['North Dakota', 'Bismarck'],
      ['Ohio', 'Columbus'],
      ['Oklahoma', 'Oklahoma City'],
      ['Oregon', 'Salem'],
      ['Pennsylvania', 'Harrisburg'],
      ['Rhode Island', 'Providence'],
      ['South Carolina', 'Columbia'],
      ['South Dakota', 'Pierre'],
      ['Tennessee', 'Nashville'],
      ['Texas', 'Austin'],
      ['Utah', 'Salt Lake City'],
      ['Vermont', 'Montpelier'],
      ['Virginia', 'Richmond'],
      ['Washington', 'Olympia'],
      ['West Virginia', 'Charleston'],
      ['Wisconsin', 'Madison'],
      ['Wyoming', 'Cheyenne'],
    ]),
  },

  // ---------------------------------------------------------------- Science
  {
    id: 'periodic-table-first-20',
    topic: 'Science',
    name: 'Periodic Table: the first 20 elements',
    description: 'Hydrogen to calcium, from their symbols.',
    cards: [
      ['H', 'Hydrogen'],
      ['He', 'Helium'],
      ['Li', 'Lithium'],
      ['Be', 'Beryllium'],
      ['B', 'Boron'],
      ['C', 'Carbon'],
      ['N', 'Nitrogen'],
      ['O', 'Oxygen'],
      ['F', 'Fluorine'],
      ['Ne', 'Neon'],
      ['Na', 'Sodium'],
      ['Mg', 'Magnesium'],
      ['Al', 'Aluminum (aluminium)'],
      ['Si', 'Silicon'],
      ['P', 'Phosphorus'],
      ['S', 'Sulfur'],
      ['Cl', 'Chlorine'],
      ['Ar', 'Argon'],
      ['K', 'Potassium'],
      ['Ca', 'Calcium'],
    ],
  },
  {
    id: 'the-solar-system',
    topic: 'Science',
    name: 'The Solar System',
    description: 'The planets, their records and a few neighbors.',
    cards: [
      ['Planet closest to the Sun', 'Mercury'],
      ['Hottest planet', 'Venus'],
      ['The Red Planet', 'Mars'],
      ['Largest planet', 'Jupiter'],
      ['Planet with the Great Red Spot', 'Jupiter'],
      ['Planet best known for its rings', 'Saturn'],
      ['Planet that spins on its side', 'Uranus'],
      ['Planet farthest from the Sun', 'Neptune'],
      ['Number of planets in the solar system', '8'],
      ['Dwarf planet reclassified in 2006', 'Pluto'],
      ['Largest moon in the solar system', 'Ganymede (Jupiter)'],
      ['Largest moon of Saturn', 'Titan'],
      ['Region of rocky bodies between Mars and Jupiter', 'The asteroid belt'],
      ['Time sunlight takes to reach Earth', 'About 8 minutes'],
      ['The galaxy we live in', 'The Milky Way'],
    ],
  },
  {
    id: 'the-human-body',
    topic: 'Science',
    name: 'The Human Body',
    description: 'Organs, bones and blood: the basics.',
    cards: [
      ['Largest organ of the body', 'The skin'],
      ['Largest internal organ', 'The liver'],
      ['Longest bone', 'The femur (thigh bone)'],
      ['Smallest bone', 'The stapes (in the middle ear)'],
      ['Number of bones in an adult', '206'],
      ['Number of chambers in the heart', '4'],
      ['Pairs of ribs', '12'],
      ['Teeth in a full adult set', '32'],
      ['Organs that filter blood to make urine', 'The kidneys'],
      ['Where most nutrients are absorbed', 'The small intestine'],
      ['Organ that makes insulin', 'The pancreas'],
      ['Muscle that drives breathing', 'The diaphragm'],
      ['Blood cells that carry oxygen', 'Red blood cells'],
      ['Blood cells that fight infection', 'White blood cells'],
      ['Blood vessels that carry blood away from the heart', 'Arteries'],
    ],
  },

  // ---------------------------------------------------------------- Math
  {
    id: 'squares-1-to-20',
    topic: 'Math',
    name: 'Squares from 1 to 20',
    description: 'Know them by heart for quick mental math.',
    cards: Array.from({ length: 20 }, (_, i): [string, string] => [
      `${i + 1}²`,
      String((i + 1) ** 2),
    ]),
  },
  {
    id: 'common-derivatives',
    topic: 'Math',
    name: 'Common Derivatives',
    description: 'The rules and derivatives used most in calculus.',
    cards: [
      ['d/dx of a constant c', '0'],
      ['d/dx xⁿ', 'n·xⁿ⁻¹'],
      ['d/dx √x', '1/(2√x)'],
      ['d/dx eˣ', 'eˣ'],
      ['d/dx aˣ', 'aˣ·ln a'],
      ['d/dx ln x', '1/x'],
      ['d/dx sin x', 'cos x'],
      ['d/dx cos x', '−sin x'],
      ['d/dx tan x', 'sec²x'],
      ['d/dx arcsin x', '1/√(1 − x²)'],
      ['d/dx arctan x', '1/(1 + x²)'],
      ['Product rule: (fg)′', 'f′g + fg′'],
      ['Quotient rule: (f/g)′', '(f′g − fg′)/g²'],
      ['Chain rule: f(g(x))′', 'f′(g(x))·g′(x)'],
    ],
  },

  // ---------------------------------------------------------------- History
  {
    id: 'world-history-dates',
    topic: 'History',
    name: 'World History: Key Dates',
    description: 'The year of 18 turning points, from Rome to Mandela.',
    cards: [
      ['Fall of the Western Roman Empire', '476'],
      ['Battle of Hastings', '1066'],
      ['Magna Carta sealed', '1215'],
      ['Columbus reaches the Americas', '1492'],
      ['Luther’s Ninety-five Theses', '1517'],
      ['US Declaration of Independence', '1776'],
      ['Storming of the Bastille', '1789'],
      ['Battle of Waterloo', '1815'],
      ['End of the American Civil War', '1865'],
      ['Start of World War I', '1914'],
      ['Russian Revolution', '1917'],
      ['Wall Street Crash', '1929'],
      ['Start of World War II', '1939'],
      ['End of World War II', '1945'],
      ['First Moon landing', '1969'],
      ['Fall of the Berlin Wall', '1989'],
      ['Dissolution of the Soviet Union', '1991'],
      ['Nelson Mandela elected president of South Africa', '1994'],
    ],
  },

  // ---------------------------------------------------------------- Technology
  {
    id: 'http-status-codes',
    topic: 'Technology',
    name: 'HTTP Status Codes',
    description: 'The codes every web developer meets.',
    cards: [
      ['200', 'OK'],
      ['201', 'Created'],
      ['204', 'No Content'],
      ['301', 'Moved Permanently'],
      ['302', 'Found'],
      ['304', 'Not Modified'],
      ['400', 'Bad Request'],
      ['401', 'Unauthorized'],
      ['403', 'Forbidden'],
      ['404', 'Not Found'],
      ['405', 'Method Not Allowed'],
      ['409', 'Conflict'],
      ['418', 'I’m a teapot'],
      ['429', 'Too Many Requests'],
      ['500', 'Internal Server Error'],
      ['502', 'Bad Gateway'],
      ['503', 'Service Unavailable'],
      ['504', 'Gateway Timeout'],
    ],
  },
  {
    id: 'git-commands',
    topic: 'Technology',
    name: 'Git Commands',
    description: 'Everyday Git, from init to push.',
    cards: [
      ['Start a new repository here', 'git init'],
      ['Copy a remote repository', 'git clone <url>'],
      ['Show what has changed and what is staged', 'git status'],
      ['Stage a file for the next commit', 'git add <file>'],
      ['Record the staged changes', 'git commit -m "message"'],
      ['Show unstaged changes, line by line', 'git diff'],
      ['Show the commit history', 'git log'],
      ['Create a branch', 'git branch <name>'],
      ['Switch to a branch', 'git switch <name>'],
      ['Merge a branch into the current one', 'git merge <name>'],
      ['Download remote changes without merging them', 'git fetch'],
      ['Download and merge remote changes', 'git pull'],
      ['Upload your commits', 'git push'],
      ['Put uncommitted changes aside for later', 'git stash'],
      ['Undo a commit with a new commit', 'git revert <commit>'],
    ],
  },
]

/** Every Library deck: the starter decks first in their topics, then the rest. */
export const LIBRARY: LibraryDeck[] = TOPICS.flatMap((t) =>
  [...fromStarter, ...DECKS].filter((d) => d.topic === t),
)

const STARTER_NAMES = new Set(STARTER.map((w) => w.name))

/**
 * Where a deck goes by default: languages and starter decks in the workspace named before the
 * colon ("English to French: Essentials" in English to French), the rest under their topic.
 */
export function suggestedWorkspace(deck: LibraryDeck): string {
  const [prefix, rest] = deck.name.split(/: (.*)/s)
  if (rest && (deck.topic === 'Languages' || STARTER_NAMES.has(prefix!))) return prefix!
  return deck.topic
}

/** The deck's name in a workspace: without the workspace's name before the colon. */
export function deckNameIn(deck: LibraryDeck, workspace: string): string {
  const [prefix, rest] = deck.name.split(/: (.*)/s)
  return rest && prefix!.toLowerCase() === workspace.toLowerCase() ? rest : deck.name
}

/** Lowercase, accents off, readings left out: for matching search words. */
export function searchable(text: string): string {
  return rubyBase(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}

/** The built-in decks and the published ones, in topic order (a published deck after the
 * built-in ones of its topic). A published deck with an unknown topic is left out. */
export function withPublished(published: PublishedDeck[]): LibraryDeck[] {
  const extra: LibraryDeck[] = published
    .filter((d) => (TOPICS as string[]).includes(d.topic))
    .map((d) => ({
      id: d.id,
      topic: d.topic as Topic,
      name: d.name,
      description: d.description,
      cards: d.cards,
      published: true,
    }))
  return TOPICS.flatMap((t) => [...LIBRARY, ...extra].filter((d) => d.topic === t))
}

export interface LibraryMatch {
  deck: LibraryDeck
  /** A card that matched when the deck's name and description didn't. */
  card?: LibraryDeck['cards'][number]
}

/** The decks that match every word of `query`, in their name, topic, description or cards. */
export function searchLibrary(
  query: string,
  topic?: Topic,
  decks: LibraryDeck[] = LIBRARY,
): LibraryMatch[] {
  const words = searchable(query).split(/\s+/).filter(Boolean)
  const out: LibraryMatch[] = []
  for (const deck of decks) {
    if (topic && deck.topic !== topic) continue
    const about = searchable(`${deck.name} ${deck.topic} ${deck.description}`)
    if (words.every((w) => about.includes(w))) {
      out.push({ deck })
      continue
    }
    const all = searchable(deck.cards.map(([f, b]) => `${f} ${b}`).join(' '))
    if (!words.every((w) => about.includes(w) || all.includes(w))) continue
    const card = deck.cards.find(([f, b]) => {
      const text = searchable(`${f} ${b}`)
      return words.some((w) => text.includes(w))
    })
    out.push({ deck, card })
  }
  return out
}
