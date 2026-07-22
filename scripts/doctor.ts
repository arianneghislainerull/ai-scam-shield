import "dotenv/config";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

type Check = {
  label: string;
  ok: boolean;
  detail: string;
  required?: boolean;
};

const nodeMajor = Number(process.versions.node.split(".")[0]);
const provider = (process.env.LLM_PROVIDER || "gemini").toLowerCase();
const providerKey: Record<string, string> = {
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
  openai: "OPENAI_API_KEY",
};
const selectedKey = providerKey[provider];

const checks: Check[] = [
  {
    label: "Node.js",
    ok: nodeMajor >= 20,
    detail: `${process.versions.node} (20+ required)`,
    required: true,
  },
  {
    label: "Root dependencies",
    ok: existsSync(resolve("node_modules")),
    detail: "node_modules",
    required: true,
  },
  {
    label: "Frontend dependencies",
    ok: existsSync(resolve("web-ui/node_modules")),
    detail: "web-ui/node_modules",
    required: true,
  },
  {
    label: ".env",
    ok: existsSync(resolve(".env")),
    detail: ".env file",
    required: true,
  },
  {
    label: "Trigger.dev key",
    ok: Boolean(process.env.TRIGGER_SECRET_KEY),
    detail: "TRIGGER_SECRET_KEY",
    required: false,
  },
  {
    label: "LLM provider",
    ok: Boolean(selectedKey && process.env[selectedKey]),
    detail: selectedKey
      ? `${provider} using ${selectedKey}`
      : `unsupported LLM_PROVIDER=${provider}`,
    required: false,
  },
  {
    label: "OCR provider",
    ok:
      (process.env.OCR_PROVIDER || "tesseract") === "tesseract" ||
      Boolean(process.env.OPENAI_API_KEY),
    detail: process.env.OCR_PROVIDER || "tesseract",
    required: false,
  },
];

console.log("\nAI Scam Shield setup check\n");
for (const check of checks) {
  console.log(`${check.ok ? "✓" : check.required ? "✗" : "!"} ${check.label}: ${check.detail}`);
}

const requiredFailures = checks.filter((check) => check.required && !check.ok);
if (requiredFailures.length > 0) {
  console.error("\nSetup is incomplete. Follow docs/SETUP.md.\n");
  process.exit(1);
}

console.log(
  "\nCore setup is ready. Analysis requires at least one configured LLM provider key.\n",
);
