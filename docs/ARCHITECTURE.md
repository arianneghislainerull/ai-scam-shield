# Architecture

## System Overview

AI Scam Shield is a proof of concept that analyzes submitted SMS, email, or pasted-message content before a customer acts. The React client sends a request to the Express API at `POST /api/analyze`. A screenshot request is converted to text before it follows the same analysis path.

The API normally starts the Trigger.dev `analyze-suspicious-message` task. It polls the resulting run for up to 30 seconds and returns its output. If Trigger.dev is unavailable, returns an unsuccessful run, or does not complete before that deadline, the API runs the cache, entity-extraction, and scam-analysis functions locally instead.

```mermaid
flowchart TD
    user[User submits message or screenshot] --> api[Express API]
    api --> input{Screenshot?}
    input -- Yes --> ocr[Extract text with OCR]
    input -- No --> workflow[Start analysis]
    ocr --> workflow

    workflow --> trigger[Trigger.dev workflow]
    trigger --> intake[Message intake]
    intake --> cache{Exact-message cache hit?}
    cache -- Yes --> cached[Reuse cached assessment]
    cache -- No --> entities[Extract normalized entities]
    entities --> analysis[Analyze scam risk with memory]
    cached --> risk[Save Risk Object]
    analysis --> risk
    risk --> coordinator[Create customer warning]

    trigger -. Failure or 30-second timeout .-> fallback[Run cache, extraction, and analysis locally]
    fallback --> localRisk[Save Risk Object without coordinator task]
    localRisk --> response
    coordinator --> response[Return risk assessment]
```

## Components

| Component | Responsibility |
| --- | --- |
| `api-server.ts` | Provides the HTTP API, OCR, Trigger.dev invocation and polling, and the local fallback. |
| `src/trigger/fraud-detection.ts` | Defines the Trigger.dev tasks and their orchestration. |
| `src/trigger/lib/entity-extraction.ts` | Uses the configured LLM to extract normalized fraud-relevant entities from untrusted message content. |
| `src/trigger/lib/scam-analysis.ts` | Retrieves risk memory, reuses an exact verified entity match when available, or asks the LLM for a structured scam assessment. |
| `src/trigger/lib/risk-memory.ts` | Maintains the exact-message cache and bounded risk-memory wiki. |
| `src/trigger/lib/risk-storage.ts` | Reads, writes, and updates JSON Risk Objects under `risk_objects/`. |
| `src/trigger/lib/llm-client.ts` | Defaults `LLM_PROVIDER` to Gemini; when that provider and key are configured it tries Gemini first, then Groq and OpenAI. Otherwise it tries Groq, then OpenAI. |

## Analysis Flow

1. The API accepts `message`, `screenshot`, and an optional `channel` (defaulting to `SMS`). It rejects requests that provide neither usable message text nor a screenshot.
2. For a screenshot, the API uses Tesseract by default. When `OCR_PROVIDER=openai` and `OPENAI_API_KEY` is configured, it uses OpenAI for OCR instead.
3. The normal path triggers `analyze-suspicious-message`, which runs `message-intake-agent`, `scam-analysis-agent`, and `coordinator-agent` sequentially with `triggerAndWait`.
4. Intake creates a short session ID and checks the exact-message cache. On a miss, it calls the entity-extraction LLM to produce normalized entities.
5. Scam analysis retrieves relevant historical cases. A human-verified exact entity fingerprint reuses its decision; otherwise the analysis LLM returns a structured assessment.
6. Scam analysis saves the completed Risk Object. The coordinator returns its explanation as the warning and `monitoringActive: true`. That field is response state only: it neither persists monitoring state nor schedules transfer monitoring; the POC invokes `evaluate-transfer-match` manually.

The final workflow response contains the session ID, scam decision, risk level and score, scam type, warning, and matched patterns.

## Decision Model

The current application does not use a deterministic rule-based point table. Both entity extraction and, except for cache or verified-memory reuse, the final scam decision are produced by an LLM through `src/trigger/lib/llm-client.ts`.

