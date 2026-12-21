# Maple

A simple flashcard app for the web: write cards, study them, and Maple puts the ones you miss first.

**Status:** live: workspaces, decks, cards, Study (Type, Choose, Flip), Claude-checked typed answers and CSV export.

**Live:** https://getmaple.cards (production; `www.getmaple.cards` redirects there) · https://preview-z2xv--maple.amplify.app (preview)

## Stack

| Area | Choice | Where |
|---|---|---|
| Frontend | Vue 3, Vite, Tailwind CSS 4, Lucide icons (`@lucide/vue`) | `src/` |
| Hosting, Postgres database, sign-in | AWS Amplify Gen 3 | `amplify.jsonc`, `migrations/` |
| Python API | AWS Lambda (Python 3.13) behind an API Gateway HTTP API, deployed with AWS SAM | `api/` |
| Accounts | Phone number only: Amazon Cognito (passwordless SMS codes), AWS End User Messaging Notify (sends the texts), DynamoDB (account records) | `api/` |
| Design | Responsive web first | |

Amplify Gen 3 runs no Python, so the Python API is its own SAM stack, one per environment. The web app finds it through `VITE_API_URL`.

### Phone sign-in

People sign up and sign in with a US phone number and a texted code. There are no passwords.

1. The web app posts the number to `POST /auth/start`. The API checks that it's a US number, then asks Cognito to sign the user up (a new number) or start an SMS sign-in (an existing one).
2. Cognito generates the code, encrypts it with the stack's KMS key and invokes the custom SMS sender (`api/sms/sms_sender.py`). The sender decrypts it and texts it through Notify, from AWS-managed numbers ("Maple: your one-time verification code is …").
3. The user enters the code. `POST /auth/verify` returns Cognito tokens and the account, which the API records in DynamoDB.
4. The web app keeps the tokens and the account in `localStorage` (`maple.session`), so the next visit starts signed in. Access tokens last an hour and are refreshed through `POST /auth/refresh`. Refresh tokens last 90 days and rotate on every refresh. `GET /me` (behind the Cognito JWT authorizer) syncs the account.

The Cognito app client has a secret that only the API holds, so codes can only be requested through the API. The Notify configuration (`notify-1b54fedb73ee4e129e4cf822f42339b3`, display name "Mochi", Basic tier; to be replaced by `notify-e6d3b0299df742bfa7ab8e3663963efb`, "Maple", once AWS verifies that name) sends to US numbers only. Both environments share it, and it was created with the CLI because CloudFormation has no resource for it. Notify caps texts per number per day, so don't burn them while testing.

## Branches and environments

| Branch | Amplify environment | Python API stack | Purpose |
|---|---|---|---|
| `dev` | `preview` | `maple-api-preview` | Integration and testing |
| `main` | `production` | `maple-api-production` | Live site |

Work lands on `dev` first. To release, merge `dev` into `main` and push (no pull requests).

## Setup

Requirements: Node.js 22.12 or later, AWS CLI v2 (latest, for `aws amplifygen3`), [uv](https://docs.astral.sh/uv/), the AWS SAM CLI (`uv tool install aws-sam-cli`), and Docker for the local Amplify backend.

AWS access is through [direnv](https://direnv.net/): `.envrc` selects the `maple` profile (IAM user `maple-dev` in the Maple account, 940895147530). When the session expires:

```sh
aws login --profile maple
```

Install dependencies:

```sh
npm install
(cd api && uv sync)
```

## Develop

```sh
aws amplifygen3 local run   # local Postgres + sign-in (Docker) and the Vite dev server
npm run test:unit           # frontend tests (Vitest)
npm run lint
(cd api && uv run pytest)   # Python API tests
```

To point the local app at the Python API, put `VITE_API_URL=<ApiUrl>` in `.env.local` (git-ignored).

Schema changes are new files in `migrations/` (`aws amplifygen3 local migration create --description "..."`). Never edit one that has been applied.

## Deploy

Everything deploys automatically with GitHub Actions (`.github/workflows/deploy.yml`):

- a push to `dev` deploys to `preview` (Python API stack `maple-api-preview`, then the web app)
- a push to `main` deploys to `production` (Python API stack `maple-api-production`, then the web app)

Each run first type-checks and tests the frontend and runs the Python API tests; it deploys only if they pass. The web app deploys only after its Python API deployed. Other branches don't deploy. Check `preview` before merging to `main`. The workflow signs in to AWS through GitHub OIDC as the `maple-github-deploy` role, so no AWS keys are stored in GitHub.

To deploy the Python API from your machine:

```sh
cd api && sam build && sam deploy --config-env preview
```

To deploy the web app from your machine without pushing (uploads the local files):

```sh
aws amplifygen3 deploy                  # preview
aws amplifygen3 deploy -e production    # production
```

The web app reads the API URL at build time. After an API's URL changes, update it and redeploy the site:

```sh
aws amplifygen3 var set VITE_API_URL <ApiUrl> -e preview
```

## Docs

- Email: mail to privacy@getmaple.cards and admin@getmaple.cards is forwarded to one inbox by the `maple-mail` stack in `infra/mail/` (SES receiving, a private S3 bucket, a forwarder Lambda, and the MX/DKIM records). Deployed by hand with an admin role; see its `samconfig.toml`.

- AWS permissions in `docs/aws/`:
  - [`maple-dev` user: Amplify](docs/aws/maple-dev-policy.json)
  - [`maple-dev` user: Python API deploys](docs/aws/maple-api-deploy-policy.json)
  - [`maple-dev` user: read-only console panels (plan, usage)](docs/aws/maple-dev-console-readonly-policy.json)
  - [CloudFormation deploy role for the Python API](docs/aws/maple-api-cfn-deploy-policy.json) ([trust](docs/aws/maple-api-cfn-deploy-trust.json))
  - [SAM artifacts bucket policy](docs/aws/maple-sam-artifacts-bucket-policy.json)
  - [GitHub Actions deploy role trust](docs/aws/maple-github-deploy-trust.json) (permissions: `MapleDevAccess`, `MapleApiDeploy`)
