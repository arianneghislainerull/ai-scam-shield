// test-scenarios.ts - Run all demo scenarios
// Based on scenarios from etransfer-fraud-agentic-workflow.md

import "dotenv/config"; // Load .env file
import { tasks, runs } from "@trigger.dev/sdk";

interface Scenario {
  name: string;
  message: string;
  transfer?: {
    amount: number;
    recipient: string;
    memo?: string;
  };
}

const scenarios: Scenario[] = [
  // Scenario 1: CRA Scam (from doc line 283)
  {
    name: "Critical - CRA Impersonation",
    message: "Your CRA account has been flagged. Send $1,200 by e-Transfer within 2 hours to avoid arrest.",
    transfer: {
      amount: 1200,
      recipient: "cra-secure@gov-canada.com",
      memo: "CRA payment"
    }
  },

  // Scenario 2: Bank Scam - Margaret's case (from doc lines 347-351)
  {
    name: "Critical - Fake Bank (Margaret's case)",
    message: "URGENT: TD Bank Fraud Dept. Your account has been compromised. To secure your funds, transfer $2,500 to: secureholding@protect-td.com within 1 hour. Do NOT tell anyone. Call 1-800-555-0192 if questions.",
    transfer: {
      amount: 2500,
      recipient: "secureholding@protect-td.com",
      memo: "securing my account"
    }
  },

  // Scenario 3: Low Risk - Benign
  {
    name: "Low - Benign (Family Request)",
    message: "Hi Mom, can you send me $50 for groceries? My account is low this week. Thanks! Love you.",
    // No transfer - benign message
  },

  // Scenario 4: Romance Scam
  {
    name: "High - Romance/Emergency Scam",
    message: "I need $3000 urgently for medical emergency. Please send via e-Transfer to help@emergency-fund.com. Don't tell anyone, I'm embarrassed about this situation.",
    transfer: {
      amount: 3000,
      recipient: "help@emergency-fund.com",
      memo: "emergency help"
    }
  },

  // Scenario 5: Job Scam
  {
    name: "High - Job Scam",
    message: "Congratulations on your new job! Send $500 for equipment via e-Transfer to hr-onboarding@company.co before Monday to start. Do not discuss with others until onboarding complete.",
    transfer: {
      amount: 500,
      recipient: "hr-onboarding@company.co",
      memo: "equipment payment"
    }
  }
];

