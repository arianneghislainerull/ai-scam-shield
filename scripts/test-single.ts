// test-single.ts - Test a single message
// Usage: tsx scripts/test-single.ts "Your message here"

import "dotenv/config"; // Load .env file
import { tasks, runs } from "@trigger.dev/sdk";

const message = process.argv[2];
const channel = process.argv[3] || "SMS";

if (!message) {
  console.error("\n❌ Error: No message provided\n");
  console.log("Usage: npm run test:single \"Your suspicious message here\"\n");
  console.log("Example:");
  console.log('  npm run test:single "URGENT: Your account has been locked. Send $500 now."\n');
  process.exit(1);
}

async function testSingleMessage() {
  console.log("\n╔═══════════════════════════════════════════════════════════════════╗");
  console.log("║              AI SCAM SHIELD - SINGLE MESSAGE TEST                 ║");
  console.log("╚═══════════════════════════════════════════════════════════════════╝\n");

  console.log(`Channel: ${channel}`);
  console.log(`Message: "${message}"\n`);
  console.log("─".repeat(70));

  try {
    console.log("\n🔍 Analyzing message...\n");

    const handle = await tasks.trigger("analyze-suspicious-message", {
      message,
      channel
    });

    // Poll for completion
    const run = await runs.poll(handle, { pollIntervalMs: 1000 });

    if (!run.output) {
      throw new Error("Task completed but no output returned");
    }

    const result = run.output as any;

    console.log("✅ ANALYSIS COMPLETE\n");
    console.log("─".repeat(70));
    console.log(`Session ID:       ${result.sessionId}`);
    console.log(`Risk Level:       ${result.riskLevel}`);
    console.log(`Risk Score:       ${result.riskScore}/100`);
    console.log(`Scam Type:        ${result.scamType}`);
    console.log(`Matched Patterns: ${result.matchedPatterns?.join(", ") || "N/A"}`);
    console.log("─".repeat(70));
    console.log("\n📢 CUSTOMER WARNING:");
    console.log(`"${result.warning}"\n`);
    console.log("─".repeat(70));
    console.log(`\n💾 Risk Object saved: risk_objects/session_${result.sessionId}.json`);
    console.log(`🌐 View logs: https://cloud.trigger.dev\n`);

    // Prompt for transfer simulation
    console.log("💸 To simulate a transfer attempt, run:");
    console.log(`npx trigger.dev@latest test --task evaluate-transfer-match --payload '{"sessionId":"${result.sessionId}","transfer":{"amount":1000,"recipient":"test@example.com"}}'\n`);

  } catch (error) {
    console.error("\n❌ Error analyzing message:");
    console.error(error);
    process.exit(1);
  }
}

testSingleMessage();
