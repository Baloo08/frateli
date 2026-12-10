#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "../..");
const vitestBin = path.resolve(
  projectRoot,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "vitest.cmd" : "vitest"
);

const args = process.argv.slice(2);
let tierFilter = null;
let offlineOnly = false;
const passthrough = [];

for (const arg of args) {
  if (arg.startsWith("--tier=")) {
    tierFilter = arg.split("=")[1];
  } else if (arg === "--offline") {
    offlineOnly = true;
  } else {
    passthrough.push(arg);
  }
}

const env = {
  ...process.env,
  E2E_BASE_URL: (process.env.E2E_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, ""),
  E2E_OFFLINE: offlineOnly ? "1" : process.env.E2E_OFFLINE || "0",
};

const targetFiles = [];
if (tierFilter) {
  const map = {
    "1": "tests/e2e/tier1-features.e2e.ts",
    "2": "tests/e2e/tier2-boundaries.e2e.ts",
    "3": "tests/e2e/tier3-combinations.e2e.ts",
    "4": "tests/e2e/tier4-scenarios.e2e.ts",
  };
  if (!map[tierFilter]) {
    console.error(`Unknown --tier=${tierFilter}. Expected 1, 2, 3, or 4.`);
    process.exit(2);
  }
  targetFiles.push(map[tierFilter]);
} else if (offlineOnly) {
  targetFiles.push("tests/e2e/tier1-features.e2e.ts", "tests/e2e/tier2-boundaries.e2e.ts");
}

const vitestArgs = [
  "run",
  "--config",
  "tests/e2e/vitest.e2e.config.ts",
  ...(offlineOnly ? ["-t", "\\[offline\\]"] : []),
  ...targetFiles,
  ...passthrough,
];

console.log(`[e2e] Base URL: ${env.E2E_BASE_URL} | Offline mode: ${env.E2E_OFFLINE === "1"}`);

const result = spawnSync(vitestBin, vitestArgs, {
  cwd: projectRoot,
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});

process.exit(result.status ?? 1);
