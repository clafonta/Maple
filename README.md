# Mochi

A spaced-repetition flashcard app for the web, with Anki import and export. Scheduling uses FSRS.

**Status:** planning. There is no application code yet.

## Planned stack

| Area | Choice |
|---|---|
| Frontend | Vue.js, Vite, Tailwind CSS, Lucide icons |
| Design | Responsive web first |
| Hosting, database, sign-in, APIs | AWS Amplify Gen 3 |

## Branches and environments

| Branch | Amplify environment | Purpose |
|---|---|---|
| `dev` | `preview` | Integration and testing |
| `main` | `production` | Live site |

Work lands on `dev` first, then goes to `main` by pull request.

## Docs

- [Anki interoperability spec](docs/anki-interop.md)
- [IAM policy for the project's AWS user](docs/aws/mochi-dev-policy.json)
