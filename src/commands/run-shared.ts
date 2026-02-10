import type { RunCommandOptions, RunProgressEvent, RunRequest, RunResult } from "../types/run-options.js";

export const DEFAULT_MODEL = "gpt-5-codex";
export const DEFAULT_MAX_ITERATIONS = 8;
export const DEFAULT_TIMEOUT_MS = 180_000;

export function buildRunRequest(goal: string, options: RunCommandOptions): RunRequest {
  return {
    goal,
    projectPath: options.path?.trim() || process.cwd(),
    testCommand: options.testCommand?.trim() || undefined,
    maxIterations: options.maxIterations ?? DEFAULT_MAX_ITERATIONS,
    apply: options.apply ?? false,
    keepSandbox: options.keepSandbox ?? false,
    model: options.model?.trim() || DEFAULT_MODEL,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
}

export function printProgressEvent(event: RunProgressEvent): void {
  console.log(formatProgressLine(event));
}

export function formatProgressLine(event: RunProgressEvent): string {
  const time = formatTime(event.timestamp);
  const runIdShort = event.runId.slice(-6);
  const compactMessage = event.message.replace(/\s+/g, " ").trim();
  const iterationLabel =
    typeof event.iteration === "number" && typeof event.maxIterations === "number"
      ? `[iter ${event.iteration}/${event.maxIterations}]`
      : "";

  const details: string[] = [];
  if (event.status === "warning") {
    details.push("warn");
  } else if (event.status === "error") {
    details.push("error");
  }
  if (event.heartbeat) {
    details.push("heartbeat");
  }
  if (typeof event.exitCode !== "undefined") {
    details.push(`exit=${String(event.exitCode)}`);
  }
  if (typeof event.elapsedMs === "number") {
    details.push(`${Math.max(1, Math.round(event.elapsedMs / 1000))}s`);
  }
  const detailsLabel = details.length > 0 ? ` (${details.join(", ")})` : "";

  return `[tdai][${time}][${runIdShort}][${event.stage}]${iterationLabel} ${compactMessage}${detailsLabel}`;
}

export function printRunResult(result: RunResult, totalMs: number): void {
  const status = result.passed ? "GREEN" : "RED";
  const reviewStatus = result.review.approved ? "approved" : "rejected";

  console.log(`\n[tdai] runId=${result.runId}`);
  console.log(`[tdai] tests=${status} review=${reviewStatus}`);
  console.log(`[tdai] test command: ${result.testCommand}`);
  console.log(`[tdai] sandbox: ${result.sandboxPath}`);
  console.log(`[tdai] attempts: ${result.attempts.length} total=${Math.round(totalMs / 1000)}s`);

  if (result.review.findings.length > 0) {
    console.log("[tdai] review findings:");
    for (const finding of result.review.findings) {
      console.log(`  - ${finding}`);
    }
  }

  if (result.appliedFiles.length > 0) {
    console.log("[tdai] applied changes:");
    for (const file of result.appliedFiles) {
      console.log(`  - ${file}`);
    }
  }

  if (result.attempts.length > 0) {
    const lastAttempt = result.attempts[result.attempts.length - 1];
    if (lastAttempt && lastAttempt.exitCode !== 0) {
      console.log("\n[tdai] last test output:");
      console.log(lastAttempt.output.slice(0, 2000));
    }
  }
}

export function parsePositiveInt(value: string, flagName: string): number {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed <= 0) {
    throw new Error(`${flagName} must be a positive integer.`);
  }

  return parsed;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "??:??:??";
  }

  return date.toISOString().slice(11, 19);
}
