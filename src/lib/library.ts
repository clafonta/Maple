// The Library: ready-made decks anyone can browse and copy into a workspace. They belong to no
// one, and a copy is the user's own to change. Two kinds: the decks built into the app (here,
// with the starter decks) and the decks admins published from their workspaces (GET /library,
// api/src/maple_api/library.py), which the Library page adds with withPublished().

import type { CardStyle, PublishedDeck } from './types'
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
  /** Stable, for links: /library/<id>. */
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
  {
    id: 'biology-the-cell',
    topic: 'Science',
    name: 'Biology: The Cell',
    description: 'Organelles and what they do, plus the basics of how cells divide and move water.',
    cards: [
      ['Holds the cell’s DNA', 'Nucleus'],
      ['Makes ATP by cellular respiration', 'Mitochondria'],
      ['Build proteins', 'Ribosomes'],
      ['Membrane network studded with ribosomes', 'Rough endoplasmic reticulum'],
      ['Makes lipids and breaks down toxins', 'Smooth endoplasmic reticulum'],
      ['Modifies, sorts and ships proteins', 'Golgi apparatus'],
      ['Break down waste with digestive enzymes', 'Lysosomes'],
      ['Captures light energy in plant cells', 'Chloroplasts'],
      ['Rigid cellulose layer around a plant cell', 'Cell wall'],
      ['Large sac that stores water in a plant cell', 'Central vacuole'],
      ['Controls what enters and leaves the cell', 'Cell membrane / plasma membrane'],
      ['Network of protein fibers that shapes and moves the cell', 'Cytoskeleton'],
      ['Spot inside the nucleus where ribosomes are made', 'Nucleolus'],
      ['Jelly-like fluid inside the cell membrane, around the nucleus', 'Cytoplasm'],
      ['Cells without a nucleus, like bacteria', 'Prokaryotes'],
      ['Cells with a nucleus, like ours', 'Eukaryotes'],
      ['Division that makes two identical cells', 'Mitosis'],
      ['Division that makes four sex cells with half the chromosomes', 'Meiosis'],
      ['Movement of water across a membrane', 'Osmosis'],
      ['The cell’s energy currency', 'ATP / adenosine triphosphate'],
    ],
  },
  {
    id: 'biology-dna-and-genetics',
    topic: 'Science',
    name: 'Biology: DNA and Genetics',
    description: 'From base pairs to proteins to inheritance.',
    cards: [
      ['Molecule that carries genetic instructions', 'DNA'],
      ['Shape of a DNA molecule', 'Double helix'],
      ['Base that pairs with adenine in DNA', 'Thymine'],
      ['Base that pairs with guanine', 'Cytosine'],
      ['Base that replaces thymine in RNA', 'Uracil'],
      ['The sugar in DNA', 'Deoxyribose'],
      ['Copying DNA into RNA', 'Transcription'],
      ['Reading messenger RNA to build a protein', 'Translation'],
      ['Three bases that code for one amino acid', 'Codon'],
      ['The usual start codon', 'AUG'],
      ['Stretch of DNA that codes for a protein', 'Gene'],
      ['Chromosomes in a typical human body cell', '46'],
      ['Different versions of the same gene', 'Alleles'],
      ['An allele whose trait shows with just one copy', 'Dominant'],
      ['Having two different alleles of a gene', 'Heterozygous'],
      ['An organism’s genetic makeup', 'Genotype'],
      ['An organism’s observable traits', 'Phenotype'],
      ['A change in a DNA sequence', 'Mutation'],
      ['Monk who founded genetics by breeding pea plants', 'Gregor Mendel / Mendel'],
      [
        'Described the double helix in 1953, using Rosalind Franklin’s X-ray images',
        'Watson and Crick',
      ],
    ],
  },
  {
    id: 'neuroscience-nervous-system-and-senses',
    topic: 'Science',
    name: 'Neuroscience: The Nervous System and the Senses',
    description: 'Its divisions, reflexes and the cells that sense light and sound.',
    cards: [
      ['Nerves outside the brain and spinal cord', 'Peripheral nervous system'],
      ['Division that controls voluntary movement', 'Somatic nervous system'],
      ['Division that runs the organs without conscious control', 'Autonomic nervous system'],
      ['“Fight or flight” division', 'Sympathetic nervous system'],
      ['“Rest and digest” division', 'Parasympathetic nervous system'],
      ['Automatic response routed through the spinal cord, not the brain', 'Reflex arc'],
      ['Support cells of the nervous system', 'Glial cells / glia'],
      ['Glial cells that guard the blood-brain barrier and feed neurons', 'Astrocytes'],
      ['The brain’s immune cells', 'Microglia'],
      ['Fluid that cushions the brain and spinal cord', 'Cerebrospinal fluid'],
      ['Three membranes that wrap the brain and spinal cord', 'Meninges'],
      ['Light-sensing cells for dim light', 'Rods'],
      ['Light-sensing cells for color and detail', 'Cones'],
      ['Pit in the retina with the sharpest vision', 'Fovea'],
      ['Spiral organ of the inner ear that turns sound into signals', 'Cochlea'],
      ['Sense of the body’s position and movement', 'Proprioception'],
      ['The brain’s ability to rewire itself with experience', 'Neuroplasticity'],
      [
        'Lasting strengthening of a synapse, thought to underlie learning',
        'Long-term potentiation / LTP',
      ],
    ],
  },
  {
    id: 'neuroscience-brain-regions',
    topic: 'Science',
    name: 'Neuroscience: Brain Regions',
    description: 'The lobes, the deep structures and what each one does.',
    cards: [
      ["The brain's wrinkled outer layer of gray matter", 'Cerebral cortex'],
      ['Lobe that plans, decides and controls movement', 'Frontal lobe'],
      ['Lobe that processes touch and body position', 'Parietal lobe'],
      ['Lobe that processes vision', 'Occipital lobe'],
      ['Lobe that processes hearing and holds Wernicke’s area', 'Temporal lobe'],
      ['Strip of cortex that starts voluntary movement', 'Primary motor cortex'],
      ['Strip of cortex that receives touch from the body', 'Primary somatosensory cortex'],
      ['Area for producing speech, usually in the left frontal lobe', 'Broca’s area'],
      ['Area for understanding language, usually in the left temporal lobe', 'Wernicke’s area'],
      ['Band of fibers that joins the two hemispheres', 'Corpus callosum'],
      ['Relay for sensory signals on their way to the cortex', 'Thalamus'],
      ['Controls hunger, thirst, body temperature and the pituitary', 'Hypothalamus'],
      ['Forms new long-term memories', 'Hippocampus'],
      ['Processes fear and other emotions', 'Amygdala'],
      ['Coordinates movement, balance and timing', 'Cerebellum'],
      ['Brainstem region that controls breathing and heart rate', 'Medulla oblongata'],
      ['Brainstem region that links the cerebrum and cerebellum', 'Pons'],
      ['Region whose dopamine neurons die in Parkinson’s disease', 'Substantia nigra'],
      ['Deep structures that select and start movements', 'Basal ganglia'],
      ['Gland that makes melatonin', 'Pineal gland'],
    ],
  },
  {
    id: 'neuroscience-neurons-and-signaling',
    topic: 'Science',
    name: 'Neuroscience: Neurons and Signaling',
    description: 'How a neuron is built and how it fires: membranes, ions and synapses.',
    cards: [
      ['Cell that carries electrical signals in the nervous system', 'Neuron'],
      ['Branches that receive signals from other neurons', 'Dendrites'],
      ['Long fiber that carries signals away from the cell body', 'Axon'],
      ['Fatty sheath that speeds signals along an axon', 'Myelin'],
      ['Gaps in the myelin sheath', 'Nodes of Ranvier'],
      ['A signal jumping from node to node along a myelinated axon', 'Saltatory conduction'],
      ['Cells that make myelin in the brain and spinal cord', 'Oligodendrocytes'],
      ['Cells that make myelin in peripheral nerves', 'Schwann cells'],
      ['Junction where one neuron passes a signal to the next', 'Synapse'],
      ['Chemical messenger released at a synapse', 'Neurotransmitter'],
      ['Typical resting potential of a neuron', '-70 mV (about)'],
      ['Brief electrical impulse that travels down the axon', 'Action potential'],
      ['Ions that rush in to start an action potential', 'Sodium (Na+)'],
      ['Ions that flow out to bring the neuron back down', 'Potassium (K+)'],
      ['Pump that moves 3 sodium ions out and 2 potassium ions in', 'Sodium-potassium pump'],
      ['Ions whose entry at the axon terminal releases neurotransmitter', 'Calcium (Ca2+)'],
      ['Short time after firing when a neuron can’t fire again', 'Refractory period'],
      [
        'Neurons that carry signals from the senses to the brain',
        'Sensory neurons / afferent neurons',
      ],
      ['Neurons that carry commands out to muscles', 'Motor neurons / efferent neurons'],
      ['The brain and spinal cord together', 'Central nervous system / CNS'],
    ],
  },
  {
    id: 'neuroscience-neurotransmitters',
    topic: 'Science',
    name: 'Neuroscience: Neurotransmitters',
    description:
      'The brain’s chemical messengers, what they do and the drugs and diseases that touch them.',
    cards: [
      ['Neurotransmitter that tells skeletal muscles to contract', 'Acetylcholine'],
      ['Main excitatory neurotransmitter in the brain', 'Glutamate'],
      ['Main inhibitory neurotransmitter in the brain', 'GABA'],
      ['Main inhibitory neurotransmitter in the spinal cord', 'Glycine'],
      ['Neurotransmitter of reward and movement, lost in Parkinson’s disease', 'Dopamine'],
      ['Neurotransmitter of mood, sleep and appetite, raised by SSRIs', 'Serotonin'],
      ['Neurotransmitter of alertness and attention, from the locus coeruleus', 'Norepinephrine'],
      ['Fight-or-flight hormone released by the adrenal medulla', 'Epinephrine / adrenaline'],
      ['The body’s own opioids', 'Endorphins'],
      ['Enzyme that breaks down acetylcholine in the synapse', 'Acetylcholinesterase'],
      ['Neurotransmitter that is a gas', 'Nitric oxide'],
      ['Neurotransmitter that keeps you awake, blocked by older antihistamines', 'Histamine'],
      ['Neuropeptide that carries pain signals', 'Substance P'],
      ['Antidepressants that block serotonin reuptake', 'SSRIs'],
      ['Autoimmune disease that attacks acetylcholine receptors', 'Myasthenia gravis'],
    ],
  },
  {
    id: 'neuroscience-cranial-nerves',
    topic: 'Science',
    name: 'Neuroscience: The 12 Cranial Nerves',
    description: 'Each cranial nerve by number, with its main job.',
    cards: [
      ['Cranial nerve I', 'Olfactory (smell)'],
      ['Cranial nerve II', 'Optic (vision)'],
      ['Cranial nerve III', 'Oculomotor (most eye movements, pupil size)'],
      ['Cranial nerve IV', 'Trochlear (superior oblique: eye down and in)'],
      ['Cranial nerve V', 'Trigeminal (face sensation, chewing)'],
      ['Cranial nerve VI', 'Abducens (lateral rectus: eye outward)'],
      ['Cranial nerve VII', 'Facial (facial expression, taste at the front of the tongue)'],
      ['Cranial nerve VIII', 'Vestibulocochlear (hearing, balance)'],
      ['Cranial nerve IX', 'Glossopharyngeal (taste at the back of the tongue, swallowing)'],
      ['Cranial nerve X', 'Vagus (heart, lungs, gut)'],
      ['Cranial nerve XI', 'Accessory (shrugging, turning the head)'],
      ['Cranial nerve XII', 'Hypoglossal (tongue movement)'],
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
