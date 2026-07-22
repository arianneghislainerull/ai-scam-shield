// types.ts - Type-safe Risk Object structure
// Based on etransfer-fraud-agentic-workflow.md (lines 44-86)

export interface RiskMessage {
  raw_text: string;
  channel: "SMS" | "Email" | "Pasted";
  submitted_at: string;
}

export interface ExtractedEntities {
  sender_name?: string;
  requested_amount?: number;
  recipient_email_or_phone?: string;
  urgency_phrases: string[];
  impersonation_target?: "Bank" | "CRA" | "Employer" | "Family" | "Postal Service";
  payment_method_mentioned?: string;
  secrecy_requested: boolean;
  suspicious_link?: string;
  information_requested?: boolean;
}

export interface ExtractedRiskObject {
  session_id: string;
  message: RiskMessage;
  extracted_entities: ExtractedEntities;
}

export interface RiskObject extends ExtractedRiskObject {
  scam_analysis: {
    is_scam: boolean;
    risk_score: number;
    risk_level: "Low" | "Medium" | "High" | "Critical";
    scam_type: string;
    matched_patterns: string[];
    confidence: number;
    explanation: string;
    decision_source: "llm" | "verified_memory" | "exact_cache";
    memory_case_ids: string[];
  };
  transfer_match: {
    transfer_attempted: boolean;
    match_confidence: number;
    intervention_triggered: "None" | "Warn" | "Delay" | "Escalate";
  };
  audit: {
    agent_steps: string[];
    human_override?: string;
    outcome?: string;
  };
}

export interface Transfer {
  amount: number;
  recipient: string;
  memo?: string;
}
