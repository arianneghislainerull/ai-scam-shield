import type { ExtractedRiskObject, RiskObject } from "../types";
import { generateText } from "./llm-client";
import { getRiskMemoryContext } from "./risk-memory";
import { logger } from "@trigger.dev/sdk";

// How this module works:
// 1. Receives an ExtractedRiskObject with normalized entities from the Entity Extraction Agent.
//    normalized entities are the key fraud indicators extracted from the raw message, 
//    such as sender name, requested amount, urgency phrases, impersonation targets, etc. 
//    These provide structured evidence for the analysis.
// 2. Retrieves relevant past cases from the Risk Memory to provide context.
//    The memory returns compact representations of past cases with similarity scores based on extracted features.
// 3. Prompts the LLM to analyze the risk of the message, using a structured prompt that includes the extracted entities and memory context.
// 4. Parses and normalizes the LLM's response into a standardized RiskObject format.
// 5. Returns the enriched RiskObject for storage and potential intervention.

type ScamAnalysis = RiskObject["scam_analysis"];

const RISK_LEVELS = ["Low", "Medium", "High", "Critical"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return normalized || undefined;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function parseAgentJson(response: string): Record<string, unknown> {
  const trimmed = response.trim();
  const fencedMatch = trimmed.match(
    /^```(?:json)?\s*([\s\S]*?)\s*```$/i,
  );
  const candidate = fencedMatch?.[1] ?? trimmed;

  try {
    const parsed: unknown = JSON.parse(candidate);
    if (!isRecord(parsed)) {
      throw new Error("Agent response must be a JSON object.");
    }
    return parsed;
  } catch (error) {
    const objectStart = candidate.indexOf("{");
    const objectEnd = candidate.lastIndexOf("}");
    if (objectStart >= 0 && objectEnd > objectStart) {
      const parsed: unknown = JSON.parse(
        candidate.slice(objectStart, objectEnd + 1),
      );
      if (isRecord(parsed)) return parsed;
    }

    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Scam analysis agent returned invalid JSON: ${reason}`);
  }
}

function normalizeAnalysis(
  value: unknown,
  memoryCaseIds: string[],
): ScamAnalysis {
  if (!isRecord(value)) {
    throw new Error("Scam analysis agent response is missing scam_analysis.");
  }

  const isScam = value.is_scam;
  const score = finiteNumber(value.risk_score);
  const confidence = finiteNumber(value.confidence);
  const riskLevel = RISK_LEVELS.find(
    (level) => value.risk_level === level,
  );
  const scamType = optionalString(value.scam_type);
  const explanation = optionalString(value.explanation);

  if (typeof isScam !== "boolean") {
    throw new Error("Scam analysis agent response is missing is_scam.");
  }
  if (score === undefined || !riskLevel || !scamType || !explanation) {
    throw new Error("Scam analysis agent returned an incomplete assessment.");
  }

  return {
    is_scam: isScam,
    risk_score: Math.round(Math.min(100, Math.max(0, score))),
    risk_level: riskLevel,
    scam_type: scamType,
    matched_patterns: stringArray(value.matched_patterns).slice(0, 10),
    confidence: Math.min(1, Math.max(0, confidence ?? 0)),
    explanation,
    decision_source: "llm",
    memory_case_ids: memoryCaseIds,
  };
}

export async function analyzeScamWithAgent(
  extractedRiskObject: ExtractedRiskObject,
): Promise<RiskObject> {
  const memory = await getRiskMemoryContext( // Pass the extracted entities to retrieve relevant memory context for the LLM prompt.
    extractedRiskObject.extracted_entities,
  );
  const completedAt = new Date().toISOString();

  logger.info("🤖 Using LLM to analyze scam", {
    sessionId: extractedRiskObject.session_id
  });
  // If we have a verified match in memory, we can skip the LLM and directly use the verified decision.
  if (memory.verified_match) {
    const verified = memory.verified_match;
    return {
      ...extractedRiskObject,
      scam_analysis: {
        ...verified.decision,
        decision_source: "verified_memory",
        memory_case_ids: [verified.session_id],
      },
      transfer_match: {
        transfer_attempted: false,
        match_confidence: 0,
        intervention_triggered: "None",
      },
      audit: {
        agent_steps: [
          `${extractedRiskObject.message.submitted_at} - IntakeAgent: Message received and normalized`,
          `${completedAt} - EntityExtractionAgent: Fraud entities extracted`,
          `${completedAt} - ScamAnalysisAgent: Reused human-verified case ${verified.session_id}`,
        ],
      },
    };
  }

  const memoryForPrompt = {
    total_previous_cases: memory.total_cases,
    relevant_cases: memory.relevant_cases.map((riskCase) => ({
      session_id: riskCase.session_id,
      similarity: riskCase.similarity,
      features: riskCase.features,
      verified: riskCase.verified,
      decision: {
        is_scam: riskCase.decision.is_scam,
        risk_score: riskCase.decision.risk_score,
        risk_level: riskCase.decision.risk_level,
        scam_type: riskCase.decision.scam_type,
        matched_patterns: riskCase.decision.matched_patterns,
        confidence: riskCase.decision.confidence,
      },
    })),
    recurring_patterns: memory.recurring_patterns,
  };
  const prompt = `Decide whether the extracted object represents a scam.
Return exactly one JSON object with no markdown. The extracted object is the primary
evidence. Historical cases are compact memory, not ground truth unless marked verified.
Do not invent facts that are absent from the extracted object.

Risk levels:
- Low: ordinary or insufficient evidence
- Medium: suspicious manipulation or phishing indicators
- High: strong scam evidence
- Critical: strong scam evidence with immediate financial or credential danger

Required shape:
{
  "scam_analysis": {
    "is_scam": false,
    "risk_score": 0,
    "risk_level": "Low",
    "scam_type": "Not a scam or a specific scam category",
    "matched_patterns": [],
    "confidence": 0.0,
    "explanation": "Concise 2-3 sentence customer-facing decision, safety action, and safe verification method."
  }
}

Extracted object:
${JSON.stringify(extractedRiskObject.extracted_entities)}

Risk wiki memory:
${JSON.stringify(memoryForPrompt)}`;

  const response = await generateText({
    prompt,
    temperature: 0.1,
    maxTokens: 800,
  });
  const result = parseAgentJson(response);
  logger.info("Agent result", {
    result: response,
  });
  const memoryCaseIds = memory.relevant_cases.map(
    (riskCase) => riskCase.session_id,
  );
  const scamAnalysis = normalizeAnalysis(
    result.scam_analysis,
    memoryCaseIds,
  );

  return {
    ...extractedRiskObject,
    scam_analysis: scamAnalysis,
    transfer_match: {
      transfer_attempted: false,
      match_confidence: 0,
      intervention_triggered: "None",
    },
    audit: {
      agent_steps: [
        `${extractedRiskObject.message.submitted_at} - IntakeAgent: Message received and normalized`,
        `${completedAt} - EntityExtractionAgent: Fraud entities extracted`,
        `${completedAt} - ScamAnalysisAgent: Reviewed ${memoryCaseIds.length} relevant memory cases`,
        `${completedAt} - ScamAnalysisAgent: Decision ${scamAnalysis.is_scam ? "scam" : "not scam"} at ${scamAnalysis.risk_score} (${scamAnalysis.risk_level})`,
      ],
    },
  };
}
