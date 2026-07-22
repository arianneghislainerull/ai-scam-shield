import type { TriggerConfig } from "@trigger.dev/sdk";

export const config: TriggerConfig = {
  project: "proj_ofgynxsxjmpbtuqknuyf", // Your Trigger.dev project ref
  runtime: "node",
  logLevel: "info",
  maxDuration: 300, // 5 minutes max duration for tasks (required in v4+)
  retries: {
    enabledInDev: true,
    default: {
      maxAttempts: 3,
      minTimeoutInMs: 1000,
      maxTimeoutInMs: 10000,
      factor: 2,
      randomize: true,
    },
  },
  dirs: ["./src/trigger"],
};