Entity extraction is constrained to a normalized schema: sender, requested amount, recipient, urgency phrases, impersonation target, payment method, secrecy, suspicious link, and information-request indicators. The scam-analysis prompt treats those entities as the primary evidence and requires `is_scam`, a 0–100 `risk_score`, `risk_level`, `scam_type`, `matched_patterns`, confidence, and a customer-facing explanation. The code rounds and bounds scores to 0–100 and accepts only `Low`, `Medium`, `High`, or `Critical` levels.

The coordinator logs a warning for `Medium`, `High`, and `Critical` risk. The LLM scam risk classification model is distinct from the deterministic transfer-match calculation in `evaluate-transfer-match`: it adds 0.4 for an exact amount match, 0.4 for an exact recipient match, and 0.2 for timing (which always matches in the POC). The resulting match score controls transfer intervention: escalate a Critical case at 0.6 or above, delay every High case, and warn on a Medium case at 0.4 or above.

## Cache and Risk Memory

The exact-message cache is stored in `risk_objects/scam_wiki.json`. It hashes the normalized channel and message text with SHA-256. Normalization converts line endings and trims leading and trailing whitespace; it preserves case and internal wording. A cache hit creates a new session Risk Object with copied entities and decision, `decision_source: exact_cache`, and no LLM calls.

The same wiki stores at most 500 compact historical cases. It keeps an entity fingerprint, coarse features, the assessment, and human-verification status. Similarity uses impersonation target, amount bucket, payment method, urgency, secrecy, suspicious-link presence, and information-request presence. The analysis prompt receives at most three cases with similarity of at least 0.35 plus recurring patterns.

If a relevant case has the same entity fingerprint and a human-reviewed outcome, the analysis stage reuses that decision with `decision_source: verified_memory`; entity extraction has already run on this path. The `record-risk-outcome` task records either a confirmed scam or false positive and makes that session eligible for verified-memory reuse.

## Trigger.dev Execution

`src/trigger/fraud-detection.ts` defines these Trigger.dev tasks:

- `message-intake-agent` performs session creation, exact-cache lookup, and entity extraction; it makes up to three attempts.
- `scam-analysis-agent` performs verified-memory reuse or LLM assessment, then persists the Risk Object; it makes up to three attempts.
- `coordinator-agent` emits warning and monitoring information.
- `record-risk-outcome` records human review against a stored Risk Object.
- `evaluate-transfer-match` records transfer matching and the selected intervention.
- `analyze-suspicious-message` orchestrates the intake, analysis, and coordinator tasks and checks each `triggerAndWait` result before using its output.

## Local Fallback

The local fallback in `api-server.ts` activates only after the normal Trigger.dev request fails or exceeds its 30-second polling deadline. It checks the exact-message cache, runs entity extraction and scam analysis directly, and saves the Risk Object. The local analysis has a 20-second timeout around its cache-and-analysis operation.

The fallback does not run the coordinator task. If its LLM providers are unavailable or its analysis fails, the API returns HTTP 503 with the `AI_SCAN_UNAVAILABLE` code. Other unhandled failures return HTTP 500.

## Storage

Each completed Risk Object is saved as `risk_objects/session_<session_id>.json`. It includes the original message, normalized entities, scam assessment, transfer-match state, and audit steps. Saving or updating a Risk Object also updates `risk_objects/scam_wiki.json`.

The wiki deduplicates entries by exact-message hash, prefers human-verified entries, and retains up to 500 cases. This file-based persistence is local to the running environment and is appropriate for the POC rather than shared production storage.

## Technology Stack

- TypeScript for the API, Trigger.dev tasks, and typed Risk Object schema.
- Express and CORS for the HTTP API.
- Trigger.dev SDK (`@trigger.dev/sdk`) for the normal asynchronous task workflow.
- Tesseract for default local OCR, with optional OpenAI OCR.
- Gemini, Groq, or OpenAI for LLM-backed extraction and analysis.
- Local JSON files under `risk_objects/` for persistence, cache, and risk memory.

## Production Considerations

This implementation is a POC. Production hardening would require durable shared storage instead of local JSON files, authentication and authorization, rate limiting, secure secret management, monitoring and audit retention, formal model evaluation, and integration with real payment controls.

The API's polling deadline and local fallback are development-oriented resilience mechanisms. A production design should define durable asynchronous status handling, operational retry policies, and user-visible recovery behavior rather than relying on an in-process fallback.
