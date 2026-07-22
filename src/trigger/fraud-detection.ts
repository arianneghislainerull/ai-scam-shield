// fraud-detection.ts - Complete agentic workflow
// Based on etransfer-fraud-agentic-workflow.md

import { task, logger } from "@trigger.dev/sdk";
import { randomUUID } from "crypto";
import type { ExtractedRiskObject, RiskObject, Transfer } from "./types";
import { saveRiskObject, loadRiskObject, updateRiskObject } from "./lib/risk-storage";
import { extractRiskObjectWithAgent } from "./lib/entity-extraction";
import { analyzeScamWithAgent } from "./lib/scam-analysis";
import { getLLMInfo } from "./lib/llm-client";
import { getExactMessageCache } from "./lib/risk-memory";

// ═══════════════════════════════════════════════════════
// AGENT 1: Message Intake Agent
// ═══════════════════════════════════════════════════════

export const messageIntakeAgent = task({
  id: "message-intake-agent",
  retry: {
    maxAttempts: 3,
    factor: 2,
    minTimeoutInMs: 1000
  },
  run: async (payload: { message: string; channel: string }) => {
    logger.info("📥 Starting Message Intake Agent", { payload });

    const sessionId = randomUUID().slice(0, 8);
    const cachedRiskObject = await getExactMessageCache({
      sessionId,
      message: payload.message,
      channel: payload.channel
    });

    if (cachedRiskObject) {
      logger.info("⚡ Exact message cache hit", {
        sessionId,
        cachedSessionId:
          cachedRiskObject.scam_analysis.memory_case_ids[0]
      });
      return cachedRiskObject;
    }

    const extractedRiskObject = await extractRiskObjectWithAgent({
      sessionId,
      message: payload.message,
      channel: payload.channel
    });

    logger.info("✓ Message intake and entity extraction complete", {
      sessionId,
      entityCount: Object.values(
        extractedRiskObject.extracted_entities
      ).filter(
        value =>
          value !== undefined &&
          value !== false &&
          (!Array.isArray(value) || value.length > 0)
      ).length
    });

    return extractedRiskObject;
  }
});

// ═══════════════════════════════════════════════════════
// AGENT 2: Scam Analysis Agent
// ═══════════════════════════════════════════════════════

export const scamAnalysisAgent = task({
  id: "scam-analysis-agent",
  retry: {
    maxAttempts: 3,
    factor: 2,
    minTimeoutInMs: 1000
  },
  run: async (
    extractedRiskObject: ExtractedRiskObject | RiskObject
  ) => {
    logger.info("🤖 Starting Scam Analysis workflow", {
      sessionId: extractedRiskObject.session_id
    });

    const llmInfo = getLLMInfo();
    logger.info("Using LLM provider", llmInfo);

    let riskObject: RiskObject;
    try {
      // If the input already has scam_analysis, it means we got a cache hit 
      // or verified memory match in the intake agent, 
      // so we can skip analysis.

      if ("scam_analysis" in extractedRiskObject) {
        logger.info("Using existing scam analysis", {
          sessionId: extractedRiskObject.session_id
        });
        riskObject = extractedRiskObject;
      } else {
        riskObject = await analyzeScamWithAgent(extractedRiskObject);
      }

      logger.info("✓ Created Risk Object", {
        provider: llmInfo.provider,
        isScam: riskObject.scam_analysis.is_scam,
        riskScore: riskObject.scam_analysis.risk_score,
        riskLevel: riskObject.scam_analysis.risk_level,
        decisionSource: riskObject.scam_analysis.decision_source,
        memoryCases: riskObject.scam_analysis.memory_case_ids.length
      });
    } catch (error) {
      logger.error("Agent analysis failed; aborting AI scan", { error });
      throw new Error("AI_SCAN_UNAVAILABLE");
    }

    const filename = await saveRiskObject(riskObject);
    logger.info("💾 Risk Object saved", { filename });

    return riskObject;
  }
});

// ═══════════════════════════════════════════════════════
// AGENT 3: Coordinator Agent
// ═══════════════════════════════════════════════════════

