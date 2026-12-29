import type { Slug } from './guides'

// The homepage, the AI page and their Markdown copies share this text. The tool list is checked
// against packages/operations/registry.ts in tests/site.test.ts.
export const tagline = 'An AI-native second brain for your life'
export const audiences = [
  [
    'Just you',
    'Write, plan and search by meaning in Studio, with no chat model or AI account.',
    'start',
  ],
  [
    'Just your agents',
    'Use it as long-term memory for AI. Agents store and find typed, linked records through MCP or the API, and you never have to open Studio day to day.',
    'api',
  ],
  [
    'Both of you',
    'Share the same notes, people and plans. You choose what each agent can see and change.',
    'permissions',
  ],
] as const satisfies readonly (readonly [string, string, Slug])[]
export const retrieval = [
  [
    'Meaning',
    'A model bundled with Lifebase turns each passage into a vector. pgvector finds the closest ones, even when no words match.',
  ],
  ['Words', 'PostgreSQL full-text search finds the exact terms you typed.'],
  ['Near misses', 'Trigram matching finds titles despite typos and partial names.'],
] as const
export const database = [
  [
    'One database to run',
    'Records, relations, permissions and vectors live together in PostgreSQL. There is no separate vector service to run, sync or back up.',
  ],
  [
    'Indexed for speed',
    'The built-in model uses an HNSW index, which finds close matches without comparing every passage. Other vector sizes use exact search.',
  ],
  [
    'Private by default',
    'The bundled model runs on your server, offline and with no API key. Search sends nothing out unless you choose an outside provider.',
  ],
  [
    'Only what the reader may see',
    'Search filters results by permission before returning them, for people and agents alike.',
  ],
  [
    'Bring your own PostgreSQL',
    'The Docker setup includes pgvector. You can also connect a PostgreSQL 17 server that has the extension.',
  ],
  [
    'Kept up to date',
    'A queue indexes each change in the background. Switch models and Lifebase rebuilds the index while text search keeps working.',
  ],
] as const
export const tools = [
  ['search_records', 'Search by meaning, words and near spelling'],
  ['query_records', 'Filter and sort records by their fields'],
  ['get_record', 'Read one record with its fields, document and links'],
  ['create_record', 'Save a note, task, person or any other record'],
  ['update_record', 'Change a record, with conflict checks'],
  ['archive_record', 'Move a record to Trash without granting general edits'],
  ['list_objects', 'See which collections and fields exist'],
  ['define_object', 'Create or change a collection'],
  ['resolve_codex', 'Get the approved coding standards for a file'],
  ['run_module', 'Create a checklist or shopping list from a saved version'],
] as const
export const controls = [
  [
    'Its own access',
    'Give each agent a key or OAuth connection limited to certain collections, fields and actions.',
  ],
  [
    'A record of what it did',
    'The audit log lists the MCP operations an agent ran and the calls that were refused.',
  ],
  [
    'Changes you approve',
    'Agents that run inside Lifebase propose changes. Nothing is saved until you accept it.',
  ],
  ['A way back', 'Edits add to a record’s history, so you can compare and restore earlier versions.'],
  ['An off switch', 'Set an expiry, limit usage, or suspend and revoke a connection at any time.'],
  ['Money stays separate', 'Finance records are not sent to outside AI providers unless you opt in.'],
] as const
export const photos = [
  [
    'A list you check first',
    'Photograph an open box and a model lists what it sees. Fix names and counts, remove mistakes, then save everything together.',
  ],
  [
    'A model of its own',
    'Use your chat model, or choose a stronger one just for photos. Lifebase checks that it can see a picture before saving the setting.',
  ],
  [
    'Sent only when you ask',
    'Your browser shrinks the photo and removes its location first. It then goes to the provider you chose.',
  ],
] as const
export const photosNote =
  'You need a model that accepts images; none is bundled. It can miss or misname things.'
export const limits = [
  'Written answers need a chat model. Without one, Ask AI returns matching excerpts.',
  'An agent limited to certain fields gets text matching instead of search by meaning, so hidden fields cannot influence its results.',
  'If you choose an outside embedding provider, it receives the text of the pages in your workspace, except finance records unless you opt in. The bundled model sends nothing.',
  'An assistant you connect with write access saves its changes directly. Give it read-only access if you want to make the changes yourself.',
] as const
export const aiQuestions = [
  [
    'What makes Lifebase AI-native?',
    'Search by meaning, agent access and agent permissions are part of the core, not a paid add-on. Every record is structured and linked, so an agent can work with it as easily as you can.',
  ],
  [
    'Can I use Lifebase only as memory for AI agents?',
    'Yes. Set up the owner account once, then give your agents scoped keys. They can create, search and update records through MCP or the REST API without anyone using Studio.',
  ],
  [
    'Can I use it without any AI?',
    'Yes. Notes, tasks, views and phone sync need no chat model. Search by meaning runs locally, and you can use the rest on its own.',
  ],
  [
    'Which AI assistants can connect?',
    'Any client that supports remote MCP servers over streamable HTTP, using OAuth or an API key. Other tools can use the REST API, SDK or command line.',
  ],
  [
    'Do I need a separate vector database?',
    'No. Lifebase uses pgvector inside the same PostgreSQL database as your records. The Docker setup includes it.',
  ],
  [
    'Is my data sent to an AI company?',
    'Not by default. The bundled search model runs on your server. Data leaves only if you choose an outside model or connect an outside assistant.',
  ],
] as const