async function runScenarios() {
  console.log("\n╔═══════════════════════════════════════════════════════════════════╗");
  console.log("║              AI SCAM SHIELD - TEST SCENARIOS                      ║");
  console.log("║           e-Transfer Fraud Detection POC Demo                     ║");
  console.log("╚═══════════════════════════════════════════════════════════════════╝\n");

  // Debug: Check if env variables are loaded
  console.log("🔑 Environment Check:");
  console.log(`   TRIGGER_SECRET_KEY: ${process.env.TRIGGER_SECRET_KEY ? '✓ Set' : '✗ Missing'}`);
  console.log(`   GEMINI_API_KEY: ${process.env.GEMINI_API_KEY ? '✓ Set' : '✗ Missing'}`);
  console.log(`   OPENAI_API_KEY: ${process.env.OPENAI_API_KEY ? '✓ Set' : '✗ Missing'}`);
  console.log(`   GROQ_API_KEY: ${process.env.GROQ_API_KEY ? '✓ Set' : '✗ Missing'}`);
  console.log(`   LLM_PROVIDER: ${process.env.LLM_PROVIDER || 'not set'}\n`);

  for (let i = 0; i < scenarios.length; i++) {
    const scenario = scenarios[i];

    console.log(`\n${"#".repeat(70)}`);
    console.log(`# SCENARIO ${i + 1}: ${scenario.name}`);
    console.log(`${"#".repeat(70)}`);
    console.log(`\nMessage: "${scenario.message.substring(0, 100)}${scenario.message.length > 100 ? "..." : ""}"`);
    console.log("\n" + "─".repeat(70));

    try {
      // Step 1: Analyze message
      console.log("\n🔍 Step 1: Analyzing suspicious message...\n");

      const handle = await tasks.trigger("analyze-suspicious-message", {
        message: scenario.message,
        channel: "SMS"
      });

      // Poll for completion
      console.log("Waiting for task to complete...");
      const run = await runs.poll(handle, { pollIntervalMs: 1000 });

      console.log("Run status:", run.status);

      // Check if task failed
      if (run.status === "FAILED") {
        console.error("\n❌ Task failed with error:");
        console.error((run as any).error?.message || "Unknown error");
        console.error("\nFull error details:");
        console.error(JSON.stringify((run as any).error, null, 2));
        throw new Error(`Task failed: ${(run as any).error?.message || "Unknown error"}`);
      }

      // For successful runs, get output from run.output
      const result = (run as any).output;

      if (!result) {
        throw new Error("Task completed successfully but returned no output");
      }

      console.log(`✅ Analysis Complete:`);
      console.log(`   Session ID:      ${result.sessionId}`);
      console.log(`   Risk Level:      ${result.riskLevel}`);
      console.log(`   Risk Score:      ${result.riskScore}/100`);
      console.log(`   Scam Type:       ${result.scamType}`);
      console.log(`   Patterns:        ${result.matchedPatterns?.join(", ") || "N/A"}`);
      console.log(`\n   Warning:\n   "${result.warning}"`);

      // Step 2: Simulate transfer if provided
      if (scenario.transfer) {
        console.log("\n" + "─".repeat(70));
        console.log("\n💸 Step 2: Simulating e-Transfer attempt...\n");
        console.log(`   Amount:    $${scenario.transfer.amount}`);
        console.log(`   Recipient: ${scenario.transfer.recipient}`);
        console.log(`   Memo:      ${scenario.transfer.memo || "N/A"}`);

        const transferHandle = await tasks.trigger("evaluate-transfer-match", {
          sessionId: result.sessionId,
          transfer: scenario.transfer
        });

        // Poll for completion
        const transferRun = await runs.poll(transferHandle, { pollIntervalMs: 1000 });

        if (!transferRun.output) {
          throw new Error("Transfer task completed but no output returned");
        }

        const transferResult = transferRun.output as any;

        console.log(`\n🔍 Match Evaluation:`);
        console.log(`   Amount Match:     ${transferResult.amountMatch ? "✅" : "❌"}`);
        console.log(`   Recipient Match:  ${transferResult.recipientMatch ? "✅" : "❌"}`);
        console.log(`   Match Confidence: ${(transferResult.matchScore * 100).toFixed(0)}%`);
        console.log(`\n⚡ INTERVENTION:     ${transferResult.intervention}`);

        if (transferResult.intervention === "Escalate") {
          console.log(`\n   🚨 TRANSFER DELAYED - FRAUD TEAM ALERTED`);
        } else if (transferResult.intervention === "Delay") {
          console.log(`\n   ⏸️  TRANSFER DELAYED - ADDITIONAL VERIFICATION REQUIRED`);
        } else if (transferResult.intervention === "Warn") {
          console.log(`\n   ⚠️  WARNING SHOWN TO CUSTOMER`);
        } else {
          console.log(`\n   ✓ No intervention required`);
        }
      } else {
        console.log("\n" + "─".repeat(70));
        console.log("\n✓ No transfer simulation (benign message)");
      }

      console.log("\n" + "═".repeat(70));
      console.log(`✅ Scenario ${i + 1} complete - Risk Object saved to: risk_objects/session_${result.sessionId}.json`);

      if (i < scenarios.length - 1) {
        console.log("\n⏸️  Press Ctrl+C to stop, or wait for next scenario...\n");
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

    } catch (error) {
      console.error(`\n❌ Error running scenario: ${error}`);
      console.error(error);
    }
  }

  console.log("\n\n╔═══════════════════════════════════════════════════════════════════╗");
  console.log("║                    ✅ ALL SCENARIOS COMPLETE                      ║");
  console.log("╚═══════════════════════════════════════════════════════════════════╝");
  console.log("\n📁 Check the risk_objects/ folder for JSON files");
  console.log("🌐 View detailed logs at: https://cloud.trigger.dev\n");
}

// Run scenarios
runScenarios().catch(console.error);
