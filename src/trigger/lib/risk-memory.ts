import { promises as fs } from "fs";
import path from "path";
import { createHash } from "crypto";
import type {
  ExtractedEntities,
  RiskMessage,
  RiskObject,
} from "../types";


// this file manages a local "wiki" of past risk cases to provide context for the LLM during scam analysis.
// It stores compact representations of past cases, computes similarity based on extracted features, 
// and retrieves relevant cases to inform the current analysis.  
const STORAGE_DIR = path.join(process.cwd(), "risk_objects");
const WIKI_FILE = path.join(STORAGE_DIR, "scam_wiki.json");
const WIKI_VERSION = 3;
const MAX_CASES = 500;

interface RiskFeatures {
  impersonation_target: string | null;
  amount_bucket: string;
  payment_method: string | null;
  urgency: boolean;
  secrecy: boolean;
  suspicious_link: boolean;
  information_requested: boolean;
}

interface CompactRiskCase {
  session_id: string;
  submitted_at: string;
  message_hash: string;
  fingerprint: string;
  extracted_entities: ExtractedEntities;
  features: RiskFeatures;
  decision: {
    is_scam: boolean;
    risk_score: number;
    risk_level: RiskObject["scam_analysis"]["risk_level"];
    scam_type: string;
    matched_patterns: string[];
    confidence: number;
    explanation: string;
  };
  verified_outcome?: boolean;
}

interface RiskMemoryWiki {
  version: number;
  updated_at: string;
  cases: CompactRiskCase[];
}

export interface RelevantRiskCase {
  session_id: string;
  similarity: number;
  features: RiskFeatures;
  decision: CompactRiskCase["decision"];
  verified: boolean;
}

export interface RiskMemoryContext {
  total_cases: number;
  relevant_cases: RelevantRiskCase[];
  recurring_patterns: Array<{
    pattern: string;
    occurrences: number;
  }>;
  verified_match?: RelevantRiskCase;
}

interface ExactMessageCacheInput {
  sessionId: string;
  message: string;
  channel: string;
}

function amountBucket(amount?: number): string {
  if (!amount) return "none";
  if (amount <= 100) return "1-100";
  if (amount <= 500) return "101-500";
  if (amount <= 2_000) return "501-2000";
  return "2000+";
}

function featuresFor(entities: ExtractedEntities): RiskFeatures {
  return {
    impersonation_target: entities.impersonation_target ?? null,
    amount_bucket: amountBucket(entities.requested_amount),
    payment_method:
      entities.payment_method_mentioned?.trim().toLowerCase() ?? null,
    urgency: entities.urgency_phrases.length > 0,
    secrecy: entities.secrecy_requested,
    suspicious_link: Boolean(entities.suspicious_link),
    information_requested: Boolean(entities.information_requested),
  };
}

function normalizeChannel(channel: string): RiskMessage["channel"] {
  if (channel === "SMS" || channel === "Email" || channel === "Pasted") {
    return channel;
  }
  return "Pasted";
}

function messageHash(
  message: string,
  channel: RiskMessage["channel"],
): string {
  const normalizedMessage = message
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();

  return createHash("sha256")
    .update(`${channel}\n${normalizedMessage}`)
    .digest("hex");
}

function fingerprint(entities: ExtractedEntities): string {
  const normalized = {
    sender_name: entities.sender_name?.trim().toLowerCase() ?? null,
    requested_amount: entities.requested_amount ?? null,
    recipient_email_or_phone:
      entities.recipient_email_or_phone?.trim().toLowerCase() ?? null,
    urgency_phrases: [...entities.urgency_phrases]
      .map((phrase) => phrase.trim().toLowerCase())
      .sort(),
    impersonation_target: entities.impersonation_target ?? null,
    payment_method_mentioned:
      entities.payment_method_mentioned?.trim().toLowerCase() ?? null,
    secrecy_requested: entities.secrecy_requested,
    suspicious_link: entities.suspicious_link?.trim().toLowerCase() ?? null,
    information_requested: Boolean(entities.information_requested),
  };

  return createHash("sha256")
    .update(JSON.stringify(normalized))
    .digest("hex");
}

function inferredScamDecision(riskObject: RiskObject): boolean {
  if (typeof riskObject.scam_analysis.is_scam === "boolean") {
    return riskObject.scam_analysis.is_scam;
  }

  return ["Medium", "High", "Critical"].includes(
    riskObject.scam_analysis.risk_level,
  );
}