export const coordinatorAgent = task({
  id: "coordinator-agent",
  run: async (riskObject: RiskObject) => {
    logger.info("🎯 Starting Coordinator Agent", {
      sessionId: riskObject.session_id,
      riskLevel: riskObject.scam_analysis.risk_level
    });

    // Deliver warning if risk >= Medium
    if (["Medium", "High", "Critical"].includes(riskObject.scam_analysis.risk_level)) {
      logger.warn("⚠️  Customer warning required", {
        riskLevel: riskObject.scam_analysis.risk_level,
        explanation: riskObject.scam_analysis.explanation
      });
    }

    // In production: monitor for transfer within 120min window
    // For POC: we'll trigger manually with evaluateTransferMatch task

    logger.info("✓ Coordinator complete - monitoring for transfer");

    return {
      sessionId: riskObject.session_id,
      warning: riskObject.scam_analysis.explanation,
      monitoringActive: true
    };
  }
});

// ═══════════════════════════════════════════════════════
// HUMAN FEEDBACK / MEMORY VERIFICATION
// ═══════════════════════════════════════════════════════

export const recordRiskOutcome = task({
  id: "record-risk-outcome",
  run: async (payload: {
    sessionId: string;
    isScam: boolean;
    notes?: string;
  }) => {
    const riskObject = await loadRiskObject(payload.sessionId);
    const reviewedAt = new Date().toISOString();
    const outcome = payload.isScam ? "Confirmed Scam" : "False Positive";
    const explanation = payload.isScam
      ? riskObject.scam_analysis.explanation
      : payload.notes?.trim() ||
        "A human reviewer confirmed that this message is legitimate.";

    const updated = await updateRiskObject(payload.sessionId, {
      scam_analysis: {
        ...riskObject.scam_analysis,
        is_scam: payload.isScam,
        risk_score: payload.isScam
          ? riskObject.scam_analysis.risk_score
          : 10,
        risk_level: payload.isScam
          ? riskObject.scam_analysis.risk_level
          : "Low",
        scam_type: payload.isScam
          ? riskObject.scam_analysis.scam_type
          : "Not a scam",
        confidence: 1,
        explanation,
        decision_source: "verified_memory"
      },
      audit: {
        ...riskObject.audit,
        human_override: payload.notes,
        outcome,
        agent_steps: [
          ...riskObject.audit.agent_steps,
          `${reviewedAt} - HumanReview: ${outcome}`
        ]
      }
    });

    logger.info("✓ Risk outcome recorded in memory wiki", {
      sessionId: payload.sessionId,
      outcome
    });

    return {
      sessionId: updated.session_id,
      isScam: updated.scam_analysis.is_scam,
      outcome
    };
  }
});

// ═══════════════════════════════════════════════════════
// TRANSFER EVALUATION
// ═══════════════════════════════════════════════════════

