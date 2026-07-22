export type BackendRiskLevel = "Low" | "Medium" | "High" | "Critical";
export type DisplayRiskLevel = "Low" | "Medium" | "High";

export interface AnalysisResult {
  sessionId: string;
  analyzedMessage: string;
  riskLevel: BackendRiskLevel;
  riskScore: number;
  scamType: string;
  explanation: string;
  warningSigns: string[];
  recommendation: string;
}

export interface ConversationMessage {
  id: string;
  text: string;
  sender: string;
  timestamp: string;
  result: AnalysisResult;
}
