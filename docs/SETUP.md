# Setup and Local Development

This guide covers installation, provider configuration, and local operation for
the AI Scam Shield proof of concept.

## Prerequisites

- Node.js 20 or newer. The committed Vite 5 setup is compatible with Node 20.12.
- npm.
- A Trigger.dev account and development key for the full worker-backed flow.
- An API key for at least one supported LLM provider. An LLM provider key is
  required for analysis.

If dependencies are replaced with a newer Vite release, that release may require
Node 20.19 or newer. Keep the committed `web-ui/package-lock.json` when using the
current setup.

## Installation

Run these commands from the repository root:

```bash
npm run setup
cp .env.example .env
```

`npm run setup` installs the root dependencies and the React/Vite dependencies in
`web-ui/`. The frontend already exists; do not scaffold another Vite project.

## Environment Configuration

Edit `.env` with the recommended Gemini and Tesseract configuration:

```dotenv
GEMINI_API_KEY=<your_gemini_api_key>
LLM_PROVIDER=gemini
OCR_PROVIDER=tesseract
TRIGGER_SECRET_KEY=<your_trigger_development_key>
```

`TRIGGER_SECRET_KEY` enables the Trigger.dev development worker. At least one
LLM provider key is required for analysis; Tesseract is local and free, so it
does not require an API key.

The complete set of supported environment variables is:

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Gemini LLM credentials |
| `GROQ_API_KEY` | Optional Groq LLM credentials |
| `OPENAI_API_KEY` | Optional OpenAI LLM or OCR credentials |
| `LLM_PROVIDER` | Use `gemini` to attempt Gemini first when keyed; otherwise fallback order applies |
| `OCR_PROVIDER` | Screenshot OCR: `tesseract` or `openai` |
| `TRIGGER_SECRET_KEY` | Trigger.dev development key |

Restart the application after changing `.env`.

## Provider Options

### Gemini and Tesseract (recommended)

```dotenv
GEMINI_API_KEY=<your_gemini_api_key>
LLM_PROVIDER=gemini
OCR_PROVIDER=tesseract
```

Get a Gemini key from Google AI Studio. Gemini supplies explanations and
Tesseract performs screenshot OCR locally.

### Groq and Tesseract

```dotenv
GROQ_API_KEY=<your_groq_api_key>
LLM_PROVIDER=groq
OCR_PROVIDER=tesseract
```

Groq is an optional LLM alternative. Obtain its key from the Groq console.

### OpenAI

```dotenv
OPENAI_API_KEY=<your_openai_api_key>
LLM_PROVIDER=openai
OCR_PROVIDER=openai
```

OpenAI is an optional, paid alternative for explanations and OCR. When
`OCR_PROVIDER=openai`, `OPENAI_API_KEY` is required; otherwise the API uses
Tesseract.

`LLM_PROVIDER` defaults to `gemini`. When it is `gemini` (including the default)
and `GEMINI_API_KEY` is set, the client attempts Gemini first. Otherwise—such as
when Gemini is not keyed or `LLM_PROVIDER` is `groq` or `openai`—it attempts
Groq when `GROQ_API_KEY` is set, then OpenAI when `OPENAI_API_KEY` is set.
After a Gemini failure, the same Groq-then-OpenAI fallback order applies. The
local API fallback replaces an unavailable or slow Trigger.dev worker, but it
still requires a configured LLM provider. Without a provider, the API returns
`AI_SCAN_UNAVAILABLE`.

## Run the Application

For the recommended full local stack, run:

```bash
npm run doctor
npm run start
```

`npm run start` runs the Trigger.dev worker, Express API, and Vite frontend
together. Open the frontend at `http://127.0.0.1:5173/`. The API listens on
`http://localhost:3000`.

Stop the stack with `Ctrl+C` in the terminal running `npm run start`. Do not run
the same service twice.

## Run Services Separately

Use separate terminals when debugging individual services:

```bash
# Terminal 1: Trigger.dev worker
npm run dev

# Terminal 2: Express API
npm run api

# Terminal 3: Vite frontend
npm run web
```

The frontend calls `http://localhost:3000/api/analyze`. Running only the API and
frontend is also supported:

```bash
npm run api
npm run web
```

When the worker is unavailable or slow, the API performs the analysis locally so
the frontend can still return a result. This local API fallback still requires a
configured LLM provider; without one, the API returns `AI_SCAN_UNAVAILABLE`.

## Verify the Setup

Run the setup checks and TypeScript/frontend build:

```bash
npm run doctor
npm run build
curl http://localhost:3000/api/health
```

The doctor requires Node.js, both dependency directories, and `.env`. Missing
provider or Trigger.dev credentials are reported as warnings, not required
setup failures, but an LLM provider key is required before analysis can work. A
successful health check returns the API status; without a provider it reports a
degraded status.

For a command-line analysis smoke test, start the Trigger.dev worker with
`npm run dev` (or `npm run start`) and set `TRIGGER_SECRET_KEY` to a Trigger.dev
development key. This command does not use the Express API:

```bash
npm run test:single -- "URGENT: Send $1,200 by e-Transfer immediately."
```

## Troubleshooting

| Problem | Resolution |
| --- | --- |
| Port 3000 or 5173 is already in use | Stop the older development terminal, then restart one clean stack. |
| Trigger.dev runs remain queued | Stop old worker terminals and run `npm run start` once. |
| Trigger.dev cache reports `ENOENT` | Stop the worker, move `.trigger` to `.trigger-stale`, then restart. |
| A provider key is missing | Add a supported provider key to `.env` and restart. The API returns `AI_SCAN_UNAVAILABLE` until an LLM provider is configured. |
| Frontend dependencies are missing | Run `npm run setup` from the repository root. |
| Vite reports an incompatible Node version | Use Node 20.12 with the committed Vite 5 lockfile; newer Vite versions may require Node 20.19+. |
| Analysis is slow | The API falls back locally if Trigger.dev times out or is unavailable, but the local fallback still requires a configured LLM provider. |

## Credential Safety

- Keep real credentials only in the local `.env` file; it is ignored by Git.
- Use blank placeholders in `.env.example` and documentation.
- Never paste API keys or Trigger.dev keys into source code, screenshots, chat,
  or committed files.
- Rotate any credential that was exposed, then update `.env` and restart the
  services.
