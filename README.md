# AI Scam Shield

AI Scam Shield is a local fraud-detection proof of concept that helps people
spot suspicious messages, emails, and screenshots before they act on them. It
combines LLM-backed scam analysis with auditable evidence and remains usable
with a local fallback when the Trigger.dev worker is unavailable.

## What It Does

The app accepts message text or screenshot input, extracts useful entities,
analyzes scam indicators, and returns an auditable risk assessment with a
plain-language explanation. It is a proof of concept, not a production fraud
prevention service.

## Why was this created?

Got really tired of the amount of scam messages I was getting through my phone

## Demo recording

https://github.com/user-attachments/assets/a3525284-2b9b-439f-b43f-8f732ab0d085


## Key Features

- LLM scam decisions and risk scores grounded in extracted evidence and risk
  memory
- Gemini analysis by default, with Groq and OpenAI also supported
- Tesseract screenshot OCR by default, with OpenAI OCR as an optional provider
- Trigger.dev orchestration with an Express local fallback
- Exact-message caching and local JSON Risk Objects for risk memory
- React and Vite browser interface for local demonstrations

## How It Works

1. The API receives message text or an uploaded screenshot.
2. Entity extraction identifies relevant people, organizations, links, amounts,
   and scam signals.
3. The analysis LLM produces the scam decision and risk score from the
   extracted evidence and relevant risk memory; verified memory can reuse a
   prior human-reviewed decision.
4. Transfer matching alone uses deterministic weighted scoring for amount,
   recipient, and timing.
5. The Trigger.dev workflow coordinates the preferred path; the API runs the
   same workflow locally if the worker is slow or unavailable.

## Quick Start

Use Node.js 20 or newer from the project root:

```bash
npm run setup
cp .env.example .env
npm run doctor
npm run start
```

The recommended local configuration uses Gemini and Tesseract:

```dotenv
GEMINI_API_KEY=
TRIGGER_SECRET_KEY=
LLM_PROVIDER=gemini
OCR_PROVIDER=tesseract
```

At least one supported LLM API key (`GEMINI_API_KEY`, `GROQ_API_KEY`, or
`OPENAI_API_KEY`) is required for analysis; Gemini is recommended. Tesseract
OCR does not require an API key. A Trigger.dev development key enables the
preferred worker-orchestrated path, while the local API fallback still
requires an LLM provider. Open `http://localhost:5173` after the app starts.

## Commands

| Command | Purpose |
|---|---|
| `npm run setup` | Install backend and frontend dependencies |
| `npm run doctor` | Check Node, dependencies, `.env`, and providers |
| `npm run start` | Start the worker, API, and frontend together |
| `npm run dev` | Start only the Trigger.dev worker |
| `npm run api` | Start only the Express API |
| `npm run web` | Start only the React frontend |
| `npm run build` | Type-check and build the backend and frontend |
| `npm run test:single -- "message"` | Analyze one message through Trigger.dev |
| `npm run test:scenarios` | Run the bundled test scenarios |

## Technology

- React + Vite 5 frontend
- Express + TypeScript API
- Trigger.dev 4.4.6 orchestration
- Gemini, Groq, or OpenAI LLM providers
- Tesseract or OpenAI OCR providers
- Local JSON storage in `risk_objects/*.json`

## Documentation

- [Setup and Local Development](docs/SETUP.md) — installation, configuration,
  providers, operation, and troubleshooting
- [Architecture](docs/ARCHITECTURE.md) — components, analysis flow, scoring,
  caching, orchestration, and production considerations
- [Demo](docs/DEMO.md) — a repeatable presentation flow and sample scenarios

## Current Limitations

This is a local POC. It does not yet provide durable database storage,
authentication, rate limiting, encrypted secret management, formal evaluation
datasets, production monitoring, regulatory review, or integration with real
payment systems. Run only one development stack at a time to avoid queued runs
and port conflicts.

## Security



- Copy `.env.example` to `.env`; never commit `.env` or real credentials.
- Keep API keys and Trigger.dev keys in environment variables only.
- Treat generated Risk Objects as local sensitive data and review them before
  sharing logs or screenshots.
- Scam classification and risk scoring come from the analysis LLM (or a
  verified-memory decision), while transfer matching uses deterministic
  weighted scoring; neither is an authorization decision.
  
