export interface RunCommandOptions {
  goal?: string;
  path?: string;
  testCommand?: string;
  maxIterations?: number;
  apply?: boolean;
  keepSandbox?: boolean;
  model?: string;
  timeoutMs?: number;
}

export interface RunRequest {
  goal: string;
  projectPath: string;
  testCommand?: string;
  maxIterations: number;
  apply: boolean;
  keepSandbox: boolean;
  model: string;
  timeoutMs: number;
  abortSignal?: AbortSignal;
}

export interface IterationAttempt {
  iteration: number;
  exitCode: number | null;
  output: string;
}

export interface StageOnePlan {
  testCommand: string;
  testFiles: string[];
  rationale: string;
}

export interface StageThreeReview {
  approved: boolean;
  findings: string[];
  rationale: string;
}

export interface RunResult {
  runId: string;
  sandboxPath: string;
  passed: boolean;
  review: StageThreeReview;
  testCommand: string;
  attempts: IterationAttempt[];
  appliedFiles: string[];
}

export type ProgressStage = "setup" | "stage1" | "stage2" | "stage3" | "apply" | "cleanup";

export type ProgressStatus = "started" | "completed" | "info" | "warning" | "error";

export interface RunProgressEvent {
  runId: string;
  stage: ProgressStage;
  status: ProgressStatus;
  message: string;
  timestamp: string;
  iteration?: number;
  maxIterations?: number;
  exitCode?: number | null;
  elapsedMs?: number;
  activeStageElapsedMs?: number;
  heartbeat?: boolean;
}
