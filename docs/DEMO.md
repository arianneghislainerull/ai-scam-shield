# Demo Guide

This repeatable flow demonstrates AI Scam Shield as a local fraud-detection
proof of concept. Use synthetic messages only; do not enter real credentials,
personal information, or real transfer details.

## Prepare

From the repository root:

```bash
npm run setup
cp .env.example .env
npm run doctor
npm run build
npm run start
```

The recommended configuration uses Gemini for LLM-backed analysis and Tesseract
for local screenshot OCR. Analysis requires a key for at least one supported LLM
provider. `TRIGGER_SECRET_KEY` enables the worker-backed flow; if that worker is
unavailable or slow, the API can fall back to local orchestration, but the
fallback still needs an available LLM provider key. Open `http://localhost:5173`
and keep only one `npm run start` process running. See
[Setup and Local Development](SETUP.md) for provider and service details.

## Three-to-Five-Minute Flow

1. **Introduce the POC (30 seconds).** Explain that an LLM extracts signals and
   produces the scam assessment. The browser flow analyzes messages only; it
   does not simulate transfers or evaluate transfer matching.
2. **Show a benign baseline (45 seconds).** Enter the family-request example
   below and select **Analyze for scam signals**. Point out that no transfer is
   simulated and that the message has few fraud signals.
3. **Show a suspicious message (90 seconds).** Enter the fake-bank example
   below. Highlight the urgency, impersonation, secrecy, requested transfer,
   and recipient details surfaced in the returned assessment.
4. **Show the returned assessment (60–90 seconds).** Use the CRA example and
   highlight its impersonation, threat, urgency, and requested e-Transfer
   signals. Explain that the browser result is an analysis only; transfer
   matching is demonstrated separately with the bundled scenario command.
5. **Close with limitations (30 seconds).** Emphasize that this is a local POC,
   LLM outputs can vary between runs, and generated Risk Objects remain local.

## Sample Inputs

### Benign: Family Request

```text
Hi Mom, can you send me $50 for groceries? My account is low this week. Thanks! Love you.
```

Expected signals: a routine family request with no impersonation, secrecy, or
transfer simulation. It generally provides a lower-risk contrast to the scam
examples, but the final LLM classification is not deterministic.

### Suspicious: Fake Bank (Margaret's Case)

```text
URGENT: TD Bank Fraud Dept. Your account has been compromised. To secure your funds, transfer $2,500 to: secureholding@protect-td.com within 1 hour. Do NOT tell anyone. Call 1-800-555-0192 if questions.
```

Expected signals: urgency, bank impersonation, a requested e-Transfer, secrecy,
and a specified recipient. These are strong scam indicators and generally point
toward higher risk; the final classification can vary because it is LLM-backed.

### Suspicious: CRA Impersonation

```text
Your CRA account has been flagged. Send $1,200 by e-Transfer within 2 hours to avoid arrest.
```

Expected signals: CRA impersonation, a threat, urgency, and a requested
e-Transfer. These signals generally point toward higher risk. The browser
analysis does not simulate a transfer. `npm run test:scenarios` separately
simulates a `$1,200` transfer to `cra-secure@gov-canada.com` and evaluates
amount and recipient matching; the returned assessment and intervention are
not guaranteed labels.

## CLI Alternatives

Analyze one message through Trigger.dev. This requires a running Trigger.dev
worker and `TRIGGER_SECRET_KEY` set to a development key; the Express API is not
used by this command:

```bash
npm run test:single -- "URGENT: Send $1,200 by e-Transfer immediately."
```

Run all five bundled scenarios from the repository root:

```bash
npm run test:scenarios
```

The bundled scenarios cover CRA impersonation, fake-bank impersonation,
benign family request, romance/emergency scam, and job scam. Scenarios with
transfer details also evaluate amount and recipient matching.

## Recovery Notes

- If analysis is slow, wait briefly for the worker to finish; the API can fall
  back to local orchestration when Trigger.dev is unavailable or slow. This does
  not replace the need for an available LLM provider key.
- If runs remain queued, stop older worker terminals and restart one clean
  stack with `npm run start`.
- If port `3000` or `5173` is occupied, stop the conflicting process before
  restarting the demo.
- If the frontend does not load, verify the API is running and check
  `http://localhost:3000/api/health`.
- If a provider key is missing, add a supported provider key to the local `.env`
  and restart; never put a real key in this guide or in screenshots.