export const evaluateTransferMatch = task({
  id: "evaluate-transfer-match",
  run: async (payload: { sessionId: string; transfer: Transfer }) => {
    logger.info("💸 Evaluating transfer match", {
      sessionId: payload.sessionId,
      transfer: payload.transfer
    });

    // Load Risk Object
    const riskObject = await loadRiskObject(payload.sessionId);
    const entities = riskObject.extracted_entities;

    // ────────────────────────────────────────────────────
    // Match evaluation (from doc lines 463-469)
    // ────────────────────────────────────────────────────

    const amountMatch = payload.transfer.amount === entities.requested_amount;
    const recipientMatch = payload.transfer.recipient === entities.recipient_email_or_phone;

    let matchScore = 0;
    if (amountMatch) matchScore += 0.4;
    if (recipientMatch) matchScore += 0.4;
    matchScore += 0.2; // Timing always matches in POC (within window)

    logger.info("🔍 Match results", {
      amountMatch,
      recipientMatch,
      matchScore
    });

    // ────────────────────────────────────────────────────
    // Intervention policy (from doc lines 172-178)
    // ────────────────────────────────────────────────────

    const riskLevel = riskObject.scam_analysis.risk_level;
    let intervention: "None" | "Warn" | "Delay" | "Escalate" = "None";

    if (riskLevel === "Critical" && matchScore >= 0.6) {
      intervention = "Escalate";
      logger.error("🚨 CRITICAL: Transfer delayed + fraud team alerted", {
        riskLevel,
        matchScore
      });
    } else if (riskLevel === "High") {
      intervention = "Delay";
      logger.warn("⏸️  HIGH: Transfer delayed for verification", {
        riskLevel,
        matchScore
      });
    } else if (riskLevel === "Medium" && matchScore >= 0.4) {
      intervention = "Warn";
      logger.warn("⚠️  MEDIUM: Customer warning shown", {
        riskLevel,
        matchScore
      });
    }

    logger.warn(`⚡ INTERVENTION: ${intervention}`, {
      riskLevel,
      matchScore,
      intervention
    });

    // ────────────────────────────────────────────────────
    // Update Risk Object
    // ────────────────────────────────────────────────────

    await updateRiskObject(payload.sessionId, {
      transfer_match: {
        transfer_attempted: true,
        match_confidence: matchScore,
        intervention_triggered: intervention
      },
      audit: {
        ...riskObject.audit,
        agent_steps: [
          ...riskObject.audit.agent_steps,
          `${new Date().toISOString()} - CoordinatorAgent: Transfer detected`,
          `${new Date().toISOString()} - CoordinatorAgent: Match evaluated (confidence: ${matchScore})`,
          `${new Date().toISOString()} - CoordinatorAgent: Intervention: ${intervention}`
        ]
      }
    });

    return {
      intervention,
      matchScore,
      amountMatch,
      recipientMatch,
      riskLevel
    };
  }
});

// ═══════════════════════════════════════════════════════
// COMPLETE WORKFLOW (orchestrates all 3 agents)
// ═══════════════════════════════════════════════════════

export const analyzeSuspiciousMessage = task({
  id: "analyze-suspicious-message",
  run: async (payload: { message: string; channel: string }) => {
    logger.info("🔍 AI SCAM SHIELD - Starting Analysis", { payload });

    // Agent 1: Message Intake
    const intakeResult = await messageIntakeAgent.triggerAndWait({
      message: payload.message,
      channel: payload.channel
    });

    logger.info("DEBUG - After messageIntakeAgent, got:", {
      type: typeof intakeResult,
      keys: Object.keys(intakeResult || {}),
      hasExtractedEntities: !!(intakeResult as any)?.extracted_entities
    });

    // Check if result needs unwrapping (has .ok or .output property)
    if (!intakeResult.ok) {
      throw intakeResult.error;
    }
    const partialRiskObject = intakeResult.output;

    logger.info("DEBUG - Unwrapped partialRiskObject:", {
      type: typeof partialRiskObject,
      keys: Object.keys(partialRiskObject || {}),
      hasExtractedEntities: !!(partialRiskObject as any)?.extracted_entities
    });

    // Agent 2: Scam Analysis
    const analysisResult = await scamAnalysisAgent.triggerAndWait(partialRiskObject);
    if (!analysisResult.ok) {
      throw analysisResult.error;
    }
    const riskObject = analysisResult.output;

    // Agent 3: Coordinator
    const coordinatorResult = await coordinatorAgent.triggerAndWait(riskObject);
    if (!coordinatorResult.ok) {
      throw coordinatorResult.error;
    }
    const result = coordinatorResult.output;

    logger.info("✅ Analysis complete", {
      sessionId: result.sessionId,
      isScam: riskObject?.scam_analysis?.is_scam,
      riskLevel: riskObject?.scam_analysis?.risk_level,
      riskScore: riskObject?.scam_analysis?.risk_score
    });

    return {
      sessionId: result.sessionId,
      isScam: riskObject.scam_analysis.is_scam,
      riskLevel: riskObject.scam_analysis.risk_level,
      scamType: riskObject.scam_analysis.scam_type,
      riskScore: riskObject.scam_analysis.risk_score,
      warning: result.warning,
      matchedPatterns: riskObject.scam_analysis.matched_patterns
    };
  }
});