function verifiedOutcome(riskObject: RiskObject): boolean | undefined {
  const evidence = [
    riskObject.audit.human_override,
    riskObject.audit.outcome,
  ]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();

  if (!evidence) return undefined;
  if (
    evidence.includes("false positive") ||
    evidence.includes("legitimate") ||
    evidence.includes("not scam") ||
    evidence.includes("not fraud")
  ) {
    return false;
  }
  if (
    evidence.includes("confirmed scam") ||
    evidence.includes("confirmed fraud") ||
    evidence.includes("fraud confirmed") ||
    evidence.includes("scam confirmed")
  ) {
    return true;
  }

  return undefined;
}

function compactCase(riskObject: RiskObject): CompactRiskCase {
  const features = featuresFor(riskObject.extracted_entities);
  const verified = verifiedOutcome(riskObject);

  return {
    session_id: riskObject.session_id,
    submitted_at: riskObject.message.submitted_at,
    message_hash: messageHash(
      riskObject.message.raw_text,
      riskObject.message.channel,
    ),
    fingerprint: fingerprint(riskObject.extracted_entities),
    extracted_entities: riskObject.extracted_entities,
    features,
    decision: {
      is_scam: verified ?? inferredScamDecision(riskObject),
      risk_score: riskObject.scam_analysis.risk_score,
      risk_level: riskObject.scam_analysis.risk_level,
      scam_type: riskObject.scam_analysis.scam_type,
      matched_patterns: riskObject.scam_analysis.matched_patterns.slice(0, 8),
      confidence: riskObject.scam_analysis.confidence,
      explanation: riskObject.scam_analysis.explanation.slice(0, 500),
    },
    verified_outcome: verified,
  };
}

function deduplicateCases(cases: CompactRiskCase[]): CompactRiskCase[] {
  const sorted = [...cases].sort((left, right) => {
    const leftVerified = left.verified_outcome !== undefined;
    const rightVerified = right.verified_outcome !== undefined;
    if (leftVerified !== rightVerified) return leftVerified ? -1 : 1;
    return right.submitted_at.localeCompare(left.submitted_at);
  });
  const seenHashes = new Set<string>();

  return sorted.filter((riskCase) => {
    if (seenHashes.has(riskCase.message_hash)) return false;
    seenHashes.add(riskCase.message_hash);
    return true;
  });
}

async function readRiskObjects(): Promise<RiskObject[]> {
  await fs.mkdir(STORAGE_DIR, { recursive: true });
  const files = await fs.readdir(STORAGE_DIR);
  const riskObjects: RiskObject[] = [];

  for (const file of files) {
    if (!file.startsWith("session_") || !file.endsWith(".json")) continue;

    try {
      const data = await fs.readFile(path.join(STORAGE_DIR, file), "utf-8");
      riskObjects.push(JSON.parse(data) as RiskObject);
    } catch {
      continue;
    }
  }

  return riskObjects;
}

async function buildWiki(): Promise<RiskMemoryWiki> {
  const riskObjects = await readRiskObjects();
  const wiki: RiskMemoryWiki = {
    version: WIKI_VERSION,
    updated_at: new Date().toISOString(),
    cases: deduplicateCases(riskObjects.map(compactCase)).slice(
      0,
      MAX_CASES,
    ),
  };

  await fs.writeFile(WIKI_FILE, JSON.stringify(wiki, null, 2), "utf-8");
  return wiki;
}

async function loadWiki(): Promise<RiskMemoryWiki> {
  try {
    const data = await fs.readFile(WIKI_FILE, "utf-8");
    const wiki = JSON.parse(data) as RiskMemoryWiki;
    if (wiki.version === WIKI_VERSION && Array.isArray(wiki.cases)) {
      return wiki;
    }
  } catch {
    // Build the initial wiki from existing risk objects.
  }

  return buildWiki();
}

function similarity(left: RiskFeatures, right: RiskFeatures): number {
  let matchedWeight = 0;
  let totalWeight = 0;

  const compare = (
    leftValue: string | boolean | null,
    rightValue: string | boolean | null,
    weight: number,
  ) => {
    if (
      (leftValue === null || leftValue === false || leftValue === "none") &&
      (rightValue === null || rightValue === false || rightValue === "none")
    ) {
      return;
    }
    totalWeight += weight;
    if (leftValue === rightValue) matchedWeight += weight;
  };

  compare(left.impersonation_target, right.impersonation_target, 4);
  compare(left.amount_bucket, right.amount_bucket, 1);
  compare(left.payment_method, right.payment_method, 2);
  compare(left.urgency, right.urgency, 1);
  compare(left.secrecy, right.secrecy, 2);
  compare(left.suspicious_link, right.suspicious_link, 2);
  compare(left.information_requested, right.information_requested, 2);

  return totalWeight === 0 ? 0 : matchedWeight / totalWeight;
}

