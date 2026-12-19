// The starter workspaces device-only Maple begins with, the same as an account's.
// A copy of STARTER in api/src/maple_api/starter.py: change both together.

export interface StarterWorkspace {
  name: string
  decks: { name: string; description: string; cards: [front: string, back: string][] }[]
}

export const STARTER: StarterWorkspace[] = [
  {
    name: 'English to Spanish',
    decks: [
      {
        name: 'Simple',
        description: 'Everyday words and phrases.',
        cards: [
          ['Hello', 'Hola'],
          ['Thank you', 'Gracias'],
          ['Please', 'Por favor'],
          ['Good morning', 'Buenos días'],
          ['Goodbye', 'Adiós'],
          ['How are you?', '¿Cómo estás?'],
          ['Water', 'El agua'],
          ['The house', 'La casa'],
          ['The dog', 'El perro'],
          ['To eat', 'Comer'],
        ],
      },
      {
        name: 'Advanced',
        description: 'Idioms, the subjunctive and compound tenses.',
        cards: [
          ['I hope you feel better.', 'Espero que te sientas mejor.'],
          ["As soon as I arrive, I'll call you.", 'En cuanto llegue, te llamo.'],
          ['I would have gone if I had known.', 'Habría ido si lo hubiera sabido.'],
          ['They had already left when we arrived.', 'Ya se habían ido cuando llegamos.'],
          ["Even if it rains, we'll go out.", 'Aunque llueva, saldremos.'],
          ['I miss you.', 'Te extraño. (In Spain: Te echo de menos.)'],
          ["It's no big deal.", 'No es para tanto.'],
          ['To realize', 'Darse cuenta de'],
          ['To get used to', 'Acostumbrarse a'],
          ['To make a decision', 'Tomar una decisión'],
        ],
      },
    ],
  },
  {
    name: 'English to Japanese',
    decks: [
      {
        name: 'Simple',
        description: 'Everyday words and phrases, with readings over the kanji.',
        cards: [
          ['Hello', 'こんにちは'],
          ['Thank you', 'ありがとう'],
          ['Please', 'お 願[ねが]いします'],
          ['Good morning', 'おはようございます'],
          ['Goodbye', 'さようなら'],
          ['Excuse me', 'すみません'],
          ['Water', '水[みず]'],
          ['Cat', '猫[ねこ]'],
          ['Japan', '日本[にほん]'],
          ['To eat', '食[た]べる'],
        ],
      },
      {
        name: 'Advanced',
        description: 'Set phrases, polite forms and experience with ～たことがある.',
        cards: [
          ['Nice to meet you.', 'はじめまして。'],
          ["I'm looking forward to it.", '楽[たの]しみにしています。'],
          ['I have been to Japan before.', '日本[にほん]に 行[い]ったことがあります。'],
          ["It can't be helped.", '仕方[しかた]がない。'],
          ['Take care of yourself. (to someone unwell)', 'お 大事[だいじ]に。'],
          ['I want to eat sushi.', '寿司[すし]が 食[た]べたいです。'],
          ["I don't understand Japanese well.", '日本語[にほんご]がよく 分[わ]かりません。'],
          ['Thank you for your hard work.', 'お 疲[つか]れ 様[さま]でした。'],
          ['Could you say that once more, please?', 'もう 一度[いちど] 言[い]ってください。'],
          ['To get used to', '慣[な]れる'],
        ],
      },
    ],
  },
  {
    name: 'Organic Chemistry',
    decks: [
      {
        name: 'Lecture 1',
        description: 'Structure and bonding.',
        cards: [
          ['Hybridization of a carbon with four single bonds', 'sp³ (tetrahedral, 109.5°)'],
          ['Bond angle around an sp² carbon', '120° (trigonal planar)'],
          ['Hybridization of each carbon in a C≡C triple bond', 'sp (linear, 180°)'],
          ['A pi (π) bond forms from…', 'Side-by-side overlap of p orbitals'],
          [
            'Formula for formal charge',
            'Valence electrons − nonbonding electrons − ½ bonding electrons',
          ],
          ['Functional group R–OH', 'Alcohol'],
          ['Functional group R–C(=O)–R′, a C=O between two carbons', 'Ketone'],
          ['Which is more electronegative, carbon or oxygen?', 'Oxygen'],
        ],
      },
      {
        name: 'Lecture 2',
        description: 'Alkanes, conformations and stereochemistry.',
        cards: [
          ['General formula of an acyclic alkane', 'CₙH₂ₙ₊₂'],
          ['IUPAC name of CH₃CH₂CH₂CH₃', 'Butane'],
          ['Name prefix for a five-carbon parent chain', 'Pent-'],
          [
            'Most stable conformation of butane, about the C2–C3 bond',
            'Anti (the methyl groups 180° apart)',
          ],
          ['Most stable conformation of cyclohexane', 'Chair'],
          ['Position large substituents prefer on a cyclohexane chair', 'Equatorial'],
          ['A carbon bonded to four different groups', 'A chirality center (stereocenter)'],
          ['Stereoisomers that are non-superimposable mirror images', 'Enantiomers'],
          ['Stereoisomers that are not mirror images', 'Diastereomers'],
          ['In Cahn–Ingold–Prelog rules, priority goes first by…', 'Higher atomic number'],
        ],
      },
    ],
  },
]