export async function getRiskMemoryContext(
  entities: ExtractedEntities,
  limit = 3,
): Promise<RiskMemoryContext> {
  const wiki = await loadWiki();
  const currentFeatures = featuresFor(entities);
  const currentFingerprint = fingerprint(entities);
  const relevantCases = wiki.cases
    .map((riskCase) => ({
      session_id: riskCase.session_id,
      similarity: Number(
        similarity(currentFeatures, riskCase.features).toFixed(2),
      ),
      features: riskCase.features,
      decision: riskCase.decision,
      verified: riskCase.verified_outcome !== undefined,
      verified_outcome: riskCase.verified_outcome,
      fingerprint: riskCase.fingerprint,
    }))
    .filter((riskCase) => riskCase.similarity >= 0.35)
    .sort((left, right) => {
      if (left.verified !== right.verified) return left.verified ? -1 : 1;
      return right.similarity - left.similarity;
    })
    .slice(0, limit);

  const patternCounts = new Map<string, number>();
  for (const riskCase of relevantCases) {
    for (const pattern of riskCase.decision.matched_patterns) {
      patternCounts.set(pattern, (patternCounts.get(pattern) ?? 0) + 1);
    }
  }

  const verifiedMatch = relevantCases.find(
    (riskCase) =>
      riskCase.fingerprint === currentFingerprint &&
      riskCase.verified_outcome !== undefined,
  );

  return {
    total_cases: wiki.cases.length,
    relevant_cases: relevantCases.map(
      ({ verified_outcome: _outcome, fingerprint: _fingerprint, ...riskCase }) =>
        riskCase,
    ),
    recurring_patterns: [...patternCounts.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 8)
      .map(([pattern, occurrences]) => ({ pattern, occurrences })),
    verified_match: verifiedMatch
      ? {
          session_id: verifiedMatch.session_id,
          similarity: verifiedMatch.similarity,
          features: verifiedMatch.features,
          decision: {
            ...verifiedMatch.decision,
            is_scam: verifiedMatch.verified_outcome as boolean,
          },
          verified: true,
        }
      : undefined,
  };
}

export async function getExactMessageCache(
  input: ExactMessageCacheInput,
): Promise<RiskObject | undefined> {
  const wiki = await loadWiki();
  const channel = normalizeChannel(input.channel);
  const hash = messageHash(input.message, channel);
  const cachedCase = wiki.cases.find(
    (riskCase) => riskCase.message_hash === hash,
  );

  if (!cachedCase) return undefined;

  const submittedAt = new Date().toISOString();
  return {
    session_id: input.sessionId,
    message: {
      raw_text: input.message,
      channel,
      submitted_at: submittedAt,
    },
    extracted_entities: cachedCase.extracted_entities,
    scam_analysis: {
      ...cachedCase.decision,
      decision_source: "exact_cache",
      memory_case_ids: [cachedCase.session_id],
    },
    transfer_match: {
      transfer_attempted: false,
      match_confidence: 0,
      intervention_triggered: "None",
    },
    audit: {
      agent_steps: [
        `${submittedAt} - IntakeAgent: Exact message cache hit`,
        `${submittedAt} - ScamAnalysisAgent: Reused cached case ${cachedCase.session_id} with zero LLM calls`,
      ],
    },
  };
}

export async function recordRiskObjectInWiki(
  riskObject: RiskObject,
): Promise<void> {
  const wiki = await loadWiki();
  const nextCase = compactCase(riskObject);
  const existingCases = wiki.cases.filter(
    (riskCase) => riskCase.session_id !== riskObject.session_id,
  );
  const matchingCase = existingCases.find(
    (riskCase) => riskCase.message_hash === nextCase.message_hash,
  );
  let cases = existingCases;

  if (
    nextCase.verified_outcome !== undefined ||
    matchingCase === undefined
  ) {
    cases = existingCases.filter(
      (riskCase) => riskCase.message_hash !== nextCase.message_hash,
    );
    cases.unshift(nextCase);
  }

  await fs.writeFile(
    WIKI_FILE,
    JSON.stringify(
      {
        version: WIKI_VERSION,
        updated_at: new Date().toISOString(),
        cases: cases.slice(0, MAX_CASES),
      } satisfies RiskMemoryWiki,
      null,
      2,
    ),
    "utf-8",
  );
}
